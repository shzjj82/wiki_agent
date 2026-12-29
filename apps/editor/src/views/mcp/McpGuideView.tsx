import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { isDesktopApp } from "@/lib/desktop";
import { useIsMobile } from "@/hooks/useMediaQuery";
import { loadSession, subscribeSession, type RemoteSession } from "@/store/remoteStore";
import {
  PUBLIC_MCP_ORIGIN,
  codexHttpToml,
  codexStdioToml,
  cursorHttpJson,
  cursorStdioJson,
  deepseekHttpYaml,
  deepseekStdioYaml,
  stdioArgsLines,
  stdioArgsText,
  workbuddyHttpJson,
  workbuddyStdioJson,
  type StdioLaunch,
} from "./mcpConfig";

const CLIENTS = ["cursor", "codex", "workbuddy", "doubao", "deepseek"] as const;
type ClientId = (typeof CLIENTS)[number];
type Transport = "stdio" | "http";

function CopyRow({ label, value }: { label: string; value: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  if (!value) return null;
  return (
    <div className="rounded-lg bg-muted/50 px-3 py-2">
      <div className="mb-1 flex items-center justify-between gap-3">
        <div className="text-xs text-muted-foreground">{label}</div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-xs"
          onClick={() => {
            void navigator.clipboard.writeText(value).then(() => {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1500);
            });
          }}
        >
          {copied ? t("mcpGuide.copied") : t("mcpGuide.copy")}
        </Button>
      </div>
      <pre className="overflow-x-auto whitespace-pre-wrap break-all text-xs leading-5">{value}</pre>
    </div>
  );
}

function Shot({ src, caption }: { src: string; caption: string }) {
  return (
    <figure className="overflow-hidden rounded-xl bg-muted/40 ring-1 ring-border/60">
      <img src={src} alt={caption} className="block h-auto w-full" />
      <figcaption className="px-3 py-2 text-xs leading-5 text-muted-foreground">{caption}</figcaption>
    </figure>
  );
}

