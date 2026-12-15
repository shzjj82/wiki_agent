import type EditorJS from "@editorjs/editorjs";
import type { EditorJsDocument } from "@myblog/shared";
import { changedIndexes } from "./useDocHistory";

type Block = NonNullable<EditorJsDocument["blocks"]>[number];

export type HistoryPatchHints = {
  fromMarks: string[];
  toMarks: string[];
  fromShape: string;
  toShape: string;
};

function shapeKey(blocks: Block[]): string {
  return blocks.map((b) => `${b.id ?? ""}:${b.type}`).join("|");
}

function blockQuickEqual(a: Block, b: Block): boolean {
  if (a === b) {
    return true;
  }
  if (a.type !== b.type || a.id !== b.id) {
    return false;
  }
  if (a.data === b.data && (a.tunes ?? null) === (b.tunes ?? null)) {
    return true;
  }
  return (
    JSON.stringify(a.data) === JSON.stringify(b.data) &&
    JSON.stringify(a.tunes ?? null) === JSON.stringify(b.tunes ?? null)
  );
}

/**
 * 单点结构差：同序 id 只改内容 / 多删一个 / 多插一个。
 * 复杂重排直接放弃，走整页 render。
 */
function idDiff(
  fromIds: string[],
  toIds: string[],
):
  | { kind: "same" }
  | { kind: "remove"; index: number }
  | { kind: "insert"; index: number }
  | { kind: "complex" } {
  if (fromIds.length === toIds.length && fromIds.every((id, i) => id === toIds[i])) {
    return { kind: "same" };
  }
  if (fromIds.length === toIds.length + 1) {
    let j = 0;
    let removed = -1;
    for (let i = 0; i < fromIds.length; i += 1) {
      if (j < toIds.length && fromIds[i] === toIds[j]) {
        j += 1;
        continue;
      }
      if (removed >= 0) {
        return { kind: "complex" };
      }
      removed = i;
    }
    if (removed >= 0 && j === toIds.length) {
      return { kind: "remove", index: removed };
    }
  }
  if (toIds.length === fromIds.length + 1) {
    let j = 0;
    let inserted = -1;
    for (let i = 0; i < toIds.length; i += 1) {
      if (j < fromIds.length && toIds[i] === fromIds[j]) {
        j += 1;
        continue;
      }
      if (inserted >= 0) {
        return { kind: "complex" };
      }
      inserted = i;
    }
    if (inserted >= 0 && j === fromIds.length) {
      return { kind: "insert", index: inserted };
    }
  }
  return { kind: "complex" };
}

/**
 * 尽量按块差分应用历史，避免 clear+整页 render 的卡顿/闪烁。
 * 有指纹时只 update 真正变了的下标。
 */
export async function tryPatchHistoryDoc(
  editor: EditorJS,
  from: EditorJsDocument,
  to: EditorJsDocument,
  hints?: HistoryPatchHints | null,
): Promise<boolean> {
  const fromBlocks = from.blocks ?? [];
  const toBlocks = to.blocks ?? [];
  if (fromBlocks.some((b) => !b.id) || toBlocks.some((b) => !b.id)) {
    return false;
  }

  const fromIds = fromBlocks.map((b) => b.id as string);
  const toIds = toBlocks.map((b) => b.id as string);

  // 指纹 shape 一致且与 from 对得上 → 直接当同结构，只改内容
  const sameShape =
    Boolean(hints) &&
    hints!.fromShape === hints!.toShape &&
    hints!.fromShape === shapeKey(fromBlocks) &&
    hints!.toShape === shapeKey(toBlocks);

  const resolved = sameShape ? ({ kind: "same" } as const) : idDiff(fromIds, toIds);

  try {
    if (resolved.kind === "same") {
      const indexes =
        hints &&
        hints.fromMarks.length === fromBlocks.length &&
        hints.toMarks.length === toBlocks.length
          ? changedIndexes(hints.fromMarks, hints.toMarks)
          : toBlocks.map((_, i) => i).filter((i) => !blockQuickEqual(fromBlocks[i]!, toBlocks[i]!));

      for (const i of indexes) {
        const prev = fromBlocks[i]!;
        const next = toBlocks[i]!;
        if (prev.type !== next.type) {
          return false;
        }
        await editor.blocks.update(next.id as string, next.data, next.tunes);
      }
      return true;
    }

    if (resolved.kind === "remove") {
      for (let i = 0; i < toBlocks.length; i += 1) {
        const fromIndex = i >= resolved.index ? i + 1 : i;
        const prev = fromBlocks[fromIndex]!;
        const next = toBlocks[i]!;
        if (prev.type !== next.type) {
          return false;
        }
        if (!blockQuickEqual(prev, next)) {
          await editor.blocks.update(next.id as string, next.data, next.tunes);
        }
      }
      editor.blocks.delete(resolved.index);
      return true;
    }

    if (resolved.kind === "insert") {
      for (let i = 0; i < fromBlocks.length; i += 1) {
        const toIndex = i >= resolved.index ? i + 1 : i;
        const prev = fromBlocks[i]!;
        const next = toBlocks[toIndex]!;
        if (prev.type !== next.type) {
          return false;
        }
        if (!blockQuickEqual(prev, next)) {
          await editor.blocks.update(next.id as string, next.data, next.tunes);
        }
      }
      const added = toBlocks[resolved.index]!;
      editor.blocks.insert(added.type, added.data, undefined, resolved.index, false, false, added.id);
      return true;
    }
  } catch {
    return false;
  }

  return false;
}
