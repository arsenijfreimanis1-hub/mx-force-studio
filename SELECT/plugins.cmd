@echo off
setlocal EnableExtensions
cd /d "%~dp0.."
title Force Studio plugins

set "MACHINEPATH="
set "USERPATH="
for /f "skip=2 tokens=1,2*" %%A in ('reg query "HKLM\SYSTEM\CurrentControlSet\Control\Session Manager\Environment" /v Path 2^>nul') do (
  if /I "%%A"=="Path" set "MACHINEPATH=%%C"
)
for /f "skip=2 tokens=1,2*" %%A in ('reg query "HKCU\Environment" /v Path 2^>nul') do (
  if /I "%%A"=="Path" set "USERPATH=%%C"
)
call set "PATH=%MACHINEPATH%;%USERPATH%;%PATH%"

powershell.exe -NoProfile -STA -ExecutionPolicy Bypass -File "%~dp0plugins.ps1"
set "ERR=%ERRORLEVEL%"
echo.
if "%ERR%"=="0" (
  echo Opened the MX Bikes plugins folder.
) else (
  echo Could not open the plugins folder. If no popup was visible, the message is above.
)
pause
exit /b %ERR%
