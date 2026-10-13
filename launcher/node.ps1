# Shared by setup.ps1 and start-web.ps1: find Node.js 20+, or download the official portable build into
# runtime\node (no installer, no admin rights, no PATH changes), and run npm with it.
# Saved as UTF-8 with BOM so Windows PowerShell 5.1 reads the Chinese text correctly.
$Root = Split-Path $PSScriptRoot -Parent
$Portable = Join-Path $Root 'runtime\node\node.exe'

function Get-NodeMajor([string]$Exe) {
    try { $v = & $Exe --version 2>$null; if ($v -match '^v(\d+)\.') { return [int]$Matches[1] } } catch {}
    return 0
}

function Find-Node {
    if (Test-Path $Portable) { return $Portable }
    $cmd = Get-Command node -ErrorAction SilentlyContinue
    if ($cmd -and (Get-NodeMajor $cmd.Source) -ge 20) { return $cmd.Source }
    return $null
}

function Install-Node {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    $ProgressPreference = 'SilentlyContinue' # the progress bar makes Invoke-WebRequest very slow
    $arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'x64' }
    # Assigned first: Windows PowerShell passes a JSON array down the pipeline as one object otherwise.
    $index = Invoke-RestMethod 'https://nodejs.org/dist/index.json'
    $release = $index | Where-Object { $_.lts -and $_.files -contains "win-$arch-zip" } | Select-Object -First 1
    if (-not $release) { throw '找不到可下载的 Node.js 版本' }
    $name = "node-$($release.version)-win-$arch"
    $zip = Join-Path $env:TEMP "$name.zip"
    Write-Host "  下载 Node.js $($release.version)（nodejs.org 官方便携版，约 30 MB）…"
    Invoke-WebRequest "https://nodejs.org/dist/$($release.version)/$name.zip" -OutFile $zip -UseBasicParsing
    $sums = (Invoke-WebRequest "https://nodejs.org/dist/$($release.version)/SHASUMS256.txt" -UseBasicParsing).Content
    $expected = (($sums -split "`n") | Where-Object { $_ -match "\s$([regex]::Escape($name)).zip$" } | Select-Object -First 1) -replace '\s.*$', ''
    $actual = (Get-FileHash $zip -Algorithm SHA256).Hash.ToLower()
    if (-not $expected -or $expected.Trim().ToLower() -ne $actual) { Remove-Item $zip -Force; throw 'Node.js 下载校验失败（SHA-256 不一致），请重试' }
    $runtime = Join-Path $Root 'runtime'
    New-Item -ItemType Directory -Force $runtime | Out-Null
    $tar = Join-Path $env:SystemRoot 'System32\tar.exe'
    if (Test-Path $tar) { & $tar -xf $zip -C $runtime } else { Expand-Archive $zip -DestinationPath $runtime -Force }
    Remove-Item $zip -Force
    $target = Join-Path $runtime 'node'
    if (Test-Path $target) { Remove-Item $target -Recurse -Force }
    Rename-Item (Join-Path $runtime $name) 'node'
    return $Portable
}

# npm through the given node (npm-cli.js ships next to node.exe), with that node first on PATH so
# install scripts that call `node` find it too.
function Invoke-Npm([string]$Node, [string[]]$NpmArgs) {
    $dir = Split-Path $Node
    $cli = Join-Path $dir 'node_modules\npm\bin\npm-cli.js'
    if (-not (Test-Path $cli)) { throw "找不到 npm（$cli）" }
    $env:Path = "$dir;$env:Path"
    & $Node $cli @NpmArgs
    if ($LASTEXITCODE -ne 0) { throw "npm $($NpmArgs -join ' ') 失败" }
}

# node_modules missing, or package.json changed since the last install (e.g. after an update).
function Test-NeedsInstall {
    $lock = Join-Path $Root 'node_modules\.package-lock.json'
    if (-not (Test-Path $lock)) { return $true }
    return (Get-Item (Join-Path $Root 'package.json')).LastWriteTime -gt (Get-Item $lock).LastWriteTime
}
