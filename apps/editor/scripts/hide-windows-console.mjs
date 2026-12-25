import fs from "node:fs";

/**
 * node.exe 是控制台程序。GUI 主进程一拉起，Windows 就会新建黑框。
 * 把 PE 子系统改成 Windows GUI 后，即使漏了 CREATE_NO_WINDOW 也不会弹窗。
 */
export function hideWindowsConsole(file) {
  const buf = fs.readFileSync(file);
  if (buf.length < 64 || buf.readUInt16LE(0) !== 0x5a4d) {
    throw new Error(`${file} 不是有效的 Windows 可执行文件`);
  }
  const pe = buf.readUInt32LE(0x3c);
  if (pe + 92 > buf.length || buf.toString("ascii", pe, pe + 4) !== "PE\0\0") {
    throw new Error(`${file} 缺少 PE 头`);
  }
  const magic = buf.readUInt16LE(pe + 24);
  if (magic !== 0x10b && magic !== 0x20b) {
    throw new Error(`${file} 的可选头无法识别`);
  }
  const subsystemAt = pe + 24 + 68;
  const current = buf.readUInt16LE(subsystemAt);
  if (current === 2) {
    return false;
  }
  buf.writeUInt16LE(2, subsystemAt);
  fs.writeFileSync(file, buf);
  return true;
}

if (process.argv[1] && process.argv[1].endsWith("hide-windows-console.mjs")) {
  const files = process.argv.slice(2);
  if (!files.length) {
    console.error("用法: node hide-windows-console.mjs <exe...>");
    process.exit(1);
  }
  for (const file of files) {
    hideWindowsConsole(file);
  }
}
