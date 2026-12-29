import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import path from "node:path";
import zlib from "node:zlib";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Duplex } from "node:stream";
import { handleMergeConflict } from "./mergeConflict.ts";
import { handleMcpHttp } from "./mcpHttp.ts";
import { handleWorkBridge } from "./workBridge.ts";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".txt": "text/plain; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".dmg": "application/x-apple-diskimage",
  ".zip": "application/zip",
  ".exe": "application/vnd.microsoft.portable-executable",
};

/**
 * 路由约定（按优先级）：
 *
 *   1. /auth /wiki   → 反代到网关
 *   2. /version.json                        → 版本号 + 安装包清单（链接指向 OSS 直链）
 *   3. /downloads/*                         → 410 Gone（安装包已迁到 OSS，不再由本机托管）
 *   4. 别名 308 跳转                         → /download、/download.html、/downloads
 *   5. /                                     → dist/download.html（下载宣传页 = 站点首页）
 *   6. /app、/app/*、/login、/s、/s/*       → index.html（编辑器 SPA，含深链回落）；末尾多出的斜杠 308 去掉
 *   7. dist 里真实存在的文件                  → 直接返回（带缓存头）
 *   8. 浏览器直接打开的其他页面地址           → index.html，由前端路由处理
 *   9. 其他（缺失的资源、接口式请求）          → 404
 *
 * 安装包不再落在这台机器上：92MB 的 dmg 走 OSS + CDN 才有像样的下载速度，
 * 服务器只负责发页面和 /version.json，机器上不存大文件。
 * 编辑器不再占用根路径：根是给人的落地页，工具在 /app 下面。
 * 桌面版 WebView 也加载 /app（见 src-tauri/src/lib.rs）。
 */
const HOME_PAGE = "download.html";
const APP_PREFIX = "/app";
const VERSION_PATH = "/version.json";
const HEALTH_PATH = "/health";
const PROXY_IDLE_MS = 60_000;
/** 智能体回答、识图和合并可能很久才吐下一段，空闲时间放宽 */
const AGENT_IDLE_MS = 5 * 60_000;

/** 旧地址 / 常见手误 → canonical 路径 */
const REDIRECTS: Record<string, string> = {
  "/download": "/#download",
  "/download/": "/#download",
  "/download.html": "/#download",
  "/downloads": "/#download",
  "/downloads/": "/#download",
};

function isSpaPath(pathname: string): boolean {
  return (
    pathname === APP_PREFIX ||
    pathname.startsWith(`${APP_PREFIX}/`) ||
    pathname === "/login" ||
    pathname === "/s" ||
    pathname.startsWith("/s/")
  );
}

/** 浏览器地址栏打开的页面：要的是 HTML，路径最后一段也不像文件名 */
function wantsPage(req: IncomingMessage, pathname: string): boolean {
  return String(req.headers.accept ?? "").includes("text/html") && !path.extname(pathname);
}

/** 打包后的资源名里带 hash，可以长缓存；其余给短缓存 */
const HASHED_ASSET = /\/assets\/.+-[A-Za-z0-9_-]{8,}\.(?:js|css|woff2?|ttf|png|jpe?g|svg|webp)$/;

const PROXY_ROOTS = ["/auth", "/wiki"] as const;

const DEFAULT_GATEWAY = "https://api.championsea.online";

/** 由 bundle-server 注入；未打包进桌面/网页服务时可能不存在。 */
declare const __BAKED_GATEWAY_BASE__: string | undefined;

function stripSlash(url: string): string {
  return url.trim().replace(/\/$/, "");
}

function sameSite(a: string, b: string): boolean {
  const left = stripSlash(a);
  const right = stripSlash(b);
  if (!left || !right) {
    return false;
  }
  if (left === right) {
    return true;
  }
  try {
    return new URL(left).origin === new URL(right).origin;
  } catch {
    return false;
  }
}

