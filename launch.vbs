Dim shell
Set shell = CreateObject("WScript.Shell")
Dim dir : dir = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
shell.Run "powershell.exe -WindowStyle Hidden -ExecutionPolicy Bypass -File """ & dir & "\launch.ps1""", 0, False
