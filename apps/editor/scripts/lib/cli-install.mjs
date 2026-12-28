/**
 * 把 wiki-agent 注册成全局命令。桌面端启动时自动调用，之后命令行独立运行，不需要打开编辑器。
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const NAME = "wiki-agent";
const MARK = "wiki-agent-cli";
const RC_BEGIN = "# >>> wiki-agent cli >>>";
const RC_END = "# <<< wiki-agent cli <<<";
const WIN_NODE = "wiki-agent-cli.exe";
const BUNDLE = "wiki-cli.mjs";

function homeDir(env) {
  return env.HOME || env.USERPROFILE || os.homedir();
}

function cliHome(env) {
  const custom = String(env.WIKI_HOME || "").trim();
  return custom ? path.resolve(custom) : path.join(homeDir(env), ".wiki-agent");
}

export function cliRuntimeDir(env = process.env) {
  return path.join(cliHome(env), "cli");
}

function disabledMarker(env) {
  return path.join(cliHome(env), "cli-disabled");
}

export function defaultCliBinDir(env = process.env, platform = process.platform) {
  const custom = String(env.WIKI_CLI_BIN || "").trim();
  if (custom) return path.resolve(custom);
  if (platform === "win32") return path.join(cliHome(env), "bin");
  return path.join(homeDir(env), ".local", "bin");
}

function samePath(a, b, platform) {
  const left = path.resolve(a);
  const right = path.resolve(b);
  return platform === "win32" ? left.toLowerCase() === right.toLowerCase() : left === right;
}

export function pathHasDir(dir, env = process.env, platform = process.platform) {
  return String(env.PATH || env.Path || "")
    .split(platform === "win32" ? ";" : ":")
    .map((item) => item.trim().replace(/^"|"$/g, ""))
    .filter(Boolean)
    .some((item) => samePath(item, dir, platform));
}

function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

function readText(file) {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return null;
  }
}

function writeIfChanged(file, content, mode) {
  if (readText(file) !== content) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, content, { encoding: "utf8", mode: mode ?? 0o644 });
    fs.renameSync(tmp, file);
  }
  if (mode && process.platform !== "win32") fs.chmodSync(file, mode);
}

function launcherPath(binDir, platform) {
  return path.join(binDir, platform === "win32" ? `${NAME}.cmd` : NAME);
}

function isOurLauncher(file) {
  const text = readText(file);
  if (text === null) return false;
  return text.includes(MARK) || /wiki(-cli)?\.mjs/.test(text);
}

/** cmd 批处理按系统代码页读取，非 ASCII 路径尽量换成 %USERPROFILE% 这类变量 */
function cmdPath(file, env) {
  const profile = env.USERPROFILE || "";
  if (profile && file.toLowerCase().startsWith(`${profile.toLowerCase()}\\`)) {
    return `%USERPROFILE%${file.slice(profile.length).replace(/%/g, "%%")}`;
  }
  return file.replace(/%/g, "%%");
}

export function launcherSource(entry, platform = process.platform, { node = process.execPath, env = process.env } = {}) {
  if (platform === "win32") {
    return [
      "@echo off",
      `rem ${MARK}`,
      "setlocal",
      `set "WIKI_NODE=${cmdPath(node, env)}"`,
      'if not exist "%WIKI_NODE%" set "WIKI_NODE=node"',
      `"%WIKI_NODE%" "${cmdPath(entry, env)}" %*`,
      "exit /b %ERRORLEVEL%",
      "",
    ].join("\r\n");
  }
  return [
    "#!/bin/sh",
    `# ${MARK}`,
    `WIKI_NODE=${shellQuote(node)}`,
    'if [ ! -x "$WIKI_NODE" ]; then WIKI_NODE="$(command -v node)"; fi',
    'if [ -z "$WIKI_NODE" ]; then',
    '  echo "找不到 wiki-agent 运行时，请重新打开一次 wiki-agent 桌面端" >&2',
    "  exit 1",
    "fi",
    `exec "$WIKI_NODE" ${shellQuote(entry)} "$@"`,
    "",
  ].join("\n");
}

