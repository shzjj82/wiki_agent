; 更新时主程序还占着 exe，NSIS 会弹出「中止 / 重试 / 忽略」。
; 复制文件前先结束旧进程和本机服务。安装目录由启动参数 /D= 指定为当前正在运行的那一份，
; 避免装到另一个目录后，用户从原来的快捷方式又打开旧版本。装完由安装器自己重新打开。

!macro NSIS_HOOK_PREINSTALL
  nsExec::Exec 'taskkill /F /IM wiki-agent.exe'
  nsExec::Exec 'taskkill /F /IM wiki-agent-service.exe'
  Sleep 400
  nsExec::Exec 'taskkill /F /IM wiki-agent.exe'
  nsExec::Exec 'taskkill /F /IM wiki-agent-service.exe'
  Sleep 800
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ; 旧版本的更新会装到另一份目录。把刚装好的文件再覆盖到快捷方式、任务栏
  ; 以及桌面/下载目录里已有的 wiki-agent.exe，用户关掉再打开还是这一版。
  System::Call 'Kernel32::SetEnvironmentVariable(t "WIKI_AGENT_INSTDIR", t "$INSTDIR")'
  nsExec::ExecToLog 'powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$INSTDIR\runtime\sync-install.ps1"'
  ; 注册全局 wiki-agent 命令，命令行独立运行，不需要打开编辑器。
  nsExec::ExecToLog '"$INSTDIR\runtime\wiki-agent-service.exe" "$INSTDIR\runtime\wiki-cli.mjs" install --auto'
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  ; 移除全局命令；覆盖安装会在 POSTINSTALL 里重新注册。
  nsExec::ExecToLog '"$INSTDIR\runtime\wiki-agent-service.exe" "$INSTDIR\runtime\wiki-cli.mjs" uninstall --auto'
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
!macroend