export function McpGuidePanel() {
  const { t } = useTranslation();
  const isMobile = useIsMobile();
  const desktop = isDesktopApp();
  const [client, setClient] = useState<ClientId>("cursor");
  const [transport, setTransport] = useState<Transport>(desktop ? "stdio" : "http");
  const [session, setSession] = useState<RemoteSession | null>(() => loadSession());
  const [stdio, setStdio] = useState<StdioLaunch | null>(null);

  useEffect(() => subscribeSession(setSession), []);
  useEffect(() => {
    setTransport(desktop ? "stdio" : "http");
  }, [desktop]);
  useEffect(() => {
    if (isMobile) return;
    void fetch("/mcp/stdio-config")
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        const data = json?.data;
        if (data?.command && Array.isArray(data.args)) {
          setStdio({ command: String(data.command), args: data.args.map(String) });
        }
      })
      .catch(() => undefined);
  }, [isMobile]);

  const httpUrl = `${PUBLIC_MCP_ORIGIN}/mcp`;
  const token = session?.token?.trim() ?? "";
  const envLabel = isMobile ? t("mcpGuide.envMobile") : desktop ? t("mcpGuide.envDesktop") : t("mcpGuide.envWeb");
  const clientLabel =
    client === "cursor"
      ? t("mcpGuide.clientCursor")
      : client === "codex"
        ? t("mcpGuide.clientCodex")
        : client === "workbuddy"
          ? t("mcpGuide.clientWorkbuddy")
          : client === "doubao"
            ? t("mcpGuide.clientDoubao")
            : t("mcpGuide.clientDeepseek");
  const steps = useMemo(() => {
    if (client === "cursor") {
      return [t("mcpGuide.cursorStep1"), t("mcpGuide.cursorStep2"), t("mcpGuide.cursorStep3"), t("mcpGuide.cursorStep4")];
    }
    if (client === "codex") {
      return [t("mcpGuide.codexStep1"), t("mcpGuide.codexStep2"), t("mcpGuide.codexStep3"), t("mcpGuide.codexStep4")];
    }
    if (client === "workbuddy") {
      return [t("mcpGuide.workbuddyStep1"), t("mcpGuide.workbuddyStep2"), t("mcpGuide.workbuddyStep3"), t("mcpGuide.workbuddyStep4")];
    }
    if (client === "doubao") {
      return [t("mcpGuide.doubaoStep1"), t("mcpGuide.doubaoStep2"), t("mcpGuide.doubaoStep3"), t("mcpGuide.doubaoStep4")];
    }
    return [t("mcpGuide.deepseekStep1"), t("mcpGuide.deepseekStep2"), t("mcpGuide.deepseekStep3"), t("mcpGuide.deepseekStep4")];
  }, [client, t]);

  const shots = useMemo(() => {
    if (client === "doubao") {
      return [
        { src: "/mcp-guide/doubao-plugins.png", caption: t("mcpGuide.doubaoShotPlugins") },
        transport === "stdio"
          ? { src: "/mcp-guide/doubao-stdio.png", caption: t("mcpGuide.doubaoShotStdio") }
          : { src: "/mcp-guide/doubao-http.png", caption: t("mcpGuide.doubaoShotHttp") },
      ];
    }
    if (client === "workbuddy") {
      return [
        { src: "/mcp-guide/workbuddy-connectors.png", caption: t("mcpGuide.workbuddyShotEntry") },
        { src: "/mcp-guide/workbuddy-mcp.png", caption: t("mcpGuide.workbuddyShotManage") },
      ];
    }
    return [];
  }, [client, t, transport]);

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-5 py-5">
          <p className="text-sm leading-6">{t("mcpGuide.intro")}</p>
          <p className="text-xs text-muted-foreground">{envLabel}</p>
          {isMobile ? (
            <p className="text-sm leading-6 text-muted-foreground">{t("mcpGuide.mobileUnsupported")}</p>
          ) : (
            <>
              <div className="flex flex-wrap gap-2">
                {CLIENTS.map((id) => (
                  <button
                    key={id}
                    type="button"
                    className={`rounded-full px-3 py-1 text-xs ${client === id ? "bg-foreground text-background" : "bg-muted text-foreground"}`}
                    onClick={() => setClient(id)}
                  >
                    {id === "cursor"
                      ? t("mcpGuide.clientCursor")
                      : id === "codex"
                        ? t("mcpGuide.clientCodex")
                        : id === "workbuddy"
                          ? t("mcpGuide.clientWorkbuddy")
                          : id === "doubao"
                            ? t("mcpGuide.clientDoubao")
                            : t("mcpGuide.clientDeepseek")}
                  </button>
                ))}
              </div>
              <p className="text-sm leading-6">{desktop ? t("mcpGuide.desktopTransport") : t("mcpGuide.webTransport")}</p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className={`rounded-full px-3 py-1 text-xs ${transport === "stdio" ? "bg-foreground text-background" : "bg-muted text-foreground"}`}
                  onClick={() => setTransport("stdio")}
                >
                  {t("mcpGuide.stdio")}
                </button>
                <button
                  type="button"
                  className={`rounded-full px-3 py-1 text-xs ${transport === "http" ? "bg-foreground text-background" : "bg-muted text-foreground"}`}
                  onClick={() => setTransport("http")}
                >
                  {t("mcpGuide.http")}
                </button>
              </div>
              <p className="text-sm leading-6 text-muted-foreground">
                {client === "cursor"
                  ? t("mcpGuide.cursorSurface")
                  : client === "codex"
                    ? t("mcpGuide.codexSurface")
                    : client === "workbuddy"
                      ? t("mcpGuide.workbuddySurface")
                      : client === "doubao"
                        ? t("mcpGuide.doubaoSurface")
                        : t("mcpGuide.deepseekSurface")}
              </p>
              {shots.map((shot) => (
                <Shot key={shot.src} src={shot.src} caption={shot.caption} />
              ))}
              <ol className="list-decimal space-y-2 pl-5 text-sm leading-6">
                {steps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
              {transport === "http" && !token ? <p className="text-sm text-muted-foreground">{t("mcpGuide.needLogin")}</p> : null}
              {transport === "stdio" && !stdio ? <p className="text-xs leading-5 text-muted-foreground">{t("mcpGuide.stdioHint")}</p> : null}
              <ClientFields client={client} transport={transport} stdio={stdio} httpUrl={httpUrl} token={token} />
              {transport === "http" && token ? <p className="text-xs leading-5 text-muted-foreground">{t("mcpGuide.tokenHint")}</p> : null}
              <p className="sr-only">{clientLabel}</p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function ClientFields({
  client,
  transport,
  stdio,
  httpUrl,
  token,
}: {
  client: ClientId;
  transport: Transport;
  stdio: StdioLaunch | null;
  httpUrl: string;
  token: string;
}) {
  const { t } = useTranslation();
  if (transport === "stdio") {
    if (!stdio) return null;
    if (client === "doubao") {
      return (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">{t("mcpGuide.formHint")}</p>
          <CopyRow label={t("mcpGuide.serverName")} value="wiki-agent" />
          <CopyRow label={t("mcpGuide.transport")} value="STDIO" />
          <CopyRow label={t("mcpGuide.command")} value={stdio.command} />
          <CopyRow label={t("mcpGuide.args")} value={stdioArgsText(stdio)} />
        </div>
      );
    }
    if (client === "codex") {
      return (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">{t("mcpGuide.codexFormHint")}</p>
          <CopyRow label={t("mcpGuide.serverName")} value="wiki-agent" />
          <CopyRow label={t("mcpGuide.transport")} value="STDIO" />
          <CopyRow label={t("mcpGuide.command")} value={stdio.command} />
          <CopyRow label={t("mcpGuide.args")} value={stdioArgsText(stdio)} />
          <CopyRow label={t("mcpGuide.tomlFile")} value={codexStdioToml(stdio)} />
        </div>
      );
    }
    if (client === "deepseek") {
      return (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">{t("mcpGuide.formHint")}</p>
          <CopyRow label={t("mcpGuide.serverName")} value="wiki-agent" />
          <CopyRow label={t("mcpGuide.transport")} value={t("mcpGuide.deepseekLocal")} />
          <CopyRow label={t("mcpGuide.command")} value={stdio.command} />
          <CopyRow label={t("mcpGuide.argsLines")} value={stdioArgsLines(stdio)} />
          <CopyRow label={t("mcpGuide.yamlFile")} value={deepseekStdioYaml(stdio)} />
        </div>
      );
    }
    if (client === "workbuddy") {
      return (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">{t("mcpGuide.workbuddyFileHint")}</p>
          <CopyRow label={t("mcpGuide.jsonFile")} value={workbuddyStdioJson(stdio)} />
        </div>
      );
    }
    return (
      <div className="space-y-2">
        <p className="text-xs text-muted-foreground">{t("mcpGuide.cursorFileHint")}</p>
        <CopyRow label={t("mcpGuide.jsonFile")} value={cursorStdioJson(stdio)} />
      </div>
    );
  }

  if (!token) return null;
  if (client === "doubao") {
    return (
      <div className="space-y-2">
        <p className="text-xs text-muted-foreground">{t("mcpGuide.formHint")}</p>
        <CopyRow label={t("mcpGuide.serverName")} value="wiki-agent" />
        <CopyRow label={t("mcpGuide.transport")} value="HTTP" />
        <CopyRow label={t("mcpGuide.url")} value={httpUrl} />
        <CopyRow label={t("mcpGuide.headerName")} value="Authorization" />
        <CopyRow label={t("mcpGuide.headerValue")} value={`Bearer ${token}`} />
      </div>
    );
  }
  if (client === "codex") {
    return (
      <div className="space-y-2">
        <p className="text-xs text-muted-foreground">{t("mcpGuide.codexFormHint")}</p>
        <CopyRow label={t("mcpGuide.serverName")} value="wiki-agent" />
        <CopyRow label={t("mcpGuide.transport")} value="Streamable HTTP" />
        <CopyRow label={t("mcpGuide.url")} value={httpUrl} />
        <CopyRow label={t("mcpGuide.bearerToken")} value={token} />
        <CopyRow label={t("mcpGuide.tomlFile")} value={codexHttpToml(httpUrl, token)} />
      </div>
    );
  }
  if (client === "deepseek") {
    return (
      <div className="space-y-2">
        <p className="text-xs text-muted-foreground">{t("mcpGuide.formHint")}</p>
        <CopyRow label={t("mcpGuide.serverName")} value="wiki-agent" />
        <CopyRow label={t("mcpGuide.transport")} value="URL" />
        <CopyRow label={t("mcpGuide.url")} value={httpUrl} />
        <CopyRow label={t("mcpGuide.deepseekAuth")} value={t("mcpGuide.bearerToken")} />
        <CopyRow label={t("mcpGuide.bearerToken")} value={token} />
        <CopyRow label={t("mcpGuide.yamlFile")} value={deepseekHttpYaml(httpUrl, token)} />
      </div>
    );
  }
  if (client === "workbuddy") {
    return (
      <div className="space-y-2">
        <p className="text-xs text-muted-foreground">{t("mcpGuide.workbuddyFileHint")}</p>
        <CopyRow label={t("mcpGuide.httpUrl")} value={httpUrl} />
        <CopyRow label={t("mcpGuide.authHeader")} value={`Authorization: Bearer ${token}`} />
        <CopyRow label={t("mcpGuide.jsonFile")} value={workbuddyHttpJson(httpUrl, token)} />
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">{t("mcpGuide.cursorFileHint")}</p>
      <CopyRow label={t("mcpGuide.httpUrl")} value={httpUrl} />
      <CopyRow label={t("mcpGuide.authHeader")} value={`Authorization: Bearer ${token}`} />
      <CopyRow label={t("mcpGuide.jsonFile")} value={cursorHttpJson(httpUrl, token)} />
    </div>
  );
}
