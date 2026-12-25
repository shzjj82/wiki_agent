import type EditorJS from "@editorjs/editorjs";
import type { EditorJsBlock } from "@myblog/shared";

export const INSERT_CHUNK = 40;
const BULK_FLAG = "bulkInsert";
export const BULK_FLUSH_EVENT = "editor-bulk-flush";

export function chunkCount(length: number, size = INSERT_CHUNK): number {
  if (length <= 0) {
    return 0;
  }
  return Math.ceil(length / size);
}

export function yieldToUi(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => resolve());
      return;
    }
    setTimeout(resolve, 0);
  });
}

export function holderOfEditor(editor: EditorJS): HTMLElement | null {
  const index = Math.max(0, editor.blocks.getCurrentBlockIndex());
  const block = editor.blocks.getBlockByIndex(index) ?? editor.blocks.getBlockByIndex(0);
  const node = block?.holder as HTMLElement | undefined;
  return node?.closest(".notion-editor") ?? null;
}

export function isBulkInserting(holder: HTMLElement | null | undefined): boolean {
  return holder?.dataset[BULK_FLAG] === "1";
}

function beginBulkInsert(holder: HTMLElement | null) {
  if (holder) {
    holder.dataset[BULK_FLAG] = "1";
  }
}

function endBulkInsert(holder: HTMLElement | null) {
  if (!holder) {
    return;
  }
  delete holder.dataset[BULK_FLAG];
  holder.dispatchEvent(new Event(BULK_FLUSH_EVENT));
}

function outputBlocks(blocks: EditorJsBlock[]) {
  return blocks.map((block) => ({
    id: block.id,
    type: block.type,
    data: block.data,
  }));
}

async function renderMerged(editor: EditorJS, blocks: EditorJsBlock[], index: number): Promise<void> {
  const saved = await editor.save();
  const current = Array.isArray(saved?.blocks) ? saved.blocks : [];
  const at = Math.max(0, Math.min(index, current.length));
  await editor.blocks.render({
    blocks: [...current.slice(0, at), ...outputBlocks(blocks), ...current.slice(at)],
  });
}

/** 少量块分片插入；超长文档一次 render，避免逐批 insertMany 把页面拖死 */
export async function insertManyChunked(
  editor: EditorJS,
  blocks: EditorJsBlock[],
  index: number,
  holder?: HTMLElement | null,
): Promise<void> {
  if (!blocks.length) {
    return;
  }
  const root = holder ?? holderOfEditor(editor);
  beginBulkInsert(root);
  try {
    if (blocks.length > INSERT_CHUNK && typeof editor.save === "function" && typeof editor.blocks.render === "function") {
      await yieldToUi();
      await renderMerged(editor, blocks, index);
      return;
    }
    for (let offset = 0; offset < blocks.length; offset += INSERT_CHUNK) {
      const slice = blocks.slice(offset, offset + INSERT_CHUNK);
      editor.blocks.insertMany(slice, index + offset);
      if (offset + INSERT_CHUNK < blocks.length) {
        await yieldToUi();
      }
    }
  } finally {
    endBulkInsert(root);
  }
}
