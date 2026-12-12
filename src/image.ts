/**
 * Turn a drawn map into a standalone image. Nodes, text and branches are read from the map's
 * current layout and redrawn as plain SVG shapes, so the file needs no Obsidian styles and the
 * PNG is the same picture rasterized.
 */

export interface ImageOptions {
  /** Pixel ratio for PNG. */
  scale: number;
  /** Fill the background with the theme's page color, or leave it transparent. */
  background: boolean;
}

const MARGIN = 24;

interface Style {
  fill?: string;
  color: string;
  radius: number;
  font: string;
}

export function mapSvg(host: HTMLElement, options: ImageOptions) {
  const canvas = host.querySelector<HTMLElement>(".nm-canvas");
  if (!canvas) throw new Error("No map to export.");
  const doc = host.ownerDocument;
  const color = colorReader(doc);
  const origin = canvas.getBoundingClientRect();
  const width = Math.ceil(canvas.scrollWidth) + MARGIN * 2;
  const height = Math.ceil(canvas.scrollHeight) + MARGIN * 2;
  const parts: string[] = [];

  // Read each depth's look from a fresh node: the real ones may be hovered, focused or selected.
  const styles = new Map<string, Style>();
  const styleOf = (depth: string, empty: boolean) => {
    const key = depth + (empty ? "e" : "");
    let style = styles.get(key);
    if (!style) {
      const probe = canvas.createDiv({ cls: "nm-node" + (empty ? " nm-empty" : ""), attr: { "data-depth": depth } });
      probe.setCssStyles({ position: "absolute", visibility: "hidden" });
      const computed = getComputedStyle(probe);
      style = {
        fill: color(computed.backgroundColor),
        color: color(computed.color) ?? 'fill="#000"',
        radius: parseFloat(computed.borderTopLeftRadius) || 0,
        font: `font-family="${escape(computed.fontFamily)}" font-size="${computed.fontSize}" font-weight="${computed.fontWeight}"`
      };
      probe.remove();
      styles.set(key, style);
    }
    return style;
  };

  if (options.background) {
    const probe = host.createDiv();
    probe.setCssStyles({ backgroundColor: "var(--background-primary)" });
    const fill = color(getComputedStyle(probe).backgroundColor);
    probe.remove();
    if (fill) parts.push(`<rect width="100%" height="100%" ${fill}/>`);
  }

  const links = canvas.querySelectorAll<SVGPathElement>(".nm-links path");
  const stroke = links[0] ? color(getComputedStyle(links[0]).stroke, "stroke") : undefined;
  parts.push(`<g transform="translate(${MARGIN} ${MARGIN})">`);
  if (stroke) {
    parts.push(`<g fill="none" stroke-width="1.5" stroke-linecap="round" ${stroke}>`);
    links.forEach(path => parts.push(`<path d="${escape(path.getAttribute("d") ?? "")}"/>`));
    parts.push("</g>");
  }

  for (const node of Array.from(canvas.querySelectorAll<HTMLElement>(".nm-node"))) {
    const box = node.getBoundingClientRect();
    if (!box.width || !box.height) continue;
    const style = styleOf(node.dataset.depth ?? "2", node.hasClass("nm-empty"));
    const x = box.left - origin.left;
    const y = box.top - origin.top;
    if (style.fill) parts.push(`<rect x="${x}" y="${y}" width="${box.width}" height="${box.height}" rx="${style.radius}" ${style.fill}/>`);
    for (const line of textLines(node)) {
      parts.push(`<text x="${line.x - origin.left}" y="${line.y - origin.top}" dominant-baseline="central" xml:space="preserve" ${style.color} ${style.font}>${escape(line.text)}</text>`);
    }
  }
  parts.push("</g>");
  return {
    width,
    height,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${parts.join("")}</svg>`
  };
}

export async function mapPng(host: HTMLElement, options: ImageOptions) {
  const { svg, width, height } = mapSvg(host, options);
  const doc = host.ownerDocument;
  const image = new (doc.defaultView ?? window).Image();
  image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  await image.decode();
  const canvas = doc.createElement("canvas");
  canvas.width = Math.round(width * options.scale);
  canvas.height = Math.round(height * options.scale);
  const context = canvas.getContext("2d")!;
  context.scale(options.scale, options.scale);
  context.drawImage(image, 0, 0);
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("Could not draw the image.")), "image/png"));
}

/** The node's text split into the lines it wraps to, each with where it starts. */
function textLines(node: HTMLElement) {
  const lines: { text: string; x: number; y: number }[] = [];
  const text = node.firstChild;
  if (node.tagName === "INPUT") {
    const input = node as HTMLInputElement;
    const box = input.getBoundingClientRect();
    const padding = parseFloat(getComputedStyle(input).paddingLeft) || 0;
    lines.push({ text: input.value, x: box.left + padding, y: box.top + box.height / 2 });
    return lines;
  }
  if (!text || text.nodeType !== 3) return lines;
  const range = node.ownerDocument.createRange();
  const content = text.textContent ?? "";
  let current: { text: string; x: number; y: number; top: number } | undefined;
  for (let index = 0; index < content.length; index++) {
    range.setStart(text, index);
    range.setEnd(text, index + 1);
    const rect = range.getClientRects()[0];
    if (!rect) continue;
    if (!current || Math.abs(rect.top - current.top) > rect.height / 2) {
      current = { text: "", x: rect.left, y: rect.top + rect.height / 2, top: rect.top };
      lines.push(current);
    }
    current.text += content[index];
  }
  // A line that wraps keeps its trailing space on the line above.
  return lines.map(line => ({ ...line, text: line.text.replace(/\s+$/, "") }));
}

/** Any CSS color as an SVG paint attribute that every viewer reads, or undefined when transparent. */
function colorReader(doc: Document) {
  const canvas = doc.createElement("canvas");
  canvas.width = canvas.height = 1;
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  return (value: string, attribute = "fill") => {
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = "#000";
    context.fillStyle = value;
    context.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
    if (!a) return undefined;
    const opacity = a < 255 ? ` ${attribute}-opacity="${(a / 255).toFixed(3)}"` : "";
    return `${attribute}="rgb(${r},${g},${b})"${opacity}`;
  };
}

function escape(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
