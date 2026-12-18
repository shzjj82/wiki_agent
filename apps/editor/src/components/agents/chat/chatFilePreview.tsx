import { createRoot, type Root } from "react-dom/client";
import type { ReactNode } from "react";
import { I18nextProvider } from "react-i18next";
import i18n from "@/i18n";
import { FileViewer } from "@/components/editor/file-viewer";
import { downloadTextAttachment, isSafePreviewUrl, type LocalAttachment } from "@/lib/ai/chat";
import { openImagePreview } from "@/components/editor/block-editor/tools/image/dom";
import type { AttachmentData } from "@/store/fileStore";
import "@/components/editor/file-viewer/preview.css";

let root: Root | null = null;
let host: HTMLDivElement | null = null;
let blobUrl = "";

export function chatFilePreviewOpen(): boolean {
  return Boolean(document.querySelector(".cdx-file-preview"));
}

export function closeChatFilePreview() {
  window.removeEventListener("keydown", onKey, true);
  root?.unmount();
  root = null;
  host?.remove();
  host = null;
  if (blobUrl) {
    URL.revokeObjectURL(blobUrl);
    blobUrl = "";
  }
}

function onKey(event: KeyboardEvent) {
  if (event.key === "Escape") {
    event.preventDefault();
    event.stopImmediatePropagation();
    closeChatFilePreview();
  }
}

function attachmentData(item: Extract<LocalAttachment, { kind: "text" }>, url: string): AttachmentData {
  return {
    fileId: url,
    name: item.name,
    size: item.file?.size ?? 0,
    mime: item.file?.type || "",
    source: "remote",
    url,
  };
}

function mount(node: ReactNode) {
  host = document.createElement("div");
  host.className = "cdx-file-preview";
  host.setAttribute("role", "dialog");
  host.setAttribute("aria-modal", "true");
  document.body.append(host);
  root = createRoot(host);
  root.render(<I18nextProvider i18n={i18n}>{node}</I18nextProvider>);
  window.addEventListener("keydown", onKey, true);
}

function TextPreview({ item }: { item: Extract<LocalAttachment, { kind: "text" }> }) {
  const closeLabel = i18n.t("attachment.close");
  const downloadLabel = i18n.t("attachment.download");
  return (
    <div className="cdx-file-preview-panel" onClick={(event) => event.stopPropagation()}>
      <header className="cdx-file-preview-head">
        <span className="min-w-0 flex-1 truncate text-sm font-semibold" title={item.name}>
          {item.name}
        </span>
        <button type="button" className="cdx-file-preview-action" onClick={() => downloadTextAttachment(item)}>
          {downloadLabel}
        </button>
        <button type="button" className="cdx-file-preview-action" aria-label={closeLabel} onClick={closeChatFilePreview}>
          {closeLabel}
        </button>
      </header>
      <pre className="cdx-file-preview-text">{item.text}</pre>
    </div>
  );
}

function openTextPreview(item: Extract<LocalAttachment, { kind: "text" }>) {
  mount(<TextPreview item={item} />);
  host?.addEventListener("click", closeChatFilePreview);
}

function openOriginalPreview(item: Extract<LocalAttachment, { kind: "text" }>, url: string) {
  const file = attachmentData(item, url);
  mount(
    <div className="cdx-file-preview-panel" onClick={(event) => event.stopPropagation()}>
      <FileViewer
        file={file}
        session={null}
        fill
        className="min-h-0 flex-1"
        onClose={closeChatFilePreview}
        onLoadError={() => {
          if (item.text.trim()) {
            closeChatFilePreview();
            openTextPreview(item);
          }
        }}
      />
    </div>,
  );
  host?.addEventListener("click", closeChatFilePreview);
}

/** 图片走原来的放大层；其它文件有原件就按文件预览，历史里没有原件时显示已读出的正文。 */
export function openChatAttachmentPreview(item: LocalAttachment) {
  if (item.kind === "image") {
    openImagePreview(item.url, item.name);
    return;
  }
  closeChatFilePreview();
  if (item.file) {
    blobUrl = URL.createObjectURL(item.file);
    openOriginalPreview(item, blobUrl);
    return;
  }
  const remote = item.url?.trim() ?? "";
  if (isSafePreviewUrl(remote)) {
    openOriginalPreview(item, remote);
    return;
  }
  openTextPreview(item);
}
