# Brief — {{KIMLIK}} (tur {{TUR}}/{{MAXTUR}})

Temiz oturumdasın; geçmiş yok. Bu brief genel talimatları ezer. **Yalnız bunu yap.**

## Hedef
{{HEDEF}}

## Çalışma dizini
`{{DIZIN}}` — yalnız bunun içinde çalış. İlgili dosyalar: {{DOSYALAR}}

## Kabul komutu (işi bitirince orkestratör kendisi koşar)
```
{{KABUL}}
```
Çıkış kodu 0 ve son satır `False` değilse geçer.

## Önceki turun hatası
{{HATA}}

## Sınırlar
- Kapsam dışı dosyaya dokunma, yeniden düzenleme yapma, bağımlılık kurma.
- git commit/push/reset yapma; checkpoint'i orkestratör alır.
- Soru sorma; yapamıyorsan `"durum":"yapamadim"` de ve sebebi yaz.

## Çıktı
Son mesajın **yalnızca** şu JSON olsun, başka metin yok:
{"durum":"bitti|yapamadim","dosyalar":["degisen/dosya"],"ozet":"ilk satır sonuç; çok adımlıysa adım n/m; biten iş somut (dosya/komut); giriş-kapanış özeti yok; en fazla 5 satır"}
