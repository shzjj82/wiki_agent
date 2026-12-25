import { useEffect, useRef, useState, type MutableRefObject, type RefObject } from "react";
import type EditorJS from "@editorjs/editorjs";
import type { TFunction } from "i18next";
import { recognizeImageUrls } from "@/lib/ai/client";
import { aiErrorMessage } from "@/lib/ai/chat";
import { isImportImage } from "@/lib/document/fileKinds";
import type { AttachmentData } from "@/store/fileStore";
import type { ImagePasteAsk } from "./ImagePasteDialog";
import { ocrPlainText } from "./imagePaste";
import { insertPastedImages, insertPastedText, pastePlace, type PastePlace } from "./paste";

type ImagePasteState = ImagePasteAsk & { place: PastePlace };

type Options = {
  t: TFunction;
  editorInstanceRef: RefObject<EditorJS | null>;
  onUploadRef: MutableRefObject<((file: File) => Promise<AttachmentData>) | undefined>;
  onUploadErrorRef: MutableRefObject<((message: string) => void) | undefined>;
  importImages?: { files: File[]; nonce: number } | null;
};

export function useImagePaste({ t, editorInstanceRef, onUploadRef, onUploadErrorRef, importImages }: Options) {
  const [imagePaste, setImagePaste] = useState<ImagePasteState | null>(null);
  const imagePasteRef = useRef(imagePaste);
  imagePasteRef.current = imagePaste;
  const onImagePasteRef = useRef<(files: File[], place: PastePlace) => void>(() => {});
  const seenImages = useRef(0);

  function openImagePaste(files: File[], place: PastePlace) {
    if (imagePasteRef.current || files.length === 0) {
      return;
    }
    const previewUrl = URL.createObjectURL(files[0]!);
    const next: ImagePasteState = { files, place, previewUrl, busy: false, busyFormat: null, error: "" };
    imagePasteRef.current = next;
    setImagePaste(next);
  }
  onImagePasteRef.current = openImagePaste;

  useEffect(() => {
    if (!importImages || importImages.nonce === seenImages.current) {
      return;
    }
    seenImages.current = importImages.nonce;
    const editor = editorInstanceRef.current;
    const images = importImages.files.filter(isImportImage);
    if (!editor || !images.length) {
      return;
    }
    openImagePaste(images, pastePlace(editor));
  }, [importImages, editorInstanceRef]);

  function closeImagePaste() {
    const current = imagePasteRef.current;
    if (!current || current.busy) {
      return;
    }
    URL.revokeObjectURL(current.previewUrl);
    imagePasteRef.current = null;
    setImagePaste(null);
  }

  function imagePasteError(error: unknown): string {
    const code = error instanceof Error ? error.message : "";
    if (code === "UNAUTHORIZED") {
      return t("imagePaste.needsLogin");
    }
    if (code === "OCR_NEEDS_REMOTE") {
      return t("imagePaste.needsRemote");
    }
    if (code === "AI_OCR_NOT_CONFIGURED") {
      return t("imagePaste.notConfigured");
    }
    if (code === "OCR_TIMEOUT" || code === "AI_TIMEOUT") {
      return t("imagePaste.timeout");
    }
    if (code === "OCR_EMPTY") {
      return t("imagePaste.empty");
    }
    const text = code ? aiErrorMessage(code) : "";
    return text || t("imagePaste.failed");
  }

  async function importPastedImage() {
    const ask = imagePasteRef.current;
    const editor = editorInstanceRef.current;
    const upload = onUploadRef.current;
    if (!ask || ask.busy) {
      return;
    }
    closeImagePaste();
    if (!editor || !upload) {
      return;
    }
    try {
      await insertPastedImages(editor, ask.files, upload, () => editorInstanceRef.current === editor, ask.place);
    } catch (error) {
      onUploadErrorRef.current?.(error instanceof Error ? error.message : t("attachment.uploadFailed"));
    }
  }

  async function importPastedText(format: "plain" | "markdown") {
    const ask = imagePasteRef.current;
    const editor = editorInstanceRef.current;
    const upload = onUploadRef.current;
    if (!ask || ask.busy || !editor || !upload) {
      return;
    }
    if (ask.files.length > 9) {
      const error = t("imagePaste.tooMany", { count: 9 });
      const next = { ...ask, error };
      imagePasteRef.current = next;
      setImagePaste(next);
      return;
    }
    const pending = { ...ask, busy: true, busyFormat: format, error: "" };
    imagePasteRef.current = pending;
    setImagePaste(pending);
    try {
      const urls: string[] = [];
      for (const file of ask.files) {
        const uploaded = await upload(file);
        const url = uploaded.url ?? "";
        if (!/^https?:\/\//i.test(url)) {
          throw new Error("OCR_NEEDS_REMOTE");
        }
        urls.push(url);
      }
      const text = ocrPlainText(await recognizeImageUrls(urls, format));
      if (editorInstanceRef.current !== editor) {
        URL.revokeObjectURL(ask.previewUrl);
        return;
      }
      await insertPastedText(editor, text, ask.place, format);
      URL.revokeObjectURL(ask.previewUrl);
      imagePasteRef.current = null;
      setImagePaste(null);
    } catch (error) {
      const current = imagePasteRef.current;
      if (!current || current.previewUrl !== ask.previewUrl) {
        return;
      }
      const next = { ...current, busy: false, error: imagePasteError(error) };
      imagePasteRef.current = next;
      setImagePaste(next);
    }
  }

  return {
    imagePaste,
    onImagePasteRef,
    closeImagePaste,
    importPastedImage,
    importPastedText,
  };
}
