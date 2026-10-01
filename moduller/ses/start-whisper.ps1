# whisper-server'i yalniz 127.0.0.1 uzerinde, bos bir portta on planda baslatir.
# Kalici servis kurmaz; Ctrl+C ile durur.
#   .\start-whisper.ps1                 # GPU varsa CUDA + large-v3-turbo
#   .\start-whisper.ps1 -Cpu -Model small
#   .\start-whisper.ps1 -Port 8178
#   .\start-whisper.ps1 -HataKutusu     # gizli pencerede (whisper-baslat.vbs) hata olursa mesaj kutusu goster
param(
    [int]$Port = 0,
    [string]$Model = "large-v3-turbo",
    [switch]$Cpu,
    [switch]$HataKutusu,
    [int]$HataKutusuSn = 0   # 0 = kullanici kapatana kadar; testte kisa sure
)
$ErrorActionPreference = "Stop"
$root = $PSScriptRoot

trap {
    $m = $_.Exception.Message
    if ($HataKutusu) {
        $metin = "whisper-server baslatilamadi:`n`n$m`n`nKurulum (bin/, models/): moduller\ses\README.md"
        $r = (New-Object -ComObject WScript.Shell).Popup($metin, $HataKutusuSn, "Sesle prompt - whisper", 16)
        Write-Host "hata kutusu gosterildi ($r): $m"
    }
    Write-Error $m -ErrorAction Continue
    exit 1
}

$modelPath = Join-Path $root "models\ggml-$Model.bin"
if (-not (Test-Path $modelPath)) { throw "Model yok: $modelPath" }

$useCuda = (-not $Cpu) -and (Get-Command nvidia-smi -ErrorAction SilentlyContinue) -and
           (Test-Path (Join-Path $root "bin\cuda\whisper-server.exe"))
$exe = Join-Path $root ($(if ($useCuda) { "bin\cuda" } else { "bin\cpu" }) + "\whisper-server.exe")
if (-not (Test-Path $exe)) { throw "whisper-server.exe yok: $exe" }

if ($Port -eq 0) {
    # Isletim sisteminden bos port al, hemen birak.
    $l = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 0)
    $l.Start(); $Port = $l.LocalEndpoint.Port; $l.Stop()
}

$url = "http://127.0.0.1:$Port"
Write-Host "whisper-server: $url  (model=$Model, $(if ($useCuda) {'CUDA'} else {'CPU'}))"
Write-Host "Demo'da sunucu adresine bunu yaz: $url"
# whisper.cpp ANSI dosya yolu kullanir; kullanici adindaki Turkce harf (c-cedilla) yolu bozar.
# Bu yuzden modeli goreli yolla veriyoruz.
Push-Location $root
try { & $exe --host 127.0.0.1 --port $Port -m "models\ggml-$Model.bin" -l tr }
finally { Pop-Location }
