# Hanaseru: start the local web UI (unless it is already running) and open it in the default browser.
# The Start Menu shortcut runs this in a hidden window. First-time setup is setup.cmd; this only re-runs
# npm install when package.json changed (e.g. after an update). The server imports the built-in decks itself.
# Saved as UTF-8 with BOM so Windows PowerShell 5.1 reads the Chinese text correctly.
#   -NoBrowser: only make sure the server is running.
param([switch]$NoBrowser)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'node.ps1')
Set-Location $Root
$Url = 'http://localhost:5173'

function Show-Error([string]$Message) {
    Add-Type -AssemblyName PresentationFramework
    [System.Windows.MessageBox]::Show($Message, 'Hanaseru', 'OK', 'Error') | Out-Null
}

function Test-Web {
    try { return (Invoke-RestMethod "$Url/api/health" -TimeoutSec 2).app -eq 'hanaseru' } catch { return $false }
}

try {
    if (-not (Test-Web)) {
        $node = Find-Node
        if (-not $node) { Show-Error "没有找到 Node.js。请先双击运行 $Root\setup.cmd 完成安装。"; exit 1 }
        if (Test-NeedsInstall) { Invoke-Npm $node @('install', '--no-fund', '--no-audit', '--loglevel=error') | Out-Null }

        New-Item -ItemType Directory -Force 'data' | Out-Null
        Start-Process $node -ArgumentList 'scripts/web.mjs' -WorkingDirectory $Root -WindowStyle Hidden `
            -RedirectStandardOutput 'data\web.log' -RedirectStandardError 'data\web-error.log'
        for ($i = 0; $i -lt 80 -and -not (Test-Web); $i++) { Start-Sleep -Milliseconds 250 }
        if (-not (Test-Web)) { Show-Error "Hanaseru 启动失败。详情见 $Root\data\web-error.log"; exit 1 }
    }
    if (-not $NoBrowser) { Start-Process $Url }
}
catch {
    Show-Error $_.Exception.Message
    exit 1
}
