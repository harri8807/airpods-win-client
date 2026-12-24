@echo off
cd /d "%~dp0"
if exist "src-tauri\target\release\podmate.exe" (
  start "" "src-tauri\target\release\podmate.exe"
) else (
  npm run dev
)
