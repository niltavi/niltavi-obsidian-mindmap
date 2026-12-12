# Contributing

Thanks for helping with Niltavi Mindmap.

## Report a problem

[Open an issue](https://github.com/niltavi/niltavi-obsidian-mindmap/issues) with your Obsidian version, the plugin version, and a short list that shows the problem. Screenshots help.

## Change the code

1. Install dependencies with `npm ci`.
2. Make the change. [For agents](docs/en/for-agents.md) explains where each part of the code lives.
3. Run `npm test` and `npm run build`.
4. Copy `main.js`, `manifest.json`, and `styles.css` into a test vault's `.obsidian/plugins/niltavi-mindmap/`, reload the plugin, and try the change in a throwaway note.
5. Open a pull request that says what changed and how you checked it.

Keep the note as the only source of truth: the map must never store data of its own. Keep user-facing text in English, Simplified Chinese, and Traditional Chinese, and update both [getting started](docs/en/getting-started.md) guides when behavior changes.

Contributions are licensed under [AGPL-3.0](LICENSE).
