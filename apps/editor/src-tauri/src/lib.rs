use std::fs::OpenOptions;
use std::io::{Read, Write};
#[cfg(not(debug_assertions))]
use std::io::{BufRead, BufReader};
#[cfg(all(not(debug_assertions), target_os = "windows"))]
use std::net::TcpStream;
#[cfg(any(not(debug_assertions), target_os = "windows"))]
use std::path::Path;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
#[cfg(not(debug_assertions))]
use std::sync::mpsc;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

mod browser_cmd;
mod export_cmd;
mod required_update;

use required_update::enforce_required_update;

use serde::Deserialize;
use tauri::Manager;

#[cfg(target_os = "macos")]
const CHECK_UPDATE_MENU_ID: &str = "check-update";

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
struct NativeMenuLabels {
    check_update: String,
    about: String,
    services: String,
    hide: String,
    hide_others: String,
    show_all: String,
    quit: String,
    file: String,
    close_window: String,
    edit: String,
    undo: String,
    redo: String,
    cut: String,
    copy: String,
    paste: String,
    select_all: String,
    view: String,
    fullscreen: String,
    window: String,
    minimize: String,
    zoom: String,
    help: String,
}

#[cfg(target_os = "macos")]
impl NativeMenuLabels {
    fn zh() -> Self {
        Self {
            check_update: "检查更新".into(),
            about: "关于 wiki-agent".into(),
            services: "服务".into(),
            hide: "隐藏 wiki-agent".into(),
            hide_others: "隐藏其他".into(),
            show_all: "全部显示".into(),
            quit: "退出 wiki-agent".into(),
            file: "文件".into(),
            close_window: "关闭窗口".into(),
            edit: "编辑".into(),
            undo: "撤销".into(),
            redo: "重做".into(),
            cut: "剪切".into(),
            copy: "复制".into(),
            paste: "粘贴".into(),
            select_all: "全选".into(),
            view: "显示".into(),
            fullscreen: "进入全屏".into(),
            window: "窗口".into(),
            minimize: "最小化".into(),
            zoom: "缩放".into(),
            help: "帮助".into(),
        }
    }

    fn en() -> Self {
        Self {
            check_update: "Check for updates".into(),
            about: "About wiki-agent".into(),
            services: "Services".into(),
            hide: "Hide wiki-agent".into(),
            hide_others: "Hide Others".into(),
            show_all: "Show All".into(),
            quit: "Quit wiki-agent".into(),
            file: "File".into(),
            close_window: "Close Window".into(),
            edit: "Edit".into(),
            undo: "Undo".into(),
            redo: "Redo".into(),
            cut: "Cut".into(),
            copy: "Copy".into(),
            paste: "Paste".into(),
            select_all: "Select All".into(),
            view: "View".into(),
            fullscreen: "Enter Full Screen".into(),
            window: "Window".into(),
            minimize: "Minimize".into(),
            zoom: "Zoom".into(),
            help: "Help".into(),
        }
    }

    fn from_system() -> Self {
        let lang = std::env::var("LANG")
            .or_else(|_| std::env::var("LC_ALL"))
            .unwrap_or_default()
            .to_lowercase();
        if lang.starts_with("zh") {
            Self::zh()
        } else {
            Self::en()
        }
    }
}