function windowsBundledLauncher(binDir, runtime, env) {
  const root = samePath(path.dirname(binDir), path.dirname(runtime), "win32")
    ? `%~dp0..\\${path.basename(runtime)}`
    : cmdPath(runtime, env);
  return [
    "@echo off",
    `rem ${MARK}`,
    "setlocal",
    `set "WIKI_CLI=${root}"`,
    `if exist "%WIKI_CLI%\\${WIN_NODE}" goto run`,
    'powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "%WIKI_CLI%\\prepare.ps1"',
    "if errorlevel 1 exit /b 1",
    ":run",
    `"%WIKI_CLI%\\${WIN_NODE}" "%WIKI_CLI%\\${BUNDLE}" %*`,
    "exit /b %ERRORLEVEL%",
    "",
  ].join("\r\n");
}

/**
 * 桌面端自带的 node 被改成了 GUI 子系统，直接在终端里跑拿不到控制台。
 * 第一次用命令行时复制一份并改回控制台子系统，也不受桌面端清理 wiki-agent-service.exe 的影响。
 */
const PREPARE_PS1 = `\uFEFF$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$meta = Get-Content -LiteralPath (Join-Path $root "runtime.json") -Raw -Encoding UTF8 | ConvertFrom-Json
$src = [string]$meta.node
if (-not (Test-Path -LiteralPath $src)) {
  [Console]::Error.WriteLine("找不到 wiki-agent 运行时，请重新打开一次 wiki-agent 桌面端")
  exit 1
}
$dst = Join-Path $root "${WIN_NODE}"
$tmp = "$dst.$PID.tmp"
try {
  Copy-Item -LiteralPath $src -Destination $tmp -Force
  (Get-Item -LiteralPath $tmp).IsReadOnly = $false
  $fs = [IO.File]::Open($tmp, "Open", "ReadWrite")
  try {
    $reader = New-Object IO.BinaryReader($fs)
    $fs.Position = 0x3c
    $pe = $reader.ReadInt32()
    $fs.Position = $pe + 24 + 68
    $fs.WriteByte(3)
    $fs.WriteByte(0)
  } finally { $fs.Close() }
  Move-Item -LiteralPath $tmp -Destination $dst -Force
} catch {
  Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue
  [Console]::Error.WriteLine($_.Exception.Message)
  exit 1
}
`.replace(/\n/g, "\r\n");

function nodeStamp(file) {
  const stat = fs.statSync(file);
  return `${stat.size}:${Math.floor(stat.mtimeMs)}`;
}

function readMeta(runtime) {
  try {
    return JSON.parse(fs.readFileSync(path.join(runtime, "runtime.json"), "utf8"));
  } catch {
    return {};
  }
}

function isTemporaryApp(file) {
  return file.includes("/AppTranslocation/") || file.startsWith("/Volumes/");
}

/* ------------------------------------------------------------------ PATH */

function rcFiles(env) {
  const home = homeDir(env);
  const shell = path.basename(String(env.SHELL || ""));
  if (shell === "zsh") return [path.join(env.ZDOTDIR || home, ".zshrc")];
  if (shell === "bash") {
    const profile = path.join(home, ".bash_profile");
    return [fs.existsSync(profile) || process.platform === "darwin" ? profile : path.join(home, ".bashrc")];
  }
  if (shell === "fish") return [path.join(home, ".config", "fish", "conf.d", "wiki-agent.fish")];
  return [path.join(home, ".zshrc"), path.join(home, ".profile")];
}

function rcMentions(text, binDir, home) {
  if (!text) return false;
  if (text.includes(binDir)) return true;
  const rel = path.relative(home, binDir);
  if (rel.startsWith("..") || path.isAbsolute(rel)) return false;
  return [`$HOME/${rel}`, `\${HOME}/${rel}`, `~/${rel}`].some((item) => text.includes(item));
}

