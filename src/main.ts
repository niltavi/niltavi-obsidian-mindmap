import { App, HoverParent, HoverPopover, Keymap, MarkdownRenderChild, Menu, Notice, Plugin, TFile, PluginSettingTab, SettingDefinitionItem, editorInfoField, editorLivePreviewField, getLinkpath, setIcon } from "obsidian";
import { EditorState, StateEffect, StateField, Text } from "@codemirror/state";
import { Decoration, DecorationSet, EditorView, ViewPlugin, ViewUpdate, WidgetType } from "@codemirror/view";
import { Drop, Node as ListNode, NodeLocation, Relation, insert, move, normalize, parse, remove, rename, task, toggleTask } from "./model";
import { Inline, inline } from "./inline";
import { t, translateError } from "./i18n";
import { mapPng, mapSvg } from "./image";

type Indent = "obsidian" | "tab" | "2" | "4";

interface Settings {
  hoverIcon: boolean;
  titleRoot: boolean;
  animate: boolean;
  indent: Indent;
  imageFormat: "png" | "svg";
  imageScale: "1" | "2" | "3";
  imageBackground: boolean;
}

const DEFAULT_SETTINGS: Settings = {
  hoverIcon: true, titleRoot: true, animate: true, indent: "obsidian", imageFormat: "png", imageScale: "2", imageBackground: true
};

/** The plugin's settings, read by every editor and map. */
const settings: Settings = { ...DEFAULT_SETTINGS };

/** The app, for saving exported images into the vault. */
let vaultApp: App | undefined;

/** Every map on screen, so a settings change can redraw them. */
const liveMaps = new Set<MapController>();
/** Every list in Reading view that can switch to a map. */
const readingMaps = new Set<ReadingMap>();

/**
 * Any unordered list in Live Preview can be shown as a mind map in place. The list text stays the
 * source: map edits rewrite those lines, and switching back shows the list for ordinary editing.
 * Which lists show as maps lives in the editor state only, so a reopened note shows plain lists.
 */

const ITEM = /^[ \t]*[-+*][ \t]+/;

interface ListRange {
  from: number;
  to: number;
  firstLine: number;
  source: string;
}

/** The whole unordered list around a line, if it is one the mind map can show. */
function listAt(doc: Text, lineNumber: number): ListRange | undefined {
  if (lineNumber < 1 || lineNumber > doc.lines || !ITEM.test(doc.line(lineNumber).text)) return;
  let first = lineNumber;
  let last = lineNumber;
  while (first > 1 && ITEM.test(doc.line(first - 1).text)) first--;
  while (last < doc.lines && ITEM.test(doc.line(last + 1).text)) last++;
  const from = doc.line(first).from;
  const to = doc.line(last).to;
  const source = doc.sliceString(from, to);
  try {
    parse(source);
  } catch {
    return;
  }
  return { from, to, firstLine: first, source };
}

interface MapsState {
  anchors: number[];
  live: boolean;
  decorations: DecorationSet;
}

/** Toggle the list that contains this document position. */
const toggleMap = StateEffect.define<number>();

function headingAbove(doc: Text, firstLine: number) {
  for (let number = firstLine - 1; number >= 1; number--) {
    const heading = /^#{1,6}[ \t]+(.*?)[ \t#]*$/.exec(doc.line(number).text);
    if (heading?.[1]) return heading[1];
  }
  return "";
}

function build(state: EditorState, anchors: number[], live: boolean): MapsState {
  const lists = new Map<number, ListRange>();
  for (const anchor of anchors) {
    const list = listAt(state.doc, state.doc.lineAt(Math.min(anchor, state.doc.length)).number);
    if (list) lists.set(list.from, list);
  }
  const ordered = [...lists.values()].sort((a, b) => a.from - b.from);
  const decorations = live
    ? Decoration.set(ordered.map(list =>
      Decoration.replace({ block: true, widget: new MapWidget(list.source, headingAbove(state.doc, list.firstLine)) }).range(list.from, list.to)))
    : Decoration.none;
  return { anchors: ordered.map(list => list.from), live, decorations };
}

const mapsField = StateField.define<MapsState>({
  create: state => ({ anchors: [], live: state.field(editorLivePreviewField, false) ?? true, decorations: Decoration.none }),
  update(value, transaction) {
    const state = transaction.state;
    let anchors = transaction.docChanged
      ? value.anchors.map(anchor => transaction.changes.mapPos(anchor, -1))
      : value.anchors;
    let changed = transaction.docChanged;
    for (const effect of transaction.effects) {
      if (!effect.is(toggleMap)) continue;
      const list = listAt(state.doc, state.doc.lineAt(effect.value).number);
      if (!list) continue;
      const shown = anchors.filter(anchor => listAt(state.doc, state.doc.lineAt(anchor).number)?.from === list.from);
      anchors = shown.length ? anchors.filter(anchor => !shown.includes(anchor)) : [...anchors, list.from];
      changed = true;
    }
    const live = state.field(editorLivePreviewField, false) ?? true;
    if (!changed && live === value.live) return value;
    return build(state, anchors, live);
  },
  provide: field => [
    EditorView.decorations.from(field, value => value.decorations),
    EditorView.atomicRanges.of(view => view.state.field(field).decorations)
  ]
});

function shownRange(state: EditorState, position: number) {
  let found: { from: number; to: number } | undefined;
  state.field(mapsField).decorations.between(position, position, (from, to) => {
    found = { from, to };
    return false;
  });
  return found;
}

/**
 * A faint icon at the top right of the hovered list or map. On a list it shows the map,
 * on a map it shows the list again, so both directions sit in the same place.
 */
