import { useState, type MutableRefObject, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { CircleArrowUp, Search, Settings, Users, X } from "lucide-react";
import { AppSettings } from "@/components/settings/app";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NotifyBell } from "@/components/editor/notify";
import { SidebarSections } from "@/components/editor/sections";
import { cn } from "@/lib/utils";
import type { ExportFormat } from "@/lib/document/export";
import type { NotifyTodo } from "@/store/notifyStore";
import type { PageNode } from "@/store/localStore";
import type { RemoteSession } from "@/store/remoteStore";
import type { TeamInfo } from "@/store/teamStore";

const iconProps = { size: 16 };
const SIDEBAR_WIDTH_KEY = "editor:sidebar-width";
const SIDEBAR_MIN = 200;
const SIDEBAR_MAX = 480;

export function readSidebarWidth(): number {
  const raw = Number(localStorage.getItem(SIDEBAR_WIDTH_KEY));
  if (!Number.isFinite(raw)) {
    return 260;
  }
  return Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, raw));
}

type Props = {
  isMobile: boolean;
  open: boolean;
  widthRef: MutableRefObject<number>;
  onWidth: (width: number) => void;
  onClose: () => void;
  query: string;
  onQuery: (query: string) => void;
  nodes: PageNode[];
  pagesLoading: boolean;
  teams: TeamInfo[];
  sidebarQuery: string;
  selectedId?: string;
  shareEpoch: number;
  session: RemoteSession | null;
  canCreateInTeam: (teamId: string) => boolean;
  onCreateInSection: (teamId: string | null) => void;
  onCreateTeam?: () => void;
  onJoinTeam?: () => void;
  onTeamDetails?: (team: TeamInfo) => void;
  onInviteTeam?: (team: TeamInfo) => void;
  onLeaveTeam?: (team: TeamInfo) => void;
  onDissolveTeam?: (team: TeamInfo) => void;
  onOpenEmptyTeam?: (teamId: string) => void;
  teamsFailed: boolean;
  onRetryTeams: () => void;
  /** 只在看空团队时传入：点「个人文章」回到最近的个人文档 */
  onOpenPersonal?: () => void;
  onSearchContent: () => void;
  onOpen: (id: string) => void;
  onOpenPage: (id: string) => void | Promise<void>;
  onCreateChild: (parentId: string) => void;
  onDelete: (id: string) => void;
  onReparent: (id: string, parentId: string | null) => void;
  onExport: (id: string, format: ExportFormat) => void;
  onShare?: (id: string) => void;
  accountMenu?: ReactNode;
  onWriteTodo: (todo: NotifyTodo) => Promise<void>;
  updateAvailable: boolean;
  onOpenUpdate: () => void;
  onLogin: () => void;
};