function resolveGatewayBase(): string {
  // 运行时 GATEWAY_BASE_URL（pm2 / 环境变量）优先，便于不重打包也能救急。
  // 烤进值来自 __BAKED_GATEWAY_BASE__，不会挡住 process.env。
  const fromEnv = stripSlash(process.env.GATEWAY_BASE_URL || process.env.NEST_BASE_URL || process.env.DESKTOP_GATEWAY_BASE || "");
  const fromBake = stripSlash(typeof __BAKED_GATEWAY_BASE__ === "string" ? __BAKED_GATEWAY_BASE__ : "");
  const publicOrigin = stripSlash(process.env.VITE_EDITOR_PUBLIC_ORIGIN || process.env.EDITOR_PUBLIC_ORIGIN || "");
  let base = fromEnv || fromBake || DEFAULT_GATEWAY;
  if (publicOrigin && sameSite(base, publicOrigin)) {
    const fallback = fromBake && !sameSite(fromBake, publicOrigin) ? fromBake : DEFAULT_GATEWAY;
    console.error(
      `[desktop-server] 网关 ${base} 与站点对外地址相同，/wiki 会代理成环。已改用 ${fallback}。`,
    );
    base = fallback;
  }
  // 误用本机地址时只告警：真正拦截在 bundle-server / pack-windows
  try {
    const host = new URL(base).hostname.toLowerCase();
    if (host === "localhost" || host === "127.0.0.1" || host === "0.0.0.0" || host === "::1") {
      console.error(
        `[desktop-server] 警告：当前网关是本机地址 ${base}。安装包应使用公网网关，否则用户端会无法联网。`,
      );
    }
  } catch {
    // ignore
  }
  return base;
}

/**
 * 安装包对外基地址，形如 `https://championsea.oss-cn-shanghai.aliyuncs.com/wiki-agent`
 * （绑了自定义域名/CDN 就换成那个域名）。末尾不带斜杠。
 * 没配就说明这个部署还没接 OSS：/version.json 里所有文件标成不可用，页面显示「构建中」，
 * 而不是给一个点进去 404 的链接。
 */
function resolveDownloadBase(): string {
  return (process.env.EDITOR_DOWNLOAD_BASE || process.env.PUBLIC_DOWNLOAD_BASE || "").trim().replace(/\/+$/, "");
}

function shouldProxy(pathname: string): boolean {
  return PROXY_ROOTS.some((root) => pathname === root || pathname.startsWith(`${root}/`));
}

function failGateway(res: ServerResponse): void {
  if (!res.headersSent) {
    res.statusCode = 502;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ success: false, message: "GATEWAY_UNAVAILABLE" }));
    return;
  }
  res.end();
}

function proxyToGateway(req: IncomingMessage, res: ServerResponse, gatewayBase: string): void {
  const incoming = new URL(req.url ?? "/", "http://127.0.0.1");
  const target = new URL(`${incoming.pathname}${incoming.search}`, `${gatewayBase}/`);
  const transport = target.protocol === "https:" ? https : http;
  const headers: http.OutgoingHttpHeaders = { ...req.headers, host: target.host };
  delete headers["origin"];
  delete headers["referer"];
  const idle = incoming.pathname.startsWith("/wiki/agents/") ? AGENT_IDLE_MS : PROXY_IDLE_MS;

  const upstream = transport.request(
    target,
    { method: req.method, headers },
    (up) => {
      up.setTimeout(idle, () => {
        up.destroy();
      });
      res.writeHead(up.statusCode ?? 502, up.headers);
      // 上游中途断开时也断开浏览器这边，页面才能收到失败
      up.on("close", () => {
        if (!up.complete) {
          res.destroy();
        }
      });
      up.pipe(res);
    },
  );
  upstream.setTimeout(idle, () => {
    upstream.destroy();
  });
  upstream.on("error", () => {
    failGateway(res);
  });
  // 用户关掉页面或停止生成时，一并断开上游
  res.on("close", () => {
    if (!res.writableFinished) {
      upstream.destroy();
    }
  });
  req.pipe(upstream);
}

