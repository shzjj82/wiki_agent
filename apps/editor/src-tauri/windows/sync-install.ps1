# 安装器在复制完文件后调用。把这一版写回用户实际上会再次打开的那份程序。
$ErrorActionPreference = "Continue"
$inst = $env:WIKI_AGENT_INSTDIR
if (-not $inst) { exit 0 }
$inst = [IO.Path]::GetFullPath($inst).TrimEnd("\")
$dirs = New-Object "System.Collections.Generic.HashSet[string]"
function Add-Dir([string]$dir) {
  if (-not $dir) { return }
  try { $dir = [IO.Path]::GetFullPath($dir).TrimEnd("\") } catch { return }
  if ($dir -and ($dir -ne $inst)) { [void]$dirs.Add($dir) }
}
$shell = $null
try { $shell = New-Object -ComObject WScript.Shell } catch {}
$roots = @(
  [Environment]::GetFolderPath("Desktop"),
  [Environment]::GetFolderPath("CommonDesktopDirectory"),
  [Environment]::GetFolderPath("Programs"),
  [Environment]::GetFolderPath("CommonPrograms"),
  (Join-Path $env:APPDATA "Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar"),
  (Join-Path $env:APPDATA "Microsoft\Internet Explorer\Quick Launch\User Pinned\StartMenu")
)
foreach ($root in $roots) {
  if (-not $root -or -not (Test-Path -LiteralPath $root)) { continue }
  if (-not $shell) { break }
  Get-ChildItem -LiteralPath $root -Filter *.lnk -Recurse -ErrorAction SilentlyContinue | ForEach-Object {
    try { $target = $shell.CreateShortcut($_.FullName).TargetPath } catch { return }
    if ($target -and ([IO.Path]::GetFileName($target) -eq "wiki-agent.exe")) {
      Add-Dir ([IO.Path]::GetDirectoryName($target))
    }
  }
}
$scans = @(
  [Environment]::GetFolderPath("Desktop"),
  (Join-Path $env:USERPROFILE "Downloads"),
  (Join-Path $env:USERPROFILE "Desktop")
)
foreach ($scan in $scans) {
  if (-not $scan -or -not (Test-Path -LiteralPath $scan)) { continue }
  Get-ChildItem -LiteralPath $scan -Filter wiki-agent.exe -Recurse -Depth 4 -ErrorAction SilentlyContinue | ForEach-Object {
    Add-Dir $_.DirectoryName
  }
}
$exe = Join-Path $inst "wiki-agent.exe"
$runtime = Join-Path $inst "runtime"
foreach ($dir in $dirs) {
  $old = Join-Path $dir "wiki-agent.exe"
  if (-not (Test-Path -LiteralPath $old)) { continue }
  try {
    Copy-Item -LiteralPath $exe -Destination $old -Force
    if (Test-Path -LiteralPath $runtime) {
      $dst = Join-Path $dir "runtime"
      New-Item -ItemType Directory -Force -Path $dst | Out-Null
      Copy-Item -LiteralPath (Join-Path $runtime "*") -Destination $dst -Recurse -Force
    }
  } catch {}
}
