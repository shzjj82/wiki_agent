/** 发版 / 打包用的网关解析（bundle-server、测试共用） */

export const DEFAULT_GATEWAY = "https://api.championsea.online";

export function stripSlash(url) {
  return String(url || "").trim().replace(/\/$/, "");
}

export function isLocalGateway(url) {
  try {
    const host = new URL(url).hostname.toLowerCase();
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

/** 两个基址是否指向同一站点（忽略末尾斜杠与默认端口） */
export function sameSite(a, b) {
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

/**
 * 打包时选网关：只用 DESKTOP_GATEWAY_BASE（或显式传入），
 * 若与站点对外地址相同则回退默认 API；本机地址默认拒绝。
 */
export function resolvePackGateway({
  desktopGateway = "",
  publicOrigin = "",
  allowLocal = false,
  defaultGateway = DEFAULT_GATEWAY,
} = {}) {
  let gateway = stripSlash(desktopGateway) || defaultGateway;
  if (isLocalGateway(gateway) && !allowLocal) {
    return { gateway: defaultGateway, reason: "local" };
  }
  if (publicOrigin && sameSite(gateway, publicOrigin)) {
    return { gateway: defaultGateway, reason: "same-as-public-origin" };
  }
  return { gateway, reason: null };
}

/**
 * 运行时选网关：环境变量可覆盖烤进值（pm2 改 GATEWAY_BASE_URL 即可救急，不必重打包）。
 * 优先级：runtime env → bake → default。
 */
export function resolveRuntimeGateway({
  runtimeGateway = "",
  bakedGateway = "",
  publicOrigin = "",
  defaultGateway = DEFAULT_GATEWAY,
} = {}) {
  const runtime = stripSlash(runtimeGateway);
  const baked = stripSlash(bakedGateway);
  let gateway = runtime || baked || defaultGateway;
  if (publicOrigin && sameSite(gateway, publicOrigin)) {
    const fallback = stripSlash(baked) && !sameSite(baked, publicOrigin) ? baked : defaultGateway;
    return { gateway: fallback, reason: "same-as-public-origin", usedRuntime: Boolean(runtime) };
  }
  return { gateway, reason: null, usedRuntime: Boolean(runtime) };
}