/** 把 /wiki/notifications/socket 的 WebSocket upgrade 转到网关 */
function proxyWsUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer, gatewayBase: string): void {
  const incoming = new URL(req.url ?? "/", "http://127.0.0.1");
  if (incoming.pathname !== "/wiki/notifications/socket") {
    socket.destroy();
    return;
  }
  const target = new URL(`${incoming.pathname}${incoming.search}`, `${gatewayBase}/`);
  const transport = target.protocol === "https:" ? https : http;
  const headers: http.OutgoingHttpHeaders = { ...req.headers, host: target.host };
  delete headers["origin"];
  delete headers["referer"];
  const upstream = transport.request({
    protocol: target.protocol,
    hostname: target.hostname,
    port: target.port || (target.protocol === "https:" ? 443 : 80),
    path: `${target.pathname}${target.search}`,
    method: "GET",
    headers,
  });
  upstream.on("upgrade", (upRes, upSocket, upHead) => {
    const lines = [`HTTP/1.1 ${upRes.statusCode ?? 101} Switching Protocols`];
    for (const [key, value] of Object.entries(upRes.headers)) {
      if (value == null) continue;
      if (Array.isArray(value)) {
        for (const item of value) lines.push(`${key}: ${item}`);
      } else {
        lines.push(`${key}: ${value}`);
      }
    }
    socket.write(`${lines.join("\r\n")}\r\n\r\n`);
    // 握手时提前到达的数据各自转给对端
    if (upHead.length) socket.write(upHead);
    if (head.length) upSocket.write(head);
    // 一端断开时另一端也断开，不留半开的连接
    for (const [from, to] of [[socket, upSocket], [upSocket, socket]] as const) {
      from.on("error", () => to.destroy());
      from.on("end", () => from.end());
      from.on("close", () => to.end());
    }
    upSocket.pipe(socket);
    socket.pipe(upSocket);
  });
  upstream.on("response", (upRes) => {
    const bodyChunks: Buffer[] = [];
    upRes.on("data", (chunk) => bodyChunks.push(Buffer.from(chunk)));
    upRes.on("end", () => {
      const body = Buffer.concat(bodyChunks);
      socket.write(
        `HTTP/1.1 ${upRes.statusCode ?? 502} Bad Gateway\r\n` +
          "Connection: close\r\n" +
          `Content-Length: ${body.length}\r\n\r\n`,
      );
      socket.write(body);
      socket.destroy();
    });
  });
  upstream.on("error", () => {
    try {
      socket.write("HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n");
    } catch {
      // ignore
    }
    socket.destroy();
  });
  upstream.end();
}

function cacheControlFor(file: string): string {
  if (file.endsWith(".html") || file.endsWith("/sw.js") || file.endsWith(".webmanifest")) {
    // no-store：Mac WebView 会把固定端口上的旧 index.html 留在磁盘缓存里。
    // 更新后它还去要上一版的入口脚本，WebKit 就报 Importing a module script failed。
    return "no-store";
  }
  return HASHED_ASSET.test(file) ? "public, max-age=31536000, immutable" : "public, max-age=3600";
}

/** 静态文件；支持 HEAD，并给出 Content-Length（下载进度、CDN 探测都需要） */
const COMPRESSIBLE = new Set([".html", ".js", ".mjs", ".css", ".json", ".svg", ".txt", ".map", ".webmanifest"]);

export function isLoopbackHost(hostHeader: string | undefined): boolean {
  const raw = String(hostHeader ?? "")
    .trim()
    .toLowerCase();
  if (!raw) {
    return false;
  }
  if (raw.startsWith("[")) {
    const end = raw.indexOf("]");
    const name = end > 0 ? raw.slice(1, end) : raw;
    return name === "::1";
  }
  const name = raw.split(":")[0];
  return name === "127.0.0.1" || name === "localhost";
}

function sendFile(req: IncomingMessage, res: ServerResponse, file: string): void {
  const stat = fs.statSync(file);
  const ext = path.extname(file).toLowerCase();
  res.statusCode = 200;
  res.setHeader("Content-Type", MIME[ext] ?? "application/octet-stream");
  res.setHeader("Cache-Control", cacheControlFor(file));
  const accept = String(req.headers["accept-encoding"] ?? "");
  const gzip = COMPRESSIBLE.has(ext) && /\bgzip\b/.test(accept) && !isLoopbackHost(req.headers.host);
  if (gzip) {
    const raw = fs.readFileSync(file);
    const body = zlib.gzipSync(raw);
    res.setHeader("Content-Encoding", "gzip");
    res.setHeader("Vary", "Accept-Encoding");
    res.setHeader("Content-Length", String(body.length));
    if (req.method === "HEAD") {
      res.end();
      return;
    }
    res.end(body);
    return;
  }
  res.setHeader("Content-Length", String(stat.size));
  if (req.method === "HEAD") {
    res.end();
    return;
  }
  fs.createReadStream(file).pipe(res);
}

