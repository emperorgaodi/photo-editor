# Start Vite dev server in background then launch the app
Add-Type -AssemblyName System.Windows.Forms

$root    = Split-Path $MyInvocation.MyCommand.Path
$exe     = "$root\src-tauri\target\debug\photo-editor.exe"
$viteLog = "$root\vite.log"

if (-not (Test-Path $exe)) {
  [System.Windows.Forms.MessageBox]::Show("App not built. Run: npm run tauri:dev`n`n$exe not found.", "Lumina")
  exit 1
}

# Kill any stale node processes on ports 5173-5180 before starting
Get-Process -Name "node" -ErrorAction SilentlyContinue | ForEach-Object {
  $conn = Get-NetTCPConnection -OwningProcess $_.Id -ErrorAction SilentlyContinue |
          Where-Object { $_.LocalPort -ge 5173 -and $_.LocalPort -le 5180 }
  if ($conn) { Stop-Process -Id $_.Id -Force -ErrorAction SilentlyContinue }
}
Start-Sleep -Milliseconds 500

# Clear the log so we can detect the fresh port line
Clear-Content $viteLog -ErrorAction SilentlyContinue

# Start Vite silently
Start-Process -FilePath "cmd.exe" `
  -ArgumentList "/c npm run dev >> `"$viteLog`" 2>&1" `
  -WorkingDirectory $root `
  -WindowStyle Hidden

# Wait up to 30s for Vite to print its "Local: http://localhost:PORT/" line
$port  = $null
for ($i = 0; $i -lt 60; $i++) {
  Start-Sleep -Milliseconds 500
  if (Test-Path $viteLog) {
    $match = Select-String -Path $viteLog -Pattern 'Local:\s+http://localhost:(\d+)' -ErrorAction SilentlyContinue
    if ($match) {
      $port = [int]$match.Matches[0].Groups[1].Value
      break
    }
  }
}

if (-not $port) {
  [System.Windows.Forms.MessageBox]::Show("Vite dev server failed to start.`n`nCheck vite.log for details:`n$viteLog", "Lumina")
  exit 1
}

# Confirm the port is actually accepting connections
$ready = $false
for ($i = 0; $i -lt 20; $i++) {
  try {
    $client = [System.Net.Sockets.TcpClient]::new("127.0.0.1", $port)
    $client.Close()
    $ready = $true
    break
  } catch { Start-Sleep -Milliseconds 200 }
}

if (-not $ready) {
  [System.Windows.Forms.MessageBox]::Show("Vite started on port $port but is not responding.`n`nCheck vite.log:`n$viteLog", "Lumina")
  exit 1
}

Start-Process -FilePath $exe -WorkingDirectory (Split-Path $exe)