/// 用当前界面语言重建系统菜单（含检查更新），避免菜单栏一直是英文默认项。
#[cfg(target_os = "macos")]
fn apply_native_menu(app: &tauri::AppHandle, labels: &NativeMenuLabels) -> Result<(), String> {
    use tauri::menu::{
        AboutMetadata, Menu, MenuItem, PredefinedMenuItem, Submenu, HELP_SUBMENU_ID, WINDOW_SUBMENU_ID,
    };

    let pkg = app.package_info();
    let about_meta = AboutMetadata {
        name: Some(pkg.name.clone()),
        version: Some(pkg.version.to_string()),
        copyright: app.config().bundle.copyright.clone(),
        authors: app.config().bundle.publisher.clone().map(|p| vec![p]),
        ..Default::default()
    };
    let check = MenuItem::with_id(app, CHECK_UPDATE_MENU_ID, &labels.check_update, true, None::<&str>)
        .map_err(|err| err.to_string())?;
    let app_menu = Submenu::with_items(
        app,
        pkg.name.clone(),
        true,
        &[
            &PredefinedMenuItem::about(app, Some(labels.about.as_str()), Some(about_meta)).map_err(|err| err.to_string())?,
            &check,
            &PredefinedMenuItem::separator(app).map_err(|err| err.to_string())?,
            &PredefinedMenuItem::services(app, Some(labels.services.as_str())).map_err(|err| err.to_string())?,
            &PredefinedMenuItem::separator(app).map_err(|err| err.to_string())?,
            &PredefinedMenuItem::hide(app, Some(labels.hide.as_str())).map_err(|err| err.to_string())?,
            &PredefinedMenuItem::hide_others(app, Some(labels.hide_others.as_str())).map_err(|err| err.to_string())?,
            &PredefinedMenuItem::show_all(app, Some(labels.show_all.as_str())).map_err(|err| err.to_string())?,
            &PredefinedMenuItem::separator(app).map_err(|err| err.to_string())?,
            &PredefinedMenuItem::quit(app, Some(labels.quit.as_str())).map_err(|err| err.to_string())?,
        ],
    )
    .map_err(|err| err.to_string())?;
    let file_menu = Submenu::with_items(
        app,
        &labels.file,
        true,
        &[&PredefinedMenuItem::close_window(app, Some(labels.close_window.as_str())).map_err(|err| err.to_string())?],
    )
    .map_err(|err| err.to_string())?;
    let edit_menu = Submenu::with_items(
        app,
        &labels.edit,
        true,
        &[
            &PredefinedMenuItem::undo(app, Some(labels.undo.as_str())).map_err(|err| err.to_string())?,
            &PredefinedMenuItem::redo(app, Some(labels.redo.as_str())).map_err(|err| err.to_string())?,
            &PredefinedMenuItem::separator(app).map_err(|err| err.to_string())?,
            &PredefinedMenuItem::cut(app, Some(labels.cut.as_str())).map_err(|err| err.to_string())?,
            &PredefinedMenuItem::copy(app, Some(labels.copy.as_str())).map_err(|err| err.to_string())?,
            &PredefinedMenuItem::paste(app, Some(labels.paste.as_str())).map_err(|err| err.to_string())?,
            &PredefinedMenuItem::select_all(app, Some(labels.select_all.as_str())).map_err(|err| err.to_string())?,
        ],
    )
    .map_err(|err| err.to_string())?;
    let view_menu = Submenu::with_items(
        app,
        &labels.view,
        true,
        &[&PredefinedMenuItem::fullscreen(app, Some(labels.fullscreen.as_str())).map_err(|err| err.to_string())?],
    )
    .map_err(|err| err.to_string())?;
    let window_menu = Submenu::with_id_and_items(
        app,
        WINDOW_SUBMENU_ID,
        &labels.window,
        true,
        &[
            &PredefinedMenuItem::minimize(app, Some(labels.minimize.as_str())).map_err(|err| err.to_string())?,
            &PredefinedMenuItem::maximize(app, Some(labels.zoom.as_str())).map_err(|err| err.to_string())?,
            &PredefinedMenuItem::separator(app).map_err(|err| err.to_string())?,
            &PredefinedMenuItem::close_window(app, Some(labels.close_window.as_str())).map_err(|err| err.to_string())?,
        ],
    )
    .map_err(|err| err.to_string())?;
    let help_menu = Submenu::with_id_and_items(app, HELP_SUBMENU_ID, &labels.help, true, &[])
        .map_err(|err| err.to_string())?;
    let menu = Menu::with_items(
        app,
        &[&app_menu, &file_menu, &edit_menu, &view_menu, &window_menu, &help_menu],
    )
    .map_err(|err| err.to_string())?;
    app.set_menu(menu).map_err(|err| err.to_string())?;
    Ok(())
}

#[cfg(target_os = "macos")]
fn install_native_menu(app: &tauri::App) {
    use tauri::Emitter;

    let _ = apply_native_menu(app.handle(), &NativeMenuLabels::from_system());
    app.on_menu_event(|app, event| {
        if event.id().as_ref() == CHECK_UPDATE_MENU_ID {
            let _ = app.emit("app-update-check", ());
        }
    });
}

const AI_COMMAND_TIMEOUT: Duration = Duration::from_secs(20);
const AI_OUTPUT_LIMIT: usize = 16 * 1024;
const AI_FILE_LIMIT: u64 = 256 * 1024;

fn clip_output(text: String) -> String {
    if text.len() <= AI_OUTPUT_LIMIT {
        return text;
    }
    let mut end = AI_OUTPUT_LIMIT;
    while end > 0 && !text.is_char_boundary(end) {
        end -= 1;
    }
    format!("{}\n…(truncated)", &text[..end])
}

fn wait_child(mut child: Child) -> Result<String, String> {
    let deadline = Instant::now() + AI_COMMAND_TIMEOUT;
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                let mut stdout = String::new();
                let mut stderr = String::new();
                if let Some(mut pipe) = child.stdout.take() {
                    let _ = pipe.read_to_string(&mut stdout);
                }
                if let Some(mut pipe) = child.stderr.take() {
                    let _ = pipe.read_to_string(&mut stderr);
                }
                let mut out = String::new();
                if !stdout.trim().is_empty() {
                    out.push_str(&stdout);
                }
                if !stderr.trim().is_empty() {
                    if !out.is_empty() {
                        out.push('\n');
                    }
                    out.push_str(&stderr);
                }
                if !status.success() {
                    let code = status.code().map(|n| n.to_string()).unwrap_or_else(|| "?".into());
                    if out.is_empty() {
                        return Err(format!("exit {code}"));
                    }
                    return Ok(clip_output(format!("exit {code}\n{out}")));
                }
                return Ok(clip_output(if out.is_empty() { "(no output)".into() } else { out }));
            }
            Ok(None) if Instant::now() >= deadline => {
                let _ = child.kill();
                return Err("COMMAND_TIMEOUT".into());
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(80)),
            Err(err) => return Err(err.to_string()),
        }
    }
}

