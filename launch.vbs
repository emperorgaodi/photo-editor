Set ws = CreateObject("WScript.Shell")
ws.Run "powershell.exe -WindowStyle Hidden -NoProfile -Command ""Set-Location 'C:\Users\aaron\IdeaProjects\photo-editor'; npm run tauri:dev""", 0, False
