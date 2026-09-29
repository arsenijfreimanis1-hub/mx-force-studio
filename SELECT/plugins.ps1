#Requires -Version 5.1
<#
  Opens the MX Bikes plugins folder where Force Studio's .dlo lives.
#>
param(
  [switch]$ListOnly
)

$ErrorActionPreference = 'Stop'
if (Get-Variable -Name PSNativeCommandUseErrorActionPreference -ErrorAction SilentlyContinue) {
  $PSNativeCommandUseErrorActionPreference = $false
}

function Show-Notice {
  param(
    [string]$Message,
    [string]$Icon = 'Information',
    [string]$Title = 'Force Studio plugins'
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

function Add-PluginDir {
  param($Set, [string]$Dir)
  if (-not $Dir) { return }
  $full = $Dir
  if (-not [System.IO.Path]::IsPathRooted($full)) { return }
  try { $full = [System.IO.Path]::GetFullPath($full) } catch { return }
  [void]$Set.Add($full.TrimEnd('\', '/'))
}

try {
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

  $existing = @($pluginDirs | Where-Object { Test-Path -LiteralPath $_ } | Sort-Object)
  $withPlugin = @($existing | Where-Object {
      (Test-Path -LiteralPath (Join-Path $_ 'mxb_force_studio.dlo')) -or
      (Test-Path -LiteralPath (Join-Path $_ 'force_studio.ini'))
    })

  if ($ListOnly) {
    if ($withPlugin.Count -gt 0) { $withPlugin | ForEach-Object { Write-Host $_ } }
    elseif ($existing.Count -gt 0) { $existing | ForEach-Object { Write-Host $_ } }
    else { Write-Host '(none found)' }
    exit 0
  }

  $target = $null
  if ($withPlugin.Count -gt 0) { $target = $withPlugin[0] }
  elseif ($existing.Count -gt 0) { $target = $existing[0] }

  if (-not $target) {
    Show-Notice "No MX Bikes plugins folder was found on this PC.`r`n`r`nInstall MX Bikes, or copy mxb_force_studio.dlo into:`r`nC:\Program Files (x86)\Steam\steamapps\common\MX Bikes\plugins\" 'Warning'
    exit 1
  }

  if (-not (Test-Path -LiteralPath (Join-Path $target 'mxb_force_studio.dlo'))) {
    Show-Notice "Opening the MX Bikes plugins folder.`r`n`r`n$target`r`n`r`nCopy mxb_force_studio.dlo and force_studio.ini into this folder." 'Information'
  }

  Start-Process explorer.exe -ArgumentList $target
  exit 0
} catch {
  $message = $_.Exception.Message
  if (-not $message) { $message = "$_" }
  Show-Notice $message 'Error'
  exit 1
}