/// 用户在聊天里点了允许之后，才执行这一条本机命令。
#[tauri::command]
fn run_ai_command(command: String) -> Result<String, String> {
    let command = command.trim();
    if command.is_empty() || command.len() > 4000 || command.contains('\0') {
        return Err("COMMAND_INVALID".into());
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let child = Command::new("cmd")
            .args(["/C", command])
            .creation_flags(CREATE_NO_WINDOW)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|err| err.to_string())?;
        wait_child(child)
    }
    #[cfg(not(windows))]
    {
        let child = Command::new("sh")
            .args(["-c", command])
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|err| err.to_string())?;
        wait_child(child)
    }
}

/// `start` 会把带引号的 `https://host/...` 拆成命令 `https:` 和路径 `//host/...`，
/// Windows 因此弹出「无法解析 // 路径」。网址不能加引号；本机路径仍要加引号，才能保住空格。
#[cfg(any(target_os = "windows", test))]
fn windows_target_is_url(target: &str) -> bool {
    let lower = target.to_ascii_lowercase();
    lower.starts_with("mailto:") || lower.contains("://")
}

#[cfg(any(target_os = "windows", test))]
fn windows_start_tail(target: &str) -> String {
    if windows_target_is_url(target) {
        format!("start \"\" {}", escape_cmd_unquoted(target))
    } else {
        format!("start \"\" \"{}\"", escape_cmd_quoted(target))
    }
}

/// 不带引号时，这些字符会被 cmd 当成管道、串联或变量。空格改成 %20，避免把网址拆开。
#[cfg(any(target_os = "windows", test))]
fn escape_cmd_unquoted(target: &str) -> String {
    let mut out = String::with_capacity(target.len());
    for ch in target.chars() {
        match ch {
            ' ' => out.push_str("%20"),
            '^' | '&' | '<' | '>' | '|' | '(' | ')' => {
                out.push('^');
                out.push(ch);
            }
            '%' => out.push_str("%%"),
            '"' | '\r' | '\n' => {}
            _ => out.push(ch),
        }
    }
    out
}

/// 引号里面 `&` 不再特殊，但 `%` 仍会展开环境变量。
#[cfg(any(target_os = "windows", test))]
fn escape_cmd_quoted(target: &str) -> String {
    let mut out = String::with_capacity(target.len());
    for ch in target.chars() {
        match ch {
            '%' => out.push_str("%%"),
            '"' | '\r' | '\n' => {}
            _ => out.push(ch),
        }
    }
    out
}

#[tauri::command]
fn open_ai_target(target: String) -> Result<(), String> {
    let target = target.trim();
    if target.is_empty() || target.len() > 4000 || target.contains('\0') {
        return Err("TARGET_INVALID".into());
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(target)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .map_err(|err| err.to_string())?;
        Ok(())
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        // 整段用 raw_arg 写进命令行。若再让 Command 给 /C 的参数加引号，
        // cmd 会按自己的规则剥引号，网址又会被拆开。
        // 第一个 "" 是窗口标题，这样打开的是系统默认程序，不是应用内置窗口。
        let tail = windows_start_tail(target);
        let mut command = Command::new("cmd");
        command
            .raw_arg(format!("/D /V:OFF /C {tail}"))
            .creation_flags(CREATE_NO_WINDOW)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        let status = command.status().map_err(|err| err.to_string())?;
        if !status.success() {
            let code = status.code().map(|n| n.to_string()).unwrap_or_else(|| "?".into());
            return Err(format!("OPEN_FAILED {code}"));
        }
        Ok(())
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = target;
        Err("OPEN_UNSUPPORTED".into())
    }
}

#[tauri::command]
fn read_ai_file(path: String) -> Result<String, String> {
    let path = PathBuf::from(path.trim());
    if path.as_os_str().is_empty() {
        return Err("PATH_INVALID".into());
    }
    let meta = std::fs::metadata(&path).map_err(|err| err.to_string())?;
    if !meta.is_file() {
        return Err("NOT_A_FILE".into());
    }
    if meta.len() > AI_FILE_LIMIT {
        return Err("FILE_TOO_LARGE".into());
    }
    let bytes = std::fs::read(&path).map_err(|err| err.to_string())?;
    Ok(clip_output(String::from_utf8_lossy(&bytes).into_owned()))
}

#[tauri::command]
fn system_locale() -> String {
    required_update::system_language_tag()
}

#[tauri::command]
fn set_native_menu_locale(app: tauri::AppHandle, labels: NativeMenuLabels) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        apply_native_menu(&app, &labels)
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (app, labels);
        Ok(())
    }
}

struct DesktopServer(Mutex<Option<Child>>);

#[cfg(all(not(debug_assertions), target_os = "windows"))]
const NODE_NAME: &str = "wiki-agent-service.exe";
#[cfg(all(not(debug_assertions), not(target_os = "windows")))]
const NODE_NAME: &str = "node";

/// Windows 下 GUI 进程拉起控制台程序会弹黑框
#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

fn exe_dir() -> Option<PathBuf> {
    std::env::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(|dir| dir.to_path_buf()))
}

