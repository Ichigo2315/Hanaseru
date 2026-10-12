# Creates a "Hanaseru" shortcut in the Start Menu that starts the local web UI and opens it in the browser.
#   powershell -ExecutionPolicy Bypass -File launcher\install-shortcut.ps1
# (The terminal menu launcher\Hanaseru.ps1 is still there as a fallback.)
$ErrorActionPreference = 'Stop'
$Root = Split-Path $PSScriptRoot -Parent
$Starter = Join-Path $PSScriptRoot 'start-web.ps1'
$Icon = Join-Path $Root 'assets\hanaseru.ico'
$Lnk = Join-Path ([Environment]::GetFolderPath('Programs')) 'Hanaseru.lnk'

$shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($Lnk)
$shortcut.TargetPath = (Get-Command powershell.exe).Source
$shortcut.Arguments = "-NoLogo -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$Starter`""
$shortcut.WindowStyle = 7  # minimized, so no console flashes up before -WindowStyle Hidden applies
$shortcut.WorkingDirectory = $Root
$shortcut.Description = 'Hanaseru: Japanese mock interviews and flashcards'
if (Test-Path $Icon) { $shortcut.IconLocation = $Icon }
$shortcut.Save()
Write-Host "Created $Lnk"
