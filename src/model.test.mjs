import assert from "node:assert/strict";
import { test } from "node:test";
import { insert, move, normalize, parse, remove, rename, task, toggleTask } from "./model.ts";
import { inline, plain } from "./inline.ts";

const initial = "- 旅行\n  - 出发\n    - [[行李]]\n  - 路线\n    - [x] 车票\n- 返程";

test("parse multiple roots and nested branches", () => {
  const { roots, nodes } = parse(initial);
  assert.deepEqual(roots.map(node => node.text), ["旅行", "返程"]);
  assert.equal(nodes[1].end, 3);
  assert.equal(nodes[2].parent, nodes[1]);
});

test("inserting a sibling places it after the entire branch", () => {
  const added = insert(initial, 1, "sibling");
  assert.equal(added.line, 3);
  assert.equal(added.source, initial.replace("  - 路线", "  - \n  - 路线"));
  assert.equal(rename(added.source, 3, "住宿"), initial.replace("  - 路线", "  - 住宿\n  - 路线"));
});

test("moving a branch preserves its descendants, links and task syntax", () => {
  assert.equal(move(initial, 1, 3, "inside", "  ").source,
    "- 旅行\n  - 路线\n    - [x] 车票\n    - 出发\n      - [[行李]]\n- 返程");
  assert.equal(move(initial, 1, 2, "after").source, initial);
  assert.equal(move(initial, 5, 0, "before").source, "- 返程\n" + initial.split("\n").slice(0, -1).join("\n"));
});

test("rejects content outside the supported list syntax without rewriting", () => {
  assert.throws(() => parse("- item\n\nParagraph"), /continuous list/);
  assert.throws(() => parse("1. ordered list"), /unordered items/);
});

test("a branch moved between tab and space indentation ends up with one style", () => {
  const source = "- Roots\n\t- Before\n\t\t- Item\n- Destination\n  - Other";
  assert.equal(normalize(move(source, 1, 3, "inside").source),
    "- Roots\n- Destination\n\t- Other\n\t- Before\n\t\t- Item");
});


test("inserting a parent wraps the whole branch and leaves siblings in place", () => {
  assert.deepEqual(insert(initial, 1, "parent", "  "), {
    line: 1,
    source: "- 旅行\n  - \n    - 出发\n      - [[行李]]\n  - 路线\n    - [x] 车票\n- 返程"
  });
});

test("removing a node drops its branch and picks a neighbor", () => {
  assert.deepEqual(remove(initial, 1), { source: "- 旅行\n  - 路线\n    - [x] 车票\n- 返程", line: 1 });
  assert.deepEqual(remove(initial, 3), { source: "- 旅行\n  - 出发\n    - [[行李]]\n- 返程", line: 1 });
  assert.deepEqual(remove(initial, 2), { source: initial.replace("\n    - [[行李]]", ""), line: 1 });
  assert.deepEqual(remove("- 唯一\n  - 子项", 0), { source: "- 唯一\n  - 子项", line: 0 });
});

test("new levels and normalized lists use one indentation unit", () => {
  assert.equal(insert("- a", 0, "child").source, "- a\n\t- ");
  assert.equal(insert("- a", 0, "child", "    ").source, "- a\n    - ");
  assert.equal(insert("- a\n- b", 1, "parent").source, "- a\n- \n\t- b");
  assert.equal(normalize("- a\n\t- b\n\t- c\n- d\n  - e\n    - f"), "- a\n\t- b\n\t- c\n- d\n\t- e\n\t\t- f");
  assert.equal(normalize("- a\n\t- b", "  "), "- a\n  - b");
});

test("task items keep their checkbox apart from their text", () => {
  assert.deepEqual(task("[ ] 车票"), { status: " ", body: "车票" });
  assert.deepEqual(task("[x] 车票"), { status: "x", body: "车票" });
  assert.deepEqual(task("[/] "), { status: "/", body: "" });
  assert.deepEqual(task("[ ]"), { body: "[ ]" });
  assert.deepEqual(task("[[行李]]"), { body: "[[行李]]" });
  assert.deepEqual(task("[x]车票"), { body: "[x]车票" });
});

