@echo off
setlocal
chcp 65001 >nul
"%~dp0..\runtime\python.exe" -I -B -X utf8 "%~dp0install.py" %*
pause
