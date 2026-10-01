<#
slot-sec.ps1 — En boş Codex slotunu seçer (PLAN.md A1, A4). PS 5.1 ve 7 ile çalışır.

Her slot için ayrı CODEX_HOME ile `codex app-server` açılır, `initialize` +
`account/rateLimits/read` çağrılır. Skor = primary (5 saat) ve secondary (haftalık)
pencerelerden büyük olan usedPercent. En düşük skorlu uygun slot yazılır; yoksa exit 2.

Dolu sayılır: skor >= 100, rateLimitReachedType dolu (ör. workspace_owner_credits_depleted),
ordinaryUsageAllowed=false, ya da okuma hatası 429 / "out of credits" / "usage limit" içeriyorsa.
Dolu slot sıfırlanma zamanına kadar durum dosyasına yazılır ve o zamana kadar hiç yoklanmaz.

Kullanım:
  $p = & moduller\slot\slot-sec.ps1                      # proje adı, örn. claudeandcodex-s2
  $h = & moduller\slot\slot-sec.ps1 -Cikti Home          # CODEX_HOME yolu
  moduller\slot\slot-sec.ps1 -Detay                      # tabloyu da göster (stderr)
  moduller\slot\slot-sec.ps1 -Isaretle 1 -Sebep '429'    # çalışırken kota biten slotu işaretle
  moduller\slot\slot-sec.ps1 -Temizle                    # durum dosyasını sil
#>
param(
    [switch]$Detay,
    [ValidateSet('Proje', 'Home', 'No')][string]$Cikti = 'Proje',
    [string]$Onek = 'claudeandcodex-s',
    [int]$ZamanAsimiSn = 25,
    [int]$Isaretle = 0,
    [string]$Sebep = 'dolu',
    [long]$KadarUnix = 0,
    [switch]$Temizle,
    [string]$DurumDosyasi = (Join-Path $env:LOCALAPPDATA 'orkestra\slot-durum.json')
)
$ErrorActionPreference = 'Stop'

$slotlar = @(
    @{ No = 1; Home = Join-Path $env:USERPROFILE '.codex' },
    @{ No = 2; Home = Join-Path $env:USERPROFILE '.codex-2' },
    @{ No = 3; Home = Join-Path $env:USERPROFILE '.codex-3' }
)
$doluDesen = '429|out of credits|credits_depleted|usage limit|rate limit|kredi'
$simdi = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()

function Read-Durum {
    $d = @{}
    if (Test-Path $DurumDosyasi) {
        $j = Get-Content $DurumDosyasi -Raw -Encoding UTF8 | ConvertFrom-Json
        foreach ($p in $j.PSObject.Properties) { $d[$p.Name] = $p.Value }
    }
    return $d
}
function Write-Durum($d) {
    $dir = Split-Path $DurumDosyasi
    if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Force $dir | Out-Null }
    $o = [ordered]@{}
    foreach ($k in ($d.Keys | Sort-Object)) { $o[$k] = $d[$k] }
    [IO.File]::WriteAllText($DurumDosyasi, ($o | ConvertTo-Json -Depth 5), [Text.UTF8Encoding]::new($false))
}

# PS 5.1 (.NET Framework) stdin yazıcısını konsol giriş kodlamasıyla açar; bu UTF-8 ise (AO/Claude Code kabuğu)
# BOM'u başlatır başlatmaz boruya yazar ve app-server ilk satırı çözemez. Başlatırken BOM'suz kodlamaya geç.
function Start-BomsuzSurec($psi) {
    $eski = $null
    try { if ([Console]::InputEncoding.GetPreamble().Length) { $eski = [Console]::InputEncoding; [Console]::InputEncoding = New-Object System.Text.UTF8Encoding($false) } } catch { }
    try { return [System.Diagnostics.Process]::Start($psi) }
    finally { if ($eski) { try { [Console]::InputEncoding = $eski } catch { } } }
}

