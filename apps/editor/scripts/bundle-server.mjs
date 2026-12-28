import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { DEFAULT_GATEWAY, resolvePackGateway, stripSlash } from "./lib/gateway.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = path.resolve(root, "../..");
const outfile = path.join(root, "src-tauri/resources/desktop-server.mjs");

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
      return stripSlash(value);
    }
  } catch {
    // ignore
  }
  return "";
}

const envFile = path.join(repoRoot, ".env");
const allowLocal = process.env.DESKTOP_ALLOW_LOCAL_GATEWAY === "1";
const desktopGateway =
  process.env.DESKTOP_GATEWAY_BASE || readEnvKey(envFile, "DESKTOP_GATEWAY_BASE") || "";
const publicOrigin =
  process.env.VITE_EDITOR_PUBLIC_ORIGIN || readEnvKey(envFile, "VITE_EDITOR_PUBLIC_ORIGIN") || "";

const { gateway: gatewayBase, reason } = resolvePackGateway({
  desktopGateway,
  publicOrigin,
  allowLocal,
  defaultGateway: DEFAULT_GATEWAY,
});

if (reason === "local") {
  console.warn(
    `[bundle-server] 拒绝把本机网关烤进桌面包：${stripSlash(desktopGateway)}\n` +
      `  将改用 ${DEFAULT_GATEWAY}（本地调试可设 DESKTOP_ALLOW_LOCAL_GATEWAY=1）`,
  );
}
if (reason === "same-as-public-origin") {
  console.warn(
    `[bundle-server] DESKTOP_GATEWAY_BASE 与 VITE_EDITOR_PUBLIC_ORIGIN 相同（${stripSlash(desktopGateway) || gatewayBase}），` +
      `会把 /wiki 代理回站点自己。将改用 ${DEFAULT_GATEWAY}`,
  );
}

await build({
  entryPoints: [path.join(root, "server/desktopMain.ts")],
  bundle: true,
  platform: "node",
  format: "esm",
  outfile,
  logLevel: "info",
  // 烤到独立常量，不要 define 掉 process.env.*，否则运行时 GATEWAY_BASE_URL 无法覆盖。
  define: {
    __BAKED_GATEWAY_BASE__: JSON.stringify(gatewayBase),
  },
});

await build({
  entryPoints: [path.join(root, "scripts/wiki.mjs")],
  bundle: true,
  platform: "node",
  format: "esm",
  outfile: path.join(root, "src-tauri/resources/wiki-cli.mjs"),
  logLevel: "info",
  define: {
    __BAKED_GATEWAY_BASE__: JSON.stringify(gatewayBase),
    __WIKI_CLI_BUNDLED__: "true",
  },
});

console.log(`desktop-server gateway → ${gatewayBase}`);
