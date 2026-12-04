import { readSpellcheck, subscribeSpellcheck } from "@/store/spellcheck";

const HIGHLIGHT = "spell-error";
const WORD = /[A-Za-z]+(?:['’][A-Za-z]+)*/g;
/** 打字时不跟着每个字母查。停手后只重算改过的块。 */
const SCAN_DELAY = 250;

type SpellChecker = { correct(word: string): boolean };

const marked = new Map<HTMLElement, Range[]>();
const blockRanges = new Map<HTMLElement, Range[]>();
const blockStamp = new WeakMap<HTMLElement, string>();
const verdicts = new Map<string, boolean>();
/** 屏幕外多留一截，快速滚动时红线不会贴着视口边缘才出现。 */
const VIEW_MARGIN = 400;
let loading: Promise<SpellChecker> | null = null;

/** 英文词典按需加载。界面语言是中文时，浏览器自带检查不会标出 heloworld 这种词。 */
export function loadSpellchecker(): Promise<SpellChecker> {
  if (!loading) {
    loading = Promise.all([import("nspell"), import("virtual:en-spell")]).then(([mod, dict]) => mod.default(dict.aff, dict.dic));
  }
  return loading;
}

export function spelledCorrectly(spell: SpellChecker, word: string): boolean {
  const cached = verdicts.get(word);
  if (cached !== undefined) {
    return cached;
  }
  const normalized = word.replaceAll("’", "'");
  const lower = normalized.toLowerCase();
  const correct = spell.correct(normalized) || (lower !== normalized && spell.correct(lower));
  verdicts.set(word, correct);
  return correct;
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

function isSpellEditable(editable: HTMLElement): boolean {
  return !editable.closest(".cdx-code") && !editable.parentElement?.closest("[contenteditable='true']");
}

/** 一块正文整段重算。这一块的旧选区丢掉，不拿来打补丁。 */
function rangesInEditable(editable: HTMLElement, spell: SpellChecker): Range[] {
  const ranges: Range[] = [];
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
  return ranges;
}

function spellEditables(root: ParentNode): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>("[contenteditable='true']")].filter(isSpellEditable);
}

export function misspelledRanges(root: HTMLElement, spell: SpellChecker): Range[] {
  const ranges: Range[] = [];
  root.querySelectorAll<HTMLElement>(".codex-editor__redactor [contenteditable='true']").forEach((editable) => {
    if (!isSpellEditable(editable)) {
      return;
    }
    ranges.push(...rangesInEditable(editable, spell));
  });
  return ranges;
}

/** 从这次改动找到对应的正文块。一块里有多格（例如表格）就都算上。 */
function editablesFrom(node: Node): HTMLElement[] {
  const element = node instanceof Element ? node : node.parentElement;
  if (!element) {
    return [];
  }
  const host = element.closest<HTMLElement>("[contenteditable='true']");
  if (host && isSpellEditable(host)) {
    return [host];
  }
  return spellEditables(element);
}

/** 网页里的 Chromium 会画 ::highlight()。桌面客户端是系统 WebKit，认这个接口，但波浪线不出现。 */
function cssHighlightPaints(): boolean {
  if (typeof CSS === "undefined" || !CSS.highlights || typeof Highlight !== "function") {
    return false;
  }
  const ua = navigator.userAgent;
  return !(/AppleWebKit\//.test(ua) && !/Chrome\/|Chromium\/|Edg\//.test(ua));
}

function wavyLine(x: number, y: number, width: number): string {
  const amplitude = 1.2;
  const step = 4;
  let path = `M ${x.toFixed(1)} ${y.toFixed(1)}`;
  for (let traveled = 0; traveled < width; traveled += step) {
    const end = Math.min(traveled + step, width);
    const crest = Math.floor(traveled / step) % 2 === 0 ? -amplitude : amplitude;
    const controlX = x + traveled + (end - traveled) / 2;
    path += ` Q ${controlX.toFixed(1)} ${(y + crest).toFixed(1)} ${(x + end).toFixed(1)} ${y.toFixed(1)}`;
  }
  return path;
}

function clearOverlays() {
  document.querySelectorAll(".editor-spell-overlay").forEach((node) => node.remove());
}

/** 波浪线挂在 .codex-editor 里。它的 z-index 是 1，菜单更高，红线不会盖住菜单。层不在可编辑正文里，保存时不会进去。 */
function overlayHost(holder: HTMLElement): HTMLElement {
  return holder.querySelector<HTMLElement>(":scope > .codex-editor") ?? holder;
}

function inView(box: DOMRect): boolean {
  const height = window.innerHeight || document.documentElement.clientHeight;
  const width = window.innerWidth || document.documentElement.clientWidth;
  return box.bottom > -VIEW_MARGIN && box.top < height + VIEW_MARGIN && box.right > -VIEW_MARGIN && box.left < width + VIEW_MARGIN;
}

function paintOverlay(holder: HTMLElement, ranges: Range[]) {
  const host = overlayHost(holder);
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "editor-spell-overlay");
  svg.setAttribute("aria-hidden", "true");
  const origin = host.getBoundingClientRect();
  const style = getComputedStyle(host);
  const borderLeft = Number.parseFloat(style.borderLeftWidth) || 0;
  const borderTop = Number.parseFloat(style.borderTopWidth) || 0;
  const seen = new Map<HTMLElement, boolean>();
  for (const range of ranges) {
    if (!range.startContainer.isConnected || range.collapsed) {
      continue;
    }
    const block = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
    const editable = block?.closest<HTMLElement>("[contenteditable='true']");
    if (editable) {
      let visible = seen.get(editable);
      if (visible === undefined) {
        visible = inView(editable.getBoundingClientRect());
        seen.set(editable, visible);
      }
      if (!visible) {
        continue;
      }
    }
    for (const rect of range.getClientRects()) {
      if (rect.width < 2) {
        continue;
      }
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      const x = rect.left - origin.left - borderLeft + host.scrollLeft;
      const y = rect.bottom - origin.top - borderTop + host.scrollTop - 1;
      path.setAttribute("d", wavyLine(x, y, rect.width));
      path.setAttribute("fill", "none");
      path.setAttribute("stroke", "#c4453c");
      path.setAttribute("stroke-width", "1");
      svg.append(path);
    }
  }
  if (svg.childElementCount === 0) {
    return;
  }
  host.append(svg);
}

/** 用这一轮扫出来的范围整份换掉标记。旧范围不收起、不复用。 */
function publish() {
  clearOverlays();
  const api = typeof CSS === "undefined" ? undefined : CSS.highlights;
  if (!cssHighlightPaints() || !api) {
    api?.delete(HIGHLIGHT);
    for (const [holder, ranges] of marked) {
      if (holder.isConnected && ranges.length > 0) {
        paintOverlay(holder, ranges);
      }
    }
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

function inRedactorText(node: Node): boolean {
  const element = node instanceof Element ? node : node.parentElement;
  if (!element?.closest(".codex-editor__redactor")) {
    return false;
  }
  return !element.closest(".cdx-code, .cdx-inline-code, .editor-spell-overlay, .ce-inline-toolbar, .ce-toolbar, .ce-popover");
}

function affectsSpell(node: Node): boolean {
  if (node instanceof Element && node.classList.contains("editor-spell-overlay")) {
    return false;
  }
  if (inRedactorText(node)) {
    return true;
  }
  return node instanceof Element && spellEditables(node).length > 0;
}

function rangesFor(holder: HTMLElement): Range[] {
  const ranges: Range[] = [];
  for (const [editable, block] of blockRanges) {
    if (!editable.isConnected || !holder.contains(editable)) {
      continue;
    }
    ranges.push(...block);
  }
  return ranges;
}

function dropDetached() {
  for (const editable of blockRanges.keys()) {
    if (!editable.isConnected) {
      blockRanges.delete(editable);
    }
  }
}

function forgetHolder(holder: HTMLElement) {
  for (const editable of [...blockRanges.keys()]) {
    if (!editable.isConnected || holder.contains(editable)) {
      blockRanges.delete(editable);
    }
  }
  marked.delete(holder);
}

/** 按开关给正文标红色波浪线。停手后只重算改过的块，只画在页面上，不写进正文。代码和行内代码不查。 */
export function bindSpellcheck(holder: HTMLElement): () => void {
  let generation = 0;
  let composing = false;
  let scanTimer = 0;
  let scrollTimer = 0;
  let nativeOff: boolean | null = null;
  let shown = "";
  let dirty: Set<HTMLElement> | "all" | null = null;

  const syncNative = (enabled: boolean) => {
    const changed = nativeOff !== enabled;
    if (changed) {
      nativeOff = enabled;
      holder.classList.toggle("notion-editor--spell", enabled);
    }
    if (!enabled && !changed) {
      return;
    }
    holder.querySelectorAll<HTMLElement>(".codex-editor__redactor [contenteditable='true']").forEach((node) => {
      if (node.closest(".cdx-code") || node.spellcheck === !enabled) {
        return;
      }
      node.spellcheck = !enabled;
    });
  };

  const note = (node: Node) => {
    if (dirty === "all" || !affectsSpell(node)) {
      return;
    }
    const found = editablesFrom(node);
    if (found.length === 0) {
      dirty = "all";
      return;
    }
    if (!(dirty instanceof Set)) {
      dirty = new Set();
    }
    for (const editable of found) {
      dirty.add(editable);
    }
  };

  const paint = () => {
    const started = generation;
    const enabled = readSpellcheck();
    const targets = dirty ?? "all";
    dirty = null;
    syncNative(enabled);
    if (!enabled) {
      generation += 1;
      forgetHolder(holder);
      publish();
      shown = "";
      return;
    }
    void loadSpellchecker()
      .then((spell) => {
        if (started !== generation || !holder.isConnected || !readSpellcheck() || composing) {
          return;
        }
        const removed = blockRanges.size;
        dropDetached();
        const dropped = blockRanges.size !== removed;
        const list = targets === "all"
          ? spellEditables(holder.querySelector(".codex-editor__redactor") ?? holder)
          : [...targets].filter((editable) => editable.isConnected && holder.contains(editable));
        let changed = dropped || list.length === 0;
        for (const editable of list) {
          const stamp = editable.textContent ?? "";
          const previous = blockRanges.get(editable);
          const alive = previous?.every((range) => range.startContainer.isConnected && range.endContainer.isConnected) ?? false;
          if (previous && alive && blockStamp.get(editable) === stamp) {
            continue;
          }
          blockRanges.set(editable, rangesInEditable(editable, spell));
          blockStamp.set(editable, stamp);
          changed = true;
        }
        if (!changed) {
          return;
        }
        marked.set(holder, rangesFor(holder));
        publish();
        shown = "";
      })
      .catch(() => undefined);
  };

  const schedule = () => {
    window.clearTimeout(scanTimer);
    generation += 1;
    if (composing || !readSpellcheck()) {
      return;
    }
    const current = generation;
    scanTimer = window.setTimeout(() => {
      if (current !== generation || composing || !readSpellcheck()) {
        return;
      }
      paint();
    }, SCAN_DELAY);
  };

  const onEdit = (event: Event) => {
    const target = event.target;
    if (!(target instanceof Node) || !affectsSpell(target)) {
      return;
    }
    note(target);
    schedule();
  };

  const onCompositionStart = () => {
    composing = true;
    window.clearTimeout(scanTimer);
    generation += 1;
  };
  const onCompositionEnd = (event: Event) => {
    composing = false;
    onEdit(event);
  };

  const visibleKey = () => {
    const parts: string[] = [];
    let index = 0;
    for (const [editable] of blockRanges) {
      if (!holder.contains(editable)) {
        continue;
      }
      if (inView(editable.getBoundingClientRect())) {
        parts.push(String(index));
      }
      index += 1;
    }
    return parts.join(",");
  };

  const refreshOverlay = () => {
    if (cssHighlightPaints()) {
      return;
    }
    window.clearTimeout(scrollTimer);
    scrollTimer = window.setTimeout(() => {
      const next = visibleKey();
      if (next === shown) {
        return;
      }
      shown = next;
      publish();
    }, 80);
  };

  paint();
  const stop = subscribeSpellcheck(paint);
  const observer = new MutationObserver((records) => {
    let relevant = false;
    for (const record of records) {
      const nodes = [record.target, ...record.addedNodes, ...record.removedNodes];
      for (const node of nodes) {
        if (!affectsSpell(node)) {
          continue;
        }
        note(node);
        relevant = true;
      }
    }
    if (relevant) {
      schedule();
    }
  });
  observer.observe(holder, { childList: true, subtree: true, characterData: true });
  holder.addEventListener("input", onEdit, true);
  holder.addEventListener("cut", onEdit);
  document.addEventListener("scroll", refreshOverlay, true);
  window.addEventListener("resize", refreshOverlay);
  holder.addEventListener("compositionstart", onCompositionStart);
  holder.addEventListener("compositionend", onCompositionEnd);

  return () => {
    generation += 1;
    window.clearTimeout(scanTimer);
    window.clearTimeout(scrollTimer);
    stop();
    observer.disconnect();
    holder.removeEventListener("input", onEdit, true);
    holder.removeEventListener("cut", onEdit);
    document.removeEventListener("scroll", refreshOverlay, true);
    window.removeEventListener("resize", refreshOverlay);
    holder.removeEventListener("compositionstart", onCompositionStart);
    holder.removeEventListener("compositionend", onCompositionEnd);
    holder.classList.remove("notion-editor--spell");
    forgetHolder(holder);
    publish();
  };
}
