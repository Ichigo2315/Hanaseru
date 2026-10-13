# Hanaseru setup for Windows — run by setup.cmd (double-click). Safe to run again.
#   1. Node.js 20+: uses the installed one, or downloads the official portable build into runtime\node
#   2. npm install (includes Claude Code and Codex, so they need no separate install)
#   3. a "Hanaseru" shortcut in the Start Menu
#   4. starts the web UI and opens it in the browser — everything else (logging in, your profile,
#      local Whisper, voices) is done there
# Saved as UTF-8 with BOM so Windows PowerShell 5.1 reads the Chinese text correctly.
param([switch]$NoShortcut, [switch]$NoStart)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
. (Join-Path $PSScriptRoot 'node.ps1')
Set-Location $Root

try {
    Write-Host ''
    Write-Host '== Hanaseru（話せる）安装 ==' -ForegroundColor Cyan
    Write-Host '[1/4] Node.js'
    $node = Find-Node
    if (-not $node) { $node = Install-Node }
    Write-Host "  ✓ $node（v$(Get-NodeMajor $node)）"

    Write-Host '[2/4] 安装依赖（第一次要 1–3 分钟）'
    Invoke-Npm $node @('install', '--no-fund', '--no-audit', '--loglevel=error')
    Write-Host '  ✓ 依赖已安装（含 Claude Code 和 Codex）'

    if (-not $NoShortcut) {
        Write-Host '[3/4] 开始菜单快捷方式'
        & (Join-Path $PSScriptRoot 'install-shortcut.ps1')
    }
    if (-not $NoStart) {
        Write-Host '[4/4] 启动并打开浏览器'
        & (Join-Path $PSScriptRoot 'start-web.ps1')
    }
    Write-Host ''
    Write-Host '完成！接下来在浏览器里按「开始使用」的提示登录 AI 账号即可。以后从开始菜单打开 Hanaseru。' -ForegroundColor Green
}
catch {
    Write-Host ''
    Write-Host "安装失败：$($_.Exception.Message)" -ForegroundColor Red
    Write-Host '检查网络后重新运行 setup.cmd；还不行的话把上面的信息发到 GitHub Issues。'
    exit 1
}
