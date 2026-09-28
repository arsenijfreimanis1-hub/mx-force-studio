@echo off
setlocal EnableExtensions
cd /d "%~dp0.."
title Force Studio updater
powershell.exe -NoProfile -STA -ExecutionPolicy Bypass -File "%~dp0updater.ps1"
set "ERR=%ERRORLEVEL%"
if not "%ERR%"=="0" (
  echo.
  echo The updater stopped before it finished. If no popup was visible, the message is above.
  pause
)
exit /b %ERR%
