<#
skill-indeks.ps1 — ~/.claude/{commands,agents,skills} ve ~/.codex/rules altını tarar, INDEX.md üretir.
Skill/kural dosyalarının kendisini KOPYALAMAZ; onlar kendi git deposunda (~/.claude, ~/.codex/rules) kalır.
Bu betik yalnız bir envanter (ad, amaç, son commit) çıkarır — okuma amaçlı, salt okunur.

Kullanım:
  powershell -File moduller\skill-deposu\skill-indeks.ps1                       # ~/.claude ve ~/.codex/rules, INDEX.md burada
  powershell -File moduller\skill-deposu\skill-indeks.ps1 -Cikti C:\rapor.md
  powershell -File moduller\skill-deposu\skill-indeks.ps1 -ClaudeDizin D:\.claude -CodexKuralDizin D:\.codex\rules
#>
param(
    [string]$ClaudeDizin = (Join-Path $env:USERPROFILE '.claude'),
    [string]$CodexKuralDizin = (Join-Path $env:USERPROFILE '.codex\rules'),
    [string]$Cikti = (Join-Path $PSScriptRoot 'INDEX.md')
)
$ErrorActionPreference = 'Stop'
$utf8 = New-Object System.Text.UTF8Encoding($false)

function Get-Frontmatter([string]$dosya) {
    $satirlar = Get-Content -LiteralPath $dosya -Encoding UTF8
    $amac = ''
    if ($satirlar.Count -gt 0 -and $satirlar[0].Trim() -eq '---') {
        for ($i = 1; $i -lt $satirlar.Count; $i++) {
            if ($satirlar[$i].Trim() -eq '---') { break }
            if ($satirlar[$i] -match '^description:\s*(.+)$') { $amac = $Matches[1].Trim().Trim('"'); break }
        }
    }
    if (-not $amac) {
        $ilkMetin = $satirlar | Where-Object { $_.Trim() -and $_.Trim() -ne '---' } | Select-Object -First 1
        if ($ilkMetin) { $amac = $ilkMetin.Trim() }
    }
    if ($amac.Length -gt 140) { $amac = $amac.Substring(0, 137) + '...' }
    return $amac
}

function Find-GitKok([string]$yol) {
    $d = Split-Path $yol
    while ($d) {
        if (Test-Path (Join-Path $d '.git')) { return $d }
        $ust = Split-Path $d
        if ($ust -eq $d) { break }
        $d = $ust
    }
    return $null
}

function Get-SonCommit([string]$dosya) {
    $kok = Find-GitKok $dosya
    if (-not $kok) { return '(git yok)' }
    $goreli = $dosya.Substring($kok.Length).TrimStart('\', '/')
    $satir = git -C $kok log -1 --format='%ad %h' --date=short -- "$goreli" 2>$null
    if (-not $satir) { return '(commit yok)' }
    return $satir
}

function Add-Satirlar([string]$klasorEtiket, [string[]]$dosyalar) {
    $sonuc = @()
    foreach ($dosya in ($dosyalar | Sort-Object)) {
        $ad = [IO.Path]::GetFileNameWithoutExtension($dosya)
        if ((Split-Path -Leaf $dosya) -eq 'SKILL.md') { $ad = Split-Path (Split-Path $dosya -Parent) -Leaf }
        $amac = Get-Frontmatter $dosya
        $commit = Get-SonCommit $dosya
        $sonuc += "| $klasorEtiket | $ad | $amac | $commit |"
    }
    return $sonuc
}

$satirlar = @()

$komutDizin = Join-Path $ClaudeDizin 'commands'
if (Test-Path $komutDizin) {
    $dosyalar = Get-ChildItem $komutDizin -Filter '*.md' -File -ErrorAction SilentlyContinue | ForEach-Object { $_.FullName }
    $satirlar += Add-Satirlar 'commands' $dosyalar
}

$ajanDizin = Join-Path $ClaudeDizin 'agents'
if (Test-Path $ajanDizin) {
    $dosyalar = Get-ChildItem $ajanDizin -Filter '*.md' -File -ErrorAction SilentlyContinue | ForEach-Object { $_.FullName }
    $satirlar += Add-Satirlar 'agents' $dosyalar
}

$skillDizin = Join-Path $ClaudeDizin 'skills'
if (Test-Path $skillDizin) {
    $dosyalar = Get-ChildItem $skillDizin -Filter 'SKILL.md' -File -Recurse -ErrorAction SilentlyContinue | ForEach-Object { $_.FullName }
    $satirlar += Add-Satirlar 'skills' $dosyalar
}

if (Test-Path $CodexKuralDizin) {
    $dosyalar = Get-ChildItem (Join-Path $CodexKuralDizin '*') -Include '*.md', '*.rules' -File -ErrorAction SilentlyContinue | ForEach-Object { $_.FullName }
    $satirlar += Add-Satirlar 'codex-rules' $dosyalar
}

$govde = @(
    '# Skill / kural envanteri',
    '',
    "Üretildi: $(Get-Date -Format 'yyyy-MM-dd HH:mm')  ·  kaynak: $ClaudeDizin, $CodexKuralDizin",
    'Bu dosya otomatik üretilir, elle düzenlenmez. Skill/kural içerikleri kopyalanmaz; kendi git deposunda kalır.',
    '',
    '| yer | ad | amaç | son commit |',
    '|---|---|---|---|'
) + $satirlar + @('', "Toplam: $($satirlar.Count) kayıt.")

[IO.File]::WriteAllText($Cikti, ($govde -join "`n"), $utf8)
Write-Host "skill-indeks: $($satirlar.Count) kayit -> $Cikti"
