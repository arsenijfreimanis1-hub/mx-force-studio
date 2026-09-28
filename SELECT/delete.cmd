@echo off
setlocal EnableExtensions
cd /d "%TEMP%"
title Force Studio delete
powershell.exe -NoProfile -STA -ExecutionPolicy Bypass -File "%~dp0delete.ps1"
set "ERR=%ERRORLEVEL%"
if not "%ERR%"=="0" (
  echo.
  echo Delete did not finish. If no popup was visible, the message is above.
  pause
)
exit /b %ERR%
