# yedek.ps1 — Claude/Codex oturumlari + AO veritabani yedegi.
# Elle calistirilir. Zamanlanmis gorev KURMAZ.
# Robocopy /E: artimli kopya, kaynaktan silinen dosya yedekte KALIR (Claude 30 gun temizligine karsi).
#   powershell -File yedek.ps1                  # C:\OrkestraArsiv
#   powershell -File yedek.ps1 -Kok D:\Arsiv    # baska hedef (test icin gecici dizin)
param([string]$Kok = 'C:\OrkestraArsiv')
$ErrorActionPreference = 'Stop'
$Ev    = $env:USERPROFILE
$Log   = Join-Path $Kok 'log'
$DbDir = Join-Path $Kok 'ao-db'
New-Item -ItemType Directory -Force $Log, $DbDir | Out-Null
$Damga = Get-Date -Format 'yyyyMMdd-HHmmss'
$LogDosya = Join-Path $Log "yedek-$Damga.log"
$hata = 0
# Gunluk UTF-8 (BOM'lu). robocopy /LOG+ ve /UNILOG+ kullanici adindaki c-cedilla'yi bozuyordu; yalniz yeni
# dosyaya /UNILOG: dogru UTF-16 yaziyor, o gecici dosya okunup gunluge eklenir.
function Gunluk([string]$s, [switch]$Sessiz) {
    if (-not $Sessiz) { Write-Output $s }
    [IO.File]::AppendAllText($LogDosya, "$s`r`n", (New-Object System.Text.UTF8Encoding($true)))
}

$Kaynaklar = [ordered]@{
    'claude-projects' = Join-Path $Ev '.claude\projects'
    'codex1-sessions' = Join-Path $Ev '.codex\sessions'
    'codex2-sessions' = Join-Path $Ev '.codex-2\sessions'
    'codex3-sessions' = Join-Path $Ev '.codex-3\sessions'
}
foreach ($ad in $Kaynaklar.Keys) {
    $src = $Kaynaklar[$ad]
    if (-not (Test-Path $src)) { Gunluk "ATLANDI (yok): $src"; continue }
    $dst = Join-Path $Kok "oturumlar\$ad"
    $rcLog = "$LogDosya.robocopy"
    robocopy $src $dst /E /COPY:DAT /DCOPY:T /R:2 /W:2 /NP /NFL /NDL /UNILOG:$rcLog | Out-Null
    $rc = $LASTEXITCODE
    if (Test-Path -LiteralPath $rcLog) { Gunluk ([IO.File]::ReadAllText($rcLog)) -Sessiz; [IO.File]::Delete($rcLog) }
    if ($rc -ge 8) { $hata++; Gunluk "HATA robocopy $ad rc=$rc" }
    else { Gunluk "OK $ad rc=$rc" }
}

# AO veritabani: SQLite online backup API (sqlite3 .backup ile ayni mekanizma), WAL-guvenli.
$Db = Join-Path $Ev '.ao\data\ao.db'
$Hedef = Join-Path $DbDir "ao-$Damga.db"
$py = @'
import sqlite3, sys
src = sqlite3.connect(f"file:{sys.argv[1]}?mode=ro", uri=True, timeout=60)
dst = sqlite3.connect(sys.argv[2])
# pages=-1: tek adimda, tek okuma islemi icinde (WAL anlik goruntusu). Adimli yedek, AO
# surekli yazdigi icin her degisiklikte bastan basliyor ve hic bitmiyordu.
src.backup(dst, pages=-1)
dst.close(); src.close()
r = sqlite3.connect(sys.argv[2]).execute("PRAGMA integrity_check").fetchone()[0]
print(r)
sys.exit(0 if r == "ok" else 1)
'@
if (Test-Path $Db) {
    $sonuc = $py | python - $Db $Hedef
    if ($LASTEXITCODE -ne 0) { $hata++; Gunluk "HATA db yedegi: $sonuc" }
    else { Gunluk "OK db -> $Hedef integrity=$sonuc" }
} else { Gunluk "ATLANDI (yok): $Db" }

# Sadece kendi db yedeklerimizi (ao-*.db) 14 gunden eskiyse sil.
Get-ChildItem $DbDir -Filter 'ao-*.db' -File |
    Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-14) } |
    ForEach-Object { Remove-Item $_.FullName -Confirm:$false; Gunluk "SILINDI eski yedek: $($_.Name)" }

if ($hata) { Gunluk "BITTI: $hata hata"; exit 1 }
Gunluk "BITTI: hatasiz"