const hoverToggle = ViewPlugin.fromClass(class {
  readonly button: HTMLElement;
  private target?: { list: number } | { map: MapController };
  private icon = "";
  private cleanup: (() => void)[] = [];

  constructor(private view: EditorView) {
    const button = this.button = view.dom.createDiv({ cls: "nm-hover-toggle clickable-icon" });
    button.addEventListener("mousedown", event => {
      event.preventDefault();
      event.stopPropagation();
      const target = this.target;
      this.hide();
      if (!target) return;
      if ("map" in target) target.map.showList();
      else toggle(view, target.list, 0);
    });
    // Listen on the editor itself: CodeMirror does not pass on events from inside a map.
    const listen = <K extends keyof HTMLElementEventMap>(element: HTMLElement, type: K, run: (event: HTMLElementEventMap[K]) => void) => {
      element.addEventListener(type, run);
      this.cleanup.push(() => element.removeEventListener(type, run));
    };
    listen(view.dom, "mousemove", event => this.track(event));
    listen(view.dom, "mouseleave", () => this.hide());
    listen(view.scrollDOM, "scroll", () => this.hide());
  }

  private track(event: MouseEvent) {
    const view = this.view;
    const element = event.target as HTMLElement;
    if (this.button.contains(element)) return;
    if (!settings.hoverIcon) return this.hide();
    if (view.state.field(editorLivePreviewField, false) === false) return this.hide();
    const host = element.closest?.<HTMLElement>(".niltavi-mindmap");
    const map = host && view.dom.contains(host) ? controllers.get(host) : undefined;
    if (map) {
      if (this.target && "map" in this.target && this.target.map === map) return;
      return this.show({ map }, host!.getBoundingClientRect().top + 16, "list", t("menu.showList"));
    }
    if (!view.contentDOM.contains(element)) return this.hide();
    const position = view.posAtCoords({ x: event.clientX, y: event.clientY }, false);
    const list = listAt(view.state.doc, view.state.doc.lineAt(position).number);
    if (!list || shownRange(view.state, list.from)) return this.hide();
    if (this.target && "list" in this.target && this.target.list === list.from) return;
    const line = view.coordsAtPos(list.from);
    if (!line) return this.hide();
    this.show({ list: list.from }, (line.top + line.bottom) / 2, "git-fork", t("menu.showMap"));
  }

  private show(target: NonNullable<typeof this.target>, middle: number, icon: string, label: string) {
    const frame = this.view.dom.getBoundingClientRect();
    const content = this.view.contentDOM.getBoundingClientRect();
    this.target = target;
    if (this.icon !== icon) {
      this.icon = icon;
      this.button.empty();
      setIcon(this.button, icon);
    }
    this.button.setAttribute("aria-label", label);
    this.button.setCssStyles({ top: `${middle - 12 - frame.top}px`, left: `${content.right - 28 - frame.left}px` });
    this.button.addClass("is-visible");
  }

  hide() {
    this.target = undefined;
    this.button.removeClass("is-visible");
  }

  update(update: ViewUpdate) {
    // Only text changes move a list; showing the icon itself reports a geometry change.
    if (update.docChanged) this.hide();
  }

  destroy() {
    this.cleanup.forEach(run => run());
    this.button.remove();
  }
});

const controllers = new WeakMap<HTMLElement, MapController>();
/** Where focus goes in the next map drawn for an editor: set by toggling and by map edits. */
let handoff: { view: EditorView; source?: string; cursor: Cursor; focus: boolean } | undefined;

class MapWidget extends WidgetType {
  /** The title drawn as the root of a one-level list: the nearest heading above it. */
  constructor(readonly source: string, readonly title: string) {
    super();
  }

  eq(other: MapWidget) {
    return other.source === this.source && other.title === this.title;
  }

  toDOM(view: EditorView) {
    // Built in the editor's own window (it may be a popout); CodeMirror moves it into place.
    const host = view.dom.ownerDocument.body.createDiv();
    new MapController(host, view, this.source, this.title);
    return host;
  }

  updateDOM(dom: HTMLElement) {
    const controller = controllers.get(dom);
    if (!controller) return false;
    controller.update(this.source, this.title);
    return true;
  }

  destroy(dom: HTMLElement) {
    controllers.get(dom)?.destroy();
  }

  ignoreEvent() {
    return true;
  }
}

export default class MindmapPlugin extends Plugin {
  async onload() {
    vaultApp = this.app;
    Object.assign(settings, DEFAULT_SETTINGS, await this.loadData());
    this.addSettingTab(new MindmapSettingTab(this.app, this));
    this.registerHoverLinkSource(HOVER_SOURCE, { display: "Niltavi Mindmap", defaultMod: true });
    this.registerEditorExtension([mapsField, hoverToggle]);
    this.registerMarkdownPostProcessor((element, context) => {
      // Reading view renders each list as its own section; take the Markdown it came from.
      const list = element.firstElementChild;
      const info = context.getSectionInfo(element);
      if (element.childElementCount !== 1 || list?.tagName !== "UL" || !info) return;
      const doc = Text.of(info.text.split("\n"));
      const range = listAt(doc, info.lineStart + 1);
      if (!range || range.firstLine !== info.lineStart + 1 || doc.lineAt(range.to).number !== info.lineEnd + 1) return;
      const file = context.sourcePath.split("/").pop()?.replace(/\.md$/, "") ?? "";
      context.addChild(new ReadingMap(element, list as HTMLElement, range.source, headingAbove(doc, range.firstLine) || file, context.sourcePath));
    });

    this.addCommand({
      id: "toggle-mind-map",
      name: t("command.toggle"),
      editorCallback: editor => {
        const view = (editor as unknown as { cm?: EditorView }).cm;
        if (view) toggle(view);
      }
    });

    this.registerEvent(this.app.workspace.on("editor-menu", (menu, editor) => {
      const view = (editor as unknown as { cm?: EditorView }).cm;
      const head = view?.state.selection.main.head;
      if (!view || head == null || !listAt(view.state.doc, view.state.doc.lineAt(head).number)) return;
      menu.addItem(item => item.setTitle(t("menu.showMap")).setIcon("git-fork").setSection("view")
        .onClick(() => toggle(view, head)));
    }));
  }

  async update(change: Partial<Settings>) {
    Object.assign(settings, change);
    await this.saveData(settings);
    liveMaps.forEach(map => map.refresh());
    readingMaps.forEach(map => map.refresh());
  }
}

/**
 * A list in Reading view. The hover icon or the context menu shows it as a read-only map in its
 * place and switches back. Like the editor, the choice is not saved with the note.
 */
class ReadingMap extends MarkdownRenderChild implements HoverParent {
  hoverPopover: HoverPopover | null = null;
  private map?: HTMLElement;
  private button?: HTMLElement;
  private links?: ResizeObserver;

