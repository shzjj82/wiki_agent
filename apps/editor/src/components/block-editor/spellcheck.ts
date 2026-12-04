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

export function misspelledRanges(root: HTMLElement, spell: SpellChecker): Range[] {
  const ranges: Range[] = [];
  root.querySelectorAll(".codex-editor__redactor").forEach((area) => {
    const walker = document.createTreeWalker(area, NodeFilter.SHOW_TEXT);
    let current = walker.nextNode();
    while (current) {
      const text = current as Text;
      const parent = text.parentElement;
      if (text.data && parent && !parent.closest(".cdx-code, .cdx-inline-code")) {
        for (const span of misspelledOffsets(text.data, spell)) {
          const range = document.createRange();
          range.setStart(text, span.start);
          range.setEnd(text, span.end);
          ranges.push(range);
        }
      }
      current = walker.nextNode();
    }
  });
  return ranges;
}

function publish() {
  const api = CSS.highlights;
  if (!api) {
    return;
  }
  const highlight = new Highlight();
  for (const ranges of marked.values()) {
    for (const range of ranges) {
      if (range.startContainer.isConnected) {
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

/** 按开关给正文标红色波浪线。代码和行内代码不查。 */
export function bindSpellcheck(holder: HTMLElement): () => void {
  let timer = 0;
  let token = 0;
  let composing = false;

  const paint = () => {
    const enabled = readSpellcheck();
    holder.classList.toggle("notion-editor--spell", enabled);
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
    window.clearTimeout(timer);
    timer = window.setTimeout(paint, 200);
  };

  const onCompositionStart = () => {
    composing = true;
  };
  const onCompositionEnd = () => {
    composing = false;
    schedule();
  };

  paint();
  const stop = subscribeSpellcheck(paint);
  const observer = new MutationObserver(schedule);
  observer.observe(holder, { childList: true, subtree: true, characterData: true });
  holder.addEventListener("input", schedule);
  holder.addEventListener("compositionstart", onCompositionStart);
  holder.addEventListener("compositionend", onCompositionEnd);

  return () => {
    token += 1;
    window.clearTimeout(timer);
    stop();
    observer.disconnect();
    holder.removeEventListener("input", schedule);
    holder.removeEventListener("compositionstart", onCompositionStart);
    holder.removeEventListener("compositionend", onCompositionEnd);
    holder.classList.remove("notion-editor--spell");
    marked.delete(holder);
    publish();
  };
}
