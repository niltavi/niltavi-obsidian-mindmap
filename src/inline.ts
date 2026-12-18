/**
 * The inline Markdown a node's text can carry: links, emphasis, code and comments. Nodes are drawn from
 * these pieces; the text itself is never rewritten, so editing a node still shows its Markdown.
 */

export type Inline =
  | { type: "text"; text: string }
  | { type: "code"; text: string }
  | { type: "comment"; text: string }
  | { type: "link"; target: string; internal: boolean; children: Inline[] }
  | { type: "mark"; color?: string; children: Inline[] }
  | { type: "strong" | "em" | "del"; children: Inline[] };

/** The emoji that color a highlight when one opens it, `==🔴like this==`, as Obsidian 1.14 reads them. */
const HIGHLIGHT_COLORS: Record<string, string> = {
  "🔴": "red", "🟥": "red", "🟠": "orange", "🟧": "orange", "🟡": "yellow", "🟨": "yellow",
  "🟢": "green", "🟩": "green", "🔵": "blue", "🟦": "blue", "🟣": "purple", "🟪": "purple"
};

const SYNTAX = new RegExp([
  /\\(?<escaped>[!-/:-@[-`{-~])/.source,
  /(?<tick>`+)(?<code>.+?)\k<tick>/.source,
  /(?<comment>%%.+?%%)/.source,
  /!?\[\[(?<wiki>[^\]\n]+?)\]\]/.source,
  /!?\[(?<label>(?:\\.|[^\]\\])*)\]\((?<href><[^>]*>|[^)\s]*)(?:\s+(?:"[^"]*"|'[^']*'))?\)/.source,
  /(?<url>\bhttps?:\/\/[^\s<>()]*[^\s<>().,;:!?'"*_~=\]])/.source,
  /\*\*\*(?<both>[^\s*](?:.*?[^\s*])??)\*\*\*(?!\*)/.source,
  /(?<![\p{L}\p{N}_])___(?<both2>[^\s_](?:.*?[^\s_])??)___(?![\p{L}\p{N}_])/u.source,
  // Italic may hold whole bold runs, and bold may end on an italic one: `*a **b** c*`, `**a *b***`.
  /\*(?!\s)(?<em>(?:\*\*.+?\*\*|[^*])+?)(?<!\s)\*(?!\*)/.source,
  /\*\*(?<strong>\S(?:.*?\S)??)\*\*(?!\*)/.source,
  /(?<![\p{L}\p{N}])__(?<strong2>\S(?:.*?\S)??)__(?![\p{L}\p{N}])/u.source,
  /(?<![\p{L}\p{N}_])_(?<em2>[^\s_](?:.*?[^\s_])??)_(?![\p{L}\p{N}_])/u.source,
  /==(?<mark>\S(?:.*?\S)??)==/.source,
  /~~(?<del>\S(?:.*?\S)??)~~/.source
].join("|"), "gu");

/** `colors` is off where Obsidian is too old to color highlights, so the emoji stays in the text. */
export function inline(text: string, colors = true): Inline[] {
  const parts: Inline[] = [];
  const add = (text: string) => {
    if (!text) return;
    const last = parts.at(-1);
    if (last?.type === "text") last.text += text;
    else parts.push({ type: "text", text });
  };
  const pattern = new RegExp(SYNTAX);
  let index = 0;
  for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
    add(text.slice(index, match.index));
    index = pattern.lastIndex;
    const group = match.groups!;
    if (group.escaped != null) add(group.escaped);
    else if (group.code != null) parts.push({ type: "code", text: group.code.trim() || group.code });
    else if (group.comment != null) parts.push({ type: "comment", text: group.comment });
    else if (group.both != null || group.both2 != null) {
      parts.push({ type: "strong", children: [{ type: "em", children: inline(group.both ?? group.both2, colors) }] });
    } else if (group.wiki != null) parts.push(wikilink(group.wiki));
    else if (group.href != null) parts.push(markdownLink(group.label, group.href, colors));
    else if (group.url != null) parts.push({ type: "link", target: group.url, internal: false, children: [{ type: "text", text: group.url }] });
    else if (group.mark != null) {
      const emoji = String.fromCodePoint(group.mark.codePointAt(0)!);
      const color = colors ? HIGHLIGHT_COLORS[emoji] : undefined;
      const children = inline(color ? group.mark.slice(emoji.length) : group.mark, colors);
      parts.push(color ? { type: "mark", color, children } : { type: "mark", children });
    } else {
      const [type, inner] = group.strong != null || group.strong2 != null ? ["strong", group.strong ?? group.strong2]
        : group.em != null || group.em2 != null ? ["em", group.em ?? group.em2] : ["del", group.del];
      parts.push({ type: type as "strong", children: inline(inner, colors) });
    }
  }
  add(text.slice(index));
  return parts;
}

/** `[[note]]`, `[[note#heading|alias]]`: shown as the alias, else as Obsidian shows the path. */
function wikilink(body: string): Inline {
  const bar = body.indexOf("|");
  const target = (bar < 0 ? body : body.slice(0, bar)).trim();
  const alias = bar < 0 ? "" : body.slice(bar + 1).trim();
  const shown = alias || target.replace(/^#/, "").replace(/#\^?/g, " > ");
  return { type: "link", target, internal: true, children: [{ type: "text", text: shown || body }] };
}

function markdownLink(label: string, href: string, colors: boolean): Inline {
  let target = href.replace(/^<|>$/g, "");
  const internal = !/^[a-z][a-z0-9+.-]*:/i.test(target);
  if (internal) {
    try {
      target = decodeURIComponent(target);
    } catch {
      // Keep a target that is not valid percent-encoding as written.
    }
  }
  const children = inline(label, colors);
  return { type: "link", target, internal, children: children.length ? children : [{ type: "text", text: target }] };
}

/** The text a node reads as once its Markdown is drawn. */
export function plain(parts: Inline[]): string {
  return parts.map(part => "children" in part ? plain(part.children) : part.text).join("");
}