  constructor(containerEl: HTMLElement, private list: HTMLElement, private source: string, private title: string, private sourcePath: string) {
    super(containerEl);
  }

  onload() {
    readingMaps.add(this);
    this.containerEl.addClass("nm-reading");
    const button = this.button = this.containerEl.createDiv({ cls: "nm-hover-toggle clickable-icon" });
    button.addEventListener("click", event => {
      event.preventDefault();
      event.stopPropagation();
      this.toggle();
    });
    this.containerEl.addEventListener("contextmenu", event => {
      event.preventDefault();
      event.stopPropagation();
      const map = this.map;
      const menu = new Menu().addItem(item => item.setTitle(t(map ? "menu.showList" : "menu.showMap"))
        .setIcon(map ? "list" : "git-fork").onClick(() => this.toggle()));
      if (map) addImageItems(menu, map, this.sourcePath);
      menu.showAtMouseEvent(event);
    });
    this.refresh();
  }

  onunload() {
    readingMaps.delete(this);
    this.close();
    this.button?.remove();
    this.containerEl.removeClass("nm-reading");
  }

  /** Redraw after a settings change. */
  refresh() {
    this.containerEl.toggleClass("nm-no-hover", !settings.hoverIcon);
    if (this.map) {
      this.close();
      this.open();
    }
    this.label();
  }

  private toggle() {
    if (this.map) this.close();
    else this.open();
    this.label();
  }

  private label() {
    if (!this.button) return;
    this.button.empty();
    setIcon(this.button, this.map ? "list" : "git-fork");
    this.button.setAttribute("aria-label", t(this.map ? "menu.showList" : "menu.showMap"));
  }

  private close() {
    this.links?.disconnect();
    this.links = undefined;
    this.map?.remove();
    this.map = undefined;
    this.list.show();
  }

  private open() {
    let model: ReturnType<typeof parse>;
    try {
      model = parse(this.source);
    } catch (error) {
      report(error);
      return;
    }
    // Created in the section's own window (it may be a popout), then moved after the list.
    const host = this.map = this.containerEl.createDiv({ cls: "niltavi-mindmap" });
    listenToLinks(host, () => this.sourcePath, this);
    this.list.after(host);
    this.list.hide();
    const canvas = host.createDiv("nm-viewport").createDiv("nm-canvas");
    let list = canvas.createEl("ul", { cls: "nm-tree" });
    let title: HTMLElement | undefined;
    if (settings.titleRoot && model.roots.length > 1) {
      const item = list.createEl("li");
      title = item.createDiv({ cls: "nm-node nm-title", text: this.title, attr: { "data-depth": "0" } });
      list = item.createEl("ul", { cls: "nm-branches" });
    }
    const labels = new Map<number, HTMLElement>();
    const add = (container: HTMLElement, node: ListNode) => {
      const item = container.createEl("li");
      const label = item.createDiv({ cls: "nm-node", attr: {
        "data-depth": String(Math.min(depth(node) + (title ? 1 : 0), 2))
      } });
      drawText(label, node.text, this.sourcePath);
      labels.set(node.line, label);
      if (node.children.length) {
        const children = item.createEl("ul", { cls: "nm-branches" });
        node.children.forEach(child => add(children, child));
      }
    };
    model.roots.forEach(root => add(list, root));

    const svg = canvas.createSvg("svg", { cls: "nm-links", attr: { "aria-hidden": "true" } });
    const draw = () => {
      if (!canvas.isConnected) return;
      const origin = canvas.getBoundingClientRect();
      svg.setAttr("width", String(canvas.scrollWidth));
      svg.setAttr("height", String(canvas.scrollHeight));
      svg.empty();
      const link = (from: HTMLElement | undefined, to: HTMLElement | undefined) => {
        if (!from || !to) return;
        const a = from.getBoundingClientRect();
        const b = to.getBoundingClientRect();
        const x1 = a.right - origin.left;
        const y1 = a.top + a.height / 2 - origin.top;
        const x2 = b.left - origin.left;
        const y2 = b.top + b.height / 2 - origin.top;
        const bend = (x2 - x1) / 2;
        svg.createSvg("path", { attr: { d: `M${x1} ${y1}C${x1 + bend} ${y1} ${x2 - bend} ${y2} ${x2} ${y2}` } });
      };
      if (title) model.roots.forEach(root => link(title, labels.get(root.line)));
      for (const node of model.nodes) node.children.forEach(child => link(labels.get(node.line), labels.get(child.line)));
    };
    const window = host.ownerDocument.defaultView;
    if (!window) return;
    let frame = 0;
    const links = this.links = new window.ResizeObserver(() => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(draw);
    });
    links.observe(canvas);
  }
}

class MindmapSettingTab extends PluginSettingTab {
  constructor(app: App, private plugin: MindmapPlugin) {
    super(app, plugin);
  }

  getSettingDefinitions(): SettingDefinitionItem[] {
    const toggle = (key: "hoverIcon" | "titleRoot" | "animate" | "imageBackground"): SettingDefinitionItem => ({
      name: t(`settings.${key}.name`),
      desc: t(`settings.${key}.desc`),
      control: { type: "toggle", key }
    });
    return [
      toggle("hoverIcon"),
      toggle("titleRoot"),
      toggle("animate"),
      {
        name: t("settings.indent.name"),
        desc: t("settings.indent.desc"),
        control: {
          type: "dropdown",
          key: "indent",
          options: {
            obsidian: t("settings.indent.obsidian"),
            tab: t("settings.indent.tab"),
            "2": t("settings.indent.spaces2"),
            "4": t("settings.indent.spaces4")
          }
        }
      },
      {
        name: t("settings.imageFormat.name"),
        desc: t("settings.imageFormat.desc"),
        control: { type: "dropdown", key: "imageFormat", options: { png: "PNG", svg: "SVG" } }
      },
      {
        name: t("settings.imageScale.name"),
        desc: t("settings.imageScale.desc"),
        control: { type: "dropdown", key: "imageScale", options: { "1": "1×", "2": "2×", "3": "3×" } }
      },
      toggle("imageBackground")
    ];
  }

  getControlValue(key: string) {
    return settings[key as keyof Settings];
  }