export function EditorSidebar({
  isMobile,
  open,
  widthRef,
  onWidth,
  onClose,
  query,
  onQuery,
  nodes,
  pagesLoading,
  teams,
  sidebarQuery,
  selectedId,
  shareEpoch,
  session,
  canCreateInTeam,
  onCreateInSection,
  onCreateTeam,
  onJoinTeam,
  onTeamDetails,
  onInviteTeam,
  onLeaveTeam,
  onDissolveTeam,
  onOpenEmptyTeam,
  teamsFailed,
  onRetryTeams,
  onOpenPersonal,
  onSearchContent,
  onOpen,
  onOpenPage,
  onCreateChild,
  onDelete,
  onReparent,
  onExport,
  onShare,
  accountMenu,
  onWriteTodo,
  updateAvailable,
  onOpenUpdate,
  onLogin,
}: Props) {
  const { t } = useTranslation();
  const [settingsOpen, setSettingsOpen] = useState(false);

  function startResize(event: ReactPointerEvent<HTMLDivElement>) {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = widthRef.current;
    const target = event.currentTarget;
    target.setPointerCapture(event.pointerId);
    const aside = target.closest("aside");
    const move = (ev: PointerEvent) => {
      const next = Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, startWidth + ev.clientX - startX));
      widthRef.current = next;
      if (aside instanceof HTMLElement) {
        aside.style.width = `${next}px`;
      }
    };
    const stop = (ev: PointerEvent) => {
      if (target.hasPointerCapture(ev.pointerId)) {
        target.releasePointerCapture(ev.pointerId);
      }
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      localStorage.setItem(SIDEBAR_WIDTH_KEY, String(widthRef.current));
      onWidth(widthRef.current);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
  }

  return (
    <aside
      className={cn(
        "relative flex h-full min-h-0 flex-col overflow-hidden border-r border-sidebar-border bg-sidebar px-3 py-4 text-sidebar-foreground",
        isMobile && "fixed inset-y-0 left-0 z-50 w-[min(84vw,360px)] transition-transform duration-200 ease-out",
        isMobile && open && "translate-x-0 shadow-[12px_0_32px_rgb(0_0_0/0.14)]",
        isMobile && !open && "-translate-x-full shadow-none",
      )}
      aria-hidden={isMobile && !open}
      style={
        isMobile
          ? {
              paddingLeft: "max(0.75rem, env(safe-area-inset-left))",
              paddingTop: "max(1rem, env(safe-area-inset-top))",
              paddingBottom: "max(1rem, env(safe-area-inset-bottom))",
            }
          : undefined
      }
    >
      {isMobile ? (
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="truncate px-1 text-sm font-semibold text-foreground">{t("app.title")}</span>
          <Button type="button" variant="ghost" size="icon" aria-label={t("app.closePageList")} onClick={onClose}>
            <X {...iconProps} />
          </Button>
        </div>
      ) : null}
      <div className="relative mb-3">
        <Search
          {...iconProps}
          size={14}
          className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          placeholder={t("app.search")}
          aria-label={t("app.search")}
          className="h-8 bg-background pl-7"
        />
      </div>
      {pagesLoading ? (
        <p className="px-1 text-sm text-muted-foreground">{t("app.loadingPages")}</p>
      ) : (
      <SidebarSections
        nodes={nodes}
        teams={teams}
        query={sidebarQuery}
        selectedId={selectedId}
        shareEpoch={shareEpoch}
        session={session}
        canCreateInTeam={canCreateInTeam}
        onCreateInSection={onCreateInSection}
        onCreateTeam={onCreateTeam}
        onJoinTeam={onJoinTeam}
        onTeamDetails={onTeamDetails}
        onInviteTeam={onInviteTeam}
        onLeaveTeam={onLeaveTeam}
        onDissolveTeam={onDissolveTeam}
        onOpenEmptyTeam={onOpenEmptyTeam}
        teamsFailed={teamsFailed}
        onRetryTeams={onRetryTeams}
        onOpenPersonal={onOpenPersonal}
        onSearchContent={onSearchContent}
        onOpen={onOpen}
        onCreateChild={onCreateChild}
        onDelete={onDelete}
        onReparent={onReparent}
        onExport={onExport}
        onShare={onShare}
      />
      )}
      <div className="mt-3 border-t border-sidebar-border px-1 pt-3 text-xs text-muted-foreground">
        {session ? null : <p className="mb-1 px-2 leading-5">{t("app.localOnly")}</p>}
        <div className="flex items-center gap-0.5">
        {session ? (
          <>
            <div className="min-w-0 flex-1">{accountMenu}</div>
            <NotifyBell session={session} onWriteTodo={onWriteTodo} onOpenPage={onOpenPage} />
          </>
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-1">
            <Button type="button" variant="ghost" size="sm" className="min-w-0 flex-1 justify-start" onClick={onLogin}>
              <Users {...iconProps} />
              {t("app.logIn")}
            </Button>
            <Button type="button" variant="ghost" size="icon" aria-label={t("settingsMenu.settings")} title={t("settingsMenu.settings")} onClick={() => setSettingsOpen(true)}>
              <Settings {...iconProps} />
            </Button>
            {updateAvailable ? (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={t("appUpdate.availableShort")}
                title={t("appUpdate.availableShort")}
                onClick={onOpenUpdate}
              >
                <CircleArrowUp {...iconProps} />
              </Button>
            ) : null}
          </div>
        )}
        </div>
      </div>
      {session ? null : <AppSettings open={settingsOpen} onOpenChange={setSettingsOpen} />}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={t("app.resizeSidebar")}
        className={cn(
          "absolute top-0 -right-1 z-10 h-full w-2 cursor-col-resize touch-none hover:bg-foreground/15",
          isMobile && "hidden",
        )}
        onPointerDown={startResize}
      />
    </aside>
  );
}