test("toggling a task rewrites only its checkbox", () => {
  assert.equal(toggleTask(initial, 4), initial.replace("[x] 车票", "[ ] 车票"));
  assert.equal(toggleTask(toggleTask(initial, 4), 4), initial);
  assert.equal(toggleTask("- a\n\t* [-] b", 1), "- a\n\t* [ ] b");
  assert.equal(toggleTask(initial, 2), initial);
});

test("inline Markdown in a node becomes links, emphasis and code", () => {
  assert.deepEqual(inline("去 [[行李|装箱]] 和 [[笔记#标题]]"), [
    { type: "text", text: "去 " },
    { type: "link", target: "行李", internal: true, children: [{ type: "text", text: "装箱" }] },
    { type: "text", text: " 和 " },
    { type: "link", target: "笔记#标题", internal: true, children: [{ type: "text", text: "笔记 > 标题" }] }
  ]);
  assert.deepEqual(inline("[站点](https://example.com) [本地](My%20Note.md)"), [
    { type: "link", target: "https://example.com", internal: false, children: [{ type: "text", text: "站点" }] },
    { type: "text", text: " " },
    { type: "link", target: "My Note.md", internal: true, children: [{ type: "text", text: "本地" }] }
  ]);
  assert.equal(plain(inline("**粗 [[链接]]** *斜* ==高亮== ~~删~~ `[[代码]]` \\*字面\\* snake_case https://a.b/c.")),
    "粗 链接 斜 高亮 删 [[代码]] *字面* snake_case https://a.b/c.");
  assert.deepEqual(inline("`[[代码]]`"), [{ type: "code", text: "[[代码]]" }]);
});

test("bold and italic nest either way, and comments stay apart", () => {
  const text = value => ({ type: "text", text: value });
  const strong = (...children) => ({ type: "strong", children });
  const em = (...children) => ({ type: "em", children });
  assert.deepEqual(inline("***粗斜***"), [strong(em(text("粗斜")))]);
  assert.deepEqual(inline("___粗斜___"), [strong(em(text("粗斜")))]);
  assert.deepEqual(inline("**粗 _斜_ 粗**"), [strong(text("粗 "), em(text("斜")), text(" 粗"))]);
  assert.deepEqual(inline("**粗 *斜***"), [strong(text("粗 "), em(text("斜")))]);
  assert.deepEqual(inline("*斜 **粗** 斜*"), [em(text("斜 "), strong(text("粗")), text(" 斜"))]);
  assert.deepEqual(inline("***粗** 斜*"), [em(strong(text("粗")), text(" 斜"))]);
  assert.deepEqual(inline("**粗** 和 *斜*"), [strong(text("粗")), text(" 和 "), em(text("斜"))]);
  assert.deepEqual(inline("2 * 3 * 4 和 a*b"), [text("2 * 3 * 4 和 a*b")]);
  assert.deepEqual(inline("前 %%注释 **不加粗**%% 后"),
    [text("前 "), { type: "comment", text: "%%注释 **不加粗**%%" }, text(" 后")]);
  assert.deepEqual(inline("`%%代码%%`"), [{ type: "code", text: "%%代码%%" }]);
});

test("an emoji that opens a highlight colors it and is not shown", () => {
  const text = value => ({ type: "text", text: value });
  assert.deepEqual(inline("==🔴红== ==🟦 蓝=="), [
    { type: "mark", color: "red", children: [text("红")] },
    text(" "),
    { type: "mark", color: "blue", children: [text(" 蓝")] }
  ]);
  assert.deepEqual(inline("==🟣**紫**=="), [{ type: "mark", color: "purple", children: [{ type: "strong", children: [text("紫")] }] }]);
  assert.deepEqual(inline("==黄🔴== ==⚫灰=="), [
    { type: "mark", children: [text("黄🔴")] }, text(" "), { type: "mark", children: [text("⚫灰")] }
  ]);
  assert.deepEqual(inline("==🔴红==", false), [{ type: "mark", children: [text("🔴红")] }]);
  assert.equal(plain(inline("==🟢完成==")), "完成");
});
