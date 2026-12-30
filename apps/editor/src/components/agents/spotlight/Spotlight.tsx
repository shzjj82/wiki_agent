import { Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { SpotlightCommandList, type SpotlightCommandItem } from "./SpotlightCommandList";
import { searchDocs, type SearchDoc } from "@/lib/document/search";
import { pageTitle } from "@/i18n";
import { useTranslation } from "react-i18next";
import { useVisualViewport } from "@/hooks/useKeyboardInset";
import { imagePreviewOpen } from "@/components/shared/image-preview";
import "./spotlight.css";

export type SpotlightAction = {
  id: string;
  title: string;
  subtitle?: string;
  keywords?: string;
  icon?: "search" | "book";
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  actions: SpotlightAction[];
  /** 用户输入检索词后再加载全文索引，返回的文档用来检索页面标题和正文 */
  loadPages?: () => Promise<SearchDoc[]>;
  /** 选中页面结果时带上检索词，用来在页面里定位命中位置 */
  onOpenPage?: (id: string, query: string) => void;
  /** 「问知识库」关掉命令面板，交给外侧栏 */
  onAskWiki?: () => void;
  /** 「工作」交给工作台，不进入 Spotlight 聊天 */
  onAskWork?: () => void;
};

function matchAction(action: SpotlightAction, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) {
    return true;
  }
  const hay = `${action.title} ${action.subtitle ?? ""} ${action.keywords ?? ""}`.toLowerCase();
  return q.split(/\s+/).every((part) => hay.includes(part));
}

function highlight(text: string, query: string): ReactNode {
  const term = query.trim().split(/\s+/).find(Boolean);
  if (!term) {
    return text;
  }
  const index = text.toLocaleLowerCase().indexOf(term.toLocaleLowerCase());
  if (index < 0) {
    return text;
  }
  return (
    <>
      {text.slice(0, index)}
      <mark>{text.slice(index, index + term.length)}</mark>
      {text.slice(index + term.length)}
    </>
  );
}

/** 全局搜索：命令、标题命中和正文命中分开列出 */
export function EditorSpotlight({ open, onOpenChange, actions, loadPages, onOpenPage, onAskWiki, onAskWork }: Props) {
  const { t } = useTranslation();
  const viewport = useVisualViewport();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [pages, setPages] = useState<SearchDoc[] | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const filtered = useMemo<SpotlightCommandItem[]>(() => {
    const commands = actions
      .filter((item) => matchAction(item, query))
      .map((item) => ({
        id: item.id,
        kind: "action" as const,
        title: item.title,
        subtitle: item.subtitle,
        icon: item.icon,
      }));
    const hits = pages ? searchDocs(pages, query) : [];
    return [
      ...commands,
      ...hits.map((hit) => ({
        id: hit.id,
        kind: hit.match,
        title: hit.match === "title" ? highlight(pageTitle(hit.title), query) : pageTitle(hit.title),
        subtitle: hit.snippet ? (
          <>
            {hit.snippet.before}
            <mark>{hit.snippet.match}</mark>
            {hit.snippet.after}
          </>
        ) : undefined,
      })),
    ];
  }, [actions, pages, query]);

  const closeAll = () => {
    setQuery("");
    setActive(0);
    onOpenChange(false);
  };

  const choose = (item: SpotlightCommandItem) => {
    if (item.kind === "title" || item.kind === "content") {
      const text = query;
      closeAll();
      onOpenPage?.(item.id, text);
      return;
    }
    if (item.id === "wiki-ask") {
      closeAll();
      onAskWiki?.();
      return;
    }
    if (item.id === "work-desk") {
      closeAll();
      onAskWork?.();
    }
  };

  useEffect(() => {
    const q = query.trim();
    if (!open || !loadPages || !q) {
      if (!q) {
        setPages(null);
      }
      return;
    }
    let alive = true;
    const timer = window.setTimeout(() => {
      void loadPages()
        .then((docs) => alive && setPages(docs))
        .catch(() => alive && setPages([]));
    }, 200);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [open, query, loadPages]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setActive(0);
      return;
    }
    setQuery("");
    setActive(0);
    window.setTimeout(() => searchRef.current?.focus({ preventScroll: true }), 30);
  }, [open]);

  useEffect(() => {
    setActive((prev) => (filtered.length ? Math.min(prev, filtered.length - 1) : 0));
  }, [filtered.length]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") {
        return;
      }
      if (imagePreviewOpen()) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      closeAll();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) {
    return null;
  }

  return createPortal(
    <div
      className="spotlight-root"
      role="presentation"
      style={{
        top: viewport.top,
        height: viewport.height,
        paddingBottom: viewport.keyboardOpen ? "8px" : undefined,
      }}
    >
      <button type="button" className="spotlight-scrim" aria-label={t("spotlight.closeCommandPalette")} onClick={closeAll} />
      <div className="spotlight-panel" role="dialog" aria-label={t("spotlight.commandPalette")}>
        <div className="spotlight-search">
          <Search size={18} className="spotlight-search-icon" aria-hidden />
          <input
            ref={searchRef}
            className="spotlight-input"
            value={query}
            placeholder={t("spotlight.searchPlaceholder")}
            aria-label={t("spotlight.searchLabel")}
            onChange={(e) => setQuery(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) {
                return;
              }
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActive((prev) => (filtered.length ? (prev + 1) % filtered.length : 0));
                return;
              }
              if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive((prev) => (filtered.length ? (prev - 1 + filtered.length) % filtered.length : 0));
                return;
              }
              if (e.key === "Enter") {
                const item = filtered[active];
                if (!item) {
                  return;
                }
                e.preventDefault();
                choose(item);
              }
            }}
          />
          <div className="spotlight-search-end">
            <kbd className="spotlight-kbd">esc</kbd>
            <button type="button" className="spotlight-close" aria-label={t("spotlight.close")} onClick={closeAll}>
              <X size={14} />
            </button>
          </div>
        </div>
        <SpotlightCommandList
          items={filtered}
          active={active}
          loading={Boolean(loadPages) && pages === null && query.trim().length > 0}
          onActiveChange={setActive}
          onSelect={choose}
        />
      </div>
    </div>,
    document.body,
  );
}