  setControlValue(key: string, value: unknown) {
    return this.plugin.update({ [key]: value });
  }
}

/** Show or hide the map for the list at a position: the focused map, else the editor cursor. */
function toggle(view: EditorView, position?: number, focusLine?: number) {
  const active = view.dom.ownerDocument.activeElement;
  const host = active?.instanceOf(HTMLElement) ? active.closest<HTMLElement>(".niltavi-mindmap") : null;
  const controller = host && view.dom.contains(host) ? controllers.get(host) : undefined;
  if (controller && position == null) {
    controller.showList();
    return;
  }
  const head = position ?? view.state.selection.main.head;
  const list = listAt(view.state.doc, view.state.doc.lineAt(head).number);
  if (!list) {
    new Notice(t("notice.noList"));
    return;
  }
  if (!shownRange(view.state, list.from)) {
    const line = focusLine ?? view.state.doc.lineAt(head).number - list.firstLine;
    handoff = { view, source: list.source, cursor: { line }, focus: true };
  }
  view.dispatch({ effects: toggleMap.of(list.from) });
}

function report(error: unknown) {
  new Notice(translateError(error instanceof Error ? error.message : String(error)));
}

function imageOptions() {
  return { scale: Number(settings.imageScale), background: settings.imageBackground };
}

/** Add the copy and export items to a map's context menu. */
function addImageItems(menu: Menu, host: HTMLElement, sourcePath: string) {
  menu.addItem(item => item.setTitle(t("menu.copyImage")).setIcon("copy").onClick(() => void copyImage(host)));
  menu.addItem(item => item.setTitle(t("menu.exportImage")).setIcon("image-down").onClick(() => void exportImage(host, sourcePath)));
}

async function copyImage(host: HTMLElement) {
  try {
    const blob = await mapPng(host, imageOptions());
    const window = (host.ownerDocument.defaultView ?? activeWindow) as unknown as typeof globalThis;
    await window.navigator.clipboard.write([new window.ClipboardItem({ "image/png": blob })]);
    new Notice(t("notice.copied"));
  } catch (error) {
    report(error);
  }
}

