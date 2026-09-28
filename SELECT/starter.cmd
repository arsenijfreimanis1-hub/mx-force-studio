@echo off
setlocal EnableExtensions
cd /d "%~dp0.."
title Force Studio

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

where node >nul 2>nul
if errorlevel 1 goto :need_node

call :listening
if "%LISTENING%"=="1" goto :already

if not exist "node_modules\" (
  echo Installing packages. This window stays open until that finishes.
  call npm install
  if errorlevel 1 goto :install_fail
)

echo Starting Force Studio at http://127.0.0.1:43187
echo Leave this window open. Close it when you want the app to stop.
echo.

start "" powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -Command "$deadline=(Get-Date).AddSeconds(90); while((Get-Date) -lt $deadline){ try { $client=New-Object System.Net.Sockets.TcpClient; $client.Connect('127.0.0.1',43187); $client.Close(); Start-Process 'http://127.0.0.1:43187'; break } catch { Start-Sleep -Seconds 1 } }"

call npm run dev
echo.
echo Force Studio stopped.
pause
goto :eof

:already
echo Force Studio is already running.
call :popup "Force Studio is already running." "Opening it in the browser. No files will be changed." Information
start "" "http://127.0.0.1:43187"
goto :eof

:need_node
call :popup "Node.js is not installed." "Force Studio needs Node.js before it can start. Nothing was changed. In a new Command Prompt, run: winget install OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements    Then close that window, open a new one, and double-click starter again. Or install the LTS from https://nodejs.org and leave Add to PATH checked." Error
echo Node.js is not installed. Nothing was started.
pause
goto :eof

:install_fail
call :popup "Package install failed." "npm install failed, so Force Studio did not start. This window has the error above the popup." Error
pause
goto :eof

:listening
set "LISTENING=0"
netstat -ano | findstr /R /C:":43187 " | findstr /I "LISTENING" >nul
if not errorlevel 1 set "LISTENING=1"
exit /b 0

:popup
powershell.exe -NoProfile -STA -ExecutionPolicy Bypass -Command "Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing; $owner = New-Object System.Windows.Forms.Form; $owner.TopMost = $true; $owner.ShowInTaskbar = $false; $owner.StartPosition = 'Manual'; $owner.Location = New-Object System.Drawing.Point(-2000, -2000); $owner.Size = New-Object System.Drawing.Size(1, 1); $owner.Show(); $owner.Activate(); [void][System.Windows.Forms.MessageBox]::Show($owner, '%~2', 'Force Studio - %~1', [System.Windows.Forms.MessageBoxButtons]::OK, [System.Windows.Forms.MessageBoxIcon]::%~3); $owner.Close(); $owner.Dispose()"
exit /b 0