/// 可写目录：macOS 从 dmg / Downloads 直接打开会走 App Translocation，
/// `.app` 在只读临时路径里，不能把日志写到 exe 旁边。
static DATA_DIR: OnceLock<PathBuf> = OnceLock::new();

#[cfg(any(not(debug_assertions), target_os = "windows"))]
fn dir_is_writable(dir: &Path) -> bool {
    let probe = dir.join(".wiki-agent-write-test");
    match OpenOptions::new().create(true).write(true).truncate(true).open(&probe) {
        Ok(_) => {
            let _ = std::fs::remove_file(&probe);
            true
        }
        Err(_) => false,
    }
}

#[cfg(not(debug_assertions))]
fn resolve_data_dir(app: &tauri::AppHandle) -> PathBuf {
    if let Ok(dir) = app.path().app_log_dir() {
        let _ = std::fs::create_dir_all(&dir);
        if dir_is_writable(&dir) {
            return dir;
        }
    }
    if let Ok(dir) = app.path().app_data_dir() {
        let _ = std::fs::create_dir_all(&dir);
        if dir_is_writable(&dir) {
            return dir;
        }
    }
    let tmp = std::env::temp_dir().join("wiki-agent");
    let _ = std::fs::create_dir_all(&tmp);
    tmp
}

#[cfg(not(debug_assertions))]
fn data_dir(app: &tauri::AppHandle) -> PathBuf {
    DATA_DIR.get_or_init(|| resolve_data_dir(app)).clone()
}

/// Windows 扩展路径前缀 `\\?\` 传给 Node 会把入口脚本解析坏（报 EISDIR lstat 'D:'）。
/// 启动子进程前剥掉，改回普通盘符/UNC 路径。
#[cfg(any(not(debug_assertions), target_os = "windows"))]
fn for_child_path(path: &std::path::Path) -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        let raw = path.to_string_lossy();
        if let Some(rest) = raw.strip_prefix(r"\\?\UNC\") {
            return PathBuf::from(format!(r"\\{rest}"));
        }
        if let Some(rest) = raw.strip_prefix(r"\\?\") {
            return PathBuf::from(rest);
        }
        return path.to_path_buf();
    }
    #[cfg(not(target_os = "windows"))]
    {
        path.to_path_buf()
    }
}

fn log_stamp() -> String {
    let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default();
    format!("{}.{:03}", now.as_secs(), now.subsec_millis())
}

pub(crate) fn append_log(message: &str) {
    let line = format!("{} {message}", log_stamp());
    let dir = DATA_DIR.get().cloned().or_else(exe_dir);
    if let Some(dir) = dir {
        let path = dir.join("wiki-agent-desktop.log");
        if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(&path) {
            let _ = writeln!(file, "{line}");
        }
    }
    eprintln!("{line}");
}

#[cfg(not(debug_assertions))]
fn show_startup_error(title: &str, message: &str) {
    append_log(&format!("ERROR {title}: {message}"));
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    {
        rfd::MessageDialog::new()
            .set_level(rfd::MessageLevel::Error)
            .set_title(title)
            .set_description(message)
            .set_buttons(rfd::MessageButtons::Ok)
            .show();
    }
}

#[cfg(not(debug_assertions))]
fn candidate_paths(app: &tauri::AppHandle, name: &str) -> Vec<PathBuf> {
    let mut candidates = Vec::new();
    if let Ok(resources) = app.path().resource_dir() {
        candidates.push(resources.join("runtime").join(name));
        candidates.push(resources.join(name));
        // NSIS 偶发把资源摊到 resources 根或 _up_ 旁
        candidates.push(resources.join("resources").join("runtime").join(name));
    }
    if let Some(dir) = exe_dir() {
        candidates.push(dir.join("runtime").join(name));
        candidates.push(dir.join(name));
        candidates.push(dir.join("resources").join("runtime").join(name));
        candidates.push(dir.join("resources").join(name));
    }
    candidates
}

#[cfg(not(debug_assertions))]
fn bundled_path(app: &tauri::AppHandle, name: &str) -> Option<PathBuf> {
    candidate_paths(app, name)
        .into_iter()
        .find(|path| path.exists())
}

#[cfg(not(debug_assertions))]
fn bundled_node(app: &tauri::AppHandle) -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    {
        for name in [NODE_NAME, "node.exe"] {
            if let Some(path) = bundled_path(app, name) {
                if path.is_file() {
                    return Some(path);
                }
            }
        }
        None
    }
    #[cfg(not(target_os = "windows"))]
    {
        bundled_path(app, NODE_NAME).filter(|path| path.is_file())
    }
}

#[cfg(not(debug_assertions))]
fn missing_resource_hint(app: &tauri::AppHandle, name: &str) -> String {
    let tried = candidate_paths(app, name)
        .into_iter()
        .map(|path| format!("  - {}", path.display()))
        .collect::<Vec<_>>()
        .join("\n");
    format!(
        "找不到「{name}」。\n\n\
便携 zip 请整包解压后再双击 exe，不要只拷贝单个文件。目录应类似：\n\
  wiki-agent-windows/\n\
    wiki-agent.exe\n\
    runtime/\n\
      wiki-agent-service.exe\n\
      desktop-server.mjs\n\
      dist/\n\n\
已查找：\n{tried}\n\n\
若文件都在，请检查杀软是否隔离了 wiki-agent-service.exe。\n\
详情见日志目录里的 wiki-agent-desktop.log"
    )
}

