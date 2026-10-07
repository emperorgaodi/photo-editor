$root = Split-Path $MyInvocation.MyCommand.Path

Start-Process -FilePath "cmd.exe" `
  -ArgumentList "/c npm run tauri:dev >> `"$root\launch.log`" 2>&1" `
  -WorkingDirectory $root `
  -WindowStyle Hidden
