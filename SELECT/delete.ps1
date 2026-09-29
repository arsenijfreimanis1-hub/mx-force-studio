#Requires -Version 5.1
<#
  Removes Force Studio after a Windows dialog lists the paths.
  Cancel is the safe choice. Nothing is deleted until Delete is chosen.
#>
param(
  [switch]$ListOnly
)

$ErrorActionPreference = 'Stop'
if (Get-Variable -Name PSNativeCommandUseErrorActionPreference -ErrorAction SilentlyContinue) {
  $PSNativeCommandUseErrorActionPreference = $false
}

$AppRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path

function Show-Notice {
  param(
    [string]$Message,
    [string]$Icon = 'Information',
    [string]$Title = 'Force Studio delete'
  )
  Write-Host $Message
  if ($ListOnly) { return }
  Add-Type -AssemblyName System.Windows.Forms | Out-Null
  Add-Type -AssemblyName System.Drawing | Out-Null
  $owner = New-Object System.Windows.Forms.Form
  $owner.TopMost = $true
  $owner.ShowInTaskbar = $false
  $owner.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::FixedToolWindow
  $owner.StartPosition = 'Manual'
  $owner.Location = New-Object System.Drawing.Point(-2000, -2000)
  $owner.Size = New-Object System.Drawing.Size(1, 1)
  $owner.Show()
  $owner.Activate()
  $iconValue = [System.Windows.Forms.MessageBoxIcon]::$Icon
  [void][System.Windows.Forms.MessageBox]::Show(
    $owner,
    $Message,
    $Title,
    [System.Windows.Forms.MessageBoxButtons]::OK,
    $iconValue
  )
  $owner.Close()
  $owner.Dispose()
}

function Show-FileDialog {
  param(
    [string]$Intro,
    [string[]]$Lines
  )
  $text = ($Lines -join "`r`n")
  Write-Host $Intro
  Write-Host $text
  if ($ListOnly) { return $false }
  if (-not $Lines -or $Lines.Count -eq 0) { return $false }

  Add-Type -AssemblyName System.Windows.Forms
  Add-Type -AssemblyName System.Drawing

  $form = New-Object System.Windows.Forms.Form
  $form.Text = 'Force Studio delete'
  $form.StartPosition = 'CenterScreen'
  $form.ClientSize = New-Object System.Drawing.Size(760, 540)
  $form.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::FixedDialog
  $form.MaximizeBox = $false
  $form.MinimizeBox = $false
  $form.TopMost = $true
  $form.Font = New-Object System.Drawing.Font('Segoe UI', 9)
  $form.ShowInTaskbar = $true

  $intro = New-Object System.Windows.Forms.Label
  $intro.Text = $Intro
  $intro.Location = New-Object System.Drawing.Point(16, 12)
  $intro.Size = New-Object System.Drawing.Size(728, 88)

  $box = New-Object System.Windows.Forms.TextBox
  $box.Multiline = $true
  $box.ReadOnly = $true
  $box.ScrollBars = 'Both'
  $box.WordWrap = $false
  $box.HideSelection = $false
  $box.Font = New-Object System.Drawing.Font('Consolas', 9)
  $box.Location = New-Object System.Drawing.Point(16, 108)
  $box.Size = New-Object System.Drawing.Size(728, 360)
  $box.Text = $text
  $box.SelectionStart = 0
  $box.SelectionLength = 0

  $cancel = New-Object System.Windows.Forms.Button
  $cancel.Text = 'Cancel'
  $cancel.DialogResult = [System.Windows.Forms.DialogResult]::Cancel
  $cancel.Size = New-Object System.Drawing.Size(120, 32)
  $cancel.Location = New-Object System.Drawing.Point(624, 488)
  $form.CancelButton = $cancel

  $accept = New-Object System.Windows.Forms.Button
  $accept.Text = 'Delete'
  $accept.DialogResult = [System.Windows.Forms.DialogResult]::OK
  $accept.Size = New-Object System.Drawing.Size(140, 32)
  $accept.Location = New-Object System.Drawing.Point(472, 488)

  $form.Controls.Add($intro)
  $form.Controls.Add($box)
  $form.Controls.Add($accept)
  $form.Controls.Add($cancel)

  $result = $form.ShowDialog()
  $form.Dispose()
  return ($result -eq [System.Windows.Forms.DialogResult]::OK)
}

