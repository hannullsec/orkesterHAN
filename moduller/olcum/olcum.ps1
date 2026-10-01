# olcum.ps1 - ccusage ile token olcumu, olcum.csv'ye ekler.
# Satirlar: claude, s1 (~/.codex), s2 (~/.codex-2), s3 (~/.codex-3) x donem (bugun, son7gun).
# Kullanim: powershell -NoProfile -ExecutionPolicy Bypass -File C:\OrkestraArsiv\olcum.ps1
# Not: cost_usd API esdegeridir, abonelik kotasi yuzdesi degildir.
param(
    [string]$Csv = (Join-Path $PSScriptRoot 'olcum.csv')
)
$ErrorActionPreference = 'Stop'

# ccusage: npx onbellegindeki exe varsa dogrudan (npx @latest cozumlemesi ~90 sn surer), yoksa npx.
function Get-CcusageCmd {
    $root = Join-Path $env:LOCALAPPDATA 'npm-cache\_npx'
    $exe = Get-ChildItem $root -Recurse -Filter 'ccusage.exe' -ErrorAction SilentlyContinue |
        Where-Object { $_.FullName -like '*ccusage-win32-x64*' } |
        Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if ($exe) { return @($exe.FullName) }
    return @('npx', '-y', 'ccusage@latest')
}

$cmd = @(Get-CcusageCmd)
$today = Get-Date
$since = $today.AddDays(-6).ToString('yyyyMMdd')
$todayKey = $today.ToString('yyyy-MM-dd')
$weekStart = $today.AddDays(-6).ToString('yyyy-MM-dd')

function Invoke-Ccusage([string]$agent, [string]$codexHome) {
    $old = $env:CODEX_HOME
    try {
        if ($codexHome) { $env:CODEX_HOME = $codexHome }
        $exe = $cmd[0]
        $args2 = @($cmd | Select-Object -Skip 1) + @($agent, 'daily', '--since', $since, '--offline', '--json', '--timezone', 'Europe/Istanbul')
        $out = & $exe @args2 2>$null
        if ($LASTEXITCODE -ne 0) { throw "ccusage $agent cikis kodu $LASTEXITCODE" }
    } finally {
        $env:CODEX_HOME = $old
    }
    $text = ($out -join "`n").Trim()
    if (-not $text) { return @() }
    $json = $text | ConvertFrom-Json
    if ($json.daily) { return @($json.daily) } else { return @() }
}

function Sum-Rows($rows, [string]$from, [string]$to) {
    $s = [ordered]@{ input = [long]0; output = [long]0; reasoning = [long]0; cache_create = [long]0; cache_read = [long]0; total = [long]0; cost = [double]0 }
    foreach ($r in $rows) {
        if ($r.date -lt $from -or $r.date -gt $to) { continue }
        $s.input        += [long]$r.inputTokens
        $s.output       += [long]$r.outputTokens
        if ($r.reasoningOutputTokens) { $s.reasoning += [long]$r.reasoningOutputTokens }
        $s.cache_create += [long]$r.cacheCreationTokens
        $s.cache_read   += [long]$r.cacheReadTokens
        $s.total        += [long]$r.totalTokens
        if ($r.totalCost) { $s.cost += [double]$r.totalCost } elseif ($r.costUSD) { $s.cost += [double]$r.costUSD }
    }
    return $s
}

$sources = @(
    @{ name = 'claude'; agent = 'claude'; home = $null },
    @{ name = 's1'; agent = 'codex'; home = (Join-Path $env:USERPROFILE '.codex') },
    @{ name = 's2'; agent = 'codex'; home = (Join-Path $env:USERPROFILE '.codex-2') },
    @{ name = 's3'; agent = 'codex'; home = (Join-Path $env:USERPROFILE '.codex-3') }
)

$stamp = $today.ToString('yyyy-MM-dd HH:mm:ss')
$lines = @()
foreach ($src in $sources) {
    Write-Host "olcum: $($src.name) okunuyor..."
    $rows = Invoke-Ccusage $src.agent $src.home
    foreach ($p in @(@{ n = 'bugun'; from = $todayKey }, @{ n = 'son7gun'; from = $weekStart })) {
        $s = Sum-Rows $rows $p.from $todayKey
        $cost = $s.cost.ToString('0.0000', [Globalization.CultureInfo]::InvariantCulture)
        $lines += "$stamp,$($src.name),$($p.n),$($s.input),$($s.output),$($s.reasoning),$($s.cache_create),$($s.cache_read),$($s.total),$cost"
    }
}

if (-not (Test-Path $Csv)) {
    Set-Content -Path $Csv -Encoding ASCII -Value 'zaman,kaynak,donem,input,output,reasoning,cache_create,cache_read,total,cost_usd'
}
Add-Content -Path $Csv -Encoding ASCII -Value $lines
$lines | ForEach-Object { Write-Host $_ }
Write-Host "olcum: $($lines.Count) satir eklendi -> $Csv"
