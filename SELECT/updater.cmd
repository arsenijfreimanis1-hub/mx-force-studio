@echo off
setlocal EnableExtensions
cd /d "%~dp0.."
title Force Studio updater

set "MACHINEPATH="
set "USERPATH="
for /f "skip=2 tokens=1,2*" %%A in ('reg query "HKLM\SYSTEM\CurrentControlSet\Control\Session Manager\Environment" /v Path 2^>nul') do (
  if /I "%%A"=="Path" set "MACHINEPATH=%%C"
)
for /f "skip=2 tokens=1,2*" %%A in ('reg query "HKCU\Environment" /v Path 2^>nul') do (
  if /I "%%A"=="Path" set "USERPATH=%%C"
)
call set "PATH=%MACHINEPATH%;%USERPATH%;%PATH%"
if exist "%ProgramFiles%\Git\cmd\git.exe" set "PATH=%ProgramFiles%\Git\cmd;%PATH%"
if exist "%ProgramFiles(x86)%\Git\cmd\git.exe" set "PATH=%ProgramFiles(x86)%\Git\cmd;%PATH%"
if exist "%LocalAppData%\Programs\Git\cmd\git.exe" set "PATH=%LocalAppData%\Programs\Git\cmd;%PATH%"
if exist "%ProgramFiles%\nodejs\node.exe" set "PATH=%ProgramFiles%\nodejs;%PATH%"
if exist "%LocalAppData%\Programs\nodejs\node.exe" set "PATH=%LocalAppData%\Programs\nodejs;%PATH%"

powershell.exe -NoProfile -STA -ExecutionPolicy Bypass -File "%~dp0updater.ps1"
set "ERR=%ERRORLEVEL%"
echo.
if "%ERR%"=="0" (
  echo The updater finished. You can close this window.
) else (
  echo The updater stopped before it finished. If no popup was visible, the message is above.
)
pause
exit /b %ERR%
