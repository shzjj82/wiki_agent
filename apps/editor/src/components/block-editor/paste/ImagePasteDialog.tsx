import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { TFunction } from "i18next";

export type ImagePasteAsk = {
  files: File[];
  previewUrl: string;
  busy: boolean;
  busyFormat: "plain" | "markdown" | null;
  error: string;
};

type Props = {
  ask: ImagePasteAsk | null;
  t: TFunction;
  onClose: () => void;
  onAsImage: () => void;
  onAsText: (format: "plain" | "markdown") => void;
};

export function ImagePasteDialog({ ask, t, onClose, onAsImage, onAsText }: Props) {
  return (
    <Dialog
      open={ask !== null}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <DialogContent
        className="sm:max-w-xl max-h-[min(92dvh,44rem)] overflow-y-auto"
        onEscapeKeyDown={(event) => {
          if (ask?.busy) {
            event.preventDefault();
          }
        }}
        onPointerDownOutside={(event) => {
          if (ask?.busy) {
            event.preventDefault();
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>{t("imagePaste.title")}</DialogTitle>
          <DialogDescription>
            {ask && ask.files.length > 1 ? t("imagePaste.descriptionMany", { count: ask.files.length }) : t("imagePaste.description")}
          </DialogDescription>
        </DialogHeader>
        {ask ? <img src={ask.previewUrl} alt="" className="max-h-[min(48vh,26rem)] w-full rounded-lg bg-muted object-contain" /> : null}
        {ask?.error ? <p className="text-destructive text-xs">{ask.error}</p> : null}
        <DialogFooter className="flex-col items-stretch">
          <Button type="button" disabled={ask?.busy} onClick={onAsImage}>
            {t("imagePaste.asImage")}
          </Button>
          <Button type="button" variant="outline" disabled={ask?.busy} onClick={() => onAsText("plain")}>
            {ask?.busy && ask.busyFormat === "plain" ? t("imagePaste.recognizing") : t("imagePaste.asText")}
          </Button>
          <Button type="button" variant="outline" disabled={ask?.busy} onClick={() => onAsText("markdown")}>
            {ask?.busy && ask.busyFormat === "markdown" ? t("imagePaste.recognizing") : t("imagePaste.asFormatted")}
          </Button>
          <Button type="button" variant="ghost" disabled={ask?.busy} onClick={onClose}>
            {t("common.cancel")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