#[cfg(not(debug_assertions))]
fn tail_log(path: &PathBuf, max_chars: usize) -> String {
    match std::fs::read_to_string(path) {
        Ok(text) if !text.trim().is_empty() => {
            let trimmed = text.trim();
            if trimmed.len() <= max_chars {
                trimmed.to_string()
            } else {
                trimmed[trimmed.len() - max_chars..].to_string()
            }
        }
        _ => String::new(),
    }
}

#[cfg(not(debug_assertions))]
fn read_port_marker(path: &PathBuf) -> Option<u16> {
    let text = std::fs::read_to_string(path).ok()?;
    text.trim().parse::<u16>().ok()
}

#[cfg(all(not(debug_assertions), target_os = "windows"))]
fn dist_version(dist: &Path) -> Option<String> {
    let text = std::fs::read_to_string(dist.join("version.json")).ok()?;
    let value: serde_json::Value = serde_json::from_str(&text).ok()?;
    value
        .get("version")
        .and_then(|item| item.as_str())
        .map(str::trim)
        .filter(|item| !item.is_empty())
        .map(ToOwned::to_owned)
}

#[cfg(all(not(debug_assertions), target_os = "windows"))]
fn probe_local_health(port: u16, expected_version: &str) -> bool {
    let Ok(addr) = format!("127.0.0.1:{port}").parse() else {
        return false;
    };
    let Ok(mut stream) = TcpStream::connect_timeout(&addr, Duration::from_millis(400)) else {
        return false;
    };
    let _ = stream.set_read_timeout(Some(Duration::from_millis(800)));
    let _ = stream.set_write_timeout(Some(Duration::from_millis(400)));
    let request = format!("GET /health HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n");
    if stream.write_all(request.as_bytes()).is_err() {
        return false;
    }
    let mut buf = Vec::new();
    if stream.read_to_end(&mut buf).is_err() {
        return false;
    }
    let text = String::from_utf8_lossy(&buf);
    let Some((_, body)) = text.split_once("\r\n\r\n") else {
        return false;
    };
    let Ok(json) = serde_json::from_str::<serde_json::Value>(body.trim()) else {
        return false;
    };
    json.get("ok").and_then(|item| item.as_bool()) == Some(true)
        && json.get("app").and_then(|item| item.as_str()) == Some("wiki-agent")
        && json.get("version").and_then(|item| item.as_str()) == Some(expected_version)
}

#[cfg(not(debug_assertions))]
fn start_desktop_server(app: &tauri::AppHandle) -> Result<u16, String> {
    let data_dir = data_dir(app);
    let node_raw = bundled_node(app).ok_or_else(|| missing_resource_hint(app, NODE_NAME))?;
    let script_raw = bundled_path(app, "desktop-server.mjs")
        .ok_or_else(|| missing_resource_hint(app, "desktop-server.mjs"))?;
    let dist_raw = bundled_path(app, "dist").ok_or_else(|| missing_resource_hint(app, "dist"))?;
    if !node_raw.is_file() || !script_raw.is_file() || !dist_raw.is_dir() {
        return Err(missing_resource_hint(app, "runtime 资源"));
    }

    // 上次更新或关闭如果没带走本机服务，47321 会被占住，下次只能换端口，登录态就对不上。
    #[cfg(target_os = "windows")]
    {
        let expected = dist_version(&dist_raw).unwrap_or_else(|| app.package_info().version.to_string());
        if probe_local_health(47321, &expected) {
            append_log("reusing leftover desktop server on 127.0.0.1:47321");
            app.manage(DesktopServer(Mutex::new(None)));
            return Ok(47321);
        }
        append_log("clearing leftover desktop server");
        stop_leftover_service();
    }

    let node = for_child_path(&node_raw);
    let script = for_child_path(&script_raw);
    let dist = for_child_path(&dist_raw);
    let runtime_dir = script
        .parent()
        .map(|dir| dir.to_path_buf())
        .unwrap_or_else(|| dist.parent().unwrap_or(dist.as_path()).to_path_buf());
    let port_marker = data_dir.join(".desktop-port");
    let _ = std::fs::remove_file(&port_marker);

    append_log(&format!(
        "starting service node={} script={} dist={} cwd={} data={}",
        node.display(),
        script.display(),
        dist.display(),
        runtime_dir.display(),
        data_dir.display()
    ));

    let log_path = data_dir.join("wiki-agent-service.log");
    let stderr_file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&log_path)
        .map_err(|err| format!("无法写入日志 {}: {err}", log_path.display()))?;

    let mut cmd = Command::new(&node);
    cmd.arg(&script)
        .arg(&dist)
        .current_dir(&runtime_dir)
        .env("EDITOR_DATA_DIR", &data_dir)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::from(stderr_file));
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let mut child = cmd.spawn().map_err(|err| {
        format!(
            "无法启动本机服务（{err}）。\n\
请确认 runtime 里的服务程序未被杀软隔离，并允许其联网。\n\
日志：{}",
            log_path.display()
        )
    })?;
    let stdout = child.stdout.take().ok_or("无法读取本机服务输出")?;
    let (tx, rx) = mpsc::channel();
    std::thread::spawn(move || {
        let mut lines = BufReader::new(stdout).lines();
        while let Some(Ok(line)) = lines.next() {
            let trimmed = line.trim_start_matches('\u{feff}').trim();
            if trimmed.is_empty() {
                continue;
            }
            if let Some(rest) = trimmed.strip_prefix("PORT ") {
                if let Ok(port) = rest.trim().parse::<u16>() {
                    let _ = tx.send(port);
                    break;
                }
            }
        }
        for _ in lines {}
    });

    // 同时轮询端口标记文件，避免 Windows 管道缓冲导致永远读不到 stdout
    let deadline = std::time::Instant::now() + Duration::from_secs(20);
    let port = loop {
        if let Some(port) = read_port_marker(&port_marker) {
            break port;
        }
        if std::time::Instant::now() >= deadline {
            let status = child.try_wait().ok().flatten();
            let _ = child.kill();
            let log_tail = tail_log(&log_path, 600);
            let log_hint = if log_tail.is_empty() {
                String::new()
            } else {
                format!("\n\n服务日志末尾：\n{log_tail}")
            };
            return Err(format!(
                "本机服务没有在限定时间内就绪。\n\
常见原因：zip 未整包解压、杀软隔离 runtime 服务、或本机服务启动失败。\n\
子进程状态：{status:?}\n\
请查看：\n  {}\n  {}{log_hint}",
                log_path.display(),
                data_dir.join("wiki-agent-desktop.log").display()
            ));
        }
        match rx.recv_timeout(Duration::from_millis(100)) {
            Ok(port) => break port,
            Err(mpsc::RecvTimeoutError::Timeout) => {}
            Err(mpsc::RecvTimeoutError::Disconnected) => {
                std::thread::sleep(Duration::from_millis(100));
            }
        }
    };
    let _ = std::fs::remove_file(&port_marker);
    app.manage(DesktopServer(Mutex::new(Some(child))));
    append_log(&format!("desktop server ready on 127.0.0.1:{port}"));
    Ok(port)
}

