#Requires -Version 5.1
<#
  Force Studio updater.
  Shows a Windows dialog that lists every file the update will change.
  Nothing is written until the user chooses Update.
#>
param(
  [switch]$ListOnly
)

$ErrorActionPreference = 'Stop'
if (Get-Variable -Name PSNativeCommandUseErrorActionPreference -ErrorAction SilentlyContinue) {
  $PSNativeCommandUseErrorActionPreference = $false
}
$env:GIT_PAGER = 'cat'

$AppRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path

function Write-Status {
  param(
    [int]$Percent,
    [string]$Text
  )
  if ($Percent -lt 0) { $Percent = 0 }
  if ($Percent -gt 100) { $Percent = 100 }
  $width = 28
  $filled = [int][math]::Round(($Percent / 100.0) * $width)
  if ($filled -gt $width) { $filled = $width }
  if ($filled -lt 0) { $filled = 0 }
  $bar = ('#' * $filled).PadRight($width, '-')
  $line = ('[{0}] {1,3}%  {2}' -f $bar, $Percent, $Text)
  if ($line.Length -gt 110) { $line = $line.Substring(0, 107) + '...' }
  Write-Host ("`r" + $line.PadRight(110)) -NoNewline
}

function Write-StatusDone {
  param([string]$Text)
  Write-Host ''
  Write-Host $Text
}

function Show-Notice {
  param(
    [string]$Message,
    [string]$Title = 'Force Studio updater',
    [string]$Icon = 'Information'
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
    [string]$Title,
    [string]$Intro,
    [string[]]$Lines,
    [string]$AcceptText
  )
  $text = ($Lines -join "`r`n")
  Write-Host $Intro
  Write-Host $text
  if ($ListOnly) { return $false }
  if (-not $Lines -or $Lines.Count -eq 0) { return $false }

  Add-Type -AssemblyName System.Windows.Forms
  Add-Type -AssemblyName System.Drawing

  $form = New-Object System.Windows.Forms.Form
  $form.Text = $Title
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
  $cancel.Text = $(if ($AcceptText -eq 'OK') { 'OK' } else { 'Cancel' })
  $cancel.DialogResult = $(if ($AcceptText -eq 'OK') { [System.Windows.Forms.DialogResult]::OK } else { [System.Windows.Forms.DialogResult]::Cancel })
  $cancel.Size = New-Object System.Drawing.Size(120, 32)
  $cancel.Location = New-Object System.Drawing.Point(624, 488)
  $form.CancelButton = $cancel
  if ($AcceptText -eq 'OK') { $form.AcceptButton = $cancel }

  $form.Controls.Add($intro)
  $form.Controls.Add($box)
  $form.Controls.Add($cancel)

  if ($AcceptText -and $AcceptText -ne 'OK') {
    $accept = New-Object System.Windows.Forms.Button
    $accept.Text = $AcceptText
    $accept.DialogResult = [System.Windows.Forms.DialogResult]::OK
    $accept.Size = New-Object System.Drawing.Size(140, 32)
    $accept.Location = New-Object System.Drawing.Point(472, 488)
    $form.Controls.Add($accept)
  }

  $result = $form.ShowDialog()
  $form.Dispose()
  return ($result -eq [System.Windows.Forms.DialogResult]::OK)
}

function Invoke-Git {
  param([Parameter(ValueFromRemainingArguments = $true)][string[]]$GitArgs)
  $previous = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  $errFile = [System.IO.Path]::GetTempFileName()
  try {
    $output = & git -C $AppRoot --no-pager @GitArgs 2>$errFile
    $code = $LASTEXITCODE
    $err = ''
    if (Test-Path -LiteralPath $errFile) { $err = [System.IO.File]::ReadAllText($errFile).Trim() }
  } finally {
    $ErrorActionPreference = $previous
    Remove-Item -LiteralPath $errFile -Force -ErrorAction SilentlyContinue
  }
  $text = @($output | ForEach-Object { "$_" }) -join "`n"
  return [pscustomobject]@{ Code = $code; Text = $text.Trim(); Error = $err }
}

