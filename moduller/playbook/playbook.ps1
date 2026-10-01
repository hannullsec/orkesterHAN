<#
playbook.ps1 — Markdown checklist'i madde madde, her maddeye temiz ajan oturumuyla işler (PLAN.md A4).
PowerShell 5.1 ile yazıldı; 7'de de çalışır.

Playbook biçimi:
  - [ ] T001: merhaba.txt oluştur, içinde 'merhaba dunya' yazsın
    kabul: (Get-Content merhaba.txt -Raw).Trim() -eq 'merhaba dunya'
    dosyalar: merhaba.txt
  - [ ] T002: ... <!-- HITL: insan onayı gerek -->   (atlanır)
Madde altındaki girintili satırlar maddeye aittir; `kabul:` ve `dosyalar:` dışındakiler hedefe eklenir.
Kabul komutu `powershell -Command` ile -Dizin'de koşar; çıkış 0 ve son satır `False` değilse geçer.

Akış (madde başına):
  checkpoint = HEAD → brief (templates/brief.md) → ajan (claude -p | codex exec) → kabul komutu
  geçti  → '- [x]', defter satırı, git commit (yeni checkpoint)
  kaldı  → kısaltılmış hata ile yeni temiz oturum, en fazla -MaxTur tur
  3 turda geçmedi → git reset --hard checkpoint + clean, defter satırı, commit, DUR (exit 1)
Ekrana yalnız madde başına 1-2 satır özet basılır; ham çıktı -LogDizin'e yazılır.

Kullanım (moduller/playbook ve moduller/slot birlikte klonlanmış olmalı, göreli yol ile bağlıdır):
  powershell -File moduller\playbook\playbook.ps1 -Playbook ornek.md                  # claude -p (varsayılan)
  powershell -File moduller\playbook\playbook.ps1 -Playbook ornek.md -Motor codex     # ..\slot\slot-sec.ps1 + CODEX_HOME + codex exec
  ... -Model haiku -MaxTur 3 -Dizin C:\repo -Defter C:\repo\defter.md
  ... -Yuk tam      # işçiye tam Claude/Codex yükü (MCP, ayarlar, skill'ler); varsayılan hafif
#>
param(
    [Parameter(Mandatory = $true)][string]$Playbook,
    [ValidateSet('claude', 'codex')][string]$Motor = 'claude',
    [string]$Dizin = '',
    [string]$Defter = '',
    [int]$MaxTur = 3,
    [ValidateSet('hafif', 'tam')][string]$Yuk = 'hafif',
    [string]$Model = '',
    [int]$AjanZamanAsimiDk = 20,
    [int]$KabulZamanAsimiSn = 300,
    [string]$LogDizin = ''
)
$ErrorActionPreference = 'Stop'
$araclar = $PSScriptRoot
$briefSablon = Join-Path $araclar 'templates\brief.md'
$ozetSema = Join-Path $araclar 'templates\ozet-schema.json'
$isciSistem = Join-Path $araclar 'templates\isci-sistem.md'
$slotSec = Join-Path $araclar '..\slot\slot-sec.ps1'
$utf8 = New-Object System.Text.UTF8Encoding($false)
try { [Console]::OutputEncoding = $utf8 } catch { }
$doluDesen = '\b429\b|out of credits|credits_depleted|usage limit|rate limit reached|too many requests'

