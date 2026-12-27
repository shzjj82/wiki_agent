import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { copyText } from "@/lib/clipboard";
import { createShare, createShareToken, listShares, sharePageUrl, type ShareLink } from "@/store/shareStore";
import { rememberShare } from "@/store/shareMemory";
import type { RemoteSession } from "@/store/remoteStore";

const EXPIRY = [
  { id: "day", seconds: 86_400 },
  { id: "week", seconds: 7 * 86_400 },
  { id: "month", seconds: 30 * 86_400 },
] as const;

type ExpiryId = (typeof EXPIRY)[number]["id"];

function alive(link: ShareLink): boolean {
  if (!link.expiresAt) return true;
  const end = Date.parse(link.expiresAt);
  return Number.isNaN(end) || end >= Date.now();
}

export function ShareDialog({
  session,
  pageId,
  title,
  onClose,
  onShared,
}: {
  session: RemoteSession;
  pageId: string;
  title: string;
  onClose: () => void;
  onShared?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const [expiry, setExpiry] = useState<ExpiryId>("week");
  /** 服务端确认创建之后才有值；在那之前不展示任何地址 */
  const [created, setCreated] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState<string | null>(null);
  const [links, setLinks] = useState<ShareLink[]>([]);

  useEffect(() => {
    let stale = false;
    listShares(session, pageId)
      .then((rows) => {
        if (!stale) setLinks(rows.filter(alive));
      })
      // 历史链接读不到时不挡住新建
      .catch(() => undefined);
    return () => {
      stale = true;
    };
  }, [session, pageId]);

  function pickExpiry(id: ExpiryId) {
    if (busy || id === expiry) return;
    setExpiry(id);
    setCreated(null);
    setCopied(null);
    setError("");
  }

  async function copy(token: string) {
    if (await copyText(sharePageUrl(token))) {
      setCopied(token);
      setError("");
    } else {
      setError(t("share.copyFailed"));
    }
  }

  async function create() {
    setError("");
    setBusy(true);
    try {
      const seconds = EXPIRY.find((item) => item.id === expiry)?.seconds ?? 7 * 86_400;
      const next = await createShare(session, { pageId, expiresIn: seconds, token: createShareToken() });
      rememberShare({ token: next.token, pageId, title: next.title || title, expiresAt: next.expiresAt });
      onShared?.();
      setCreated(next.token);
      setCopied(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("share.failed"));
    } finally {
      setBusy(false);
    }
  }

  function until(link: ShareLink): string {
    const end = link.expiresAt ? Date.parse(link.expiresAt) : Number.NaN;
    if (Number.isNaN(end)) return t("share.noExpiry");
    return t("share.until", { time: new Date(end).toLocaleDateString(i18n.language) });
  }

  const earlier = links.filter((link) => link.token !== created);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] w-full min-w-0 overflow-x-hidden overflow-y-auto sm:max-w-md">
        <DialogHeader className="min-w-0">
          <DialogTitle className="break-words">{t("share.title")}</DialogTitle>
          <DialogDescription className="break-words">
            {title}
            {" · "}
            {t("share.description")}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">{t("share.expiry")}</p>
          <div className="flex flex-wrap gap-2">
            {EXPIRY.map((item) => (
              <Button key={item.id} type="button" size="sm" variant={expiry === item.id ? "default" : "outline"} aria-pressed={expiry === item.id} disabled={busy} onClick={() => pickExpiry(item.id)}>
                {t(`share.${item.id}`)}
              </Button>
            ))}
          </div>
        </div>
        {created ? (
          <div className="flex min-w-0 items-end gap-2">
            <p className="min-w-0 flex-1 rounded-md border border-border px-2.5 py-1.5 text-xs leading-5 break-all select-all">{sharePageUrl(created)}</p>
            <Button type="button" className="shrink-0" onClick={() => void copy(created)}>
              {copied === created ? t("share.copied") : t("share.copy")}
            </Button>
          </div>
        ) : (
          <Button type="button" className="w-full" onClick={() => void create()} disabled={busy}>
            {busy ? t("share.creating") : t("share.create")}
          </Button>
        )}
        <p className="text-xs leading-5 text-muted-foreground">{t("share.keepsValid")}</p>
        {error ? <p role="alert" className="min-w-0 break-words text-sm text-destructive">{error}</p> : null}
        {earlier.length > 0 ? (
          <div className="min-w-0 space-y-1.5">
            <p className="text-xs text-muted-foreground">{t("share.existing")}</p>
            <ul className="max-h-40 space-y-1 overflow-y-auto">
              {earlier.map((link) => (
                <li key={link.token} className="flex min-w-0 items-center gap-2 text-xs">
                  <span className="min-w-0 flex-1 truncate" title={sharePageUrl(link.token)}>{sharePageUrl(link.token)}</span>
                  <span className="shrink-0 text-muted-foreground">{until(link)}</span>
                  <Button type="button" size="xs" variant="ghost" className="shrink-0" onClick={() => void copy(link.token)}>
                    {copied === link.token ? t("share.copied") : t("share.copy")}
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <div className="flex justify-end">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            {t("preferences.close")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
