import type EditorJS from "@editorjs/editorjs";
import type { AttachmentData } from "@/store/fileStore";
import { htmlToBlocks } from "@/lib/document/htmlToBlocks";
import { isImageFile } from "@/lib/document/fileKinds";
import { insertManyChunked } from "@/lib/document/insertChunks";
import { blocksFromPaste, isLargePaste, isMarkdownFileName, looksLikeDetailsHtml, looksLikeMarkdown } from "@/lib/document/pasteBlocks";
import {
  sanitizeCopiedHtml,
  sanitizeCopiedText,
  sanitizeSelectionClipboard,
} from "./clipboardSanitize";
import { ocrBlocks, type OcrFormat, type PastePlace } from "./imagePaste";
import { imageBlockData } from "../tools/ImageBlockTool";

export type { PastePlace };

export function pastePlace(editor: EditorJS): PastePlace {
  const current = editor.blocks.getCurrentBlockIndex();
  const block = current >= 0 ? editor.blocks.getBlockByIndex(current) : undefined;
  const replace = Boolean(block?.isEmpty) && block?.name !== "header" && block?.name !== "table";
  const index = current < 0 ? editor.blocks.getBlocksCount() : replace ? current : current + 1;
  return { index, replaceId: replace && block ? block.id : null };
}

function imageFilesFromClipboard(data: DataTransfer): File[] {
  const files = Array.from(data.files).filter(isImageFile);
  if (files.length > 0) {
    return files;
  }
  const fromItems: File[] = [];
  for (const item of Array.from(data.items)) {
    if (item.kind !== "file") {
      continue;
    }
    const file = item.getAsFile();
    if (file && isImageFile(file)) {
      fromItems.push(file);
    }
  }
  return fromItems;
}

export async function insertPastedImages(
  editor: EditorJS,
  files: File[],
  upload: (file: File) => Promise<AttachmentData>,
  isAlive: () => boolean,
  place: PastePlace,
) {
  let index = place.index;
  let replaceNext = Boolean(place.replaceId);
  for (const file of files) {
    if (!isAlive()) {
      return;
    }
    const uploaded = await upload(file);
    if (!isAlive()) {
      return;
    }
    editor.blocks.insert("image", imageBlockData(uploaded), {}, index, false, replaceNext);
    replaceNext = false;
    index += 1;
  }
  try {
    editor.caret.setToBlock(Math.max(place.index, index - 1), "end");
  } catch {
    /* 光标放不回去就算了 */
  }
}

export async function insertPastedText(editor: EditorJS, text: string, place: PastePlace, format: OcrFormat = "plain") {
  const blocks = ocrBlocks(text, format);
  if (!blocks.length) {
    throw new Error("OCR_EMPTY");
  }
  await insertManyChunked(editor, blocks, place.index);
  if (place.replaceId) {
    const stale = editor.blocks.getBlockIndex(place.replaceId);
    if (stale >= 0) {
      editor.blocks.delete(stale);
    }
  }
  try {
    editor.caret.setToBlock(place.index + blocks.length - 1, "end");
  } catch {
    /* 光标放不回去就算了 */
  }
}

function clipboardFiles(data: DataTransfer): File[] {
  const files = Array.from(data.files);
  if (files.length > 0) {
    return files;
  }
  const fromItems: File[] = [];
  for (const item of Array.from(data.items)) {
    if (item.kind !== "file") {
      continue;
    }
    const file = item.getAsFile();
    if (file) {
      fromItems.push(file);
    }
  }
  return fromItems;
}

function markdownFilesFromClipboard(data: DataTransfer): File[] {
  return clipboardFiles(data).filter((file) => isMarkdownFileName(file.name));
}

async function insertConvertedPaste(
  editor: EditorJS,
  holder: HTMLElement,
  blocks: ReturnType<typeof blocksFromPaste>,
  isAlive: () => boolean,
) {
  if (!blocks.length || !isAlive()) {
    return;
  }
  let current = editor.blocks.getCurrentBlockIndex();
  if (current < 0) {
    const only = editor.blocks.getBlocksCount() === 1 ? editor.blocks.getBlockByIndex(0) : undefined;
    current = only?.isEmpty && only.name !== "table" ? 0 : editor.blocks.getBlocksCount();
  }
  const block = current >= 0 && current < editor.blocks.getBlocksCount() ? editor.blocks.getBlockByIndex(current) : undefined;
  const replace = Boolean(block?.isEmpty) && block?.name !== "table";
  const at = !block ? editor.blocks.getBlocksCount() : replace ? current : current + 1;
  await insertManyChunked(editor, blocks, at, holder);
  if (!isAlive()) {
    return;
  }
  if (replace && block) {
    const stale = editor.blocks.getBlockIndex(block.id);
    if (stale >= 0) {
      editor.blocks.delete(stale);
    }
  }
  try {
    editor.caret.setToBlock(at + blocks.length - 1, "end");
  } catch {
    /* 光标放不回去就算了 */
  }
}

