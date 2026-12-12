import { getLanguage } from "obsidian";

const en = {
  "command.toggle": "Toggle mind map for the current list",
  "menu.showMap": "Show as mind map",
  "menu.showList": "Show as list",
  "notice.noList": "Place the cursor in an unordered list.",
  "notice.listChanged": "The list changed. Try again.",
  "node.empty": "New idea",
  "error.list": "Use a continuous list of unordered items with consistent indentation.",
  "error.start": "Start the list without indentation.",
  "error.siblings": "Use matching indentation for sibling items.",
  "error.oneLine": "Enter one line of text.",
  "settings.hoverIcon.name": "Switch icon on hover",
  "settings.hoverIcon.desc": "Show an icon at the top right of a hovered list or map that switches between the two.",
  "settings.titleRoot.name": "Heading as root",
  "settings.titleRoot.desc": "When a list has more than one top-level item, add a root titled with the nearest heading above it.",
  "settings.animate.name": "Animate changes",
  "settings.animate.desc": "Move nodes smoothly when the map changes. Reduced motion in the system settings turns this off.",
  "settings.indent.name": "Indentation",
  "settings.indent.desc": "How map edits indent list items. Lists that mix styles are evened out when the map changes them.",
  "settings.indent.obsidian": "Follow editor settings",
  "settings.indent.tab": "Tab",
  "settings.indent.spaces2": "2 spaces",
  "settings.indent.spaces4": "4 spaces",
  "menu.copyImage": "Copy as image",
  "menu.exportImage": "Export image",
  "notice.copied": "Mind map copied as an image.",
  "notice.exported": "Saved to {path}. Click to open.",
  "settings.imageFormat.name": "Export format",
  "settings.imageFormat.desc": "File type for Export image. Copy as image always copies PNG.",
  "settings.imageScale.name": "Image scale",
  "settings.imageScale.desc": "Pixel density of PNG images. 2× stays sharp on most screens.",
  "settings.imageBackground.name": "Image background",
  "settings.imageBackground.desc": "Fill images with the theme's page color. Turn off for a transparent background."
};

export type Key = keyof typeof en;

const zh: Record<Key, string> = {
  "command.toggle": "切换当前列表的思维导图",
  "menu.showMap": "显示为思维导图",
  "menu.showList": "显示为列表",
  "notice.noList": "请把光标放在无序列表里。",
  "notice.listChanged": "列表已被修改，请重试。",
  "node.empty": "新想法",
  "error.list": "请使用连续的无序列表，并保持缩进一致。",
  "error.start": "列表第一行不要缩进。",
  "error.siblings": "同级项目请使用相同的缩进。",
  "error.oneLine": "请输入一行文字。",
  "settings.hoverIcon.name": "悬停显示切换图标",
  "settings.hoverIcon.desc": "鼠标悬停在列表或导图上时，在右上角显示切换图标。",
  "settings.titleRoot.name": "用小标题作根节点",
  "settings.titleRoot.desc": "列表顶层不止一项时，加一个根节点，标题取列表上方最近的小标题。",
  "settings.animate.name": "过渡动画",
  "settings.animate.desc": "导图变化时让节点平滑移动。系统开启「减少动态效果」时不播放。",
  "settings.indent.name": "缩进",
  "settings.indent.desc": "导图写回列表时使用的缩进。缩进混用的列表在导图改动它时会统一。",
  "settings.indent.obsidian": "跟随编辑器设置",
  "settings.indent.tab": "Tab",
  "settings.indent.spaces2": "2 个空格",
  "settings.indent.spaces4": "4 个空格",
  "menu.copyImage": "复制为图片",
  "menu.exportImage": "导出图片",
  "notice.copied": "已把导图复制为图片。",
  "notice.exported": "已保存到 {path}，点击打开。",
  "settings.imageFormat.name": "导出格式",
  "settings.imageFormat.desc": "「导出图片」保存的文件类型。「复制为图片」总是复制 PNG。",
  "settings.imageScale.name": "图片倍率",
  "settings.imageScale.desc": "PNG 图片的像素密度。2× 在大多数屏幕上都清晰。",
  "settings.imageBackground.name": "图片背景",
  "settings.imageBackground.desc": "用主题的页面颜色填充背景。关闭后背景透明。"
};

const zhTW: Record<Key, string> = {
  "command.toggle": "切換目前清單的心智圖",
  "menu.showMap": "顯示為心智圖",
  "menu.showList": "顯示為清單",
  "notice.noList": "請把游標放在無序清單裡。",
  "notice.listChanged": "清單已被修改，請重試。",
  "node.empty": "新想法",
  "error.list": "請使用連續的無序清單，並保持縮排一致。",
  "error.start": "清單第一行不要縮排。",
  "error.siblings": "同層項目請使用相同的縮排。",
  "error.oneLine": "請輸入一行文字。",
  "settings.hoverIcon.name": "懸停顯示切換圖示",
  "settings.hoverIcon.desc": "滑鼠懸停在清單或心智圖上時，在右上角顯示切換圖示。",
  "settings.titleRoot.name": "用標題作根節點",
  "settings.titleRoot.desc": "清單頂層不只一項時，加一個根節點，標題取清單上方最近的標題。",
  "settings.animate.name": "過渡動畫",
  "settings.animate.desc": "心智圖變化時讓節點平滑移動。系統開啟「減少動態效果」時不播放。",
  "settings.indent.name": "縮排",
  "settings.indent.desc": "心智圖寫回清單時使用的縮排。縮排混用的清單在心智圖修改它時會統一。",
  "settings.indent.obsidian": "跟隨編輯器設定",
  "settings.indent.tab": "Tab",
  "settings.indent.spaces2": "2 個空格",
  "settings.indent.spaces4": "4 個空格",
  "menu.copyImage": "複製為圖片",
  "menu.exportImage": "匯出圖片",
  "notice.copied": "已把心智圖複製為圖片。",
  "notice.exported": "已儲存到 {path}，點擊開啟。",
  "settings.imageFormat.name": "匯出格式",
  "settings.imageFormat.desc": "「匯出圖片」儲存的檔案類型。「複製為圖片」一律複製 PNG。",
  "settings.imageScale.name": "圖片倍率",
  "settings.imageScale.desc": "PNG 圖片的像素密度。2× 在大多數螢幕上都清晰。",
  "settings.imageBackground.name": "圖片背景",
  "settings.imageBackground.desc": "用主題的頁面顏色填滿背景。關閉後背景透明。"
};

/** Obsidian's interface language; English unless a translation exists. */
function strings(): Record<Key, string> {
  const language = getLanguage().toLowerCase();
  if (language === "zh-tw" || language === "zh-hk") return zhTW;
  if (language.startsWith("zh")) return zh;
  return en;
}

export function t(key: Key) {
  return strings()[key] ?? en[key];
}

/** Translate an error raised by the list model, which reports in English. */
export function translateError(message: string) {
  const key = (Object.keys(en) as Key[]).find(key => key.startsWith("error.") && en[key] === message);
  return key ? t(key) : message;
}