function Read-SlotLimits([string]$codexHome, [int]$timeoutSec) {
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $env:ComSpec
    $psi.Arguments = '/d /c codex app-server'
    $psi.UseShellExecute = $false
    $psi.RedirectStandardInput = $true
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.CreateNoWindow = $true
    $psi.StandardOutputEncoding = New-Object System.Text.UTF8Encoding($false)
    $psi.EnvironmentVariables['CODEX_HOME'] = $codexHome
    $p = Start-BomsuzSurec $psi
    try {
        # Konsol kodlaması UTF-8 değilse de stdin UTF-8 gitsin.
        $w = New-Object System.IO.StreamWriter($p.StandardInput.BaseStream, (New-Object System.Text.UTF8Encoding($false)))
        $w.AutoFlush = $true
        $send = { param($o) $w.WriteLine(($o | ConvertTo-Json -Compress -Depth 10)) }
        $deadline = [DateTime]::UtcNow.AddSeconds($timeoutSec)
        $await = {
            param($id)
            while ([DateTime]::UtcNow -lt $deadline) {
                $task = $p.StandardOutput.ReadLineAsync()
                $kalan = [int][Math]::Max(1, ($deadline - [DateTime]::UtcNow).TotalMilliseconds)
                if (-not $task.Wait($kalan)) { break }
                $line = $task.Result
                if ($null -eq $line) { break }
                try { $msg = $line | ConvertFrom-Json } catch { continue }
                if ($msg.PSObject.Properties['id'] -and $msg.id -eq $id) {
                    if ($msg.PSObject.Properties['error'] -and $msg.error) { throw "rpc hata: $($msg.error.message)" }
                    return $msg.result
                }
            }
            throw 'zaman asimi'
        }
        & $send @{ id = 1; method = 'initialize'; params = @{ clientInfo = @{ name = 'slot-sec'; title = 'slot-sec'; version = '0.2' } } }
        $null = & $await 1
        & $send @{ method = 'initialized' }
        & $send @{ id = 2; method = 'account/rateLimits/read'; params = @{} }
        return (& $await 2)
    } finally {
        if (-not $p.HasExited) { try { & taskkill /PID $p.Id /T /F 2>&1 | Out-Null } catch { } }
        $p.Dispose()
    }
}

# Dolu slotun ne zamana kadar atlanacağı: kredi/limit bildirimi > dolu pencere > 1 saat.
function Get-Sifirlanma($r, $rl) {
    if ($r.PSObject.Properties['rateLimitUpsell'] -and $r.rateLimitUpsell -and $r.rateLimitUpsell.reset_at) { return [long]$r.rateLimitUpsell.reset_at }
    $adaylar = @()
    foreach ($pen in @($rl.primary, $rl.secondary)) {
        if ($pen -and [int]$pen.usedPercent -ge 100 -and $pen.resetsAt) { $adaylar += [long]$pen.resetsAt }
    }
    if ($adaylar) { return ($adaylar | Measure-Object -Maximum).Maximum }
    if ($rl.primary -and $rl.primary.resetsAt) { return [long]$rl.primary.resetsAt }
    return $simdi + 3600
}

function Format-Zaman([long]$unix) { [DateTimeOffset]::FromUnixTimeSeconds($unix).ToLocalTime().ToString('dd.MM HH:mm') }

# Remove-Item 8.3 kısa yolu (C:\Users\KULLAN~1\...) çözemiyor; .NET doğrudan siler.
if ($Temizle) { if ([IO.File]::Exists($DurumDosyasi)) { [IO.File]::Delete($DurumDosyasi) }; return }