/**
 * 探测 OSS 上某个安装包是否存在。结果缓存 60s：
 * 页面每次刷新都打一次 HEAD 也扛得住，发版后最多 1 分钟就看到新包。
 */
type Probe = { size: number | null; available: boolean };
const probeCache = new Map<string, { at: number; value: Promise<Probe> }>();
const PROBE_TTL = 60_000;

function probeObject(url: string): Promise<Probe> {
  const now = Date.now();
  const hit = probeCache.get(url);
  if (hit && now - hit.at < PROBE_TTL) return hit.value;

  const value = (async (): Promise<Probe> => {
    try {
      const res = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(2000) });
      if (!res.ok) return { size: null, available: false };
      const size = Number(res.headers.get("content-length") ?? 0);
      return { size: size > 0 ? size : null, available: true };
    } catch {
      // 探测超时/网络抖动：不武断判死，按「可用但大小未知」处理，免得页面闪一下「构建中」
      return { size: null, available: true };
    }
  })();

  probeCache.set(url, { at: now, value });
  return value;
}

/**
 * 历史版本索引：上传脚本会把 `<base>/index.json` 写好（见 scripts/lib/oss.mjs）。
 * 服务端只读这个对象，不持有 OSS 密钥 —— 页面要列历史版本时全靠它。
 * 同样缓存 60s，避免每个页面请求都打一次 OSS。
 */
type IndexFile = { name: string; size?: number; os?: string; optional?: boolean };
type IndexVersion = { version: string; uploadedAt?: string; files?: IndexFile[] };

let indexAt = 0;
let indexValue: IndexVersion[] = [];
let indexPending: Promise<IndexVersion[]> | null = null;

async function readVersionIndex(): Promise<IndexVersion[]> {
  const base = resolveDownloadBase();
  if (!base) return [];
  if (Date.now() - indexAt < 60_000 && indexValue.length) return indexValue;
  if (indexPending) return indexPending;

  indexPending = (async () => {
    try {
      const res = await fetch(`${base}/index.json`, { signal: AbortSignal.timeout(2500) });
      if (!res.ok) return [];
      const body = (await res.json()) as { versions?: IndexVersion[] };
      return Array.isArray(body.versions) ? body.versions : [];
    } catch {
      return [];
    }
  })();

  try {
    const value = await indexPending;
    indexValue = value;
    indexAt = Date.now();
    return value;
  } finally {
    indexPending = null;
  }
}

const osOfName = (name: string): string => (/\.(dmg|pkg)$/i.test(name) ? "mac" : "win");

const compareVersions = (a: string, b: string): number => {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i += 1) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pb[i] ?? 0) - (pa[i] ?? 0);
  }
  return 0;
};

/**
 * /version.json：下载页唯一的数据源。
 * 版本与文件名以 dist/version.json（构建时生成）为准，链接指向 OSS 直链，
 * 再用一次 HEAD 探测确认对象真的在 —— 没上传就显示「构建中」，不给 404 链接。
 * 另带 versions：当前版本 + OSS 索引里的历史版本，页面用它渲染版本下拉。
 */
function readDistVersion(distRoot: string): string {
  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(distRoot, "version.json"), "utf8")) as { version?: unknown };
    return String(manifest.version ?? "").trim();
  } catch {
    return "";
  }
}

function serveHealth(distRoot: string, req: IncomingMessage, res: ServerResponse): boolean {
  const pathname = decodeURIComponent(new URL(req.url ?? "/", "http://127.0.0.1").pathname);
  if (pathname !== HEALTH_PATH) {
    return false;
  }
  const body = JSON.stringify({ ok: true, app: "wiki-agent", version: readDistVersion(distRoot) });
  res.statusCode = 200;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "HEAD") {
    res.end();
    return true;
  }
  res.end(body);
  return true;
}

