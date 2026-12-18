import { useCallback, useRef, useState } from "react";
import type { EditorJsDocument } from "@myblog/shared";

/** 连续输入停下手 700ms 就落一个撤销点；结构变化（增删块 / 换块类型）立刻落点 */
const COMMIT_GAP = 700;
/** 最多保留多少个撤销点 */
const LIMIT = 40;

export type HistoryCaret = {
  /** 优先用块 id 定位，render 后 index 可能对不上 */
  blockId?: string;
  index: number;
  /** 块内第几个 contenteditable（待办等） */
  inputIndex?: number;
  /** 该可编辑区内的文本偏移；缺省时落到块尾附近 */
  offset?: number;
};

type Block = NonNullable<EditorJsDocument["blocks"]>[number];

type Snapshot = {
  doc: EditorJsDocument;
  caret: HistoryCaret | null;
  /** 与 blocks 对齐的内容指纹，commit 时算好，后续用数组比对代替反复 JSON.stringify */
  marks: string[];
  /** id:type 序列，结构变化一眼能看出来 */
  shape: string;
};

function contentMark(block: Block): string {
  return `${JSON.stringify(block.data ?? null)}\u0001${JSON.stringify(block.tunes ?? null)}`;
}

function shapeOf(doc: EditorJsDocument | null | undefined): string {
  if (!doc) {
    return "";
  }
  return (doc.blocks ?? []).map((block) => `${block.id ?? ""}:${block.type}`).join("|");
}

function marksOf(doc: EditorJsDocument, dirtyIds?: ReadonlySet<string> | null, prev?: Snapshot | null): string[] {
  const blocks = doc.blocks ?? [];
  if (!prev || !dirtyIds?.size || prev.shape !== shapeOf(doc) || prev.marks.length !== blocks.length) {
    return blocks.map(contentMark);
  }
  // 结构没变时只重算脏块，打字热路径从 O(全部块) 降到 O(脏块)
  const next = prev.marks.slice();
  for (let i = 0; i < blocks.length; i += 1) {
    const id = blocks[i]?.id;
    if (id && dirtyIds.has(id)) {
      next[i] = contentMark(blocks[i]!);
    }
  }
  return next;
}

function marksEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
}

/** 哪些下标内容变了（shape 已相同前提） */
export function changedIndexes(fromMarks: string[], toMarks: string[]): number[] {
  const out: number[] = [];
  const n = Math.min(fromMarks.length, toMarks.length);
  for (let i = 0; i < n; i += 1) {
    if (fromMarks[i] !== toMarks[i]) {
      out.push(i);
    }
  }
  return out;
}

export type HistoryApply = {
  doc: EditorJsDocument;
  caret: HistoryCaret | null;
  /** 应用前编辑器里的文档，用来做按块差分，避免整页重绘闪一下 */
  from: EditorJsDocument;
  fromMarks: string[];
  toMarks: string[];
  fromShape: string;
  toShape: string;
};

export type DocHistoryState = {
  canUndo: boolean;
  canRedo: boolean;
  /** 打开页面 / 切换页面时清掉历史：撤销不该跨页 */
  reset: (doc: EditorJsDocument) => void;
  /**
   * 收到编辑器最新内容。
   * dirtyIds：本次 onChange 涉及的块；有的话只重算这些块的指纹。
   */
  commit: (
    doc: EditorJsDocument,
    caret?: HistoryCaret | null,
    caretBeforeEdit?: HistoryCaret | null,
    dirtyIds?: ReadonlySet<string> | null,
  ) => void;
  undo: () => HistoryApply | null;
  redo: () => HistoryApply | null;
};

/**
 * 文档级撤销栈。
 * 指纹在 commit 时算好；打字只重算脏块。历史用环形缓冲，避免 shift 搬迁。
 */