$Playbook = [IO.Path]::GetFullPath($Playbook)
if (-not $Dizin) { $Dizin = Split-Path $Playbook }
$Dizin = [IO.Path]::GetFullPath($Dizin)
if (-not $Defter) { $Defter = Join-Path $Dizin 'defter.md' }
if (-not $LogDizin) { $LogDizin = Join-Path $env:TEMP ("playbook\" + [IO.Path]::GetFileNameWithoutExtension($Playbook) + '-' + (Get-Date -Format 'yyyyMMdd-HHmmss')) }
[void][IO.Directory]::CreateDirectory($LogDizin)

function Yaz([string]$m) { Write-Host "[playbook] $m" }

# Harici süreç: UTF-8 stdin/stdout, BOM'suz, zaman aşımlı, kilitlenmesiz okuma.
function Invoke-Surec([string]$exe, [string]$argStr, [string]$stdin, [hashtable]$ortam, [int]$zamanSn) {
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $exe
    $psi.Arguments = $argStr
    $psi.WorkingDirectory = $Dizin
    $psi.UseShellExecute = $false
    $psi.RedirectStandardInput = $true
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.CreateNoWindow = $true
    $psi.StandardOutputEncoding = $utf8
    $psi.StandardErrorEncoding = $utf8
    if ($ortam) { foreach ($k in $ortam.Keys) { $psi.EnvironmentVariables[$k] = $ortam[$k] } }
    # PS 5.1 stdin yazıcısını konsol giriş kodlamasıyla açar; UTF-8 konsolda (AO/Claude Code kabuğu) BOM'u
    # başlatır başlatmaz boruya yazar. Başlatırken BOM'suz kodlamaya geç (bkz. slot-sec.ps1 Start-BomsuzSurec).
    $eskiGiris = $null
    try { if ([Console]::InputEncoding.GetPreamble().Length) { $eskiGiris = [Console]::InputEncoding; [Console]::InputEncoding = $utf8 } } catch { }
    try { $p = [System.Diagnostics.Process]::Start($psi) }
    finally { if ($eskiGiris) { try { [Console]::InputEncoding = $eskiGiris } catch { } } }
    $outT = $p.StandardOutput.ReadToEndAsync()
    $errT = $p.StandardError.ReadToEndAsync()
    $w = New-Object System.IO.StreamWriter($p.StandardInput.BaseStream, $utf8)
    if ($stdin) { $w.Write($stdin) }
    $w.Close()
    if (-not $p.WaitForExit($zamanSn * 1000)) {
        & taskkill /PID $p.Id /T /F 2>&1 | Out-Null
        $p.WaitForExit()
        return [pscustomobject]@{ Kod = -1; Out = $outT.Result; Err = "zaman asimi ($zamanSn sn)`n" + $errT.Result }
    }
    $p.WaitForExit()
    [pscustomobject]@{ Kod = $p.ExitCode; Out = $outT.Result; Err = $errT.Result }
}

function Git([string]$argStr) {
    $r = Invoke-Surec 'git' $argStr '' $null 120
    if ($r.Kod -ne 0) { throw "git $argStr : $($r.Err.Trim())" }
    return $r.Out.Trim()
}

function Kisalt([string]$t, [int]$satir = 40) {
    $l = @($t -split "`r?`n" | Where-Object { $_.Trim() })
    if ($l.Count -gt $satir) { $l = @("... ($($l.Count - $satir) satır kesildi)") + $l[($l.Count - $satir)..($l.Count - 1)] }
    ($l -join "`n")
}

function Read-Maddeler {
    $satirlar = [IO.File]::ReadAllLines($Playbook, $utf8)
    $liste = @()
    $cur = $null
    for ($i = 0; $i -lt $satirlar.Count; $i++) {
        $s = $satirlar[$i]
        if ($s -match '^\s*- \[( |x|X)\] (.+)$') {
            if ($cur) { $liste += $cur }
            $isaret = $Matches[1]; $metin = $Matches[2].Trim()
            $id = ''
            if ($metin -match '^(T\d+)\s*[:.-]\s*') { $id = $Matches[1] }
            $cur = [pscustomobject]@{ Satir = $i; Bitti = ($isaret -ne ' '); Id = $id; Hedef = $metin; Kabul = ''; Dosyalar = ''; Hitl = ($metin -match '<!--\s*HITL') }
        } elseif ($cur -and $s -match '^\s+\S') {
            $t = $s.Trim().Trim('`')
            if ($t -match '^kabul\s*:\s*`?(.+?)`?$') { $cur.Kabul = $Matches[1] }
            elseif ($t -match '^dosyalar\s*:\s*(.+)$') { $cur.Dosyalar = $Matches[1] }
            else { $cur.Hedef += "`n" + $t }
        } elseif ($cur -and -not $s.Trim()) {
            continue
        } elseif ($cur) { $liste += $cur; $cur = $null }
    }
    if ($cur) { $liste += $cur }
    for ($j = 0; $j -lt $liste.Count; $j++) { if (-not $liste[$j].Id) { $liste[$j].Id = 'M{0:D3}' -f ($j + 1) } }
    return $liste
}

function Set-Isaret([int]$satir) {
    $l = [IO.File]::ReadAllLines($Playbook, $utf8)
    $l[$satir] = $l[$satir] -replace '- \[ \]', '- [x]'
    [IO.File]::WriteAllLines($Playbook, $l, $utf8)
}

function Add-Defter([string]$satir) {
    if (-not [IO.File]::Exists($Defter)) { [IO.File]::WriteAllText($Defter, "# Defter`n`n", $utf8) }
    [IO.File]::AppendAllText($Defter, "- $(Get-Date -Format 'yyyy-MM-dd HH:mm') $satir`n", $utf8)
}

function New-Brief($m, [int]$tur, [string]$hata) {
    $b = [IO.File]::ReadAllText($briefSablon, $utf8)
    $dosyalar = $m.Dosyalar; if (-not $dosyalar) { $dosyalar = '(belirtilmedi)' }
    $h = 'Yok (ilk tur).'
    if ($hata) { $h = "Kabul komutu kırmızı döndü. Kısaltılmış çıktı:`n``````n$hata`n``````" }
    $b.Replace('{{KIMLIK}}', $m.Id).Replace('{{TUR}}', "$tur").Replace('{{MAXTUR}}', "$MaxTur").
    Replace('{{HEDEF}}', $m.Hedef).Replace('{{DIZIN}}', $Dizin).Replace('{{DOSYALAR}}', $dosyalar).
    Replace('{{KABUL}}', $m.Kabul).Replace('{{HATA}}', $h)
}

# Son mesajdaki JSON özetini çıkarır (kod bloğu ya da düz). Yoksa ham metnin başı.
function Get-Ozet([string]$t) {
    $m = [regex]::Matches($t, '\{[^{}]*"durum"[^{}]*(\[[^\]]*\][^{}]*)?\}')
    if ($m.Count -gt 0) {
        try { $o = $m[$m.Count - 1].Value | ConvertFrom-Json; return "$($o.durum): $(($o.ozet -split "`n")[0])" } catch { }
    }
    $t = ($t -replace '\s+', ' ').Trim()
    if ($t.Length -gt 160) { $t = $t.Substring(0, 160) + '...' }
    return "ham: $t"
}

$script:kullanilanSlot = 0
function Invoke-Ajan([string]$brief, [string]$log) {
    [IO.File]::WriteAllText("$log.brief.md", $brief, $utf8)
    if ($Motor -eq 'claude') {
        $a = '-p --output-format json --permission-mode acceptEdits'
        if ($Yuk -eq 'hafif') {
            # Temiz oturumun sabit yükünü kes: MCP yok, kullanıcı ayarı/hook/CLAUDE.md yok, skill yok, kısa system prompt.
            # Glob/Grep/Bash şart: olmadan işçi klasör tarayamıyor, xlsx okuyamıyor (fayda testi G1/G4). -p'de Bash sorusuz izinli olmalı.
            # --bare kullanılamaz: OAuth (Max aboneliği) okumaz.
            $a += " --tools Read,Edit,Write,Glob,Grep,Bash --allowedTools Read,Edit,Write,Glob,Grep,Bash --strict-mcp-config --setting-sources project --disable-slash-commands --exclude-dynamic-system-prompt-sections --no-session-persistence --system-prompt-file `"$isciSistem`""
        } else { $a += ' --allowedTools "Read,Edit,Write,Glob,Grep"' }
        if ($Model) { $a += " --model $Model" }
        $r = Invoke-Surec 'claude' $a $brief $null ($AjanZamanAsimiDk * 60)
        [IO.File]::WriteAllText("$log.out.txt", $r.Out + "`n--- stderr ---`n" + $r.Err, $utf8)
        $sonuc = $r.Out; $token = 0
        try {
            $j = $r.Out | ConvertFrom-Json
            $sonuc = "$($j.result)"
            $u = $j.usage
            $token = [long]$u.input_tokens + [long]$u.output_tokens + [long]$u.cache_creation_input_tokens + [long]$u.cache_read_input_tokens
        } catch { }
        return [pscustomobject]@{ Kod = $r.Kod; Metin = $sonuc; Token = $token; Dolu = $false }
    }
    # codex: her tur için slot-sec ile en boş slot; kota/kredi hatasında slotu işaretle, başka slota geç.
    for ($deneme = 1; $deneme -le 3; $deneme++) {
        $no = & $slotSec -Cikti No
        if ($LASTEXITCODE -eq 2 -or -not $no) { throw 'slot-sec: uygun codex slotu yok' }
        $script:kullanilanSlot = [int]$no
        $home_ = @{ 1 = (Join-Path $env:USERPROFILE '.codex'); 2 = (Join-Path $env:USERPROFILE '.codex-2'); 3 = (Join-Path $env:USERPROFILE '.codex-3') }[[int]$no]
        $son = "$log.son.txt"
        $a = "/d /c codex exec --skip-git-repo-check -s workspace-write -C `"$Dizin`" --json --output-schema `"$ozetSema`" -o `"$son`""
        if ($Model) { $a += " -m $Model" }
        # Oturum diske yazılmaz. --ignore-user-config ve MCP kapatma denendi: Windows'ta [windows] sandbox ayarı
        # düşünce işçi dosya yazamıyor (examples/token-karsilastirma.md). Düşük reasoning de yazmayı erken bırakıyor.
        if ($Yuk -eq 'hafif') { $a += ' --ephemeral' }
        $a += ' -'
        $r = Invoke-Surec $env:ComSpec $a $brief @{ CODEX_HOME = $home_ } ($AjanZamanAsimiDk * 60)
        [IO.File]::WriteAllText("$log.out.txt", "slot $no`n" + $r.Out + "`n--- stderr ---`n" + $r.Err, $utf8)
        $metin = ''; if (Test-Path $son) { $metin = [IO.File]::ReadAllText($son, $utf8) }
        if ($r.Kod -ne 0 -and ($r.Out + $r.Err) -match $doluDesen) {
            & $slotSec -Isaretle ([int]$no) -Sebep $Matches[0]
            Yaz "  slot $no dolu ($($Matches[0])), başka slota geçiliyor"
            continue
        }
        $token = 0
        # --json olaylarındaki usage: input (önbellekli dahil) + output — claude sayımıyla kıyaslanabilir.
        foreach ($u in [regex]::Matches($r.Out, '"usage":\{[^}]*\}')) {
            $j = ('{' + $u.Value + '}' | ConvertFrom-Json).usage
            $token += [long]$j.input_tokens + [long]$j.output_tokens
        }
        return [pscustomobject]@{ Kod = $r.Kod; Metin = $metin; Token = $token; Dolu = $false }
    }
    throw 'codex: 3 slot denemesinde de kota/kredi hatası'
}

function Invoke-Kabul([string]$cmd) {
    $tam = "`$ErrorActionPreference='Stop'; $cmd"
    $enc = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($tam))
    $r = Invoke-Surec 'powershell' "-NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand $enc" '' $null $KabulZamanAsimiSn
    $err = [regex]::Replace($r.Err, '(?s)#< CLIXML.*?</Objs>', '')
    $cikti = ($r.Out + "`n" + $err).Trim()
    $sonSatir = (@($r.Out.Trim() -split "`r?`n") | Select-Object -Last 1)
    $gecti = ($r.Kod -eq 0) -and ($sonSatir -ne 'False')
    [pscustomobject]@{ Gecti = $gecti; Cikti = "cikis kodu $($r.Kod)`n$cikti" }
}

# Değişiklik varsa commit atar; yoksa (defter/playbook -Dizin dışındaysa) boş commit denemez.
function Commit-Hepsi([string]$mesaj) {
    Git 'add -A' | Out-Null
    if (Git 'status --porcelain') { Git "commit -q -m `"$mesaj`"" | Out-Null }
}

# --- Başlangıç denetimleri ---
    if ((Git 'rev-parse --is-inside-work-tree') -ne 'true') { throw "$Dizin bir git deposu değil" }
    # -Dizin deponun kökü olmalı: alt klasörde koşmak (ör. README örneği modül deposunun içinde) üst depoyu
    # commit'lerle kirletir; ev dizini depoysa git add -A ev dizinini (.ssh, kimlik dosyaları) commit'leyebilir.
    $gitKok = Git 'rev-parse --show-toplevel'
    $ev = Invoke-Surec 'git' "-C `"$env:USERPROFILE`" rev-parse --show-toplevel" '' $null 60
    if ($ev.Kod -eq 0 -and $ev.Out.Trim() -eq $gitKok) {
        throw "Git kökü ev dizini ($gitKok): ev dizini bir git deposu, playbook burada koşmaz. Kendi deposu olan bir klasör kullanın (ya da $gitKok\.git'i kaldırın)."
    }
    if (Git 'rev-parse --show-prefix') {
        throw "-Dizin git deposunun kökü olmalı: $Dizin, $gitKok deposunun alt klasörü. Playbook'u kendi git deposunda koşun ya da -Dizin $gitKok verin."
    }
    $kirli = Git 'status --porcelain'
    if ($kirli) { throw "Çalışma ağacı temiz değil; önce commit edin:`n$kirli" }

    $maddeler = @(Read-Maddeler)
    $bekleyen = @($maddeler | Where-Object { -not $_.Bitti })
    Yaz "$Playbook : $($maddeler.Count) madde, $($bekleyen.Count) bekleyen, motor=$Motor, log=$LogDizin"
    $checkpoint = Git 'rev-parse HEAD'
    Add-Defter "BAŞLA $([IO.Path]::GetFileName($Playbook)) motor=$Motor yuk=$Yuk bekleyen=$($bekleyen.Count)"
    $toplamToken = 0

    try {
    foreach ($m in $bekleyen) {
        if ($m.Hitl) { Yaz "$($m.Id) HITL, atlandı"; Add-Defter "$($m.Id): atlandı (HITL)"; continue }
        if (-not $m.Kabul) { throw "$($m.Id) için 'kabul:' satırı yok; kanıtsız bitti yok" }
        $checkpoint = Git 'rev-parse HEAD'
        $hata = ''
        $gecti = $false
        for ($tur = 1; $tur -le $MaxTur; $tur++) {
            $log = Join-Path $LogDizin "$($m.Id)-t$tur"
            $brief = New-Brief $m $tur $hata
            $aj = Invoke-Ajan $brief $log
            $toplamToken += $aj.Token
            $k = Invoke-Kabul $m.Kabul
            [IO.File]::WriteAllText("$log.kabul.txt", $k.Cikti, $utf8)
            $ozet = Get-Ozet $aj.Metin
            # Kabul komutu zayıf olabilir: işçi kendisi "yapamadım" diyorsa yeşil sayma.
            $isciBasaramadi = $ozet -match '^(yapamadim|basarisiz)\b'
            if ($isciBasaramadi) { $k.Gecti = $false; $k.Cikti = "İşçi durumu: $ozet`n$($k.Cikti)" }
            $durum = 'KIRMIZI'; if ($k.Gecti) { $durum = 'YEŞİL' } elseif ($isciBasaramadi) { $durum = 'KIRMIZI (işçi yapamadı)' }
            Yaz "$($m.Id) tur $tur/$MaxTur kabul=$durum token=$($aj.Token) | $ozet"
            if ($k.Gecti) { $gecti = $true; break }
            $hata = Kisalt $k.Cikti
        }
        if ($gecti) {
            Set-Isaret $m.Satir
            Add-Defter "$($m.Id): complete (tur $tur)"
            Commit-Hepsi "playbook: $($m.Id) tamam"
            continue
        }
        Git "reset -q --hard $checkpoint" | Out-Null
        Git 'clean -fdq' | Out-Null
        Add-Defter "$($m.Id): DURDU — $MaxTur turda kabul geçmedi, $($checkpoint.Substring(0,7)) checkpoint'ine dönüldü. Son hata: $((Kisalt $hata 3) -replace "`n", ' / ')"
        Commit-Hepsi "playbook: $($m.Id) durdu"
        Yaz "$($m.Id) DURDU: $MaxTur turda geçmedi, checkpoint $($checkpoint.Substring(0,7))'e dönüldü. Toplam token=$toplamToken"
        exit 1
    }
    } catch {
        # Ajan/slot/kabul satırı hatası: yarım işi geri al, defteri commit'le; sonraki koşu temiz ağaçla başlasın.
        $hataMetni = $_.Exception.Message
        try {
            Git "reset -q --hard $checkpoint" | Out-Null
            Git 'clean -fdq' | Out-Null
            Add-Defter "HATA — $($hataMetni -replace "`r?`n", ' / '); $($checkpoint.Substring(0,7)) checkpoint'ine dönüldü"
            Commit-Hepsi 'playbook: hata'
        } catch { Yaz "geri alma da başarısız: $($_.Exception.Message)" }
        throw
    }
    Add-Defter "BİTTİ toplam token=$toplamToken"
    Commit-Hepsi 'playbook: bitti'
    Yaz "BİTTİ. Toplam token=$toplamToken"
