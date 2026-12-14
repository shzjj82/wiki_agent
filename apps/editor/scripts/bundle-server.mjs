import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = path.resolve(root, "../..");
const outfile = path.join(root, "src-tauri/resources/desktop-server.mjs");
const DEFAULT_GATEWAY = "https://api.championsea.online";

/** 只读指定 key，避免误用 GATEWAY_BASE_URL（本地 Vite 代理）烤进安装包 / web server。 */
function readEnvKey(file, key) {
  try {
    const text = fs.readFileSync(file, "utf8");
    for (const line of text.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) {
        continue;
      }
      const eq = trimmed.indexOf("=");
      if (eq <= 0) {
        continue;
      }
      if (trimmed.slice(0, eq).trim() !== key) {
        continue;
      }
      let value = trimmed.slice(eq + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      return value.replace(/\/$/, "");
    }
  } catch {
    // ignore
  }
  return "";
}

function isLocalGateway(url) {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    return (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "0.0.0.0" ||
      host === "::1" ||
      host.endsWith(".local")
    );
  } catch {
    return false;
  }
}

const allowLocal = process.env.DESKTOP_ALLOW_LOCAL_GATEWAY === "1";
const envFile = path.join(repoRoot, ".env");
// 发版 / 网页部署只认 DESKTOP_GATEWAY_BASE；GATEWAY_BASE_URL 留给本地 Vite 代理。
const rawGateway = (
  process.env.DESKTOP_GATEWAY_BASE ||
  readEnvKey(envFile, "DESKTOP_GATEWAY_BASE") ||
  DEFAULT_GATEWAY
).replace(/\/$/, "");

let gatewayBase = rawGateway;
if (isLocalGateway(gatewayBase) && !allowLocal) {
  console.warn(
    `[bundle-server] 拒绝把本机网关烤进桌面包：${gatewayBase}\n` +
      `  将改用 ${DEFAULT_GATEWAY}（本地调试可设 DESKTOP_ALLOW_LOCAL_GATEWAY=1）`,
  );
  gatewayBase = DEFAULT_GATEWAY;
}

await build({
  entryPoints: [path.join(root, "server/desktopMain.ts")],
  bundle: true,
  platform: "node",
  format: "esm",
  outfile,
  logLevel: "info",
  define: {
    "process.env.DESKTOP_GATEWAY_BASE": JSON.stringify(gatewayBase),
  },
});

console.log(`desktop-server gateway → ${gatewayBase}`);
