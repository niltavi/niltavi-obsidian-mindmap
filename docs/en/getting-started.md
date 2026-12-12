# Getting started

[简体中文](../zh-CN/getting-started.md) · [Repository](../../README.md)

## Install

With Node.js 24, run `npm ci`, `npm test`, and `npm run build`. Copy `main.js`, `manifest.json`, and `styles.css` into `.obsidian/plugins/niltavi-mindmap/` in your vault. Reload Obsidian and enable **Niltavi Mindmap** under Community plugins.

## Switch between list and map

In Live Preview, hover over a list and click the mind map icon at the end of its first line. You can also right-click the list and choose **Show as mind map**, or run **Niltavi Mindmap: Toggle mind map for the current list** (assign it a hotkey for one-key switching). To return to the list, hover over the map and click the list icon in the same place, right-click the map and choose **Show as list**, or run the command again.

When the list has more than one top-level item, the map adds a root titled with the nearest heading above the list. The switch lasts while the note is open; reopened notes and Source mode show the plain list.

In Reading view, the same icon and menu show a list as a map and back. The map there is read-only; switch to Live Preview to edit it.

A list can show as a map when it is continuous, starts without indentation, and uses consistent indentation for siblings.

## Edit the map

Click a node to select it. Double-click, press Space, or press F2 to edit its text.

| Key | On a selected node | While editing |
| --- | --- | --- |
| Enter | Add a sibling. | Save. |
| Tab | Add a child. | Save and add a child. |
| Shift+Tab | Wrap the branch in a new parent. | Save and add a parent. |
| Delete / Backspace | Delete the node and its branch. | |
| Escape | Leave the map and continue typing below it. | Cancel the edit. |
| Arrow keys | Move to the parent, first child, or siblings. | |

Empty drafts are discarded. Drag to a node's center to move a branch inside it, or to its top or bottom edge to place the branch before or after it. Cmd+Z / Ctrl+Z undoes map edits through the note's own history.

Map edits write indentation as Obsidian's editor settings say: a tab per level, or spaces when **Indent using tabs** is off. A list with mixed indentation is evened out the first time the map changes it.

## Copy and export

Right-click a map and choose **Copy as image** to copy it as a PNG, or **Export image** to save it with the note's attachments, named after the note and the map's root. The format, scale, and background are in the settings.

## Settings

Under **Settings → Niltavi Mindmap**:

- **Switch icon on hover**: show the icon that switches between list and map.
- **Heading as root**: add a heading-titled root to lists with more than one top-level item.
- **Animate changes**: move nodes smoothly when the map changes.
- **Indentation**: follow the editor settings (default), or always use a tab, 2 spaces, or 4 spaces.
- **Export format**: PNG (default) or SVG for **Export image**.
- **Image scale**: 1×, 2× (default), or 3× for PNG images.
- **Image background**: fill images with the theme's page color (default), or leave them transparent.

The interface is in English, Simplified Chinese, or Traditional Chinese, following Obsidian's language.