function ensureUnixPath(binDir, env) {
  if (["/usr/local/bin", "/usr/bin", "/bin", "/opt/homebrew/bin"].includes(path.resolve(binDir))) return [];
  const home = homeDir(env);
  const rel = path.relative(home, binDir);
  const shown = rel.startsWith("..") ? binDir : `$HOME/${rel}`;
  const shell = path.basename(String(env.SHELL || ""));
  const zdot = env.ZDOTDIR || home;
  const known =
    shell === "zsh"
      ? [".zshrc", ".zprofile", ".zshenv", ".zlogin"].map((name) => path.join(zdot, name))
      : shell === "bash"
        ? [".bash_profile", ".bashrc", ".bash_login", ".profile"].map((name) => path.join(home, name))
        : [];
  if (known.some((file) => rcMentions(readText(file), binDir, home))) return [];
  const changed = [];
  for (const file of rcFiles(env)) {
    const text = readText(file) ?? "";
    if (rcMentions(text, binDir, home)) continue;
    const line = file.endsWith(".fish")
      ? `fish_add_path -g "${shown}"`
      : `case ":$PATH:" in *":${shown}:"*) ;; *) export PATH="${shown}:$PATH" ;; esac`;
    const gap = text && !text.endsWith("\n") ? "\n" : "";
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, `${gap}\n${RC_BEGIN}\n${line}\n${RC_END}\n`);
    changed.push(file);
  }
  return changed;
}

function removeUnixPath(env) {
  const home = homeDir(env);
  const files = new Set([
    ...rcFiles(env),
    path.join(home, ".zshrc"),
    path.join(home, ".bash_profile"),
    path.join(home, ".bashrc"),
    path.join(home, ".profile"),
  ]);
  for (const file of files) {
    const text = readText(file);
    if (!text?.includes(RC_BEGIN)) continue;
    const start = text.indexOf(RC_BEGIN);
    const end = text.indexOf(RC_END, start);
    if (end < 0) continue;
    const before = text.slice(0, start).replace(/\n\n$/, "\n");
    const after = text.slice(end + RC_END.length).replace(/^\n/, "");
    fs.writeFileSync(file, before + after);
  }
}

function windowsPathScript(remove) {
  return `
$ErrorActionPreference = "Stop"
$dir = $env:WIKI_CLI_PATH_DIR
$norm = $dir.TrimEnd("\\")
$key = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey("Environment")
try {
  $raw = [string]$key.GetValue("Path", "", [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
  $parts = @($raw -split ";" | Where-Object { $_ -ne "" })
  $others = @($parts | Where-Object { [Environment]::ExpandEnvironmentVariables($_).Trim('"').TrimEnd("\\") -ine $norm })
  $has = $others.Count -ne $parts.Count
  ${remove ? "if (-not $has) { exit 0 }; $next = $others" : "if ($has) { exit 0 }; $next = @($parts + $dir)"}
  $key.SetValue("Path", ($next -join ";"), [Microsoft.Win32.RegistryValueKind]::ExpandString)
} finally { $key.Close() }
try {
  Add-Type -Namespace WikiAgent -Name Native -MemberDefinition '[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr SendMessageTimeout(IntPtr h, uint m, UIntPtr w, string l, uint f, uint t, out UIntPtr r);'
  $r = [UIntPtr]::Zero
  [void][WikiAgent.Native]::SendMessageTimeout([IntPtr]0xffff, 0x1a, [UIntPtr]::Zero, "Environment", 2, 2000, [ref]$r)
} catch {}
exit 0
`;
}

function updateWindowsPath(binDir, remove = false) {
  const encoded = Buffer.from(windowsPathScript(remove), "utf16le").toString("base64");
  const result = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded], {
    env: { ...process.env, WIKI_CLI_PATH_DIR: binDir },
    windowsHide: true,
    stdio: "ignore",
    timeout: 30_000,
  });
  return result.status === 0;
}

/* --------------------------------------------------------------- install */

