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

set "PORT=43187"
set "HOST=127.0.0.1"

call :status 5 "Looking for Node.js..."
where node >nul 2>nul
if errorlevel 1 goto :need_node

call :listening
if "%LISTENING%"=="1" goto :already

if not exist "node_modules\" (
  call :status 20 "Installing packages..."
  echo.
  call npm install
  if errorlevel 1 goto :install_fail
)

set "APP_REV=unknown"
if exist "windows\app-revision.txt" (
  set /p APP_REV=<windows\app-revision.txt
)
set "BUILT_REV="
if exist ".next\app-revision.txt" (
  set /p BUILT_REV=<.next\app-revision.txt
)

set "NEED_BUILD=0"
if not exist ".next\BUILD_ID" set "NEED_BUILD=1"
if /I not "%APP_REV%"=="%BUILT_REV%" set "NEED_BUILD=1"

if "%NEED_BUILD%"=="1" (
  call :status 45 "Building Force Studio %APP_REV%..."
  echo.
  echo Build stamp: %APP_REV%
  if exist ".next\" rmdir /S /Q ".next" >nul 2>nul
  call npm run build
  if errorlevel 1 goto :build_fail
  if not exist ".next\" mkdir ".next" >nul
  >".next\app-revision.txt" echo %APP_REV%
)

set "RUNMODE=dev"
if exist ".next\BUILD_ID" (
  set "RUNMODE=start"
)
if exist ".next\standalone\server.js" (
  set "RUNMODE=standalone"
)

call :status 80 "Starting Force Studio..."
echo.
echo Force Studio is starting as standalone software on this PC.
echo Leave this window open. Close it when you want the app to stop.
echo.

if "%RUNMODE%"=="standalone" (
  if exist "public\" if not exist ".next\standalone\public\" xcopy /E /I /Y "public" ".next\standalone\public" >nul
  if exist ".next\static\" if not exist ".next\standalone\.next\static\" (
    if not exist ".next\standalone\.next\" mkdir ".next\standalone\.next" >nul
    xcopy /E /I /Y ".next\static" ".next\standalone\.next\static" >nul
  )
)

start "" powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -Command "$deadline=(Get-Date).AddSeconds(120); while((Get-Date) -lt $deadline){ try { $client=New-Object System.Net.Sockets.TcpClient; $client.Connect('127.0.0.1',%PORT%); $client.Close(); $url='http://127.0.0.1:%PORT%'; $edge=Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe'; if (-not (Test-Path $edge)) { $edge=Join-Path $env:ProgramFiles 'Microsoft\Edge\Application\msedge.exe' }; $chrome=Join-Path ${env:ProgramFiles(x86)} 'Google\Chrome\Application\chrome.exe'; if (-not (Test-Path $chrome)) { $chrome=Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe' }; if (Test-Path $edge) { Start-Process $edge -ArgumentList @(\"--app=$url\",\"--new-window\") } elseif (Test-Path $chrome) { Start-Process $chrome -ArgumentList @(\"--app=$url\",\"--new-window\") } else { Start-Process $url }; break } catch { Start-Sleep -Seconds 1 } }"

call :status 100 "Force Studio is running."
echo.
echo.
if "%RUNMODE%"=="standalone" (
  set "PORT=%PORT%"
  set "HOSTNAME=%HOST%"
  node ".next\standalone\server.js"
) else if "%RUNMODE%"=="start" (
  call npm start
) else (
  call npm run dev
)
echo.
echo Force Studio stopped.
pause
goto :eof

:already
call :status 100 "Force Studio is already running."
echo.
call :popup "Force Studio is already running." "Opening the app window. No files will be changed." Information
start "" powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -Command "$url='http://127.0.0.1:%PORT%'; $edge=Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe'; if (-not (Test-Path $edge)) { $edge=Join-Path $env:ProgramFiles 'Microsoft\Edge\Application\msedge.exe' }; $chrome=Join-Path ${env:ProgramFiles(x86)} 'Google\Chrome\Application\chrome.exe'; if (-not (Test-Path $chrome)) { $chrome=Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe' }; if (Test-Path $edge) { Start-Process $edge -ArgumentList @(\"--app=$url\",\"--new-window\") } elseif (Test-Path $chrome) { Start-Process $chrome -ArgumentList @(\"--app=$url\",\"--new-window\") } else { Start-Process $url }"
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

:build_fail
call :popup "Build failed." "npm run build failed, so Force Studio did not start. This window has the error above the popup." Error
pause
goto :eof

:listening
set "LISTENING=0"
netstat -ano | findstr /R /C:":%PORT% " | findstr /I "LISTENING" >nul
if not errorlevel 1 set "LISTENING=1"
exit /b 0

:status
powershell.exe -NoProfile -Command "$p=[int]%1; if($p -lt 0){$p=0}; if($p -gt 100){$p=100}; $w=28; $f=[int][math]::Round($p/100.0*$w); $bar=('#'*$f).PadRight($w,'-'); $line=('[{0}] {1,3}%%  {2}' -f $bar,$p,'%~2'); if($line.Length -gt 110){$line=$line.Substring(0,107)+'...'}; Write-Host ('`r'+$line.PadRight(110)) -NoNewline"
exit /b 0

:popup
powershell.exe -NoProfile -STA -ExecutionPolicy Bypass -Command "Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing; $owner = New-Object System.Windows.Forms.Form; $owner.TopMost = $true; $owner.ShowInTaskbar = $false; $owner.StartPosition = 'Manual'; $owner.Location = New-Object System.Drawing.Point(-2000, -2000); $owner.Size = New-Object System.Drawing.Size(1, 1); $owner.Show(); $owner.Activate(); [void][System.Windows.Forms.MessageBox]::Show($owner, '%~2', 'Force Studio - %~1', [System.Windows.Forms.MessageBoxButtons]::OK, [System.Windows.Forms.MessageBoxIcon]::%~3); $owner.Close(); $owner.Dispose()"
exit /b 0