pub(crate) fn stop_desktop_server(app: &tauri::AppHandle) {
    let Some(state) = app.try_state::<DesktopServer>() else {
        #[cfg(all(not(debug_assertions), target_os = "windows"))]
        stop_leftover_service();
        return;
    };
    let Ok(mut guard) = state.0.lock() else {
        return;
    };
    if let Some(mut child) = guard.take() {
        let _ = child.kill();
    }
    #[cfg(all(not(debug_assertions), target_os = "windows"))]
    stop_leftover_service();
}

/// Windows 上子进程不会跟着主程序一起退出。启动前清掉残留的本机服务，把固定端口让出来。
#[cfg(all(not(debug_assertions), target_os = "windows"))]
fn stop_leftover_service() {
    use std::os::windows::process::CommandExt;
    let _ = Command::new("taskkill")
        .args(["/F", "/IM", NODE_NAME])
        .creation_flags(CREATE_NO_WINDOW)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status();
}

fn session_file(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|err| err.to_string())?;
    Ok(dir.join("session.json"))
}

/// 登录态写在 WebView 里时，Windows 关闭或覆盖安装会把它清掉。改存到应用数据目录。
#[tauri::command]
fn load_persisted_session(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let path = session_file(&app)?;
    match std::fs::read_to_string(&path) {
        Ok(raw) => {
            let trimmed = raw.trim();
            if trimmed.is_empty() {
                Ok(None)
            } else {
                Ok(Some(trimmed.to_string()))
            }
        }
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(err) => Err(err.to_string()),
    }
}

#[tauri::command]
fn save_persisted_session(app: tauri::AppHandle, raw: Option<String>) -> Result<(), String> {
    let path = session_file(&app)?;
    let Some(raw) = raw.filter(|value| !value.trim().is_empty()) else {
        let _ = std::fs::remove_file(&path);
        return Ok(());
    };
    if raw.len() > 64 * 1024 {
        return Err("SESSION_INVALID".into());
    }
    let mut file = OpenOptions::new()
        .create(true)
        .write(true)
        .truncate(true)
        .open(&path)
        .map_err(|err| err.to_string())?;
    file.write_all(raw.as_bytes()).map_err(|err| err.to_string())?;
    file.sync_all().map_err(|err| err.to_string())?;
    Ok(())
}

fn focus_running_window(app: &tauri::AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let _ = window.unminimize();
    let _ = window.show();
    let _ = window.set_focus();
}