if ($Isaretle -gt 0) {
    $d = Read-Durum
    $kadar = $KadarUnix
    if ($kadar -le 0) {
        $kadar = $simdi + 3600
        $s = $slotlar | Where-Object { $_.No -eq $Isaretle }
        try {
            $r = Read-SlotLimits $s.Home $ZamanAsimiSn
            $rl = $r.rateLimits
            if ($r.rateLimitsByLimitId -and $r.rateLimitsByLimitId.PSObject.Properties['codex']) { $rl = $r.rateLimitsByLimitId.codex }
            $kadar = [Math]::Max($simdi + 300, (Get-Sifirlanma $r $rl))
        } catch { }
    }
    $d["$Isaretle"] = [ordered]@{ kadar = $kadar; sebep = $Sebep }
    Write-Durum $d
    [Console]::Error.WriteLine("slot-sec: slot $Isaretle dolu ($Sebep), $(Format-Zaman $kadar) sonrasına kadar atlanacak")
    return
}

$durum = Read-Durum
$degisti = $false
$sonuc = foreach ($s in $slotlar) {
    $satir = [ordered]@{ Slot = $s.No; Proje = "$Onek$($s.No)"; Plan = ''; Saat5 = $null; Haftalik = $null; Skor = $null; Durum = '' }
    $k = "$($s.No)"
    if ($durum.ContainsKey($k) -and [long]$durum[$k].kadar -gt $simdi) {
        $satir.Durum = "dolu ($($durum[$k].sebep)) $(Format-Zaman ([long]$durum[$k].kadar))'e kadar atlandi"
        [pscustomobject]$satir
        continue
    }
    if ($durum.ContainsKey($k)) { $durum.Remove($k); $degisti = $true }
    try {
        $r = Read-SlotLimits $s.Home $ZamanAsimiSn
        $rl = $r.rateLimits
        if ($r.rateLimitsByLimitId -and $r.rateLimitsByLimitId.PSObject.Properties['codex']) { $rl = $r.rateLimitsByLimitId.codex }
        $satir.Plan = "$($rl.planType)"
        $p5 = 0; if ($rl.primary) { $p5 = [int]$rl.primary.usedPercent }
        $pw = 0; if ($rl.secondary) { $pw = [int]$rl.secondary.usedPercent }
        $satir.Saat5 = $p5; $satir.Haftalik = $pw
        $satir.Skor = [Math]::Max($p5, $pw)
        $izinYok = $r.PSObject.Properties['ordinaryUsageAllowed'] -and $r.ordinaryUsageAllowed -eq $false
        if ($rl.rateLimitReachedType -or $izinYok -or $satir.Skor -ge 100) {
            $sebep = "$($rl.rateLimitReachedType)"; if (-not $sebep) { $sebep = 'limit' }
            $kadar = Get-Sifirlanma $r $rl
            $durum[$k] = [ordered]@{ kadar = $kadar; sebep = $sebep }; $degisti = $true
            $satir.Durum = "dolu ($sebep) $(Format-Zaman $kadar)'e kadar"
        } else { $satir.Durum = 'uygun' }
    } catch {
        $m = $_.Exception.Message
        if ($m -match $doluDesen) {
            $kadar = $simdi + 1800
            $durum[$k] = [ordered]@{ kadar = $kadar; sebep = $m }; $degisti = $true
            $satir.Durum = "dolu ($m) $(Format-Zaman $kadar)'e kadar"
        } else { $satir.Durum = "okunamadi: $m" }
    }
    [pscustomobject]$satir
}
if ($degisti) { Write-Durum $durum }

if ($Detay) { [Console]::Error.WriteLine(($sonuc | Format-Table -AutoSize | Out-String)) }

$secilen = $sonuc | Where-Object Durum -eq 'uygun' | Sort-Object Skor, Slot | Select-Object -First 1
if (-not $secilen) {
    [Console]::Error.WriteLine('slot-sec: uygun slot yok (hepsi dolu ya da okunamadi)')
    exit 2
}
$s = $slotlar | Where-Object { $_.No -eq $secilen.Slot }
switch ($Cikti) {
    'Home' { Write-Output $s.Home }
    'No' { Write-Output $secilen.Slot }
    default { Write-Output $secilen.Proje }
}
