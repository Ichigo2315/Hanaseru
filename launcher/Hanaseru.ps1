# Hanaseru launcher: pick a workflow, then open Claude Code (or Codex) in this repo with it.
# Saved as UTF-8 with BOM so Windows PowerShell 5.1 reads the Japanese/Chinese text correctly.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
[Console]::InputEncoding = [Text.Encoding]::UTF8
$Root = Split-Path $PSScriptRoot -Parent
Set-Location $Root
$Host.UI.RawUI.WindowTitle = 'Hanaseru（話せる）'

function Find-Agent {
    $cmd = Get-Command claude -ErrorAction SilentlyContinue
    if ($cmd) { return @{ Kind = 'claude'; Exe = $cmd.Source } }
    $native = Join-Path $env:USERPROFILE '.local\bin\claude.exe'
    if (Test-Path $native) { return @{ Kind = 'claude'; Exe = $native } }
    $cmd = Get-Command codex -ErrorAction SilentlyContinue
    if ($cmd) { return @{ Kind = 'codex'; Exe = $cmd.Source } }
    return $null
}

# Claude Code gets the slash command; Codex gets the same workflow in plain words (see AGENTS.md).
function Start-Agent([string]$Workflow, [string]$Arguments) {
    if (-not $Workflow) { & $Agent.Exe; return }
    if ($Agent.Kind -eq 'claude') { $prompt = "/$Workflow $Arguments".Trim() }
    else { $prompt = "按照 workflows/$Workflow.md 执行。参数：$Arguments" }
    & $Agent.Exe $prompt
}

function Read-Default([string]$Prompt, [string]$Default) {
    $value = Read-Host "$Prompt [$Default]"
    if ([string]::IsNullOrWhiteSpace($value)) { return $Default }
    return $value.Trim()
}

function Get-CardCounts {
    if (-not (Test-Path 'data\cards.json')) { return @{ Due = 0; New = 0 } }
    $cards = Get-Content 'data\cards.json' -Raw -Encoding UTF8 | ConvertFrom-Json
    $now = Get-Date
    return @{
        Due = @($cards | Where-Object { $_.srs.state -ne 0 -and [datetime]$_.srs.due -le $now }).Count
        New = @($cards | Where-Object { $_.srs.state -eq 0 }).Count
    }
}

function Test-Web([string]$Url) {
    try { return (Invoke-RestMethod "$Url/api/health" -TimeoutSec 2).app -eq 'hanaseru' } catch { return $false }
}

# Start the study web UI in a minimized window (closing that window stops it), then open the browser.
function Start-Web {
    $url = 'http://localhost:5173'
    if (-not (Test-Web $url)) {
        $node = (Get-Command node).Source
        Start-Process $node -ArgumentList 'scripts/web.mjs' -WorkingDirectory $Root -WindowStyle Minimized
        for ($i = 0; $i -lt 20 -and -not (Test-Web $url); $i++) { Start-Sleep -Milliseconds 250 }
    }
    if (Test-Web $url) {
        Start-Process $url
        Write-Host "  已在浏览器打开 $url（服务在最小化的 node 窗口里运行，关掉它即可停止）" -ForegroundColor DarkGray
    }
    else { Write-Host '  启动失败。请在终端里运行 npm run web 查看错误。' -ForegroundColor Red }
    Read-Host '  按回车返回'
}

$Agent = Find-Agent
if (-not $Agent) {
    Write-Host '没有找到 Claude Code 或 Codex。安装 Claude Code：irm https://claude.ai/install.ps1 | iex' -ForegroundColor Red
    Read-Host '按回车退出'
    exit 1
}

# First run on a fresh clone.
if (-not (Test-Path 'node_modules')) { npm install }
if (-not (Test-Path 'hanaseru.config.json')) {
    Copy-Item 'hanaseru.config.example.json' 'hanaseru.config.json'
    Write-Host '已创建 hanaseru.config.json，请填入你的 CV、ES 和目标公司文件路径后保存。' -ForegroundColor Yellow
    Start-Process notepad 'hanaseru.config.json' -Wait
}
if (-not (Test-Path 'data\cards.json')) { npm run -s import-decks | Out-Null }

while ($true) {
    $counts = Get-CardCounts
    Clear-Host
    Write-Host ''
    Write-Host '  Hanaseru（話せる）' -ForegroundColor Cyan
    Write-Host '  話せなかった言葉を、次は話せる言葉に。' -ForegroundColor DarkGray
    Write-Host ''
    Write-Host '  1  模拟面试'
    Write-Host "  2  刷卡片（到期 $($counts.Due) 张，新卡 $($counts.New) 张）"
    Write-Host '  3  面试前调研公司'
    Write-Host '  4  复盘最近一次面试'
    Write-Host '  5  自由对话'
    Write-Host '  6  导出到 Anki'
    Write-Host '  7  学习（Web）'
    Write-Host '  0  退出'
    Write-Host ''
    if (Test-Path 'data\active-session.json') {
        Write-Host '  ⚠ 上一场面试没有正常结束，可选 4 复盘它。' -ForegroundColor Yellow
        Write-Host ''
    }

    switch (Read-Host '  选择') {
        '1' {
            $prepped = @(Get-ChildItem 'data\companies\*.md' -ErrorAction SilentlyContinue | ForEach-Object BaseName)
            if ($prepped) { Write-Host "  已调研：$($prepped -join ', ')" -ForegroundColor DarkGray }
            $company = Read-Host '  公司'
            if ([string]::IsNullOrWhiteSpace($company)) { continue }
            $minutes = Read-Default '  时长（30–60 分钟）' '45'
            $mode = if ((Read-Default '  严格模式，卡住不给提示？(y/n)' 'n') -eq 'y') { 'strict' } else { 'assist' }
            Write-Host '  提示：按 Win+H 用语音回答；卡住可以说中文或打 ？' -ForegroundColor DarkGray
            Start-Agent 'interview' "$($company.Trim()) $minutes $mode"
        }
        '2' { Start-Agent 'quiz' (Read-Default '  张数' '15') }
        '3' {
            $company = Read-Host '  公司'
            if (-not [string]::IsNullOrWhiteSpace($company)) { Start-Agent 'prep' $company.Trim() }
        }
        '4' { Start-Agent 'review' '' }
        '5' { Start-Agent '' '' }
        '6' { npm run -s export-anki; Read-Host '  按回车返回' }
        '7' { Start-Web }
        '0' { exit 0 }
    }
}
