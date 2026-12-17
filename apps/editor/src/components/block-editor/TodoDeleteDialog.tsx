import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { TFunction } from "i18next";

type Props = {
  name: string | null;
  t: TFunction;
  onAnswer: (ok: boolean) => void;
};

export function TodoDeleteDialog({ name, t, onAnswer }: Props) {
  return (
    <Dialog open={name !== null} onOpenChange={(open) => !open && onAnswer(false)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("todo.removeTitle")}</DialogTitle>
          <DialogDescription>{t("todo.removeConfirm", { name: name ?? "" })}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onAnswer(false)}>
            {t("common.cancel")}
          </Button>
          <Button type="button" className="bg-destructive text-white hover:bg-destructive/90" onClick={() => onAnswer(true)}>
            {t("common.delete")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
