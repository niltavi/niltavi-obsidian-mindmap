# For agents

[简体中文](../zh-CN/for-agents.md) · [Repository](../../README.md)

Niltavi Mindmap is an Obsidian plugin that renders unordered Markdown lists as editable mind maps in Live Preview, and as read-only maps in Reading view. The list in the note is the only source of truth; the map never stores data of its own.

## Code

| Path | Purpose |
| --- | --- |
| `src/main.ts` | Plugin, settings tab, CodeMirror extension, hover icon, map rendering and editing, and the Reading view map |
| `src/inline.ts` | Parsing the inline Markdown a node shows: links, emphasis, code |
| `src/image.ts` | Drawing a map as a standalone SVG or PNG for copy and export |
| `src/model.ts` | Parsing lists and the edits the map makes: insert, move, rename, remove, normalize indentation, toggle tasks |
| `src/i18n.ts` | English, Simplified Chinese, and Traditional Chinese strings |
| `src/model.test.mjs` | Tests for the model |
| `styles.css` | Map and hover icon styles |

## Check a change

Run `npm test` and `npm run build`. The build type-checks with `tsc` and bundles `main.js` with esbuild. To try it, copy `main.js`, `manifest.json`, and `styles.css` into a vault's `.obsidian/plugins/niltavi-mindmap/` and reload the plugin. Test in a throwaway note, not in the user's own notes.

Follow the shared [Niltavi Rules](https://github.com/niltavi/niltavi-rules#readme). Keep user-facing text in all three languages, and update both [getting started](getting-started.md) guides when behavior changes.