/** Save the map next to the note's other attachments, named after the note and the map's root. */
async function exportImage(host: HTMLElement, sourcePath: string) {
  const app = vaultApp;
  if (!app) return;
  try {
    const note = sourcePath.split("/").pop()?.replace(/\.md$/, "") ?? "";
    const root = host.querySelector(".nm-node")?.textContent?.trim() ?? "";
    const base = (root && root !== note ? `${note} - ${root}` : note || root || "Mind map")
      .replace(/[\\/:*?"<>|#^[\]]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
    const format = settings.imageFormat;
    const path = await app.fileManager.getAvailablePathForAttachment(`${base}.${format}`, sourcePath);
    const file = format === "svg"
      ? await app.vault.create(path, mapSvg(host, imageOptions()).svg)
      : await app.vault.createBinary(path, await (await mapPng(host, imageOptions())).arrayBuffer());
    const notice = new Notice(t("notice.exported").replace("{path}", file.path), 6000);
    notice.messageEl.addClass("mod-clickable");
    notice.messageEl.addEventListener("click", () => {
      if (file instanceof TFile) void app.workspace.getLeaf("tab").openFile(file);
    });
  } catch (error) {
    report(error);
  }
}

interface Cursor {
  line: number;
  edit?: { value: string; selection?: [number, number]; draft?: { source: string; returnLine: number } };
}

class MapController implements HoverParent {
  hoverPopover: HoverPopover | null = null;
  private selected = 0;
  private input?: HTMLInputElement;
  private editing?: Cursor;
  private model?: ReturnType<typeof parse>;
  private dragLine?: number;
  private viewport?: HTMLElement;
  private links?: ResizeObserver;
  private buttons = new Map<number, HTMLButtonElement>();
  /** A heading-titled root drawn above a list that has more than one top-level item. */
  private rootLabel?: HTMLElement;
  private drawLinks?: () => void;
  private pending?: { source: string; cursor: Cursor; focus: boolean };
  private cleanup: (() => void)[] = [];

  constructor(private host: HTMLElement, private view: EditorView, private source: string, private heading: string) {
    controllers.set(host, this);
    liveMaps.add(this);
    host.addClass("niltavi-mindmap");
    const window = host.ownerDocument.defaultView;
    if (window) {
      // Obsidian handles these before the event reaches the map: F2 renames the note, and undo
      // only reaches the editor while its text has focus.
      const onKey = (event: KeyboardEvent) => {
        // A popout window has its own HTMLElement, so instanceof would miss its nodes.
        const target = event.target as Node | null;
        if (event.isComposing || !target?.instanceOf?.(HTMLElement) || target === this.input || !host.contains(target)) return;
        if (event.key === "F2" && target === this.buttons.get(this.selected)) {
          const node = this.model?.nodes[this.selected];
          if (node) this.nodeKey(event, node);
          return;
        }
        if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey) {
          const line = [...this.buttons].find(([, button]) => button === target)?.[0];
          if (line == null) return;
          consume(event);
          if (!event.repeat) this.toggleTask(line);
          return;
        }
        const key = event.key.toLowerCase();
        if (!(event.metaKey || event.ctrlKey) || event.altKey || (key !== "z" && key !== "y")) return;
        consume(event);
        const editor = this.view.state.field(editorInfoField, false)?.editor;
        if (key === "z" && !event.shiftKey) editor?.undo();
        else editor?.redo();
      };
      window.addEventListener("keydown", onKey, { capture: true });
      this.cleanup.push(() => window.removeEventListener("keydown", onKey, { capture: true }));
    }
    listenToLinks(host, () => this.sourcePath(), this);
    host.addEventListener("contextmenu", event => {
      event.preventDefault();
      event.stopPropagation();
      const menu = new Menu();
      menu.addItem(item => item.setTitle(t("menu.showList")).setIcon("list").onClick(() => this.showList()));
      addImageItems(menu, host, this.sourcePath());
      menu.showAtMouseEvent(event);
    });

    const request = handoff?.view === view && handoff.source === source ? handoff : undefined;
    if (request) handoff = undefined;
    this.render({ line: request?.cursor.line ?? 0 });
    // The widget is attached right after toDOM returns, before the next key event.
    if (request?.focus) queueMicrotask(() => request.cursor.edit ? this.render(request.cursor, true) : this.focusNode(this.selected));
  }

  /** CodeMirror redrew the list with new text, from a map edit, an undo or another pane. */
  update(source: string, heading: string) {
    this.heading = heading;
    const pending = this.pending;
    this.pending = undefined;
    const hadFocus = this.host.contains(this.host.ownerDocument.activeElement);
    this.source = source;
    if (pending?.source === source) {
      this.render(pending.cursor, pending.focus);
    } else if (hadFocus && this.input) {
      this.render(this.currentCursor(), true);
    } else {
      // Undo and redo restore the editor selection that each map edit set to its node.
      const range = this.range();
      const doc = this.view.state.doc;
      const head = this.view.state.selection.main.head;
      const line = range && head >= range.from && head <= range.to
        ? doc.lineAt(head).number - doc.lineAt(range.from).number : this.selected;
      this.render({ line }, hadFocus);
    }
  }

  destroy() {
    this.links?.disconnect();
    this.cleanup.forEach(run => run());
    controllers.delete(this.host);
    liveMaps.delete(this);
  }

  /** Redraw after a settings change, unless a node is being edited. */
  refresh() {
    if (this.input || !this.host.isConnected) return;
    this.render({ line: this.selected }, this.host.contains(this.host.ownerDocument.activeElement));
  }

  private sourcePath() {
    return this.view.state.field(editorInfoField, false)?.file?.path ?? "";
  }

  /** Check or uncheck a task node in the note. */
  private toggleTask(line: number) {
    const next = toggleTask(this.source, line);
    if (next !== this.source) this.change(next, { line }, line);
  }

  /** Switch back to the list and put the text cursor on the selected node. */
  showList() {
    if (this.input) this.finishEdit(true, false);
    const range = this.range();
    if (!range) return;
    const doc = this.view.state.doc;
    const line = doc.lineAt(range.from).number + this.selected;
    const head = line <= doc.lines ? doc.line(line).to : range.from;
    this.view.dispatch({ effects: toggleMap.of(range.from), selection: { anchor: head } });
    this.view.focus();
  }

  /** Leave the map and keep typing in the note below it. */
  private exitBelow() {
    const range = this.range();
    if (!range) return;
    if (range.to < this.view.state.doc.length) {
      this.view.dispatch({ selection: { anchor: range.to + 1 } });
    } else {
      this.view.dispatch({ changes: { from: range.to, insert: "\n" }, selection: { anchor: range.to + 1 } });
    }
    this.view.focus();
  }

  private range() {
    try {
      return shownRange(this.view.state, this.view.posAtDOM(this.host));
    } catch {
      return undefined;
    }
  }

  private render(cursor?: Cursor, focus = false) {
    const host = this.host;
    const scroll = this.viewport?.scrollLeft;
    const before = this.positions();
    this.input = undefined;
    this.editing = undefined;
    host.empty();
    this.buttons.clear();
    try {
      this.model = parse(cursor?.edit?.draft?.source ?? this.source);
    } catch (error) {
      host.createEl("p", { cls: "nm-message", text: translateError((error as Error).message) });
      return;
    }
    this.selected = Math.max(0, Math.min(cursor?.line ?? this.selected, this.model.nodes.length - 1));

    const viewport = this.viewport = host.createDiv("nm-viewport");
    const canvas = viewport.createDiv("nm-canvas");
    let list = canvas.createEl("ul", { cls: "nm-tree" });
    this.rootLabel = undefined;
    if (settings.titleRoot && this.model.roots.length > 1) {
      const item = list.createEl("li");
      this.rootLabel = item.createDiv({ cls: "nm-node nm-title", text: this.heading || (this.view.state.field(editorInfoField, false)?.file?.basename ?? ""), attr: { "data-depth": "0" } });
      list = item.createEl("ul", { cls: "nm-branches" });
    }
    this.model.roots.forEach(root => this.renderNode(list, root));
    this.watchLinks(canvas);
    if (scroll) viewport.scrollLeft = scroll;
    if (cursor?.edit) this.showInput(cursor);
    else if (focus) this.focusNode(this.selected);
    this.animate(before);
  }

  /** Where each drawn node sits, relative to the map, keyed by its place in the tree. */
  private positions() {
    const positions = { byKey: new Map<string, DOMRect>(), byLine: new Map<number, { key: string; text: string; box: DOMRect }>() };
    if (!this.model || !this.host.isConnected) return positions;
    const origin = this.host.getBoundingClientRect();
    const place = (element: HTMLElement) => {
      const box = element.getBoundingClientRect();
      return new DOMRect(box.left - origin.left, box.top - origin.top, box.width, box.height);
    };
    if (this.rootLabel) positions.byKey.set(TITLE_KEY, place(this.rootLabel));
    const keys = nodeKeys(this.model.nodes);
    for (const node of this.model.nodes) {
      const element = this.visible(node.line);
      if (!element) continue;
      const box = place(element);
      const key = keys.get(node.line)!;
      positions.byKey.set(key, box);
      positions.byLine.set(node.line, { key, text: node.text, box });
    }
    return positions;
  }

  private visible(line: number) {
    const label = this.buttons.get(line);
    return label?.hidden && label.nextElementSibling?.instanceOf(HTMLElement) ? label.nextElementSibling : label;
  }

  /**
   * Glide every node from where it was drawn before to where it is now, and fade in new ones.
   * Nodes keep their key across most edits; a renamed or new node falls back to its line.
   */
  private animate(before: ReturnType<MapController["positions"]>) {
    if (!this.model || !before.byKey.size) return;
    const window = this.host.ownerDocument.defaultView;
    if (!settings.animate || !window || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const origin = this.host.getBoundingClientRect();
    const keys = nodeKeys(this.model.nodes);
    const current = new Set(keys.values());
    const timing: KeyframeAnimationOptions = { duration: 200, easing: "cubic-bezier(0.2, 0.7, 0.3, 1)" };
    const glide = (element: HTMLElement, from: DOMRect | undefined) => {
      const box = element.getBoundingClientRect();
      if (!from) {
        element.animate([{ opacity: 0, transform: "scale(0.92)" }, { opacity: 1, transform: "none" }], timing);
        return;
      }
      const dx = from.left - (box.left - origin.left);
      const dy = from.top - (box.top - origin.top);
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
      element.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], timing);
    };
    if (this.rootLabel) glide(this.rootLabel, before.byKey.get(TITLE_KEY));
    // Old nodes that kept their key are taken; the rest can still match a moved or renamed node.
    const loose = [...before.byLine.entries()].filter(([, old]) => !current.has(old.key));
    const take = (match: (line: number, text: string) => boolean) => {
      const index = loose.findIndex(([line, old]) => match(line, old.text));
      return index < 0 ? undefined : loose.splice(index, 1)[0][1].box;
    };
    const pending: ListNode[] = [];
    for (const node of this.model.nodes) {
      const element = this.visible(node.line);
      if (!element) continue;
      const from = before.byKey.get(keys.get(node.line)!)
        // A node moved under a new parent keeps its text.
        ?? (node.text ? take((_, text) => text === node.text) : undefined);
      if (from) glide(element, from);
      else pending.push(node);
    }
    // A renamed node sits on the line its old text was drawn on; anything left is new and fades in.
    for (const node of pending) glide(this.visible(node.line)!, take(line => line === node.line));
    // Branches follow the nodes frame by frame while they move.
    const end = window.performance.now() + (timing.duration as number);
    const follow = () => {
      this.drawLinks?.();
      if (window.performance.now() < end) window.requestAnimationFrame(follow);
    };
    window.requestAnimationFrame(follow);
  }

  /** Draw curved branches between nodes, and redraw whenever a node changes size. */
  private watchLinks(canvas: HTMLElement) {
    this.links?.disconnect();
    const svg = canvas.createSvg("svg", { cls: "nm-links", attr: { "aria-hidden": "true" } });
    const draw = this.drawLinks = () => {
      if (!canvas.isConnected) return;
      const origin = canvas.getBoundingClientRect();
      const box = (line: number) => {
        const label = this.buttons.get(line);
        const element = label?.hidden && label.nextElementSibling?.instanceOf(HTMLElement) ? label.nextElementSibling : label;
        // A node from the previous render, or one hidden while it is edited, has no place to draw from.
        const rect = element?.isConnected ? element.getBoundingClientRect() : undefined;
        return rect && (rect.width || rect.height) ? rect : undefined;
      };
      svg.setAttr("width", String(canvas.scrollWidth));
      svg.setAttr("height", String(canvas.scrollHeight));
      svg.empty();
      const link = (from: DOMRect, to: DOMRect) => {
        const x1 = from.right - origin.left;
        const y1 = from.top + from.height / 2 - origin.top;
        const x2 = to.left - origin.left;
        const y2 = to.top + to.height / 2 - origin.top;
        const bend = (x2 - x1) / 2;
        svg.createSvg("path", { attr: { d: `M${x1} ${y1}C${x1 + bend} ${y1} ${x2 - bend} ${y2} ${x2} ${y2}` } });
      };
      const title = this.rootLabel?.getBoundingClientRect();
      if (title) {
        for (const root of this.model?.roots ?? []) {
          const to = box(root.line);
          if (to) link(title, to);
        }
      }
      for (const node of this.model?.nodes ?? []) {
        const from = node.children.length ? box(node.line) : undefined;
        if (!from) continue;
        for (const child of node.children) {
          const to = box(child.line);
          if (to) link(from, to);
        }
      }
      // The map's height can change while typing, outside a CodeMirror update.
      this.view.requestMeasure();
    };
    const window = canvas.ownerDocument.defaultView;
    if (!window) return;
    let frame = 0;
    const links = this.links = new window.ResizeObserver(() => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(draw);
    });
    links.observe(canvas);
    canvas.querySelectorAll(".nm-node").forEach(node => links.observe(node));
  }

  private renderNode(container: HTMLElement, node: ListNode) {
    const item = container.createEl("li");
    const label = item.createEl("button", { cls: "nm-node", attr: {
      type: "button", draggable: "true", "data-depth": String(Math.min(depth(node) + (this.rootLabel ? 1 : 0), 2))
    } });
    drawText(label, node.text, this.sourcePath());
    const checkbox = label.querySelector<HTMLElement>(".nm-task");
    if (checkbox) checkbox.onclick = event => {
      consume(event);
      label.focus({ preventScroll: true });
      this.toggleTask(node.line);
    };
    label.tabIndex = this.selected === node.line ? 0 : -1;
    this.buttons.set(node.line, label);
    label.onfocus = () => this.select(node.line);
    label.ondblclick = event => !isActive(event) && this.showInput({ line: node.line, edit: {
      value: node.text, selection: [0, node.text.length]
    } });
    label.onkeydown = event => this.nodeKey(event, node);
    label.ondragstart = event => {
      this.dragLine = node.line;
      label.focus({ preventScroll: true });
      event.dataTransfer?.setData("text/plain", node.text);
      if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
    };
    label.ondragend = () => {
      this.dragLine = undefined;
      this.host.querySelectorAll("[data-nm-drop]").forEach(el => el.removeAttribute("data-nm-drop"));
    };
    label.ondragover = event => {
      if (this.dragLine == null) return;
      const dragged = this.model!.nodes[this.dragLine];
      if (!dragged || (node.line >= dragged.line && node.line < dragged.end)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
      label.dataset.nmDrop = dropPosition(event, label);
    };
    label.ondragleave = () => delete label.dataset.nmDrop;
    label.ondrop = event => {
      event.preventDefault();
      event.stopPropagation();
      const from = this.dragLine;
      this.dragLine = undefined;
      delete label.dataset.nmDrop;
      if (from == null) return;
      const result = move(this.source, from, node.line, dropPosition(event, label), this.unit());
      this.change(result.source, { line: result.line }, from);
    };
    if (node.children.length) {
      const children = item.createEl("ul", { cls: "nm-branches" });
      node.children.forEach(child => this.renderNode(children, child));
    }
  }

  private nodeKey(event: KeyboardEvent, node: ListNode) {
    if (event.isComposing || event.metaKey || event.ctrlKey || event.altKey
        || (event.shiftKey && event.key !== "Tab")) return;
    switch (event.key) {
      case "Escape":
        consume(event);
        this.exitBelow();
        break;
      case "Delete":
      case "Backspace": {
        consume(event);
        if (event.repeat) return;
        const result = remove(this.source, node.line);
        if (result.source !== this.source) this.change(result.source, { line: result.line }, node.line);
        break;
      }
      case "F2":
      case " ":
        consume(event);
        this.showInput({ line: node.line, edit: { value: node.text } });
        break;
      case "Enter":
      case "Tab":
        consume(event);
        if (event.repeat) return;
        this.render(this.newDraft({ source: this.source, line: node.line },
          event.key === "Enter" ? "sibling" : event.shiftKey ? "parent" : "child"), true);
        break;
      case "ArrowLeft":
      case "ArrowRight":
      case "ArrowUp":
      case "ArrowDown": {
        consume(event);
        const target = this.neighbor(node, event.key);
        if (target) this.focusNode(target.line);
        break;
      }
    }
  }

  private neighbor(node: ListNode, key: string) {
    if (key === "ArrowLeft") return node.parent;
    if (key === "ArrowRight") return node.children[0];
    const siblings = node.parent?.children ?? this.model!.roots;
    return siblings[siblings.indexOf(node) + (key === "ArrowUp" ? -1 : 1)];
  }

  private newDraft(at: NodeLocation, relation: Relation): Cursor {
    const draft = insert(at.source, at.line, relation, this.unit());
    return { line: draft.line, edit: { value: "", draft: { source: draft.source, returnLine: at.line } } };
  }

  private showInput(cursor: Cursor) {
    const label = this.buttons.get(cursor.line);
    if (!label?.isConnected || label.hidden || !cursor.edit) return;
    this.select(cursor.line);
    label.hidden = true;
    const input = this.input = label.parentElement!.createEl("input", { cls: "nm-node nm-input" });
    this.editing = cursor;
    input.value = cursor.edit.value;
    if (label.dataset.depth) input.dataset.depth = label.dataset.depth;
    label.after(input);
    this.links?.observe(input);
    input.onkeydown = event => this.inputKey(event);
    input.onblur = () => {
      // Chrome also fires blur while the map is redrawn. Only a real move elsewhere ends the edit.
      queueMicrotask(() => {
        if (this.input === input && input.isConnected && input !== input.ownerDocument.activeElement) {
          this.finishEdit(true, false);
        }
      });
    };
    const [start, end] = cursor.edit.selection ?? [input.value.length, input.value.length];
    this.reveal(input);
    input.setSelectionRange(start, end);
  }

  private inputKey(event: KeyboardEvent) {
    // Keep text editing and IME keystrokes inside the input, away from CodeMirror.
    event.stopPropagation();
    if (event.isComposing || event.key === "Process" || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === "Escape") {
      event.preventDefault();
      this.finishEdit(false, true);
    } else if (event.key === "Enter" || event.key === "Tab") {
      event.preventDefault();
      if (event.repeat) return;
      if (event.key === "Enter") this.finishEdit(true, true);
      else this.finishEdit(true, true, event.shiftKey ? "parent" : "child");
    }
  }

  finishEdit(commit: boolean, focus: boolean, next?: Relation) {
    const { line, edit } = this.currentCursor();
    if (!edit) return;
    const returnLine = edit.draft?.returnLine ?? line;
    if (commit && edit.draft && !edit.value.trim() && next) return;
    const accepted = commit && (!edit.draft || edit.value.trim().length > 0);
    const source = accepted ? rename(edit.draft?.source ?? this.source, line, edit.value) : this.source;
    const cursor = next && accepted ? this.newDraft({ source, line }, next) : { line: accepted ? line : returnLine };

    const input = this.input;
    this.input = undefined;
    this.editing = undefined;
    if (source !== this.source) {
      this.change(source, cursor, returnLine, focus);
    } else if (edit.draft || next) {
      this.render(cursor, focus);
    } else {
      input?.remove();
      const label = this.buttons.get(line);
      if (label) {
        label.hidden = false;
        if (focus) this.focusNode(line);
      }
    }
  }

  private currentCursor(): Cursor {
    if (!this.input || !this.editing?.edit) return { line: this.selected };
    const start = this.input.selectionStart ?? this.input.value.length;
    const end = this.input.selectionEnd ?? start;
    return { line: this.editing.line, edit: {
      ...this.editing.edit, value: this.input.value, selection: [start, end]
    } };
  }

  private select(line: number) {
    const previous = this.buttons.get(this.selected);
    if (previous) previous.tabIndex = -1;
    this.selected = line;
    const selected = this.buttons.get(line);
    if (selected) selected.tabIndex = 0;
  }

  private focusNode(line: number) {
    const label = this.buttons.get(line);
    if (label) this.reveal(label);
  }

  private reveal(element: HTMLElement) {
    element.focus({ preventScroll: true });
    const viewport = this.viewport;
    if (!viewport) return;
    const item = element.getBoundingClientRect();
    const frame = viewport.getBoundingClientRect();
    const inset = 5;
    if (item.left < frame.left + inset) viewport.scrollLeft += item.left - frame.left - inset;
    else if (item.right > frame.right - inset) viewport.scrollLeft += item.right - frame.right + inset;
  }

  /**
   * Rewrite the list in the editor. CodeMirror redraws this same widget synchronously through
   * updateDOM, so the next keystroke already finds the focused node or draft in place.
   */
  /** One level of indentation, as the vault's editor settings write it. */
  private unit() {
    if (settings.indent === "tab") return "\t";
    if (settings.indent !== "obsidian") return " ".repeat(Number(settings.indent));
    const vault = this.view.state.field(editorInfoField, false)?.app?.vault as
      { getConfig?: (key: string) => unknown } | undefined;
    if (vault?.getConfig?.("useTab") === false) {
      const size = Number(vault.getConfig("tabSize"));
      return " ".repeat(Number.isInteger(size) && size > 0 ? size : 4);
    }
    return "\t";
  }

  private change(next: string, cursor: Cursor, beforeLine: number, focus = true) {
    // Every write leaves the list with one indentation style, even where it was mixed before.
    next = normalize(next, this.unit());
    const range = this.range();
    if (!range || this.view.state.doc.sliceString(range.from, range.to) !== this.source) {
      report(new Error(t("notice.listChanged")));
      this.render({ line: this.selected }, focus);
      return;
    }
    // Put the editor selection on the node first: undo restores it, and the map follows it.
    const doc = this.view.state.doc;
    const first = doc.lineAt(range.from).number;
    const before = Math.min(first + beforeLine, doc.lines);
    // When the user clicked elsewhere (focus is false), leave their cursor where they put it.
    if (focus) this.view.dispatch({ selection: { anchor: doc.line(before).from } });
    this.pending = { source: next, cursor, focus };
    // Should CodeMirror draw a new widget instead of updating this one, that map takes over.
    handoff = { view: this.view, source: next, cursor, focus };
    const after = range.from + next.split("\n").slice(0, cursor.edit?.draft?.returnLine ?? cursor.line).reduce((sum, line) => sum + line.length + 1, 0);
    // Replace only the part that differs, so positions in the undo history map precisely.
    let prefix = 0;
    while (prefix < next.length && prefix < this.source.length && next[prefix] === this.source[prefix]) prefix++;
    let suffix = 0;
    while (suffix < next.length - prefix && suffix < this.source.length - prefix
        && next[next.length - 1 - suffix] === this.source[this.source.length - 1 - suffix]) suffix++;
    this.view.dispatch({
      changes: { from: range.from + prefix, to: range.to - suffix, insert: next.slice(prefix, next.length - suffix) },
      selection: focus ? { anchor: after } : undefined, userEvent: "input.mindmap"
    });
    const orphaned = handoff?.source === next;
    if (orphaned) handoff = undefined;
    if (this.pending) {
      this.pending = undefined;
      if (orphaned && focus) this.view.focus();
    }
  }
}

