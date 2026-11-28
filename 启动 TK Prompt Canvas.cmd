@echo off
setlocal
set "ELECTRON_RUN_AS_NODE="
if not exist "%~dp0TK Prompt Canvas.exe" (
  echo TK Prompt Canvas launcher is missing. Run npm run build:launcher in the project directory.
  pause
  exit /b 1
)
start "" "%~dp0TK Prompt Canvas.exe" %*