type PasteOptions = {
  isAlive: () => boolean;
  isReadOnly: () => boolean;
  onImagePaste: (files: File[], place: PastePlace) => void;
};

function writeSanitizedClipboard(event: ClipboardEvent, holder: HTMLElement) {
  const data = event.clipboardData;
  const selection = window.getSelection();
  if (!data || !selection || selection.rangeCount === 0 || selection.isCollapsed) {
    return;
  }
  if (!selection.anchorNode || !holder.contains(selection.anchorNode)) {
    return;
  }
  const target = event.target instanceof Element ? event.target : null;
  if (target?.closest("input, textarea")) {
    return;
  }
  const { text, html, changed } = sanitizeSelectionClipboard(selection);
  if (!changed) {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  data.setData("text/plain", text);
  if (html) {
    data.setData("text/html", html);
  }
}

/** 粘贴图片先交给页面选择；粘贴富文本 HTML 拆成多个块。复制时去掉 Windows 会变成空格的占位符。 */
export function bindPaste(holder: HTMLElement, editor: EditorJS, options: PasteOptions): () => void {
  const onCopy = (event: ClipboardEvent) => writeSanitizedClipboard(event, holder);
  const onPaste = (event: ClipboardEvent) => {
    const data = event.clipboardData;
    const target = event.target instanceof Element ? event.target : null;
    if (!data || data.types.includes("application/x-editor-js")) {
      return;
    }
    const images = imageFilesFromClipboard(data);
    if (images.length > 0) {
      if (options.isReadOnly() || target?.closest(".tc-table, input, textarea")) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      options.onImagePaste(images, pastePlace(editor));
      return;
    }
    const markdownFiles = markdownFilesFromClipboard(data);
    if (markdownFiles.length > 0) {
      if (options.isReadOnly() || target?.closest(".tc-table, input, textarea")) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      void (async () => {
        const parts = await Promise.all(markdownFiles.map((file) => file.text()));
        const blocks = parts.flatMap((part) => blocksFromPaste(part, true));
        await insertConvertedPaste(editor, holder, blocks, options.isAlive);
      })();
      return;
    }
    if (clipboardFiles(data).length > 0) {
      return;
    }
    const inBlock = Boolean(target?.closest(".ce-block"));
    const inEditor = inBlock || Boolean(target && holder.contains(target));
    if (!inEditor || target?.closest(".tc-table, .cdx-quote__caption, .cdx-toggle, input, textarea")) {
      return;
    }
    const html = data.getData("text/html");
    const text = data.getData("text/plain");
    const cleanHtml = html ? sanitizeCopiedHtml(html) : "";
    const cleanText = sanitizeCopiedText(text);
    if (inBlock && cleanHtml) {
      const blocks = htmlToBlocks(cleanHtml);
      if (blocks.length > 0 && !(blocks.length === 1 && blocks[0].type === "paragraph")) {
        event.preventDefault();
        event.stopPropagation();
        void insertConvertedPaste(editor, holder, blocks, options.isAlive);
        return;
      }
    }
    if (options.isReadOnly()) {
      return;
    }
    if (inBlock && cleanText && looksLikeDetailsHtml(cleanText)) {
      event.preventDefault();
      event.stopPropagation();
      void insertConvertedPaste(editor, holder, blocksFromPaste(cleanText, true), options.isAlive);
      return;
    }
    // 超长 Markdown / 正文如果交给 Editor.js，会按行同步拆成大量块，页面会卡死
    if (cleanText && isLargePaste(cleanText)) {
      event.preventDefault();
      event.stopPropagation();
      void insertConvertedPaste(editor, holder, blocksFromPaste(cleanText, looksLikeMarkdown(cleanText)), options.isAlive);
      return;
    }
    if (html && cleanHtml !== html) {
      event.preventDefault();
      event.stopPropagation();
      document.execCommand("insertHTML", false, cleanHtml);
      return;
    }
    if (!html && cleanText !== text) {
      event.preventDefault();
      event.stopPropagation();
      document.execCommand("insertText", false, cleanText);
    }
  };
  holder.addEventListener("copy", onCopy, true);
  holder.addEventListener("cut", onCopy, true);
  holder.addEventListener("paste", onPaste, true);
  return () => {
    holder.removeEventListener("copy", onCopy, true);
    holder.removeEventListener("cut", onCopy, true);
    holder.removeEventListener("paste", onPaste, true);
  };
}