const TITLE_KEY = "\u0000title";

/** A key for each node that survives lines shifting: its texts from the root, plus a count for repeats. */
function nodeKeys(nodes: ListNode[]) {
  const keys = new Map<number, string>();
  const seen = new Map<string, number>();
  for (const node of nodes) {
    const base = `${node.parent ? keys.get(node.parent.line) : ""}/${node.text}`;
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    keys.set(node.line, `${base}#${count}`);
  }
  return keys;
}

function depth(node: ListNode) {
  let level = 0;
  for (let parent = node.parent; parent; parent = parent.parent) level++;
  return level;
}

function consume(event: Event) {
  event.preventDefault();
  event.stopPropagation();
}

function dropPosition(event: DragEvent, target: HTMLElement): Drop {
  const bounds = target.getBoundingClientRect();
  const ratio = (event.clientY - bounds.top) / bounds.height;
  return ratio < 0.25 ? "before" : ratio > 0.75 ? "after" : "inside";
}

const HOVER_SOURCE = "niltavi-mindmap";

/** Draw a node's text as Obsidian shows it: a checkbox for a task, then links and emphasis. */
function drawText(label: HTMLElement, text: string, sourcePath: string) {
  if (!text) {
    label.setText(t("node.empty"));
    label.addClass("nm-empty");
    return;
  }
  const { status, body } = task(text);
  if (status != null) {
    label.dataset.task = status;
    label.createSpan({ cls: "nm-task", attr: { "data-task": status, "aria-hidden": "true" } });
  }
  // Obsidian colors highlights from 1.14 on; before that, a note shows the emoji, and so does the map.
  highlightColors ??= !!getComputedStyle(document.body).getPropertyValue("--highlight-background-red").trim();
  drawInline(label, inline(body, highlightColors), sourcePath);
}