/// macOS 上如果先拉起新进程再退出，旧窗口会留着。等当前进程退出后再 open 一次。
#[cfg(target_os = "macos")]
fn schedule_macos_reopen() {
    let Ok(exe) = std::env::current_exe() else {
        return;
    };
    let Some(macos_dir) = exe.parent() else {
        return;
    };
    if macos_dir.file_name().and_then(|name| name.to_str()) != Some("MacOS") {
        return;
    }
    let Some(contents) = macos_dir.parent() else {
        return;
    };
    if contents.file_name().and_then(|name| name.to_str()) != Some("Contents") {
        return;
    }
    let Some(bundle) = contents.parent() else {
        return;
    };
    let quoted = format!("'{}'", bundle.to_string_lossy().replace('\'', r"'\''"));
    let pid = std::process::id();
    let script = format!(
        "nohup /bin/sh -c 'while kill -0 {pid} 2>/dev/null; do sleep 0.2; done; /usr/bin/open \"$1\"' _ {quoted} >/dev/null 2>&1 &"
    );
    let _ = Command::new("/bin/sh")
        .arg("-c")
        .arg(script)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn();
}

/// Windows 更新包是 NSIS 安装器。不指定目录时会装进 `%LOCALAPPDATA%\wiki-agent` 并打开那一份。
/// 用户平时点的快捷方式还指着便携目录里的旧 exe，所以关掉再开又回到旧版本。
/// `/D=` 必须放在安装参数最后，安装器才会覆盖这次正在运行的目录。
#[cfg(target_os = "windows")]
fn windows_update_install_arg() -> Option<std::ffi::OsString> {
    let exe = std::env::current_exe().ok()?;
    let dir = exe.parent()?;
    let dir = for_child_path(dir);
    let text = dir.to_string_lossy();
    if !dir.is_absolute() || text.is_empty() || text.contains('"') || text.contains('\n') || text.contains('\r') {
        return None;
    }
    if !dir_is_writable(&dir) {
        append_log(&format!("windows update keeps default install dir, not writable: {}", dir.display()));
        return None;
    }
    let mut arg = std::ffi::OsString::from(r"/D=");
    arg.push(dir.as_os_str());
    Some(arg)
}

/// 更新装完后重新打开。Windows 安装器会自己拉起刚装好的那一份，这里只负责 macOS 先退出再打开。
pub(crate) fn relaunch_installed(app: &tauri::AppHandle) {
    stop_desktop_server(app);
    #[cfg(target_os = "macos")]
    {
        schedule_macos_reopen();
        app.exit(0);
    }
    #[cfg(not(target_os = "macos"))]
    {
        app.restart();
    }
}

#[tauri::command]
fn relaunch_app(app: tauri::AppHandle) {
    relaunch_installed(&app);
}

#[cfg(not(debug_assertions))]
fn splash_page_url() -> Result<tauri::Url, String> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    let icon = STANDARD.encode(include_bytes!("../icons/128x128.png"));
    let zh = required_update::system_language_tag()
        .to_lowercase()
        .starts_with("zh");
    let heading = if zh { "正在启动" } else { "Starting" };
    let fragment = include_str!("../../boot-splash.html")
        .replace("__BOOT_SPLASH_ICON__", &format!("data:image/png;base64,{icon}"))
        .replace("__BOOT_SPLASH_HEADING__", heading);
    let html = format!(
        "<!DOCTYPE html><html class=\"boot-splash-page\"><head><meta charset=\"utf-8\"></head><body class=\"boot-splash-page\">{fragment}</body></html>"
    );
    let url = format!("data:text/html;base64,{}", STANDARD.encode(html.as_bytes()));
    url.parse::<tauri::Url>().map_err(|err| err.to_string())
}

#[cfg(not(debug_assertions))]
fn open_local_app(window: &tauri::WebviewWindow, port: u16) -> Result<(), String> {
    // 端口是固定的。不带这次启动的标记时，WebKit 会复用上一版缓存的页面。
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_millis())
        .unwrap_or(0);
    let url = format!("http://127.0.0.1:{port}/app?boot={stamp}")
        .parse::<tauri::Url>()
        .map_err(|err| err.to_string())?;
    window.navigate(url).map_err(|err| err.to_string())?;
    append_log(&format!("navigated to local app on 127.0.0.1:{port}"));
    Ok(())
}

#[cfg(not(debug_assertions))]
fn register_cli(app: &tauri::AppHandle) {
    let (Some(node), Some(cli)) = (bundled_node(app), bundled_path(app, "wiki-cli.mjs")) else {
        return;
    };
    let node = for_child_path(&node);
    let cli = for_child_path(&cli);
    std::thread::spawn(move || {
        let mut cmd = Command::new(&node);
        cmd.arg(&cli)
            .args(["install", "--auto"])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::piped());
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }
        match cmd.output() {
            Ok(out) if out.status.success() => {}
            Ok(out) => append_log(&format!(
                "cli install failed: {}",
                String::from_utf8_lossy(&out.stderr).trim()
            )),
            Err(err) => append_log(&format!("cli install failed: {err}")),
        }
    });
}

