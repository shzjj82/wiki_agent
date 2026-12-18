import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Lock, LogOut, RefreshCw, Settings } from "lucide-react";
import { AppSettings } from "@/components/settings/app-settings";
import { CheckUpdateSlot } from "@/components/settings/app-update";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverSeparator, PopoverTrigger } from "@/components/ui/popover";
import { isDesktopApp } from "@/lib/ai/skills";
import { useIsMobile } from "@/hooks/useMediaQuery";
import { normalizeAppVersion } from "@/lib/webVersion";

const iconProps = { size: 16 };
const appVersion = normalizeAppVersion(import.meta.env.VITE_APP_VERSION);

type Props = {
  label: string;
  onLogout: () => void;
  onChangePassword: () => void;
  onCreateTeam: () => void;
  onJoinTeam: () => void;
};

/** 只在登录后出现：创建/加入团队、同步、改密码、退出 */
export function SettingsMenu({
  label,
  onLogout,
  onChangePassword,
  onCreateTeam,
  onJoinTeam,
}: Props) {
  const { t } = useTranslation();
  const isMobile = useIsMobile();
  const showSettings = !isMobile;
  const showUpdate = isDesktopApp();
  const [open, setOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  return (
    <div className="relative">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 w-full min-w-0 shrink justify-start px-2 text-left text-xs font-normal text-muted-foreground"
            title={label}
          >
            <span className="min-w-0 truncate">{label}</span>
          </Button>
        </PopoverTrigger>
        <PopoverContent side="top" align="start" className="w-56">
          <button
            type="button"
            className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left hover:bg-muted"
            onClick={() => {
              setOpen(false);
              onCreateTeam();
            }}
          >
            {t("team.createTeam")}
          </button>
          <button
            type="button"
            className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left hover:bg-muted"
            onClick={() => {
              setOpen(false);
              onJoinTeam();
            }}
          >
            {t("team.joinTeam")}
          </button>
          {showSettings || showUpdate ? (
            <>
              <PopoverSeparator />
              {showSettings ? (
                <button
                  type="button"
                  className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left hover:bg-muted"
                  onClick={() => {
                    setOpen(false);
                    setSettingsOpen(true);
                  }}
                >
                  <Settings {...iconProps} size={14} />
                  {t("settingsMenu.settings")}
                </button>
              ) : null}
              {showUpdate ? (
                <CheckUpdateSlot>
                  {(check) => (
                    <button
                      type="button"
                      className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left hover:bg-muted"
                      onClick={() => {
                        setOpen(false);
                        check();
                      }}
                    >
                      <RefreshCw {...iconProps} size={14} />
                      <span className="min-w-0 flex-1 truncate">{t("appUpdate.check")}</span>
                      {appVersion ? <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{appVersion}</span> : null}
                    </button>
                  )}
                </CheckUpdateSlot>
              ) : <div className="flex justify-between h-8 w-full items-center gap-2 rounded-md px-2 text-left hover:bg-muted">
                
                <span className="flex items-center gap-2"><RefreshCw {...iconProps} size={14} />{t("appUpdate.version")}</span>
                <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{appVersion}</span>
              </div>}
              <PopoverSeparator />
            </>
          ) : (
            <PopoverSeparator />
          )}
          <button
            type="button"
            className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left hover:bg-muted"
            onClick={() => {
              setOpen(false);
              onChangePassword();
            }}
          >
            <Lock {...iconProps} size={14} />
            {t("common.changePassword")}
          </button>
          <button
            type="button"
            className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-destructive hover:bg-muted"
            onClick={() => {
              setOpen(false);
              onLogout();
            }}
          >
            <LogOut {...iconProps} size={14} />
            {t("settingsMenu.logOut")}
          </button>
        </PopoverContent>
      </Popover>
      <AppSettings open={settingsOpen} onOpenChange={setSettingsOpen} />
    </div>
  );
}
