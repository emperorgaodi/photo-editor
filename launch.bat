@echo off
cd /d "C:\Users\aaron\IdeaProjects\photo-editor"
npm run tauri:dev >> "%~dp0launch.log" 2>&1