function Add-PluginDir {
  param($Set, [string]$Dir)
  if (-not $Dir) { return }
  $full = $Dir
  if (-not [System.IO.Path]::IsPathRooted($full)) { return }
  try { $full = [System.IO.Path]::GetFullPath($full) } catch { return }
  [void]$Set.Add($full.TrimEnd('\', '/'))
}

try {
  $rootFull = [System.IO.Path]::GetFullPath($AppRoot)
  if ($rootFull -match '^[A-Za-z]:\\?$' -or $rootFull -eq '/' -or $rootFull.Length -lt 8) {
    throw 'Refusing to delete this path. It is too close to the top of the disk. Nothing was deleted.'
  }
  $packagePath = Join-Path $rootFull 'package.json'
  if (-not (Test-Path -LiteralPath $packagePath)) {
    throw 'package.json is missing. Nothing was deleted.'
  }
  $package = Get-Content -LiteralPath $packagePath -Raw | ConvertFrom-Json
  if ($package.name -ne 'mxb-force-studio') {
    throw 'This delete tool only removes Force Studio. Nothing was deleted.'
  }

  $lines = New-Object System.Collections.Generic.List[string]
  $lines.Add('APP FOLDER  (every file inside this folder)')
  $lines.Add($rootFull)
  $lines.Add('')
  $lines.Add('Inside that folder:')
  Get-ChildItem -LiteralPath $rootFull -Force | Sort-Object Name | ForEach-Object {
    $suffix = ''
    if ($_.PSIsContainer) { $suffix = '\' }
    $lines.Add('  ' + $_.Name + $suffix)
  }

  $pluginDirs = New-Object 'System.Collections.Generic.HashSet[string]'
  foreach ($regPath in @(
      'HKCU:\Software\Valve\Steam',
      'HKLM:\SOFTWARE\WOW6432Node\Valve\Steam',
      'HKLM:\SOFTWARE\Valve\Steam'
    )) {
    try {
      $steam = Get-ItemProperty -Path $regPath -ErrorAction Stop
      if ($steam.SteamPath) {
        Add-PluginDir $pluginDirs (Join-Path $steam.SteamPath 'steamapps\common\MX Bikes\plugins')
        $library = Join-Path $steam.SteamPath 'steamapps\libraryfolders.vdf'
        if (Test-Path -LiteralPath $library) {
          foreach ($row in (Get-Content -LiteralPath $library)) {
            if ($row -match '"path"\s+"(.+)"') {
              $libraryPath = $Matches[1] -replace '\\\\', '\'
              Add-PluginDir $pluginDirs (Join-Path $libraryPath 'steamapps\common\MX Bikes\plugins')
            }
          }
        }
      }
    } catch {
      # That Steam key is not present on this PC.
    }
  }
  if (${env:ProgramFiles(x86)}) {
    Add-PluginDir $pluginDirs (Join-Path ${env:ProgramFiles(x86)} 'Steam\steamapps\common\MX Bikes\plugins')
  }
  if ($env:ProgramFiles) {
    Add-PluginDir $pluginDirs (Join-Path $env:ProgramFiles 'Steam\steamapps\common\MX Bikes\plugins')
  }

  $pluginFiles = New-Object System.Collections.Generic.List[string]
  foreach ($dir in ($pluginDirs | Sort-Object)) {
    foreach ($name in @('mxb_force_studio.dlo', 'force_studio.ini')) {
      $path = Join-Path $dir $name
      if (Test-Path -LiteralPath $path) { $pluginFiles.Add($path) }
    }
  }
  $lines.Add('')
  $lines.Add('MX Bikes plugin files:')
  if ($pluginFiles.Count -eq 0) {
    $lines.Add('  (none found. MX Bikes itself will not be touched)')
  } else {
    foreach ($path in $pluginFiles) { $lines.Add('  ' + $path) }
  }

  $processes = @()
  try {
    $processes = @(Get-CimInstance Win32_Process | Where-Object {
        $_.Name -eq 'node.exe' -and $_.ProcessId -ne $PID -and $_.CommandLine -and (
          $_.CommandLine.IndexOf($rootFull, [StringComparison]::OrdinalIgnoreCase) -ge 0
        )
      })
  } catch {
    $processes = @()
  }
  $lines.Add('')
  $lines.Add('Running Force Studio processes that will be closed:')
  if ($processes.Count -eq 0) {
    $lines.Add('  (none)')
  } else {
    foreach ($proc in $processes) {
      $lines.Add('  node.exe  pid ' + $proc.ProcessId)
    }
  }

  $intro = "Delete will remove only the paths listed below. Node.js and MX Bikes stay installed.`r`nCancel deletes nothing."
  if ($ListOnly) {
    Write-Host $intro
    $lines | ForEach-Object { Write-Host $_ }
    exit 0
  }

  $accepted = Show-FileDialog -Intro $intro -Lines $lines.ToArray()
  if (-not $accepted) {
    Show-Notice "Cancelled.`r`n`r`nNo files were deleted."
    exit 0
  }

  foreach ($proc in $processes) {
    try { Stop-Process -Id $proc.ProcessId -Force -ErrorAction Stop } catch { }
  }

  $failed = New-Object System.Collections.Generic.List[string]
  foreach ($path in $pluginFiles) {
    try {
      Remove-Item -LiteralPath $path -Force -ErrorAction Stop
    } catch {
      $failed.Add($path + '  -  ' + $_.Exception.Message)
    }
  }

  $worker = Join-Path $env:TEMP 'force-studio-delete-worker.ps1'
  @'
param([Parameter(Mandatory = $true)][string]$Target)
Start-Sleep -Seconds 2
Add-Type -AssemblyName System.Windows.Forms | Out-Null
Add-Type -AssemblyName System.Drawing | Out-Null
$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true
$owner.ShowInTaskbar = $false
$owner.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::FixedToolWindow
$owner.StartPosition = 'Manual'
$owner.Location = New-Object System.Drawing.Point(-2000, -2000)
$owner.Size = New-Object System.Drawing.Size(1, 1)
$owner.Show()
$owner.Activate()
try {
  Set-Location -LiteralPath $env:TEMP
  Remove-Item -LiteralPath $Target -Recurse -Force -ErrorAction Stop
  [void][System.Windows.Forms.MessageBox]::Show(
    $owner,
    "Force Studio was deleted.`r`n`r`nRemoved folder:`r`n$Target",
    'Force Studio delete',
    [System.Windows.Forms.MessageBoxButtons]::OK,
    [System.Windows.Forms.MessageBoxIcon]::Information
  )
} catch {
  [void][System.Windows.Forms.MessageBox]::Show(
    $owner,
    "Some files in the app folder could not be deleted.`r`n`r`n$($_.Exception.Message)`r`n`r`nClose anything still using that folder, then run delete again.`r`n`r`nFolder:`r`n$Target",
    'Force Studio delete',
    [System.Windows.Forms.MessageBoxButtons]::OK,
    [System.Windows.Forms.MessageBoxIcon]::Warning
  )
}
$owner.Close()
$owner.Dispose()
'@ | Set-Content -LiteralPath $worker -Encoding UTF8

  $startInfo = New-Object System.Diagnostics.ProcessStartInfo
  $startInfo.FileName = 'powershell.exe'
  $startInfo.Arguments = "-NoProfile -STA -ExecutionPolicy Bypass -File `"$worker`" -Target `"$rootFull`""
  $startInfo.WorkingDirectory = $env:TEMP
  $startInfo.WindowStyle = [System.Diagnostics.ProcessWindowStyle]::Hidden
  $startInfo.UseShellExecute = $false
  [void][System.Diagnostics.Process]::Start($startInfo)

  if ($failed.Count -gt 0) {
    $msg = "The app folder is being removed.`r`n`r`nThese plugin files could not be deleted:`r`n`r`n" + ($failed -join "`r`n")
    $msg += "`r`n`r`nRun delete again as administrator if those plugin files should go too. MX Bikes itself was not removed."
    Show-Notice $msg 'Warning'
  } else {
    Show-Notice "Deletion started.`r`n`r`nThe app folder will be removed in a moment:`r`n$rootFull"
  }
  exit 0
} catch {
  $message = $_.Exception.Message
  if (-not $message) { $message = "$_" }
  Show-Notice $message 'Error'
  exit 1
}