let highlightColors: boolean | undefined;

function drawInline(container: HTMLElement, parts: Inline[], sourcePath: string) {
  for (const part of parts) {
    if (part.type === "text") container.appendText(part.text);
    else if (part.type === "code") container.createEl("code", { text: part.text });
    else if (part.type === "comment") container.createSpan({ cls: "nm-comment", text: part.text });
    else if (part.type === "link") {
      const link = container.createEl("a", { href: part.target, attr: { draggable: "false", target: "_blank", rel: "noopener nofollow" } });
      if (part.internal) {
        link.addClass("internal-link");
        link.dataset.href = part.target;
        const path = getLinkpath(part.target);
        if (path && !vaultApp?.metadataCache.getFirstLinkpathDest(path, sourcePath)) link.addClass("is-unresolved");
      } else {
        link.addClass("external-link");
      }
      drawInline(link, part.children, sourcePath);
    } else {
      const element = container.createEl(part.type);
      if (part.type === "mark" && part.color) element.dataset.highlight = part.color;
      drawInline(element, part.children, sourcePath);
    }
  }
}

/** A click on a link or checkbox inside a node, which should not also select or edit the node. */
function isActive(event: Event) {
  return !!(event.target as HTMLElement | null)?.closest?.("a, .nm-task");
}