function Convert-NameStatus {
  param([string]$Text)
  $rows = New-Object System.Collections.Generic.List[object]
  if (-not $Text) { return @() }
  foreach ($line in ($Text -split "`n")) {
    $line = $line.TrimEnd("`r")
    if (-not $line) { continue }
    if ($line -match '^([AMD])\t(.+)$') {
      $kind = switch ($Matches[1]) {
        'A' { 'Added' }
        'M' { 'Modified' }
        'D' { 'Deleted' }
      }
      $rows.Add([pscustomobject]@{ Kind = $kind; Path = $Matches[2]; Detail = $null })
      continue
    }
    if ($line -match '^([RC])\d*\t(.+)\t(.+)$') {
      $kind = $(if ($Matches[1] -eq 'R') { 'Renamed' } else { 'Copied' })
      $rows.Add([pscustomobject]@{ Kind = $kind; Path = $Matches[3]; Detail = $Matches[2] })
    }
  }
  return @($rows.ToArray())
}

function Format-Change {
  param($Row)
  $label = $Row.Kind.PadRight(10)
  if ($Row.Detail) { return "$label$($Row.Detail)  ->  $($Row.Path)" }
  return "$label$($Row.Path)"
}

function Get-LockPackages {
  param([string]$Revision)
  $shown = Invoke-Git show "${Revision}:package-lock.json"
  if ($shown.Code -ne 0 -or -not $shown.Text) { return ,@{} }
  $map = @{}
  $text = $shown.Text
  $rx = [regex]'"((?:node_modules/)[^"]+)"\s*:\s*\{'
  foreach ($match in $rx.Matches($text)) {
    $name = $match.Groups[1].Value
    $index = $match.Index + $match.Length
    $depth = 1
    $version = ''
    $limit = $text.Length
    if (($index + 1200) -lt $limit) { $limit = $index + 1200 }
    $cursor = $index
    while ($cursor -lt $limit -and $depth -gt 0) {
      $char = $text[$cursor]
      if ($char -eq '{') {
        $depth++
      } elseif ($char -eq '}') {
        $depth--
      } elseif ($char -eq '"') {
        $end = $text.IndexOf('"', $cursor + 1)
        if ($end -lt 0) { break }
        $key = $text.Substring($cursor + 1, $end - $cursor - 1)
        $cursor = $end + 1
        if ($depth -eq 1 -and $key -eq 'version') {
          while ($cursor -lt $text.Length -and $text[$cursor] -ne '"') { $cursor++ }
          if ($cursor -lt $text.Length -and $text[$cursor] -eq '"') {
            $valueEnd = $text.IndexOf('"', $cursor + 1)
            if ($valueEnd -gt $cursor) {
              $version = $text.Substring($cursor + 1, $valueEnd - $cursor - 1)
            }
          }
          break
        }
        continue
      }
      $cursor++
    }
    $map[$name] = $version
  }
  return ,$map
}

function Get-PackageFolderChanges {
  param([string]$From, [string]$To)
  $before = Get-LockPackages $From
  $after = Get-LockPackages $To
  $names = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::Ordinal)
  foreach ($key in @($before.Keys)) { [void]$names.Add([string]$key) }
  foreach ($key in @($after.Keys)) { [void]$names.Add([string]$key) }
  $names = @($names | Sort-Object)
  $lines = New-Object System.Collections.Generic.List[string]
  foreach ($name in $names) {
    $old = $before[$name]
    $new = $after[$name]
    if ($old -eq $new) { continue }
    $folder = ($name -replace '/', '\')
    if (-not $old) {
      $lines.Add(("Added".PadRight(10)) + "$folder    (new package $new)")
    } elseif (-not $new) {
      $lines.Add(("Deleted".PadRight(10)) + "$folder    (removed package $old)")
    } else {
      $lines.Add(("Modified".PadRight(10)) + "$folder    ($old -> $new)")
    }
  }
  return @($lines.ToArray())
}