async function serveVersionJson(distRoot: string, req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  const pathname = decodeURIComponent(new URL(req.url ?? "/", "http://127.0.0.1").pathname);
  if (pathname !== VERSION_PATH) {
    return false;
  }

  let version = "";
  let builtAt: string | null = null;
  let declared: Array<{ os: string; name: string; label?: string; optional?: boolean }> = [];
  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(distRoot, "version.json"), "utf8"));
    version = String(manifest.version ?? "");
    builtAt = typeof manifest.builtAt === "string" ? manifest.builtAt : null;
    declared = Array.isArray(manifest.files) ? manifest.files : [];
  } catch {
    // 没有 manifest 就没有可信的清单；返回空列表，页面保留 HTML 里的兜底文案
  }

  const base = resolveDownloadBase();
  const urlOf = (ver: string, name: string) => (base ? `${base}/${encodeURIComponent(ver)}/${encodeURIComponent(name)}` : "");

  const files = await Promise.all(
    declared.map(async (file) => {
      const url = urlOf(version, file.name);
      const probe = url ? await probeObject(url) : { size: null, available: false };
      return {
        os: file.os,
        name: file.name,
        label: file.label ?? "",
        url,
        size: probe.size,
        available: probe.available,
        optional: Boolean(file.optional),
      };
    }),
  );

  // 历史版本：索引优先，当前版本用上面探测过的结果覆盖（那是唯一确定真实的）
  const index = await readVersionIndex();
  const versions = index
    .filter((entry) => entry.version && Array.isArray(entry.files))
    .map((entry) => ({
      version: entry.version,
      files: (entry.files ?? []).map((file) => ({
        os: file.os || osOfName(file.name),
        name: file.name,
        label: "",
        url: urlOf(entry.version, file.name),
        size: typeof file.size === "number" ? file.size : null,
        available: true,
        optional: Boolean(file.optional),
      })),
    }));

  const currentEntry = {
    version,
    files: files.map((f) => ({ ...f })),
  };
  const withCurrent = versions.some((v) => v.version === version)
    ? versions.map((v) => (v.version === version ? currentEntry : v))
    : [currentEntry, ...versions].filter((v) => v.version);
  withCurrent.sort((a, b) => compareVersions(a.version, b.version));

  const body = JSON.stringify({ version, builtAt, files, versions: withCurrent }, null, 2);
  res.statusCode = 200;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache");
  if (req.method === "HEAD") {
    res.end();
    return true;
  }
  res.end(body);
  return true;
}

/** 安装包已迁到 OSS：这里只说明去哪拿，别再让旧链接默默 404 */
function serveLegacyDownload(req: IncomingMessage, res: ServerResponse): boolean {
  const pathname = decodeURIComponent(new URL(req.url ?? "/", "http://127.0.0.1").pathname);
  if (!pathname.startsWith("/downloads/")) {
    return false;
  }
  res.statusCode = 410;
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.end("Gone：安装包已迁到对象存储，请用 /version.json 里的直链。\n");
  return true;
}

function redirect(res: ServerResponse, to: string): void {
  res.statusCode = 308;
  res.setHeader("Location", to);
  res.end();
}