#[cfg(not(debug_assertions))]
fn finish_release_startup(handle: tauri::AppHandle, window: tauri::WebviewWindow) {
    let started = Instant::now();
    let update_handle = handle.clone();
    let update_task = tauri::async_runtime::spawn(async move { required_update::find_major_update(&update_handle).await });
    let server = start_desktop_server(&handle);
    // 放在清理残留服务之后，避免 Windows 上刚拉起的安装进程被 taskkill 带走。
    register_cli(&handle);
    let update = tauri::async_runtime::block_on(update_task).unwrap_or_else(|err| Err(err.to_string()));
    match &update {
        Ok(Some(found)) => append_log(&format!(
            "major update check finished in {}ms: {} -> {}",
            started.elapsed().as_millis(),
            found.current_version,
            found.version
        )),
        Ok(None) => append_log(&format!(
            "major update check finished in {}ms: none",
            started.elapsed().as_millis()
        )),
        Err(err) => append_log(&format!(
            "skip major update check after {}ms: {err}",
            started.elapsed().as_millis()
        )),
    }
    match &server {
        Ok(port) => append_log(&format!(
            "desktop server finished in {}ms on port {port}",
            started.elapsed().as_millis()
        )),
        Err(err) => append_log(&format!(
            "desktop server failed after {}ms: {err}",
            started.elapsed().as_millis()
        )),
    }

    let handle_for_ui = handle.clone();
    let _ = handle.run_on_main_thread(move || {
        if let Ok(Some(update)) = update {
            required_update::begin_required_update(handle_for_ui.clone(), window, update);
            return;
        }
        match server {
            Ok(port) => {
                if let Err(err) = open_local_app(&window, port) {
                    show_startup_error(
                        "wiki-agent 无法打开页面",
                        &format!("{err}\n\n本机服务已启动（端口 {port}），但窗口跳转失败。"),
                    );
                    handle_for_ui.exit(1);
                }
            }
            Err(err) => {
                show_startup_error("wiki-agent 无法联网启动", &err);
                handle_for_ui.exit(1);
            }
        }
    });
}

#[cfg(not(debug_assertions))]
const WEBVIEW_GUARD: &str = include_str!("guard.js");

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(not(debug_assertions))]
    let builder = builder.on_page_load(|webview, payload| {
        if matches!(payload.event(), tauri::webview::PageLoadEvent::Finished) {
            let _ = webview.eval(WEBVIEW_GUARD);
        }
    });
    builder
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            focus_running_window(&app);
        }))
        .plugin({
            let updater = tauri_plugin_updater::Builder::new();
            #[cfg(target_os = "windows")]
            let updater = if let Some(arg) = windows_update_install_arg() {
                append_log(&format!("windows update installs over {}", arg.to_string_lossy()));
                updater.installer_arg(arg)
            } else {
                updater
            };
            updater.build()
        })
        .plugin(tauri_plugin_process::init())
        .invoke_handler(tauri::generate_handler![
            export_cmd::pick_save_path,
            export_cmd::write_export_file,
            export_cmd::export_pdf,
            set_native_menu_locale,
            system_locale,
            enforce_required_update,
            run_ai_command,
            open_ai_target,
            read_ai_file,
            browser_cmd::list_installed_browsers,
            browser_cmd::open_installed_browser,
            browser_cmd::reveal_work_extension,
            browser_cmd::capture_screen,
            load_persisted_session,
            save_persisted_session,
            relaunch_app,
        ])
        .setup(|app| -> Result<(), Box<dyn std::error::Error>> {
            #[cfg(target_os = "macos")]
            install_native_menu(app);
            let Some(window) = app.get_webview_window("main") else {
                return Ok(());
            };
            #[cfg(not(debug_assertions))]
            {
                let _ = data_dir(app.handle());
                match splash_page_url() {
                    Ok(url) => {
                        if let Err(err) = window.navigate(url) {
                            append_log(&format!("splash navigate failed: {err}"));
                        }
                    }
                    Err(err) => append_log(&format!("splash url failed: {err}")),
                }
            }
            let _ = window.show();
            append_log("startup splash shown");
            #[cfg(not(debug_assertions))]
            {
                let handle = app.handle().clone();
                std::thread::spawn(move || finish_release_startup(handle, window));
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("编辑器窗口没有起来")
        .run(|app, event| {
            if matches!(event, tauri::RunEvent::Exit) {
                stop_desktop_server(app);
            }
        });
}

#[cfg(test)]
mod windows_open_tests {
    use super::{windows_start_tail, windows_target_is_url};

    #[test]
    fn quoted_url_would_be_parsed_as_slash_path() {
        let tail = windows_start_tail("https://example.com/docs?a=1&b=2");
        assert_eq!(tail, "start \"\" https://example.com/docs?a=1^&b=2");
        assert!(!tail.contains("\"https://"));
    }

    #[test]
    fn mailto_and_file_urls_stay_unquoted() {
        assert!(windows_target_is_url("mailto:editor@example.com?subject=hi"));
        assert_eq!(
            windows_start_tail("mailto:editor@example.com?subject=hi there"),
            "start \"\" mailto:editor@example.com?subject=hi%20there"
        );
        assert_eq!(
            windows_start_tail("file:///C:/notes/a b.txt"),
            "start \"\" file:///C:/notes/a%20b.txt"
        );
    }

    #[test]
    fn local_path_keeps_spaces_inside_quotes() {
        let tail = windows_start_tail(r"C:\Users\A B\note%1.txt");
        assert_eq!(tail, "start \"\" \"C:\\Users\\A B\\note%%1.txt\"");
        assert!(!windows_target_is_url(r"C:\Users\A B\note%1.txt"));
    }
}