export function useDocHistory(): DocHistoryState {
  const pastRef = useRef<Snapshot[]>([]);
  const pastStartRef = useRef(0);
  const futureRef = useRef<Snapshot[]>([]);
  const currentRef = useRef<Snapshot | null>(null);
  const lastAtRef = useRef(0);
  const [state, setState] = useState({ canUndo: false, canRedo: false });

  const pastLength = () => pastRef.current.length - pastStartRef.current;

  const trimPast = () => {
    const overflow = pastLength() - LIMIT;
    if (overflow > 0) {
      pastStartRef.current += overflow;
    }
    // 偶尔收紧底层数组，避免 start 一直涨
    if (pastStartRef.current > 32) {
      pastRef.current = pastRef.current.slice(pastStartRef.current);
      pastStartRef.current = 0;
    }
  };

  const pushPast = (snap: Snapshot) => {
    pastRef.current.push(snap);
    trimPast();
  };

  const popPast = (): Snapshot | null => {
    if (pastLength() <= 0) {
      return null;
    }
    const snap = pastRef.current[pastRef.current.length - 1];
    pastRef.current.pop();
    if (pastRef.current.length <= pastStartRef.current) {
      pastRef.current = [];
      pastStartRef.current = 0;
    }
    return snap ?? null;
  };

  const sync = useCallback(() => {
    const canUndo = pastLength() > 0;
    const canRedo = futureRef.current.length > 0;
    setState((prev) => (prev.canUndo === canUndo && prev.canRedo === canRedo ? prev : { canUndo, canRedo }));
  }, []);

  const reset = useCallback(
    (doc: EditorJsDocument) => {
      pastRef.current = [];
      pastStartRef.current = 0;
      futureRef.current = [];
      currentRef.current = {
        doc,
        caret: null,
        marks: marksOf(doc),
        shape: shapeOf(doc),
      };
      lastAtRef.current = 0;
      sync();
    },
    [sync],
  );

  const commit = useCallback(
    (
      doc: EditorJsDocument,
      caret: HistoryCaret | null = null,
      caretBeforeEdit: HistoryCaret | null = null,
      dirtyIds: ReadonlySet<string> | null = null,
    ) => {
      const current = currentRef.current;
      const shape = shapeOf(doc);
      const marks = marksOf(doc, dirtyIds, current);

      if (!current) {
        currentRef.current = { doc, caret, marks, shape };
        sync();
        return;
      }

      const structural = current.shape !== shape;
      const unchanged = !structural && marksEqual(current.marks, marks);
      if (unchanged) {
        currentRef.current = { doc, caret: caret ?? current.caret, marks, shape };
        return;
      }

      const now = Date.now();
      // 结构变了必须立刻落点；打字等静默 700ms 再落点
      if (structural || now - lastAtRef.current > COMMIT_GAP) {
        pushPast({
          doc: current.doc,
          caret: caretBeforeEdit ?? current.caret,
          marks: current.marks,
          shape: current.shape,
        });
        futureRef.current = [];
        lastAtRef.current = now;
      }
      currentRef.current = { doc, caret, marks, shape };
      sync();
    },
    [sync],
  );

  const undo = useCallback((): HistoryApply | null => {
    const current = currentRef.current;
    const prev = popPast();
    if (!current || !prev) {
      return null;
    }
    futureRef.current.push(current);
    currentRef.current = prev;
    lastAtRef.current = 0;
    sync();
    return {
      doc: prev.doc,
      caret: prev.caret,
      from: current.doc,
      fromMarks: current.marks,
      toMarks: prev.marks,
      fromShape: current.shape,
      toShape: prev.shape,
    };
  }, [sync]);

  const redo = useCallback((): HistoryApply | null => {
    const current = currentRef.current;
    const next = futureRef.current.pop();
    if (!current || !next) {
      return null;
    }
    pushPast(current);
    currentRef.current = next;
    lastAtRef.current = 0;
    sync();
    return {
      doc: next.doc,
      caret: next.caret,
      from: current.doc,
      fromMarks: current.marks,
      toMarks: next.marks,
      fromShape: current.shape,
      toShape: next.shape,
    };
  }, [sync]);

  return { ...state, reset, commit, undo, redo };
}
