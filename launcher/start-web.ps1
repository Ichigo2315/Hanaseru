# Hanaseru: start the local web UI (unless it is already running) and open it in the default browser.
# The Start Menu shortcut runs this in a hidden window. The first run also installs dependencies,
# creates hanaseru.config.json and imports the built-in decks.
# Saved as UTF-8 with BOM so Windows PowerShell 5.1 reads the Chinese text correctly.
#   -NoBrowser: only make sure the server is running.
param([switch]$NoBrowser)
$ErrorActionPreference = 'Stop'
$Root = Split-Path $PSScriptRoot -Parent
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
        $node = (Get-Command node -ErrorAction SilentlyContinue).Source
        if (-not $node) { Show-Error '没有找到 Node.js（需要 20 或以上）。请先从 https://nodejs.org 安装。'; exit 1 }

        # First run on a fresh clone.
        if (-not (Test-Path 'node_modules')) { npm install --no-fund --no-audit | Out-Null }
        if (-not (Test-Path 'hanaseru.config.json')) {
            Copy-Item 'hanaseru.config.example.json' 'hanaseru.config.json'
            Show-Error '已创建 hanaseru.config.json。请在接下来打开的记事本里填入 CV、ES 和目标公司文件的路径，保存后关闭。'
            Start-Process notepad 'hanaseru.config.json' -Wait
        }
        if (-not (Test-Path 'data\cards.json')) { npm run -s import-decks | Out-Null }

        New-Item -ItemType Directory -Force 'data' | Out-Null
        Start-Process $node -ArgumentList 'scripts/web.mjs' -WorkingDirectory $Root -WindowStyle Hidden `
            -RedirectStandardOutput 'data\web.log' -RedirectStandardError 'data\web-error.log'
        for ($i = 0; $i -lt 60 -and -not (Test-Web); $i++) { Start-Sleep -Milliseconds 250 }
        if (-not (Test-Web)) { Show-Error "Hanaseru 启动失败。详情见 $Root\data\web-error.log"; exit 1 }
    }
    if (-not $NoBrowser) { Start-Process $Url }
}
catch {
    Show-Error $_.Exception.Message
    exit 1
}
