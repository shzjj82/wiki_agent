import { readSpellcheck, subscribeSpellcheck } from "@/store/spellcheck";

const HIGHLIGHT = "spell-error";
const WORD = /[A-Za-z]+(?:['’][A-Za-z]+)*/g;

type SpellChecker = { correct(word: string): boolean };

const marked = new Map<HTMLElement, Range[]>();
let loading: Promise<SpellChecker> | null = null;

/** 英文词典按需加载。界面语言是中文时，浏览器自带检查不会标出 heloworld 这种词。 */
export function loadSpellchecker(): Promise<SpellChecker> {
  if (!loading) {
    loading = Promise.all([import("nspell"), import("virtual:en-spell")]).then(([mod, dict]) => mod.default(dict.aff, dict.dic));
  }
  return loading;
}

export function spelledCorrectly(spell: SpellChecker, word: string): boolean {
  const normalized = word.replaceAll("’", "'");
  if (spell.correct(normalized)) {
    return true;
  }
  const lower = normalized.toLowerCase();
  return lower !== normalized && spell.correct(lower);
}

/** 一段文字里拼错的拉丁单词。单字母不查。 */
export function misspelledOffsets(text: string, spell: SpellChecker): { start: number; end: number }[] {
  const found: { start: number; end: number }[] = [];
  for (const match of text.matchAll(WORD)) {
    const word = match[0];
    if (word.length < 2 || spelledCorrectly(spell, word) || match.index === undefined) {
      continue;
    }
    found.push({ start: match.index, end: match.index + word.length });
  }
  return found;
}

type TextPiece = { node: Text; from: number };

/** 同一段可编辑文字里相邻的文本节点要拼起来再查。改字时浏览器常把一个单词拆成几段，分开查会把已经改对的词留下波浪线。 */
function editablePieces(editable: HTMLElement): { text: string; pieces: TextPiece[] } {
  const pieces: TextPiece[] = [];
  let text = "";
  const visit = (node: Node) => {
    if (node instanceof HTMLElement) {
      if (node.matches(".cdx-code, .cdx-inline-code")) {
        if (text && !/\s$/.test(text)) {
          text += " ";
        }
        return;
      }
      if (node.tagName === "BR") {
        text += "\n";
        return;
      }
      node.childNodes.forEach(visit);
      return;
    }
    if (!(node instanceof Text) || !node.data) {
      return;
    }
    pieces.push({ node, from: text.length });
    text += node.data;
  };
  visit(editable);
  return { text, pieces };
}

function pointAt(pieces: TextPiece[], index: number): { node: Text; offset: number } | null {
  for (let i = 0; i < pieces.length; i += 1) {
    const piece = pieces[i];
    const end = piece.from + piece.node.data.length;
    if (index < end || (index === end && i === pieces.length - 1)) {
      return { node: piece.node, offset: index - piece.from };
    }
  }
  return null;
}

export function misspelledRanges(root: HTMLElement, spell: SpellChecker): Range[] {
  const ranges: Range[] = [];
  root.querySelectorAll<HTMLElement>(".codex-editor__redactor [contenteditable='true']").forEach((editable) => {
    if (editable.closest(".cdx-code") || editable.parentElement?.closest("[contenteditable='true']")) {
      return;
    }
    const { text, pieces } = editablePieces(editable);
    for (const span of misspelledOffsets(text, spell)) {
      const start = pointAt(pieces, span.start);
      const end = pointAt(pieces, span.end);
      if (!start || !end) {
        continue;
      }
      const range = document.createRange();
      range.setStart(start.node, start.offset);
      range.setEnd(end.node, end.offset);
      ranges.push(range);
    }
  });
  return ranges;
}

/** 用这一轮扫出来的范围整份换掉高亮。旧范围不收起、不复用。 */
function publish() {
  const api = CSS.highlights;
  if (!api) {
    return;
  }
  const highlight = new Highlight();
  for (const ranges of marked.values()) {
    for (const range of ranges) {
      if (range.startContainer.isConnected && !range.collapsed) {
        highlight.add(range);
      }
    }
  }
  if (highlight.size === 0) {
    api.delete(HIGHLIGHT);
    return;
  }
  api.set(HIGHLIGHT, highlight);
}

/** 按开关给正文标红色波浪线。正文一变就整篇重算，只画在页面上，不写进正文。代码和行内代码不查。 */
export function bindSpellcheck(holder: HTMLElement): () => void {
  let token = 0;
  let revision = 0;
  let composing = false;

  const paint = () => {
    const enabled = readSpellcheck();
    holder.classList.toggle("notion-editor--spell", enabled);
    holder.querySelectorAll<HTMLElement>(".codex-editor__redactor [contenteditable='true']").forEach((node) => {
      if (!node.closest(".cdx-code")) {
        node.spellcheck = !enabled;
      }
    });
    if (!enabled) {
      marked.delete(holder);
      publish();
      return;
    }
    const current = ++token;
    void loadSpellchecker()
      .then((spell) => {
        if (current !== token || !holder.isConnected || !readSpellcheck()) {
          return;
        }
        marked.set(holder, misspelledRanges(holder, spell));
        publish();
      })
      .catch(() => undefined);
  };

  const schedule = () => {
    if (composing) {
      return;
    }
    const current = ++revision;
    // 等这次输入写进正文后再整篇重算。只保留最后一轮，避免旧范围被补画回去。
    queueMicrotask(() => {
      if (current !== revision || composing) {
        return;
      }
      paint();
    });
    requestAnimationFrame(() => {
      if (current !== revision || composing) {
        return;
      }
      paint();
    });
  };

  const onCompositionStart = () => {
    composing = true;
    revision += 1;
  };
  const onCompositionEnd = () => {
    composing = false;
    schedule();
  };

  paint();
  const stop = subscribeSpellcheck(paint);
  const observer = new MutationObserver(() => schedule());
  observer.observe(holder, { childList: true, subtree: true, characterData: true });
  holder.addEventListener("input", schedule, true);
  holder.addEventListener("cut", schedule);
  holder.addEventListener("compositionstart", onCompositionStart);
  holder.addEventListener("compositionend", onCompositionEnd);

  return () => {
    token += 1;
    revision += 1;
    stop();
    observer.disconnect();
    holder.removeEventListener("input", schedule, true);
    holder.removeEventListener("cut", schedule);
    holder.removeEventListener("compositionstart", onCompositionStart);
    holder.removeEventListener("compositionend", onCompositionEnd);
    holder.classList.remove("notion-editor--spell");
    marked.delete(holder);
    publish();
  };
}
