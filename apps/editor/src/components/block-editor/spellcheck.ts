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

let paintGeneration = 0;

function stillWrong(range: AbstractRange): range is Range {
  return (
    range instanceof Range &&
    range.startContainer.isConnected &&
    !range.collapsed &&
    range.toString().length >= 2
  );
}

/** 波浪线只存在于高亮层。删词时先把这一层卸掉，避免旧范围跟着剩余文字缩在正确的词下面。 */
function dropPainted(holder: HTMLElement) {
  const ranges = marked.get(holder);
  if (ranges) {
    for (const range of ranges) {
      try {
        range.collapse(true);
      } catch {
        // 文本节点已经被换掉时收不起来，下面会直接清掉高亮层。
      }
    }
    marked.set(holder, []);
  }
  const api = CSS.highlights;
  const current = api?.get(HIGHLIGHT);
  if (current) {
    const stale: AbstractRange[] = [];
    current.forEach((range) => stale.push(range));
    for (const range of stale) {
      current.delete(range);
    }
  }
  api?.delete(HIGHLIGHT);
  paintGeneration += 1;
}

function publish() {
  const api = CSS.highlights;
  if (!api) {
    return;
  }
  const highlight = new Highlight();
  for (const ranges of marked.values()) {
    for (const range of ranges) {
      if (stillWrong(range)) {
        highlight.add(range);
      }
    }
  }
  api.delete(HIGHLIGHT);
  const generation = ++paintGeneration;
  // 同一帧里删掉高亮，浏览器仍会把波浪线留在刚删掉的文字上，等下一帧再画。
  requestAnimationFrame(() => {
    if (generation !== paintGeneration) {
      return;
    }
    api.delete(HIGHLIGHT);
    if (highlight.size === 0) {
      return;
    }
    const fresh = new Highlight();
    highlight.forEach((range) => {
      if (stillWrong(range)) {
        fresh.add(range);
      }
    });
    if (fresh.size > 0) {
      api.set(HIGHLIGHT, fresh);
    }
  });
}

const DELETE_KEYS = new Set(["Backspace", "Delete"]);

function isDeleteInput(event: Event | undefined): boolean {
  return event instanceof InputEvent && event.inputType.startsWith("delete");
}

/** 按开关给正文标红色波浪线。只画在页面上，不写进正文，保存时不会交给服务端。代码和行内代码不查。 */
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

  let fastUntil = 0;

  const schedule = (event?: Event) => {
    if (composing) {
      return;
    }
    const deleting =
      event?.type === "cut" ||
      (event instanceof KeyboardEvent && DELETE_KEYS.has(event.key)) ||
      isDeleteInput(event);
    if (deleting) {
      fastUntil = performance.now() + 80;
    }
    const fast = deleting || performance.now() < fastUntil;
    // 按键和 beforeinput 时正文还没改。等删除落地后再卸波浪线，避免把还没删的词先抹掉。
    if (fast && event?.type !== "keydown" && event?.type !== "beforeinput") {
      dropPainted(holder);
    }
    window.clearTimeout(timer);
    // 删除要等浏览器先改完正文再查，否则读到的还是删掉之前的单词。
    timer = window.setTimeout(() => requestAnimationFrame(paint), fast ? 0 : 200);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (DELETE_KEYS.has(event.key)) {
      schedule(event);
    }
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
  const observer = new MutationObserver(() => schedule());
  observer.observe(holder, { childList: true, subtree: true, characterData: true });
  holder.addEventListener("keydown", onKeyDown, true);
  holder.addEventListener("beforeinput", schedule, true);
  holder.addEventListener("input", schedule, true);
  holder.addEventListener("keyup", schedule);
  holder.addEventListener("cut", schedule);
  holder.addEventListener("compositionstart", onCompositionStart);
  holder.addEventListener("compositionend", onCompositionEnd);

  return () => {
    token += 1;
    window.clearTimeout(timer);
    stop();
    observer.disconnect();
    holder.removeEventListener("keydown", onKeyDown, true);
    holder.removeEventListener("beforeinput", schedule, true);
    holder.removeEventListener("input", schedule, true);
    holder.removeEventListener("keyup", schedule);
    holder.removeEventListener("cut", schedule);
    holder.removeEventListener("compositionstart", onCompositionStart);
    holder.removeEventListener("compositionend", onCompositionEnd);
    holder.classList.remove("notion-editor--spell");
    marked.delete(holder);
    publish();
  };
}
