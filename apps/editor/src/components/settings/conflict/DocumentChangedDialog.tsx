import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, GitMerge, Loader2, RefreshCw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatVersionTime } from "@/lib/document/version";
import type { RemoteDocumentChange } from "@/hooks/usePageActions";

type Props = {
  change: RemoteDocumentChange | null;
  onReload: () => Promise<void>;
  onMerge: () => Promise<void>;
  onDismiss: () => void;
  onLeaveDeleted: () => Promise<void>;
};

/** 当前打开的文档被外部（AI / 其他窗口 / 团队成员）修改或删除时的即时提醒弹窗 */
export function DocumentChangedDialog({
  change,
  onReload,
  onMerge,
  onDismiss,
  onLeaveDeleted,
}: Props) {
  const { t, i18n } = useTranslation();
  const [busy, setBusy] = useState<"reload" | "merge" | "leave" | null>(null);

  const run = async (kind: "reload" | "merge" | "leave", fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(kind);
    try {
      await fn();
    } finally {
      setBusy(null);
    }
  };

  const deleted = change?.action === "deleted";
  const dirty = Boolean(change?.hasLocalChanges);
  const currentTime = change ? formatVersionTime(change.currentVersion, i18n.language) : "";
  const remoteTime = change ? formatVersionTime(change.remoteVersion, i18n.language) : "";

  return (
    <Dialog open={change !== null} onOpenChange={(open) => !open && !busy && onDismiss()}>
      <DialogContent
        className="sm:max-w-lg"
        onEscapeKeyDown={(event) => {
          if (busy) event.preventDefault();
        }}
        onInteractOutside={(event) => {
          // 防止误点外部直接关掉提醒后继续编辑覆盖新版本
          event.preventDefault();
        }}
      >
        {change ? (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                {deleted ? (
                  <Trash2 className="size-4 shrink-0 text-destructive" />
                ) : (
                  <AlertTriangle className="size-4 shrink-0 text-amber-500" />
                )}
                <span>
                  {deleted ? t("collab.remoteDeletedTitle") : t("collab.remoteChangedTitle")}
                </span>
              </DialogTitle>
              <DialogDescription className="leading-relaxed">
                {deleted
                  ? t("collab.remoteDeletedDescription", { title: change.title || t("common.untitled") })
                  : dirty
                    ? t("collab.remoteChangedDirtyDescription", { title: change.title || t("common.untitled") })
                    : t("collab.remoteChangedCleanDescription", { title: change.title || t("common.untitled") })}
              </DialogDescription>
            </DialogHeader>

            {!deleted ? (
              <div className="rounded-lg border border-border/70 bg-muted/40 px-3.5 py-2.5 text-xs text-muted-foreground space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span>{t("collab.currentVersion")}</span>
                  <span className="font-mono text-foreground/80">
                    {currentTime ? `${currentTime} · ` : ""}
                    {change.currentVersion || "-"}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span>{t("collab.latestVersion")}</span>
                  <span className="font-mono font-medium text-foreground">
                    {remoteTime ? `${remoteTime} · ` : ""}
                    {change.remoteVersion}
                  </span>
                </div>
              </div>
            ) : null}

            <DialogFooter className="gap-2 sm:gap-2">
              {deleted ? (
                <>
                  <Button type="button" variant="outline" disabled={busy !== null} onClick={onDismiss}>
                    {t("collab.stayOnPage")}
                  </Button>
                  <Button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => void run("leave", onLeaveDeleted)}
                  >
                    {busy === "leave" ? <Loader2 className="mr-1.5 size-3.5 animate-spin" /> : null}
                    {t("collab.leaveDeleted")}
                  </Button>
                </>
              ) : dirty ? (
                <>
                  <Button type="button" variant="ghost" disabled={busy !== null} onClick={onDismiss}>
                    {t("collab.handleLater")}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy !== null}
                    onClick={() => void run("reload", onReload)}
                  >
                    {busy === "reload" ? (
                      <Loader2 className="mr-1.5 size-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="mr-1.5 size-3.5" />
                    )}
                    {t("collab.discardAndReload")}
                  </Button>
                  <Button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => void run("merge", onMerge)}
                  >
                    {busy === "merge" ? (
                      <Loader2 className="mr-1.5 size-3.5 animate-spin" />
                    ) : (
                      <GitMerge className="mr-1.5 size-3.5" />
                    )}
                    {t("collab.compareAndMerge")}
                  </Button>
                </>
              ) : (
                <>
                  <Button type="button" variant="outline" disabled={busy !== null} onClick={onDismiss}>
                    {t("collab.keepCurrentForNow")}
                  </Button>
                  <Button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => void run("reload", onReload)}
                  >
                    {busy === "reload" ? (
                      <Loader2 className="mr-1.5 size-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="mr-1.5 size-3.5" />
                    )}
                    {t("collab.loadLatest")}
                  </Button>
                </>
              )}
            </DialogFooter>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