function serveStatic(distRoot: string, req: IncomingMessage, res: ServerResponse): void {
  const pathname = decodeURIComponent(new URL(req.url ?? "/", "http://127.0.0.1").pathname);

  const to = REDIRECTS[pathname];
  if (to) {
    redirect(res, to);
    return;
  }

  if (pathname.length > 1 && pathname.endsWith("/") && isSpaPath(pathname.replace(/\/+$/, ""))) {
    redirect(res, `${encodeURI(pathname.replace(/\/+$/, ""))}${new URL(req.url ?? "/", "http://127.0.0.1").search}`);
    return;
  }

  // 目录请求补 index.html
  const asDir = pathname.endsWith("/") ? path.join(pathname, "index.html") : pathname;

  /** 读 dist 里的文件；越界返回 null */
  const pick = (relative: string): string | null => {
    const file = path.resolve(distRoot, `.${relative}`);
    if (file !== distRoot && !file.startsWith(`${distRoot}${path.sep}`)) {
      return null;
    }
    return fs.existsSync(file) && fs.statSync(file).isFile() ? file : null;
  };

  // 1) 根路径 = 宣传页。必须先于 index.html 命中，否则 / 又回落到编辑器外壳
  if (asDir === "/" || asDir === "/index.html") {
    const home = pick(`/${HOME_PAGE}`);
    if (home) {
      sendFile(req, res, home);
      return;
    }
  }

  // 2) dist 里的真实文件（含 /download.html、/logo.png、/assets/*）
  const direct = pick(asDir);
  if (direct) {
    sendFile(req, res, direct);
    return;
  }

  // 3) 编辑器 SPA：/app、/login、/s 及子路径一律回到入口，前端自己的深链刷新也能用
  if (isSpaPath(pathname) || wantsPage(req, pathname)) {
    const app = pick("/index.html");
    if (app) {
      sendFile(req, res, app);
      return;
    }
  }

  res.statusCode = 404;
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.end("Not found");
}

/**
 * 固定端口，保证 WebView 源一直是 http://127.0.0.1:47321。
 * 端口一变，localStorage（登录态、本地页）就对不上。被占用时才退回随机端口。
 */
const DESKTOP_PORT = Number(process.env.EDITOR_PORT || 47321);

let activeServer: http.Server | null = null;

export function closeDesktopServer(): Promise<void> {
  const server = activeServer;
  activeServer = null;
  if (!server) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
}

/** 本机静态页 + 同源代理 Nest（/auth /wiki），避免 WebView CORS。 */
export function startDesktopServer(distDir: string): Promise<number> {
  const root = path.resolve(distDir);
  const gatewayBase = resolveGatewayBase();
  console.error(`[desktop-server] gateway=${gatewayBase} dist=${root}`);
  const server = http.createServer((req, res) => {
    void handleRequest(root, gatewayBase, req, res);
  });
  activeServer = server;
  server.on("upgrade", (req, socket, head) => {
    proxyWsUpgrade(req, socket, head, gatewayBase);
  });

  const listen = (port: number): Promise<number> =>
    new Promise((resolve, reject) => {
      const onError = (err: NodeJS.ErrnoException) => {
        server.off("error", onError);
        if (err.code === "EADDRINUSE" && port !== 0) {
          resolve(listen(0));
          return;
        }
        reject(err);
      };
      server.once("error", onError);
      server.listen(port, "127.0.0.1", () => {
        server.off("error", onError);
        const address = server.address();
        if (!address || typeof address === "string") {
          reject(new Error("DESKTOP_PORT"));
          return;
        }
        resolve(address.port);
      });
    });

  return listen(Number.isFinite(DESKTOP_PORT) && DESKTOP_PORT > 0 ? DESKTOP_PORT : 47321);
}

async function handleRequest(
  root: string,
  gatewayBase: string,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  if (await handleMergeConflict(req, res, gatewayBase)) {
    return;
  }
  if (await handleWorkBridge(req, res)) {
    return;
  }
  if (await handleMcpHttp(req, res, gatewayBase)) {
    return;
  }
  const pathname = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
  try {
    decodeURIComponent(pathname);
  } catch {
    res.statusCode = 400;
    res.end("Bad request");
    return;
  }
  if (req.method !== "GET" && req.method !== "HEAD" && !shouldProxy(pathname)) {
    res.statusCode = 405;
    res.setHeader("Allow", "GET, HEAD");
    res.end();
    return;
  }
  if (shouldProxy(pathname)) {
    proxyToGateway(req, res, gatewayBase);
    return;
  }
  if (serveLegacyDownload(req, res)) {
    return;
  }
  if (serveHealth(root, req, res)) {
    return;
  }
  try {
    const handled = await serveVersionJson(root, req, res);
    if (!handled) {
      serveStatic(root, req, res);
    }
  } catch {
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ version: "", files: [] }));
    }
  }
}
