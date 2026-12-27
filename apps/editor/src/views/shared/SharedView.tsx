import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { ChevronLeft } from "lucide-react";
import type { EditorJsDocument } from "@myblog/shared";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router";
import { BlockEditor } from "@/components/editor/block-editor";
import { SoftScrollbar } from "@/components/shared/soft-scrollbar";
import { Button } from "@/components/ui/button";
import { useVisualViewport } from "@/hooks/useKeyboardInset";
import { useIsMobile } from "@/hooks/useMediaQuery";
import { ShareAccess } from "@/views/shared/ShareAccess";
import type { AttachmentData } from "@/store/fileStore";
import { ShareRequestError, viewShare, type SharedPageNode, type SharedPageView } from "@/store/shareStore";
import { hideBootSplash } from "@/lib/bootSplash";

const iconProps = { size: 16 };
const FileViewer = lazy(() => import("@/components/shared/file-viewer").then((m) => ({ default: m.FileViewer })));

type SharePage = {
  id: string;
  title: string;
  parentId: string | null;
  body: EditorJsDocument;
};

function formatDay(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso.slice(0, 10);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}/${month}/${day}`;
}

function flattenShare(node: SharedPageNode, parentId: string | null, out: SharePage[], seq: { n: number }) {
  const id = node.id?.trim() || `share-${seq.n++}`;
  out.push({ id, title: node.title, parentId, body: node.body });
  for (const child of node.children ?? []) flattenShare(child, id, out, seq);
}

const SHARE_TOKEN = /^[A-Za-z0-9_-]+$/;

export function SharedView() {
  const raw = useParams().token ?? "";
  const token = SHARE_TOKEN.test(raw) ? raw : "";
  const { t } = useTranslation();
  const isMobile = useIsMobile();
  const viewport = useVisualViewport();
  const [page, setPage] = useState<SharedPageView | null>(null);
  const [failure, setFailure] = useState<"missing" | "network" | null>(null);
  const [round, setRound] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [viewing, setViewing] = useState<AttachmentData | null>(null);

  useEffect(() => {
    hideBootSplash();
  }, []);

  useEffect(() => {
    let gone = false;
    setPage(null);
    setSelectedId(null);
    setViewing(null);
    setFailure(token ? null : "missing");
    if (!token) {
      return;
    }
    void viewShare(token)
      .then((next) => {
        if (!gone) setPage(next);
      })
      .catch((err: unknown) => {
        if (!gone) setFailure(err instanceof ShareRequestError && err.answered ? "missing" : "network");
      });
    return () => {
      gone = true;
    };
  }, [token, round]);

  const pages = useMemo(() => {
    if (!page) return [];
    const out: SharePage[] = [];
    flattenShare({ id: page.id, title: page.title, body: page.body, children: page.children ?? [] }, null, out, { n: 0 });
    return out;
  }, [page]);
  const current = pages.find((item) => item.id === selectedId) ?? pages[0] ?? null;
  const parent = current?.parentId ? pages.find((item) => item.id === current.parentId) : null;

  useEffect(() => {
    if (pages[0] && !pages.some((item) => item.id === selectedId)) setSelectedId(pages[0].id);
  }, [pages, selectedId]);

  useEffect(() => {
    const previous = document.title;
    if (current?.title) document.title = current.title;
    return () => {
      document.title = previous;
    };
  }, [current?.title]);

  const when = page ? formatDay(page.sharedAt) : "";
  const until = page?.expiresAt ? formatDay(page.expiresAt) : "";
  const byline = page
    ? page.sharedBy
      ? t("share.sharedBy", { name: page.sharedBy, time: when })
      : t("share.sharedAt", { time: when })
    : "";

  function openPage(id: string) {
    if (!pages.some((item) => item.id === id)) return;
    setSelectedId(id);
    setViewing(null);
  }

  if (failure) {
    const network = failure === "network";
    return (
      <main className="flex min-h-svh items-center justify-center bg-background px-6 text-foreground">
        <div className="max-w-md space-y-2">
          <h1 className="break-words text-2xl font-semibold">{t(network ? "share.networkTitle" : "share.unavailableTitle")}</h1>
          <p className="break-words text-muted-foreground">{t(network ? "share.network" : "share.unavailable")}</p>
          {network ? (
            <Button type="button" variant="outline" onClick={() => setRound((n) => n + 1)}>
              {t("common.retry")}
            </Button>
          ) : null}
        </div>
      </main>
    );
  }

  return (
    <div
      className="fixed inset-x-0 flex flex-col overflow-hidden bg-background text-foreground"
      style={{ top: viewport.top, height: viewport.height }}
    >
      <header
        className="flex shrink-0 items-center gap-2 border-b border-border/60 px-3 pt-2 pb-1 text-xs text-muted-foreground md:border-b-0 md:px-6 md:pt-3 md:pb-0"
        style={
          isMobile
            ? {
                paddingTop: "max(0.5rem, env(safe-area-inset-top))",
                paddingLeft: "max(0.75rem, env(safe-area-inset-left))",
                paddingRight: "max(0.75rem, env(safe-area-inset-right))",
                touchAction: "none",
              }
            : undefined
        }
      >
        {parent ? (
          <Button type="button" variant="ghost" size="sm" className="max-w-[40%] shrink-0" onClick={() => openPage(parent.id)}>
            <ChevronLeft {...iconProps} />
            <span className="truncate">{parent.title}</span>
          </Button>
        ) : null}
        <span className="min-w-0 flex-1 truncate">
          {page ? `${byline}${until ? ` · ${t("share.until", { time: until })}` : ` · ${t("share.noExpiry")}`}` : t("share.loading")}
        </span>
        {page ? <ShareAccess token={token} /> : null}
      </header>
      {current ? (
        <SoftScrollbar className="min-h-0 flex-1" jumpToBottomLabel={t("common.scrollToBottom")}>
          <BlockEditor
            key={current.id}
            doc={current.body}
            pageId={current.id}
            readOnly
            snapshot
            onChange={() => undefined}
            onOpenPage={openPage}
            onOpenFile={(file) => setViewing(file)}
            resolvePageTitle={(id) => pages.find((item) => item.id === id)?.title}
            linkPages={pages}
          />
        </SoftScrollbar>
      ) : (
        <p className="px-6 py-8 text-muted-foreground">{t("share.loading")}</p>
      )}
      {viewing ? (
        <Suspense fallback={null}>
          <FileViewer
            key={viewing.fileId}
            file={viewing}
            session={null}
            className="file-viewer-drawer fixed top-0 right-0 bottom-0 z-40 shadow-[-12px_0_32px_rgb(0_0_0/0.08)]"
            onClose={() => setViewing(null)}
          />
        </Suspense>
      ) : null}
    </div>
  );
}