try {
  Write-Status 5 'Checking Force Studio folder...'
  Set-Location -LiteralPath $AppRoot
  $packagePath = Join-Path $AppRoot 'package.json'
  if (-not (Test-Path -LiteralPath $packagePath)) {
    throw 'package.json is missing. This folder is not Force Studio. Nothing was changed.'
  }
  $package = Get-Content -LiteralPath $packagePath -Raw | ConvertFrom-Json
  if ($package.name -ne 'mxb-force-studio') {
    throw 'This updater only runs inside Force Studio. Nothing was changed.'
  }

  Write-Status 12 'Looking for Git...'
  if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
    throw "Git is not installed, so the updater cannot tell which files would change. Nothing was changed.`r`n`r`nInstall Git from https://git-scm.com/download/win and leave the option for command line and third-party software checked. Then double-click updater again."
  }
  $inside = Invoke-Git rev-parse --is-inside-work-tree
  if ($inside.Code -ne 0 -or $inside.Text -ne 'true') {
    throw 'This copy of Force Studio is not a git folder, so the updater cannot tell which files would change. Nothing was changed.'
  }

  Write-Status 22 'Fetching the latest update...'
  $fetch = Invoke-Git fetch --prune origin
  if ($fetch.Code -ne 0) {
    $detail = $fetch.Text
    if (-not $detail) { $detail = $fetch.Error }
    if (-not $detail) { $detail = 'git fetch failed.' }
    throw "Could not reach the update server. Nothing was changed.`r`n`r`n$detail"
  }

  Write-Status 35 'Finding the update branch...'
  $upstreamName = $null
  $mainCheck = Invoke-Git rev-parse --verify --quiet origin/main
  if ($mainCheck.Code -eq 0 -and $mainCheck.Text) {
    $upstreamName = 'origin/main'
  } else {
    $originHead = Invoke-Git rev-parse --abbrev-ref origin/HEAD
    if ($originHead.Code -eq 0 -and $originHead.Text -like 'origin/*') {
      $upstreamName = $originHead.Text
    }
  }
  if (-not $upstreamName) {
    $tracked = Invoke-Git rev-parse --abbrev-ref --symbolic-full-name '@{upstream}'
    if ($tracked.Code -eq 0 -and $tracked.Text -and $tracked.Text -ne '@{upstream}') {
      $verify = Invoke-Git rev-parse --verify --quiet $tracked.Text
      if ($verify.Code -eq 0 -and $verify.Text) { $upstreamName = $tracked.Text }
    }
  }
  if (-not $upstreamName) {
    throw 'No update branch was found. The updater looked for origin/main. Nothing was changed.'
  }

  $head = (Invoke-Git rev-parse HEAD).Text
  $remote = Invoke-Git rev-parse $upstreamName
  if ($remote.Code -ne 0) {
    $detail = $remote.Error
    if (-not $detail) { $detail = $remote.Text }
    throw "The update branch '$upstreamName' was not found. Nothing was changed.`r`n`r`n$detail"
  }
  $remoteHash = $remote.Text
  $branch = (Invoke-Git rev-parse --abbrev-ref HEAD).Text

  if ($head -eq $remoteHash) {
    $revFile = Join-Path $AppRoot 'windows\app-revision.txt'
    $rev = 'unknown'
    if (Test-Path -LiteralPath $revFile) {
      $rev = (Get-Content -LiteralPath $revFile -Raw).Trim()
    }
    Write-StatusDone "Force Studio is already up to date ($rev)."
    Show-Notice "Force Studio is already up to date.`r`n`r`nBuild stamp: $rev`r`nBranch: $branch`r`nUpdate from: $upstreamName`r`n`r`nNo files will be changed."
    exit 0
  }

  Write-Status 48 'Listing files in the update...'
  $ancestor = Invoke-Git merge-base --is-ancestor $head $remoteHash
  $canFastForward = ($ancestor.Code -eq 0)
  $status = Invoke-Git diff --name-status -M $head $remoteHash
  if ($status.Code -ne 0) {
    $detail = $status.Text
    if (-not $detail) { $detail = $status.Error }
    throw "Could not list the files in the update. Nothing was changed.`r`n`r`n$detail"
  }
  $changes = @(Convert-NameStatus $status.Text)
  $fileLines = @($changes | ForEach-Object { Format-Change $_ })

  Write-Status 58 'Checking package folders...'
  $packageTouched = @($changes | Where-Object {
      $_.Path -eq 'package.json' -or $_.Path -eq 'package-lock.json' -or $_.Detail -eq 'package.json' -or $_.Detail -eq 'package-lock.json'
    }).Count -gt 0
  $packageLines = @()
  if ($packageTouched) {
    try {
      $packageLines = @(Get-PackageFolderChanges $head $remoteHash)
    } catch {
      $packageLines = @('Modified   node_modules\    (reinstalled because a package file changed; the package list could not be read)')
    }
    if ($packageLines.Count -eq 0) {
      $packageLines = @('Modified   node_modules\    (reinstalled because a package file changed)')
    }
  }

  Write-Status 66 'Checking for local edits...'
  $dirty = Invoke-Git status --porcelain
  $dirtyPaths = New-Object System.Collections.Generic.List[string]
  if ($dirty.Text) {
    foreach ($line in ($dirty.Text -split "`n")) {
      $line = $line.TrimEnd("`r")
      if ($line.Length -lt 4) { continue }
      $path = $line.Substring(3).Trim()
      if ($path.StartsWith('"') -and $path.EndsWith('"')) { $path = $path.Substring(1, $path.Length - 2) }
      if ($path -like '* -> *') { $path = ($path -split ' -> ')[-1].Trim() }
      $dirtyPaths.Add($path.Replace('\', '/'))
    }
  }
  $incoming = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
  foreach ($row in $changes) {
    [void]$incoming.Add(($row.Path -replace '\\', '/'))
    if ($row.Detail) { [void]$incoming.Add(($row.Detail -replace '\\', '/')) }
  }
  $blocked = @($dirtyPaths | Where-Object { $incoming.Contains($_) })

  $allLines = New-Object System.Collections.Generic.List[string]
  foreach ($line in $fileLines) { $allLines.Add($line) }
  if ($packageLines.Count -gt 0) {
    $allLines.Add('')
    $allLines.Add('Package folders inside node_modules:')
    foreach ($line in $packageLines) { $allLines.Add($line) }
  }

  Write-Status 72 'Waiting for you to confirm the file list...'
  $applyMode = $null
  if (-not $canFastForward) {
    if ($dirtyPaths.Count -gt 0) {
      Write-StatusDone 'Update blocked by local edits.'
      $intro = "Nothing was changed. This folder has local edits, and the update is not a straight fast-forward, so the folder was left as it is.`r`nBranch: $branch    Update from: $upstreamName"
      $lines = New-Object System.Collections.Generic.List[string]
      $lines.Add('Local edits that block the update:')
      foreach ($path in $blocked) { $lines.Add('Blocked    ' + $path) }
      if ($blocked.Count -eq 0) {
        foreach ($path in $dirtyPaths) { $lines.Add('Local      ' + $path) }
      }
      $lines.Add('')
      $lines.Add('Files that differ from the update:')
      foreach ($line in $allLines) { $lines.Add($line) }
      [void](Show-FileDialog -Title 'Force Studio updater' -Intro $intro -Lines $lines.ToArray() -AcceptText 'OK')
      exit 0
    }
    if ($allLines.Count -eq 0) {
      Show-Notice "This folder and the update have different history, but no files would change.`r`n`r`nBranch: $branch`r`nUpdate from: $upstreamName`r`n`r`nNo files will be changed."
      exit 0
    }
    $intro = "This folder and the update have split.`r`nBranch: $branch    Update from: $upstreamName`r`nUpdate anyway makes the folder match the update. These files will change.`r`nCancel changes nothing."
    if ($ListOnly) {
      Write-Host $intro
      $allLines | ForEach-Object { Write-Host $_ }
      exit 0
    }
    $accepted = Show-FileDialog -Title 'Force Studio updater' -Intro $intro -Lines $allLines.ToArray() -AcceptText 'Update anyway'
    if (-not $accepted) {
      Show-Notice "Cancelled.`r`n`r`nNo files were changed."
      exit 0
    }
    $applyMode = 'reset'
  }

  if ($applyMode -ne 'reset') {
    if ($blocked.Count -gt 0) {
      $intro = "Nothing was changed. The update would overwrite local edits in these files:`r`nBranch: $branch    Update from: $upstreamName"
      $lines = New-Object System.Collections.Generic.List[string]
      $lines.Add('Local edits that block the update:')
      foreach ($path in $blocked) { $lines.Add('Blocked    ' + $path) }
      $lines.Add('')
      $lines.Add('Files the update would have changed:')
      foreach ($line in $allLines) { $lines.Add($line) }
      [void](Show-FileDialog -Title 'Force Studio updater' -Intro $intro -Lines $lines.ToArray() -AcceptText $null)
      exit 0
    }

    if ($allLines.Count -eq 0) {
      Show-Notice "The update has new history, but no files would change.`r`n`r`nBranch: $branch`r`nUpdate from: $upstreamName`r`n`r`nNo files will be changed."
      exit 0
    }

    $intro = "These are the files that will change if you choose Update.`r`nBranch: $branch    Update from: $upstreamName`r`nCancel leaves every file as it is."
    if ($ListOnly) {
      Write-Host $intro
      $allLines | ForEach-Object { Write-Host $_ }
      exit 0
    }

    $accepted = Show-FileDialog -Title 'Force Studio updater' -Intro $intro -Lines $allLines.ToArray() -AcceptText 'Update'
    if (-not $accepted) {
      Show-Notice "Cancelled.`r`n`r`nNo files were changed."
      exit 0
    }
  }

  Write-Status 80 'Downloading and applying the update...'
  Write-Host ''
  Write-Host 'Applying the update...'
  if ($applyMode -eq 'reset') {
    $branchShort = $upstreamName -replace '^origin/', ''
    if (-not $branchShort -or $branchShort -eq $upstreamName) {
      throw "The update branch name '$upstreamName' could not be used. Nothing was changed."
    }
    $pull = Invoke-Git checkout -B $branchShort $upstreamName
  } else {
    $env:GIT_MERGE_AUTOEDIT = 'no'
    $pull = Invoke-Git merge --ff-only $upstreamName
  }
  if ($pull.Code -ne 0) {
    $detail = $pull.Text
    if (-not $detail) { $detail = $pull.Error }
    throw "The update did not apply. Your files were left as they were.`r`n`r`n$detail"
  }

  $installed = $false
  $installError = $null
  if ($packageTouched) {
    Write-Status 90 'Reinstalling packages...'
    $npm = Get-Command npm.cmd -ErrorAction SilentlyContinue
    if (-not $npm) { $npm = Get-Command npm -ErrorAction SilentlyContinue }
    if (-not $npm) {
      $installError = 'Node.js is not installed, so node_modules was not reinstalled. The source files above were still updated.'
    } else {
      Write-Host 'Reinstalling packages...'
      & $npm.Source install
      if ($LASTEXITCODE -ne 0) {
        $installError = 'The source files were updated, but npm install failed. The window behind this popup has the error.'
      } else {
        $installed = $true
      }
    }
  }

  Write-Status 100 'Update downloaded.'
  Write-StatusDone 'Latest update downloaded. Force Studio was not started.'

  $revFile = Join-Path $AppRoot 'windows\app-revision.txt'
  $rev = 'unknown'
  if (Test-Path -LiteralPath $revFile) {
    $rev = (Get-Content -LiteralPath $revFile -Raw).Trim()
  }
  # Force the next starter run to rebuild against this stamp.
  $builtRev = Join-Path $AppRoot '.next\app-revision.txt'
  if (Test-Path -LiteralPath $builtRev) {
    Remove-Item -LiteralPath $builtRev -Force -ErrorAction SilentlyContinue
  }

  Write-Host ''
  Write-Host '================================================================'
  Write-Host ("  UPDATE READY    {0}" -f $rev)
  Write-Host '================================================================'
  Write-Host '  Latest update downloaded. Double-click starter.cmd to rebuild and run.'
  Write-Host '================================================================'

  $doneLines = New-Object System.Collections.Generic.List[string]
  foreach ($line in $allLines) { $doneLines.Add($line) }
  if ($installed) {
    $doneLines.Add('')
    $doneLines.Add('node_modules was reinstalled to match the package folders listed above.')
  }
  $doneLines.Add('')
  $doneLines.Add("Build stamp: $rev")
  $doneIntro = "UPDATE READY    $rev`r`nLatest update downloaded. These files changed:`r`nBranch: $branch    Update from: $upstreamName`r`nDouble-click SELECT\starter.cmd to rebuild and start Force Studio."
  if ($installError) {
    $doneIntro = "UPDATE READY    $rev`r`nLatest update downloaded with a package error.`r`n$installError`r`n`r`nThese files changed:`r`nBranch: $branch    Update from: $upstreamName"
  }
  [void](Show-FileDialog -Title 'Force Studio updater' -Intro $doneIntro -Lines $doneLines.ToArray() -AcceptText 'OK')
  if ($installError) { exit 1 }
  exit 0
} catch {
  Write-Host ''
  $message = $_.Exception.Message
  if (-not $message) { $message = "$_" }
  Show-Notice $message 'Force Studio updater' 'Error'
  exit 1
}
