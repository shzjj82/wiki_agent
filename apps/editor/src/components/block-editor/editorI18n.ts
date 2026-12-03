import { appLocale } from "@/i18n";
import { slashColorToolNamesZh } from "./palette";

/** 行内按钮的 title。Editor.js 的 api.i18n.t 只查工具自己的词典，按钮提示要直接读 toolNames。 */
export function toolLabel(name: string): string {
  const names = editorI18n()?.messages.toolNames as Record<string, string> | undefined;
  return names?.[name] ?? name;
}

/** 斜杠菜单与块工具文案。英文是原文，中文环境才套这套译文。 */
export function editorI18n() {
  if (appLocale() !== "zh") {
    return undefined;
  }
  return {
    messages: {
      ui: {
        blockTunes: {
          toggler: {
            "Click to tune": "点击调整",
            "or drag to move": "或拖拽移动",
          },
        },
        inlineToolbar: {
          converter: {
            "Convert to": "转换为",
          },
        },
        toolbar: {
          toolbox: {
            Add: "添加",
          },
        },
        popover: {
          Filter: "筛选…",
          "Nothing found": "没有找到",
          "Convert to": "转换为",
        },
      },
      toolNames: {
        Text: "正文",
        Heading: "标题",
        "Heading 1": "一级标题 · H1",
        "Heading 2": "二级标题 · H2",
        "Heading 3": "三级标题 · H3",
        "Heading 4": "四级标题 · H4",
        List: "列表",
        "Unordered List": "无序列表 · ul",
        "Ordered List": "有序列表 · ol",
        Checklist: "待办 · todo",
        "Todo · todo": "待办 · todo",
        Quote: "引用",
        Table: "表格",
        Delimiter: "分隔线",
        Link: "链接",
        Bold: "粗体",
        Italic: "斜体",
        Underline: "下划线",
        Strikethrough: "删除线",
        "Inline code": "行内代码",
        "Text color": "文字颜色",
        "Clear formatting": "清除格式",
        AI: "AI",
        Comment: "评论",
        "AI Chat · ai": "智能写作 · ai",
        "Writing · ai": "智能写作 · ai",
        "Subpage · page": "子页面 · page",
        "File · file": "文件 · file",
        "Image · image": "图片 · image",
        "Code · code": "代码 · code",
        ...slashColorToolNamesZh(),
      },
      tools: {
        header: {
          "Heading 1": "一级标题 · H1",
          "Heading 2": "二级标题 · H2",
          "Heading 3": "三级标题 · H3",
          "Heading 4": "四级标题 · H4",
        },
        list: {
          Ordered: "有序列表",
          Unordered: "无序列表",
          Checklist: "待办",
          "Unordered List": "无序列表 · ul",
          "Ordered List": "有序列表 · ol",
        },
        link: {
          "Add a link": "添加链接",
        },
        stub: {
          "The block can not be displayed correctly.": "该内容块无法正确显示。",
        },
        table: {
          "Add column to left": "在左侧添加列",
          "Add column to right": "在右侧添加列",
          "Delete column": "删除列",
          "Add row above": "在上方添加行",
          "Add row below": "在下方添加行",
          "Delete row": "删除行",
          Heading: "表头",
          "With headings": "带表头",
          "Without headings": "不带表头",
          Collapse: "取消撑满",
          Stretch: "撑满宽度",
        },
      },
      blockTunes: {
        delete: {
          Delete: "删除",
          "Click to delete": "点击删除",
        },
        moveUp: {
          "Move up": "上移",
        },
        moveDown: {
          "Move down": "下移",
        },
      },
    },
  };
}
