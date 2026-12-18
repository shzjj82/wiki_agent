import { appLocale, type AppLocale } from "@/i18n";
import { slashColorToolNames } from "./format/palette";

type Locale = Exclude<AppLocale, "en">;

/** 行内按钮的 title。Editor.js 的 api.i18n.t 只查工具自己的词典，按钮提示要直接读 toolNames。 */
export function toolLabel(name: string): string {
  const names = editorI18n()?.messages.toolNames as Record<string, string> | undefined;
  return names?.[name] ?? name;
}

/** 斜杠菜单与块工具文案。英文沿用 Editor.js 原文。 */
export function editorI18n() {
  const locale = appLocale();
  if (locale === "en") {
    return undefined;
  }
  return { messages: editorMessages(locale) };
}

function say(locale: Locale, words: Record<Locale, string>) {
  return words[locale];
}

function editorMessages(locale: Locale) {
  const s = (words: Record<Locale, string>) => say(locale, words);
  return {
    ui: {
      blockTunes: {
        toggler: {
          "Click to tune": s({ zh: "点击调整", "zh-Hant": "點擊調整", ja: "クリックして調整", ko: "클릭하여 조정" }),
          "or drag to move": s({ zh: "或拖拽移动", "zh-Hant": "或拖曳移動", ja: "またはドラッグして移動", ko: "또는 끌어서 이동" }),
        },
      },
      inlineToolbar: {
        converter: {
          "Convert to": s({ zh: "转换为", "zh-Hant": "轉換為", ja: "変換", ko: "변환" }),
        },
      },
      toolbar: {
        toolbox: {
          Add: s({ zh: "添加", "zh-Hant": "新增", ja: "追加", ko: "추가" }),
        },
      },
      popover: {
        Filter: s({ zh: "筛选…", "zh-Hant": "篩選…", ja: "絞り込み…", ko: "필터…" }),
        "Nothing found": s({ zh: "没有找到", "zh-Hant": "沒有找到", ja: "見つかりません", ko: "찾지 못했습니다" }),
        "Convert to": s({ zh: "转换为", "zh-Hant": "轉換為", ja: "変換", ko: "변환" }),
      },
    },
    toolNames: {
      Text: s({ zh: "正文", "zh-Hant": "正文", ja: "本文", ko: "본문" }),
      Heading: s({ zh: "标题", "zh-Hant": "標題", ja: "見出し", ko: "제목" }),
      "Heading 1": s({ zh: "一级标题 · H1", "zh-Hant": "一級標題 · H1", ja: "見出し 1 · H1", ko: "제목 1 · H1" }),
      "Heading 2": s({ zh: "二级标题 · H2", "zh-Hant": "二級標題 · H2", ja: "見出し 2 · H2", ko: "제목 2 · H2" }),
      "Heading 3": s({ zh: "三级标题 · H3", "zh-Hant": "三級標題 · H3", ja: "見出し 3 · H3", ko: "제목 3 · H3" }),
      "Heading 4": s({ zh: "四级标题 · H4", "zh-Hant": "四級標題 · H4", ja: "見出し 4 · H4", ko: "제목 4 · H4" }),
      List: s({ zh: "列表", "zh-Hant": "清單", ja: "リスト", ko: "목록" }),
      "Unordered List": s({ zh: "无序列表 · ul", "zh-Hant": "無序清單 · ul", ja: "箇条書き · ul", ko: "글머리 기호 · ul" }),
      "Ordered List": s({ zh: "有序列表 · ol", "zh-Hant": "有序清單 · ol", ja: "番号リスト · ol", ko: "번호 목록 · ol" }),
      Checklist: s({ zh: "待办 · todo", "zh-Hant": "待辦 · todo", ja: "タスク · todo", ko: "할 일 · todo" }),
      "Todo · todo": s({ zh: "待办 · todo", "zh-Hant": "待辦 · todo", ja: "タスク · todo", ko: "할 일 · todo" }),
      Quote: s({ zh: "引用", "zh-Hant": "引用", ja: "引用", ko: "인용" }),
      Table: s({ zh: "表格", "zh-Hant": "表格", ja: "表", ko: "표" }),
      Delimiter: s({ zh: "分隔线", "zh-Hant": "分隔線", ja: "区切り線", ko: "구분선" }),
      Link: s({ zh: "链接", "zh-Hant": "連結", ja: "リンク", ko: "링크" }),
      Bold: s({ zh: "粗体", "zh-Hant": "粗體", ja: "太字", ko: "굵게" }),
      Italic: s({ zh: "斜体", "zh-Hant": "斜體", ja: "斜体", ko: "기울임" }),
      Underline: s({ zh: "下划线", "zh-Hant": "底線", ja: "下線", ko: "밑줄" }),
      Strikethrough: s({ zh: "删除线", "zh-Hant": "刪除線", ja: "取り消し線", ko: "취소선" }),
      "Inline code": s({ zh: "行内代码", "zh-Hant": "行內程式碼", ja: "インラインコード", ko: "인라인 코드" }),
      "Text color": s({ zh: "文字颜色", "zh-Hant": "文字顏色", ja: "文字色", ko: "글자색" }),
      "Clear formatting": s({ zh: "清除格式", "zh-Hant": "清除格式", ja: "書式をクリア", ko: "서식 지우기" }),
      AI: "AI",
      Comment: s({ zh: "评论", "zh-Hant": "評論", ja: "コメント", ko: "댓글" }),
      "AI Chat · ai": s({ zh: "智能写作 · ai", "zh-Hant": "智慧寫作 · ai", ja: "スマート執筆 · ai", ko: "스마트 작성 · ai" }),
      "Writing · ai": s({ zh: "智能写作 · ai", "zh-Hant": "智慧寫作 · ai", ja: "スマート執筆 · ai", ko: "스마트 작성 · ai" }),
      "Subpage · page": s({ zh: "子页面 · page", "zh-Hant": "子頁面 · page", ja: "子ページ · page", ko: "하위 페이지 · page" }),
      "File · file": s({ zh: "文件 · file", "zh-Hant": "檔案 · file", ja: "ファイル · file", ko: "파일 · file" }),
      "Image · image": s({ zh: "图片 · image", "zh-Hant": "圖片 · image", ja: "画像 · image", ko: "이미지 · image" }),
      "Code · code": s({ zh: "代码 · code", "zh-Hant": "程式碼 · code", ja: "コード · code", ko: "코드 · code" }),
      ...slashColorToolNames(locale),
    },
    tools: {
      header: {
        "Heading 1": s({ zh: "一级标题 · H1", "zh-Hant": "一級標題 · H1", ja: "見出し 1 · H1", ko: "제목 1 · H1" }),
        "Heading 2": s({ zh: "二级标题 · H2", "zh-Hant": "二級標題 · H2", ja: "見出し 2 · H2", ko: "제목 2 · H2" }),
        "Heading 3": s({ zh: "三级标题 · H3", "zh-Hant": "三級標題 · H3", ja: "見出し 3 · H3", ko: "제목 3 · H3" }),
        "Heading 4": s({ zh: "四级标题 · H4", "zh-Hant": "四級標題 · H4", ja: "見出し 4 · H4", ko: "제목 4 · H4" }),
      },
      list: {
        Ordered: s({ zh: "有序列表", "zh-Hant": "有序清單", ja: "番号リスト", ko: "번호 목록" }),
        Unordered: s({ zh: "无序列表", "zh-Hant": "無序清單", ja: "箇条書き", ko: "글머리 기호" }),
        Checklist: s({ zh: "待办", "zh-Hant": "待辦", ja: "タスク", ko: "할 일" }),
        "Unordered List": s({ zh: "无序列表 · ul", "zh-Hant": "無序清單 · ul", ja: "箇条書き · ul", ko: "글머리 기호 · ul" }),
        "Ordered List": s({ zh: "有序列表 · ol", "zh-Hant": "有序清單 · ol", ja: "番号リスト · ol", ko: "번호 목록 · ol" }),
      },
      link: {
        "Add a link": s({ zh: "添加链接", "zh-Hant": "新增連結", ja: "リンクを追加", ko: "링크 추가" }),
      },
      stub: {
        "The block can not be displayed correctly.": s({
          zh: "该内容块无法正确显示。",
          "zh-Hant": "該內容區塊無法正確顯示。",
          ja: "このブロックは正しく表示できません。",
          ko: "이 블록을 올바르게 표시할 수 없습니다.",
        }),
      },
      table: {
        "Add column to left": s({ zh: "在左侧添加列", "zh-Hant": "在左側新增欄", ja: "左に列を追加", ko: "왼쪽에 열 추가" }),
        "Add column to right": s({ zh: "在右侧添加列", "zh-Hant": "在右側新增欄", ja: "右に列を追加", ko: "오른쪽에 열 추가" }),
        "Delete column": s({ zh: "删除列", "zh-Hant": "刪除欄", ja: "列を削除", ko: "열 삭제" }),
        "Add row above": s({ zh: "在上方添加行", "zh-Hant": "在上方新增列", ja: "上に行を追加", ko: "위에 행 추가" }),
        "Add row below": s({ zh: "在下方添加行", "zh-Hant": "在下方新增列", ja: "下に行を追加", ko: "아래에 행 추가" }),
        "Delete row": s({ zh: "删除行", "zh-Hant": "刪除列", ja: "行を削除", ko: "행 삭제" }),
        Heading: s({ zh: "表头", "zh-Hant": "表頭", ja: "見出し行", ko: "표 머리" }),
        "With headings": s({ zh: "带表头", "zh-Hant": "帶表頭", ja: "見出し行あり", ko: "표 머리 있음" }),
        "Without headings": s({ zh: "不带表头", "zh-Hant": "不帶表頭", ja: "見出し行なし", ko: "표 머리 없음" }),
        Collapse: s({ zh: "取消撑满", "zh-Hant": "取消撐滿", ja: "幅いっぱいにしない", ko: "폭 채우기 해제" }),
        Stretch: s({ zh: "撑满宽度", "zh-Hant": "撐滿寬度", ja: "幅いっぱいにする", ko: "너비 채우기" }),
      },
    },
    blockTunes: {
      delete: {
        Delete: s({ zh: "删除", "zh-Hant": "刪除", ja: "削除", ko: "삭제" }),
        "Click to delete": s({ zh: "点击删除", "zh-Hant": "點擊刪除", ja: "クリックして削除", ko: "클릭하여 삭제" }),
      },
      moveUp: {
        "Move up": s({ zh: "上移", "zh-Hant": "上移", ja: "上へ", ko: "위로" }),
      },
      moveDown: {
        "Move down": s({ zh: "下移", "zh-Hant": "下移", ja: "下へ", ko: "아래로" }),
      },
    },
  };
}
