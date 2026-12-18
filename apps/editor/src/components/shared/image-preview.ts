import "@/components/shared/file-viewer/preview.css";

export function imagePreviewOpen(): boolean {
  return Boolean(document.querySelector(".cdx-image-preview, .cdx-file-preview"));
}

export function openImagePreview(src: string, alt: string) {
  document.querySelector(".cdx-image-preview")?.remove();
  const overlay = document.createElement("div");
  overlay.className = "cdx-image-preview";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-label", alt || "image");
  const image = document.createElement("img");
  image.src = src;
  image.alt = alt;
  image.addEventListener("click", (event) => event.stopPropagation());
  overlay.append(image);
  const close = () => {
    overlay.remove();
    window.removeEventListener("keydown", onKey, true);
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopImmediatePropagation();
      close();
    }
  };
  overlay.addEventListener("click", close);
  window.addEventListener("keydown", onKey, true);
  document.body.append(overlay);
}