/** Open links in a map's nodes on click, and preview notes on hover like the rest of Obsidian. */
function listenToLinks(host: HTMLElement, sourcePath: () => string, parent: HoverParent) {
  const linkAt = (event: Event) => (event.target as HTMLElement | null)?.closest?.<HTMLAnchorElement>("a.internal-link, a.external-link");
  const open = (event: MouseEvent, newLeaf: ReturnType<typeof Keymap.isModEvent>) => {
    const link = linkAt(event);
    if (!link) return;
    event.preventDefault();
    event.stopPropagation();
    if (link.dataset.href != null) void vaultApp?.workspace.openLinkText(link.dataset.href, sourcePath(), newLeaf);
    else host.ownerDocument.defaultView?.open(link.href, "_blank");
  };
  host.addEventListener("click", event => open(event, Keymap.isModEvent(event)));
  host.addEventListener("auxclick", event => {
    if (event.button === 1) open(event, "tab");
  });
  host.addEventListener("mouseover", event => {
    const link = linkAt(event);
    if (!link || link.dataset.href == null) return;
    vaultApp?.workspace.trigger("hover-link", {
      event, source: HOVER_SOURCE, hoverParent: parent, targetEl: link, linktext: link.dataset.href, sourcePath: sourcePath()
    });
  });
}
