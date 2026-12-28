import { t } from "@/i18n";
import { PALETTE, slashColorTitle } from "./format/palette";

/** 行内按钮的 title。Editor.js 的 api.i18n.t 只查工具自己的词典，按钮提示要直接读 toolNames。 */
export function toolLabel(name: string): string {
  return editorMessages().toolNames[name] ?? name;
}

/** 把全局词条填进 Editor.js 需要的英文键词典。文案只在 src/i18n/locales 维护。 */
export function editorI18n() {
  return { messages: editorMessages() };
}

function colorToolNames() {
  const names: Record<string, string> = {};
  for (const item of PALETTE) {
    const label = t(item.key);
    names[slashColorTitle(item, "text")] = label;
    names[slashColorTitle(item, "background")] = t("blockEditor.colorBackgroundName", { color: label });
  }
  return names;
}

function editorMessages() {
  const heading1 = t("editorJs.heading1");
  const heading2 = t("editorJs.heading2");
  const heading3 = t("editorJs.heading3");
  const heading4 = t("editorJs.heading4");
  const unorderedList = t("editorJs.unorderedList");
  const orderedList = t("editorJs.orderedList");
  const convertTo = t("editorJs.convertTo");
  const writingAi = t("editorJs.writingAi");

  return {
    ui: {
      blockTunes: {
        toggler: {
          "Click to tune": t("editorJs.clickToTune"),
          "or drag to move": t("editorJs.orDragToMove"),
        },
      },
      inlineToolbar: {
        converter: {
          "Convert to": convertTo,
        },
      },
      toolbar: {
        toolbox: {
          Add: t("editorJs.add"),
        },
      },
      popover: {
        Filter: t("editorJs.filter"),
        "Nothing found": t("editorJs.nothingFound"),
        "Convert to": convertTo,
      },
    },
    toolNames: {
      Text: t("editorJs.text"),
      Heading: t("blockEditor.heading"),
      "Heading 1": heading1,
      "Heading 2": heading2,
      "Heading 3": heading3,
      "Heading 4": heading4,
      List: t("editorJs.list"),
      "Unordered List": unorderedList,
      "Ordered List": orderedList,
      Checklist: t("editorJs.checklist"),
      "Todo · todo": t("editorJs.todoTodo"),
      Quote: t("blockEditor.quote"),
      "Toggle · toggle": t("editorJs.toggle"),
      Table: t("editorJs.table"),
      Delimiter: t("editorJs.delimiter"),
      Link: t("editorJs.link"),
      Bold: t("editorJs.bold"),
      Italic: t("editorJs.italic"),
      Underline: t("editorJs.underline"),
      Strikethrough: t("editorJs.strikethrough"),
      "Inline code": t("editorJs.inlineCode"),
      "Text color": t("blockEditor.colorText"),
      "Clear formatting": t("editorJs.clearFormatting"),
      AI: t("editorJs.ai"),
      Comment: t("comment.add"),
      "AI Chat · ai": t("editorJs.aiChat"),
      "Writing · ai": writingAi,
      "Subpage · page": t("editorJs.subpage"),
      "File · file": t("editorJs.file"),
      "Image · image": t("editorJs.image"),
      "Code · code": t("editorJs.code"),
      ...colorToolNames(),
    } as Record<string, string>,
    tools: {
      header: {
        "Heading 1": heading1,
        "Heading 2": heading2,
        "Heading 3": heading3,
        "Heading 4": heading4,
      },
      list: {
        Ordered: t("blockEditor.styleNumbered"),
        Unordered: t("blockEditor.styleBullet"),
        Checklist: t("blockEditor.styleTodo"),
        "Unordered List": unorderedList,
        "Ordered List": orderedList,
      },
      link: {
        "Add a link": t("editorJs.addLink"),
      },
      stub: {
        "The block can not be displayed correctly.": t("editorJs.stub"),
      },
      table: {
        "Add column to left": t("editorJs.addColumnLeft"),
        "Add column to right": t("editorJs.addColumnRight"),
        "Delete column": t("editorJs.deleteColumn"),
        "Add row above": t("editorJs.addRowAbove"),
        "Add row below": t("editorJs.addRowBelow"),
        "Delete row": t("editorJs.deleteRow"),
        Heading: t("editorJs.tableHeading"),
        "With headings": t("editorJs.withHeadings"),
        "Without headings": t("editorJs.withoutHeadings"),
        Collapse: t("editorJs.collapse"),
        Stretch: t("editorJs.stretch"),
      },
    },
    blockTunes: {
      delete: {
        Delete: t("editorJs.delete"),
        "Click to delete": t("editorJs.clickToDelete"),
      },
      moveUp: {
        "Move up": t("editorJs.moveUp"),
      },
      moveDown: {
        "Move down": t("editorJs.moveDown"),
      },
    },
  };
}