export function installGlobalCli({
  entry,
  binDir,
  platform = process.platform,
  node = process.execPath,
  bundled = false,
  auto = false,
  env = process.env,
  configurePath,
} = {}) {
  const dir = binDir || defaultCliBinDir(env, platform);
  const launcher = launcherPath(dir, platform);
  const runtime = cliRuntimeDir(env);
  const withPath = configurePath ?? (!binDir && !String(env.WIKI_CLI_BIN || "").trim());
  const base = { name: NAME, binDir: dir, launcher };

  if (auto) {
    if (fs.existsSync(disabledMarker(env))) return { ...base, skipped: "disabled" };
    if (isTemporaryApp(entry) || isTemporaryApp(node)) return { ...base, skipped: "temporary" };
    if (fs.existsSync(launcher) && !isOurLauncher(launcher)) return { ...base, skipped: "foreign" };
  } else {
    fs.rmSync(disabledMarker(env), { force: true });
  }

  const meta = readMeta(runtime);
  let source = launcherSource(entry, platform, { node, env });
  let next = { ...meta };

  if (bundled) {
    const target = path.join(runtime, BUNDLE);
    writeIfChanged(target, fs.readFileSync(entry, "utf8"));
    const winNode = path.join(runtime, WIN_NODE);
    const origin = platform === "win32" && samePath(node, winNode, platform) && meta.node ? meta.node : node;
    const stamp = fs.existsSync(origin) ? nodeStamp(origin) : meta.stamp;
    next = { ...meta, node: origin, stamp };
    if (platform === "win32") {
      if (meta.stamp && meta.stamp !== stamp) {
        try {
          fs.rmSync(winNode, { force: true });
        } catch {
          next.stamp = meta.stamp;
        }
      }
      writeIfChanged(path.join(runtime, "prepare.ps1"), PREPARE_PS1);
      source = windowsBundledLauncher(dir, runtime, env);
    } else {
      source = launcherSource(target, platform, { node: origin, env });
    }
  }

  writeIfChanged(launcher, source, 0o755);

  let onPath = pathHasDir(dir, env, platform);
  let pathFiles = [];
  let pathAdded = false;
  if (withPath) {
    if (platform === "win32") {
      if (auto && meta.pathDir && samePath(meta.pathDir, dir, platform)) {
        onPath = true;
      } else if (updateWindowsPath(dir)) {
        pathAdded = !onPath;
        onPath = true;
        next.pathDir = dir;
      }
    } else {
      pathFiles = ensureUnixPath(dir, env);
      pathAdded = pathFiles.length > 0;
      onPath = true;
    }
  }
  if (bundled || next.pathDir) writeIfChanged(path.join(runtime, "runtime.json"), `${JSON.stringify(next, null, 2)}\n`);

  return { ...base, onPath, pathAdded, pathFiles };
}

/** 给 MCP 客户端用的绝对启动命令，不依赖对方的 PATH */
export function cliLaunchCommand({ entry, bundled = false, platform = process.platform, node = process.execPath, env = process.env }) {
  if (!bundled) return { command: node, args: [entry] };
  const runtime = cliRuntimeDir(env);
  const copy = path.join(runtime, BUNDLE);
  const target = fs.existsSync(copy) ? copy : entry;
  if (platform === "win32") {
    const winNode = path.join(runtime, WIN_NODE);
    if (fs.existsSync(winNode)) return { command: winNode, args: [target] };
    return { command: "cmd.exe", args: ["/c", launcherPath(defaultCliBinDir(env, platform), platform)] };
  }
  return { command: node, args: [target] };
}

export function uninstallGlobalCli({ binDir, platform = process.platform, auto = false, env = process.env } = {}) {
  const dir = binDir || defaultCliBinDir(env, platform);
  const launcher = launcherPath(dir, platform);
  const runtime = cliRuntimeDir(env);
  const meta = readMeta(runtime);
  const removed = isOurLauncher(launcher);
  if (removed) fs.rmSync(launcher, { force: true });
  if (platform === "win32") {
    if (meta.pathDir) updateWindowsPath(meta.pathDir, true);
  } else {
    removeUnixPath(env);
  }
  try {
    fs.rmSync(runtime, { recursive: true, force: true });
  } catch {
    // Windows 上正在运行的命令行删不掉自己的运行时
  }
  if (!auto) writeIfChanged(disabledMarker(env), "1\n");
  return { launcher, removed };
}
