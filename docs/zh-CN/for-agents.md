# For agents

[English](../en/for-agents.md) · [仓库首页](README.md)

Niltavi Mindmap 是一个 Obsidian 插件，在实时预览里把 Markdown 无序列表渲染成可编辑的思维导图，在阅读视图里渲染成只读导图。笔记里的列表是唯一的数据来源，导图自己不存任何数据。

## 代码

| 路径 | 用途 |
| --- | --- |
| `src/main.ts` | 插件、设置页、CodeMirror 扩展、悬停图标、导图的渲染和编辑，以及阅读视图里的导图 |
| `src/inline.ts` | 解析节点里显示的行内 Markdown：链接、强调、代码 |
| `src/image.ts` | 把导图画成独立的 SVG 或 PNG，供复制和导出用 |
| `src/model.ts` | 解析列表，以及导图做的编辑：插入、移动、改名、删除、统一缩进、勾选任务 |
| `src/i18n.ts` | 英文、简体中文和繁体中文文案 |
| `src/model.test.mjs` | model 的测试 |
| `styles.css` | 导图和悬停图标的样式 |

## 检查改动

运行 `npm test` 和 `npm run build`。构建会先用 `tsc` 做类型检查，再用 esbuild 打包出 `main.js`。要实际试用，把 `main.js`、`manifest.json` 和 `styles.css` 复制到库的 `.obsidian/plugins/niltavi-mindmap/`，再重新加载插件。在临时笔记里测试，不要动用户自己的笔记。

遵循共享的 [Niltavi Rules](https://github.com/niltavi/niltavi-rules#readme)。界面文案三种语言都要有，行为变化时同步更新两份[开始使用](getting-started.md)文档。
