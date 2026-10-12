# Creates a "Hanaseru" shortcut in the Start Menu that opens the launcher (in Windows Terminal when available).
#   powershell -ExecutionPolicy Bypass -File launcher\install-shortcut.ps1
$ErrorActionPreference = 'Stop'
$Root = Split-Path $PSScriptRoot -Parent
$Launcher = Join-Path $PSScriptRoot 'Hanaseru.ps1'
$Icon = Join-Path $Root 'assets\hanaseru.ico'
$Lnk = Join-Path ([Environment]::GetFolderPath('Programs')) 'Hanaseru.lnk'

$psArgs = "-NoLogo -ExecutionPolicy Bypass -File `"$Launcher`""
$shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($Lnk)
$wt = Get-Command wt.exe -ErrorAction SilentlyContinue
if ($wt) {
    $shortcut.TargetPath = $wt.Source
    $shortcut.Arguments = "-d `"$Root`" --title Hanaseru powershell.exe $psArgs"
} else {
    $shortcut.TargetPath = (Get-Command powershell.exe).Source
    $shortcut.Arguments = $psArgs
}
$shortcut.WorkingDirectory = $Root
$shortcut.Description = 'Hanaseru: Japanese mock interviews and flashcards'
if (Test-Path $Icon) { $shortcut.IconLocation = $Icon }
$shortcut.Save()
Write-Host "Created $Lnk"
