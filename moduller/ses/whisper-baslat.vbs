' Çift tıkla: whisper-server'ı görünür pencere açmadan, arka planda başlatır (port 8178, CUDA varsa otomatik).
' Model/binary yoksa ya da sunucu açılamazsa mesaj kutusu çıkar (-HataKutusu); sessiz kalmaz.
' Kapatmak için Görev Yöneticisi'nden "whisper-server.exe"yi sonlandır (bu betik arka planda çalışmaya devam eder).
Dim kabuk, dosyaSistemi, kok
Set kabuk = CreateObject("WScript.Shell")
Set dosyaSistemi = CreateObject("Scripting.FileSystemObject")
kok = dosyaSistemi.GetParentFolderName(WScript.ScriptFullName)
komut = "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & kok & "\start-whisper.ps1"" -Port 8178 -HataKutusu"
kabuk.Run komut, 0, False
