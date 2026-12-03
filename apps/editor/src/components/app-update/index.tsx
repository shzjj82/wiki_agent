import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { isOutdatedAppVersion, normalizeAppVersion, readLatestVersion } from "@/lib/webVersion";
import { loadSession, subscribeSession } from "@/store/remoteStore";

type UpdateHandle = {
  version: string;
  currentVersion: string;
  body?: string;
  downloadAndInstall: (onEvent?: (event: { event: string; data?: { contentLength?: number; chunkLength?: number } }) => void) => Promise<void>;
  close: () => Promise<void>;
};

type Phase = "idle" | "checking" | "current" | "ready" | "downloading" | "installing" | "error";

/** 版本是 major.minor.patch。只比较第一位，0.0.27 → 1.0.0 算大版本。 */
function majorPart(version: string): number | null {
  const match = /^\s*v?(\d+)\./i.exec(version);
  return match ? Number(match[1]) : null;
}

function isMajorUpgrade(current: string, next: string): boolean {
  const from = majorPart(current);
  const to = majorPart(next);
  return from !== null && to !== null && to > from;
}

function isDesktopApp(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

async function relaunchApp(): Promise<void> {
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("relaunch_app");
}

async function lookForUpdate(): Promise<UpdateHandle | null> {
  const { check } = await import("@tauri-apps/plugin-updater");
  return check();
}

/** 静默探测：失败当成「这次不知道」，不要把异常丢给弹窗。 */
async function lookForUpdateQuiet(): Promise<UpdateHandle | null | undefined> {
  try {
    return await lookForUpdate();
  } catch {
    return undefined;
  }
}

function errorText(err: unknown, fallback: string): string {
  if (typeof err === "string" && err.trim()) {
    return err;
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  if (err && typeof err === "object" && "message" in err && typeof err.message === "string" && err.message.trim()) {
    return err.message;
  }
  return fallback;
}

async function lookForWebUpdate(): Promise<UpdateHandle | null> {
  if (import.meta.env.DEV) {
    return null;
  }
  const current = normalizeAppVersion(import.meta.env.VITE_APP_VERSION);
  const latest = await readLatestVersion();
  if (!isOutdatedAppVersion(current, latest)) {
    return null;
  }
  return {
    version: latest,
    currentVersion: current,
    downloadAndInstall: async () => {
      window.location.reload();
    },
    close: async () => undefined,
  };
}

/** 大版本交给原生壳的系统对话框，页面不再拦住。 */
async function enforceRequiredUpdate(): Promise<boolean> {
  const internals = (window as Window & { __TAURI_INTERNALS__?: { invoke: (cmd: string) => Promise<unknown> } }).__TAURI_INTERNALS__;
  if (!internals?.invoke) {
    return false;
  }
  return Boolean(await internals.invoke("enforce_required_update"));
}

const CheckContext = createContext<(() => void) | null>(null);

type UpdateUi = {
  available: boolean;
  openAvailable: () => void;
  recheck: () => void;
};

const UpdateUiContext = createContext<UpdateUi>({
  available: false,
  openAvailable: () => undefined,
  recheck: () => undefined,
});

/**
 * 桌面安装包里的可选更新。小版本只在菜单点「检查更新」时提示。
 * 大版本交给原生壳：系统对话框确认后，窗口换成带进度条的更新页。
 */
export function AppUpdateProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const desktop = isDesktopApp();
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<Phase>("idle");
  const [update, setUpdate] = useState<UpdateHandle | null>(null);
  const updateRef = useRef<UpdateHandle | null>(null);
  const busyRef = useRef(false);
  const pendingManualRef = useRef(false);
  const pendingSilentRef = useRef(false);
  const [currentVersion, setCurrentVersion] = useState("");
  const [percent, setPercent] = useState(0);
  const [gotBytes, setGotBytes] = useState(0);
  const [totalBytes, setTotalBytes] = useState(0);
  const [message, setMessage] = useState("");
  const [available, setAvailable] = useState(false);

  const remember = useCallback((next: UpdateHandle | null) => {
    updateRef.current = next;
    setUpdate(next);
    setAvailable(Boolean(next));
  }, []);

  const closeUpdate = useCallback(async () => {
    setOpen(false);
    setPhase(updateRef.current ? "ready" : "idle");
  }, []);

  const checkForUpdate = useCallback(async (opts?: { silent?: boolean }) => {
    if (busyRef.current) {
      if (opts?.silent) {
        pendingSilentRef.current = true;
      } else {
        pendingManualRef.current = true;
      }
      return;
    }
    busyRef.current = true;
    setMessage("");
    if (!opts?.silent) {
      setPhase("checking");
      setOpen(true);
    }
    const previous = updateRef.current;
    if (!opts?.silent) {
      remember(null);
      if (previous) {
        await previous.close().catch(() => undefined);
      }
    }
    try {
      const found = desktop
        ? opts?.silent
          ? await lookForUpdateQuiet()
          : await lookForUpdate()
        : await lookForWebUpdate();
      // 探测失败：保持原来的升级标记，也不弹窗。Windows 上 check() 经常因网络/清单失败。
      if (found === undefined) {
        return;
      }
      // 静默检查只决定侧栏箭头，不要走系统强制更新对话框。
      if (!opts?.silent && desktop && found && isMajorUpgrade(found.currentVersion, found.version)) {
        setOpen(false);
        setPhase("idle");
        setAvailable(false);
        const handled = await enforceRequiredUpdate();
        if (handled) {
          await found.close().catch(() => undefined);
          return;
        }
      }
      if (!found) {
        if (opts?.silent) {
          setAvailable(false);
          return;
        }
        if (desktop) {
          const { getVersion } = await import("@tauri-apps/api/app");
          setCurrentVersion(await getVersion().catch(() => ""));
        } else {
          setCurrentVersion(normalizeAppVersion(import.meta.env.VITE_APP_VERSION));
        }
        setPhase("current");
        setOpen(true);
        return;
      }
      if (previous && previous !== found) {
        await previous.close().catch(() => undefined);
      }
      remember(found);
      setPhase("ready");
      if (!opts?.silent) {
        setOpen(true);
      }
    } catch (err) {
      if (opts?.silent) {
        return;
      }
      setMessage(errorText(err, t("appUpdate.failed")));
      setPhase("error");
      setOpen(true);
    } finally {
      busyRef.current = false;
      if (pendingManualRef.current) {
        pendingManualRef.current = false;
        pendingSilentRef.current = false;
        void checkForUpdate();
      } else if (pendingSilentRef.current) {
        pendingSilentRef.current = false;
        void checkForUpdate({ silent: true });
      }
    }
  }, [desktop, remember, t]);

  const openAvailable = useCallback(() => {
    if (!updateRef.current) {
      void checkForUpdate();
      return;
    }
    setPhase("ready");
    setOpen(true);
  }, [checkForUpdate]);

  useEffect(() => {
    void checkForUpdate({ silent: true });
  }, [checkForUpdate]);

  useEffect(() => {
    let previous = loadSession();
    return subscribeSession((next) => {
      if (previous && !next) {
        setOpen(false);
        setMessage("");
        setPhase((current) => (current === "error" || current === "checking" ? (updateRef.current ? "ready" : "idle") : current));
        void checkForUpdate({ silent: true });
      }
      previous = next;
    });
  }, [checkForUpdate]);

  useEffect(() => {
    if (!desktop) {
      return;
    }
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    void import("@tauri-apps/api/event")
      .then(({ listen }) => listen("app-update-check", () => void checkForUpdate()))
      .then((stop) => {
        if (cancelled) {
          void stop();
          return;
        }
        unlisten = stop;
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [checkForUpdate, desktop]);

  const install = async () => {
    const current = updateRef.current;
    if (!current) {
      return;
    }
    if (!desktop) {
      setPhase("installing");
      window.location.reload();
      return;
    }
    setPhase("downloading");
    setPercent(0);
    setGotBytes(0);
    setTotalBytes(0);
    try {
      let total = 0;
      let got = 0;
      await current.downloadAndInstall((event) => {
        if (event.event === "Started") {
          total = event.data?.contentLength ?? 0;
          setTotalBytes(total);
        }
        if (event.event === "Progress") {
          got += event.data?.chunkLength ?? 0;
          setGotBytes(got);
          setPercent(total > 0 ? Math.min(99, Math.round((got / total) * 100)) : 0);
        }
        if (event.event === "Finished") {
          setPercent(100);
          if (total > 0) setGotBytes(total);
        }
      });
      setPhase("installing");
      await relaunchApp();
    } catch (err) {
      setMessage(errorText(err, t("appUpdate.failed")));
      setPhase("error");
    }
  };

  return (
    <CheckContext.Provider value={() => void checkForUpdate()}>
      <UpdateUiContext.Provider
        value={{ available, openAvailable, recheck: () => void checkForUpdate({ silent: true }) }}
      >
      {children}
      <Dialog
          open={open}
          onOpenChange={(next) => {
            if (!next && (phase === "downloading" || phase === "installing")) {
              return;
            }
            if (!next) {
              void closeUpdate();
            }
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                {phase === "checking" ? t("appUpdate.checking") : null}
                {phase === "current" ? t("appUpdate.upToDate") : null}
                {phase === "ready" && update ? t("appUpdate.available", { version: update.version }) : null}
                {phase === "downloading" ? t("appUpdate.downloading", { percent }) : null}
                {phase === "installing" ? t("appUpdate.installing") : null}
                {phase === "error" ? t("appUpdate.failedTitle") : null}
              </DialogTitle>
              <DialogDescription>
                {phase === "ready" ? update?.body || t("appUpdate.notes") : null}
                {phase === "error" ? message : null}
                {phase === "current"
                  ? currentVersion
                    ? t("appUpdate.currentVersion", { version: currentVersion })
                    : t("appUpdate.upToDateHint")
                  : null}
                {phase === "downloading"
                  ? totalBytes > 0
                    ? t("appUpdate.downloadingHint", { got: formatBytes(gotBytes), total: formatBytes(totalBytes) })
                    : t("appUpdate.downloadingUnknown")
                  : null}
              </DialogDescription>
            </DialogHeader>
            {phase === "downloading" || phase === "installing" ? (
              <div
                className="bg-muted h-2 w-full overflow-hidden rounded-full"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={phase === "installing" ? 100 : percent}
              >
                {phase === "downloading" && totalBytes <= 0 && percent <= 0 ? (
                  <div className="bg-primary h-full w-1/3 animate-pulse rounded-full" />
                ) : (
                  <div
                    className="bg-primary h-full rounded-full transition-[width] duration-200"
                    style={{ width: `${phase === "installing" ? 100 : Math.max(percent, 2)}%` }}
                  />
                )}
              </div>
            ) : null}
            <DialogFooter>
              {phase === "ready" ? (
                <>
                  <Button type="button" variant="outline" onClick={() => void closeUpdate()}>
                    {t("appUpdate.later")}
                  </Button>
                  <Button type="button" onClick={() => void install()}>
                    {t("appUpdate.install")}
                  </Button>
                </>
              ) : null}
              {phase === "current" || phase === "error" ? (
                <Button type="button" onClick={() => void closeUpdate()}>
                  {t("appUpdate.close")}
                </Button>
              ) : null}
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </UpdateUiContext.Provider>
    </CheckContext.Provider>
  );
}

/** 设置里的「检查更新」；网页和桌面都走同一套检测 */
export function CheckUpdateSlot({ children }: { children: (check: () => void) => ReactNode }) {
  const check = useContext(CheckContext);
  if (!check) {
    return null;
  }
  return children(check);
}

/** 未登录侧栏等处：有可升级版本时展示入口 */
export function useAppUpdateUi(): UpdateUi {
  return useContext(UpdateUiContext);
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return "0 B";
  }
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const digits = value >= 10 || unit === 0 ? 0 : 1;
  return `${value.toFixed(digits)} ${units[unit]}`;
}
