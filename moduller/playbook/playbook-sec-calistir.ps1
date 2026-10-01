# Çift tıkla çalıştırılır (bkz. playbook-calistir.cmd): dosya seçtiren basit bir iletişim kutusu
# açar, seçilen playbook'u görünür bir pencerede çalıştırır, bitince (hata olsa da) kapanmadan sonucu gösterir.
# .md dosyasını playbook-calistir.cmd üstüne sürükleyip bırakırsan diyalog açılmaz (-Playbook).
param([string]$Playbook = '')
$ErrorActionPreference = 'Stop'
$kok = $PSScriptRoot

if (-not $Playbook) {
    Add-Type -AssemblyName System.Windows.Forms
    $dlg = New-Object System.Windows.Forms.OpenFileDialog
    # examples/ bu deponun içinde; orada koşmak modül deposuna commit atar (playbook.ps1 zaten reddeder).
    $dlg.InitialDirectory = [Environment]::GetFolderPath('MyDocuments')
    $dlg.Filter = 'Playbook (*.md)|*.md|Tüm dosyalar (*.*)|*.*'
    $dlg.Title = 'Çalıştırılacak playbook dosyasını seç (kendi git deposunun kökünde olmalı)'
    if ($dlg.ShowDialog() -ne [System.Windows.Forms.DialogResult]::OK) {
        Write-Host 'İptal edildi, hiçbir şey çalıştırılmadı.'
        Read-Host 'Kapatmak için Enter'
        exit 0
    }
    $Playbook = $dlg.FileName
}

Write-Host "playbook: $Playbook"
$kod = 0
try {
    $global:LASTEXITCODE = 0
    & (Join-Path $kok 'playbook.ps1') -Playbook $Playbook
    $kod = $LASTEXITCODE
} catch {
    # Hata (git deposu değil, kirli ağaç, kabul satırı yok, slot yok...) pencere kapanmadan görünsün.
    Write-Host ""
    Write-Host "HATA: $($_.Exception.Message)" -ForegroundColor Red
    $kod = 1
}
Write-Host ""
Write-Host "Bitti (cikis kodu $kod)."
Read-Host 'Kapatmak için Enter'
exit $kod
