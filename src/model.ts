export interface Node {
  line: number;
  end: number;
  indent: string;
  marker: string;
  column: number;
  text: string;
  parent?: Node;
  children: Node[];
}

function columnOf(indent: string) {
  return [...indent].reduce((column, char) => char === "\t" ? column + 4 - column % 4 : column + 1, 0);
}

export function parse(source: string) {
  const lines = source.replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n");
  const roots: Node[] = [];
  const nodes: Node[] = [];
  const stack: Node[] = [];
  for (const [line, raw] of lines.entries()) {
    const match = /^([ \t]*)([-+*][ \t]+)(.*)$/.exec(raw);
    if (!match) throw new Error("Use a continuous list of unordered items with consistent indentation.");
    const [, indent, marker, text] = match;
    const column = columnOf(indent);
    while (stack.length && stack.at(-1)!.column >= column) {
      stack.pop()!.end = line;
    }
    const parent = stack.at(-1);
    if (!parent && indent.length) throw new Error("Start the list without indentation.");
    const siblings = parent?.children ?? roots;
    if (siblings.length && siblings[0].column !== column) {
      throw new Error("Use matching indentation for sibling items.");
    }
    const node = { line, end: lines.length, indent, marker, column, text, parent, children: [] };
    siblings.push(node);
    nodes.push(node);
    stack.push(node);
  }
  return { lines, roots, nodes };
}

export function rename(source: string, line: number, text: string) {
  const { lines, nodes } = parse(source);
  const node = nodes[line];
  if (!node || /[\r\n]/.test(text)) throw new Error("Enter one line of text.");
  lines[line] = node.indent + node.marker + text.trimStart();
  return lines.join("\n");
}

export interface NodeLocation {
  source: string;
  line: number;
}

export type Relation = "sibling" | "child" | "parent";
export type Drop = "before" | "inside" | "after";

/** One level of indentation: a tab, or the note's number of spaces. */
export const TAB = "\t";

/**
 * Write every item's indentation as one unit per level, so a list never mixes tabs and spaces
 * or different widths. Unchanged lines stay as they are.
 */
export function normalize(source: string, unit = TAB) {
  const { lines, nodes } = parse(source);
  return nodes.map(node => unit.repeat(depthOf(node)) + lines[node.line].slice(node.indent.length)).join("\n");
}

function depthOf(node: Node) {
  let depth = 0;
  for (let parent = node.parent; parent; parent = parent.parent) depth++;
  return depth;
}

export function insert(source: string, line: number, relation: Relation, unit = TAB): NodeLocation {
  const { lines, nodes } = parse(source);
  const node = nodes[line];
  if (relation === "parent") {
    const branch = reindent(lines, nodes, node, node.indent + unit, unit);
    lines.splice(node.line, branch.length, node.indent + node.marker, ...branch);
    return { source: lines.join("\n"), line };
  }
  const indent = relation === "child" ? childIndent(node, unit) : node.indent;
  lines.splice(node.end, 0, indent + node.marker);
  return { source: lines.join("\n"), line: node.end };
}

function childIndent(node: Node, unit: string) {
  return node.children[0]?.indent ?? node.indent + unit;
}

/** The branch's lines, moved so the branch starts at an indent, one unit per level below it. */
function reindent(lines: string[], nodes: Node[], node: Node, indent: string, unit: string) {
  const base = depthOf(node);
  return lines.slice(node.line, node.end).map((line, index) => {
    const original = nodes[node.line + index];
    return indent + unit.repeat(depthOf(original) - base) + line.slice(original.indent.length);
  });
}

export function move(source: string, from: number, to: number, drop: Drop, unit = TAB): NodeLocation {
  const { lines, nodes } = parse(source);
  const node = nodes[from];
  const target = nodes[to];
  if (!node || !target || (to >= from && to < node.end)) return { source, line: from };
  const indent = drop === "inside" ? childIndent(target, unit) : target.indent;
  const destination = drop === "before" ? target.line : target.end;
  const branch = reindent(lines, nodes, node, indent, unit);
  lines.splice(from, branch.length);
  const line = destination > from ? destination - branch.length : destination;
  lines.splice(line, 0, ...branch);
  const moved = lines.join("\n");
  parse(moved);
  return { source: moved, line };
}

/**
 * Remove a node with its whole branch. Returns the line to select next: the next sibling,
 * else the previous one, else the parent. The last remaining branch is kept.
 */
export function remove(source: string, line: number): NodeLocation {
  const { nodes, roots } = parse(source);
  const node = nodes[line];
  if (!node || (roots.length === 1 && node === roots[0])) return { source, line };
  const lines = source.split("\n");
  lines.splice(node.line, node.end - node.line);
  const siblings = node.parent?.children ?? roots;
  const index = siblings.indexOf(node);
  const next = siblings[index + 1] ? node.line : siblings[index - 1]?.line ?? node.parent!.line;
  return { source: lines.join("\n"), line: next };
}

const TASK = /^\[(.)\][ \t]/u;

/** A task item's status character (" " when open) and the text after its checkbox. */
export function task(text: string): { status?: string; body: string } {
  const match = TASK.exec(text);
  return match ? { status: match[1], body: text.slice(match[0].length) } : { body: text };
}

/** Check an open task, or uncheck a done or otherwise marked one. Other items stay as they are. */
export function toggleTask(source: string, line: number) {
  const { lines, nodes } = parse(source);
  const node = nodes[line];
  const status = node && task(node.text).status;
  if (status == null) return source;
  const start = node.indent.length + node.marker.length;
  lines[line] = lines[line].slice(0, start + 1) + (status === " " ? "x" : " ") + lines[line].slice(start + 2);
  return lines.join("\n");
}
