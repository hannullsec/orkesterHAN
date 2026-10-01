"""Maskot sprite atlasını üretir: atlas.png (+ önizleme), atlas.json, atlas.js.

Özgün çizim: krem kasalı ekran-kafalı robot, düz anten + ışıklı top.
Ekran boş çizilir; yazı HTML katmanında basılır (bkz. Maskot.js).
Çalıştır: python mascot/gen_atlas.py   (yalnızca Pillow gerekir)
"""
import json
import os

from PIL import Image

KARE = 48  # kare boyutu (px)
SUTUN = 4  # atlas sütun sayısı = en fazla kare
EKRAN = {"x": 13, "y": 14, "w": 22, "h": 13}  # boş ekranın taban konumu

K = (26, 28, 44, 255)  # dış hat
C0 = (255, 241, 204, 255)  # kasa parlak
C1 = (244, 217, 166, 255)  # kasa
C2 = (217, 160, 102, 255)  # kasa gölge
C3 = (160, 102, 58, 255)  # kasa koyu
BZ = (43, 47, 58, 255)  # ekran çerçevesi
SC = (14, 22, 18, 255)  # ekran
SC2 = (30, 44, 36, 255)  # ekran parlaması
M = (139, 147, 166, 255)  # metal
M2 = (90, 96, 120, 255)  # metal koyu
TURUNCU = (239, 125, 87, 255)
YESIL = (106, 190, 48, 255)
BEYAZ = (255, 255, 255, 255)
GOLGE = (0, 0, 0, 70)
DUMAN = (120, 120, 130, 255)

UC = {  # anten topu rengi
    "bosta": (95, 205, 228, 255),
    "calisiyor": YESIL,
    "bitti": YESIL,
    "hata": (217, 87, 99, 255),
    "kota": (223, 113, 38, 255),
    "dinliyor": (180, 110, 240, 255),
    "bildirim": (251, 242, 54, 255),
}
SONUK = (70, 74, 90, 255)


class Tuval:
    def __init__(self):
        self.img = Image.new("RGBA", (KARE, KARE), (0, 0, 0, 0))
        self.dx = self.dy = 0

    def px(self, x, y, c):
        x += self.dx
        y += self.dy
        if 0 <= x < KARE and 0 <= y < KARE:
            self.img.putpixel((x, y), c)

    def rect(self, x0, y0, x1, y1, c):
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                self.px(x, y, c)

    def kutu(self, x0, y0, x1, y1, ic, yuvarlak=True):
        """1 px siyah hatlı, köşeleri kırpılmış kutu."""
        self.rect(x0, y0, x1, y1, K)
        self.rect(x0 + 1, y0 + 1, x1 - 1, y1 - 1, ic)
        if yuvarlak:
            for x, y in ((x0, y0), (x1, y0), (x0, y1), (x1, y1)):
                self.px(x, y, (0, 0, 0, 0))


def govde(t, kol_l, kol_r):
    # boyun
    t.rect(20, 32, 27, 33, K)
    t.rect(21, 32, 26, 33, M)
    # gövde
    t.kutu(14, 34, 33, 41, C1)
    t.rect(31, 35, 32, 40, C2)
    t.rect(15, 40, 32, 40, C2)
    t.rect(15, 35, 29, 35, C0)
    # göğüs paneli
    t.kutu(18, 36, 29, 39, BZ, yuvarlak=False)
    t.px(20, 37, YESIL)
    t.px(22, 37, TURUNCU)
    t.rect(24, 38, 27, 38, M2)
    # ayaklar
    t.kutu(15, 42, 22, 44, M2)
    t.kutu(25, 42, 32, 44, M2)
    t.rect(16, 42, 21, 42, M)
    t.rect(26, 42, 31, 42, M)
    kol(t, 10, kol_l)
    kol(t, 34, kol_r)


def kol(t, x, poz):
    """poz: 0=aşağı, 1=hafif kalkık, 2=havada."""
    if poz == 2:
        t.rect(x, 27, x + 3, 36, K)
        t.rect(x + 1, 30, x + 2, 36, M)
        t.kutu(x - 1, 25, x + 4, 29, C2)
    else:
        oy = -2 if poz == 1 else 0
        t.rect(x, 35 + oy, x + 3, 39 + oy, K)
        t.rect(x + 1, 35 + oy, x + 2, 39 + oy, M)
        t.kutu(x - 1, 39 + oy, x + 4, 43 + oy, C2)


def kafa(t, uc_renk, uc_acik, anten_dx):
    # anten sapı + top
    t.rect(22, 8, 25, 10, K)
    t.rect(23, 8, 24, 10, M)
    bx = 21 + anten_dx
    t.kutu(bx, 2, bx + 5, 7, uc_renk if uc_acik else SONUK)
    if uc_acik:
        t.px(bx + 1, 3, BEYAZ)
    # kafa kasası
    t.kutu(9, 11, 38, 31, C1)
    t.rect(10, 12, 35, 12, C0)
    t.rect(36, 12, 37, 30, C2)
    t.rect(10, 29, 37, 30, C2)
    t.px(10, 12, K)
    t.px(37, 12, K)
    t.px(10, 30, K)
    t.px(37, 30, K)
    # kulak cıvataları
    for x in (6, 39):
        t.kutu(x, 17, x + 2, 24, TURUNCU)
        t.rect(x + 1, 20, x + 1, 21, C3)
    # ekran çerçevesi + boş ekran
    e = EKRAN
    t.rect(e["x"] - 1, e["y"] - 1, e["x"] + e["w"], e["y"] + e["h"], BZ)
    t.rect(e["x"], e["y"], e["x"] + e["w"] - 1, e["y"] + e["h"] - 1, SC)
    t.px(e["x"], e["y"], SC2)
    t.px(e["x"] + 1, e["y"], SC2)
    t.px(e["x"], e["y"] + 1, SC2)
    # ekran altı: yarık + ledler
    t.rect(13, 29, 19, 29, C3)
    t.px(33, 29, uc_renk if uc_acik else SONUK)
    t.px(35, 29, YESIL)


def arti(t, x, y, c):
    for dx, dy in ((0, 0), (1, 0), (-1, 0), (0, 1), (0, -1)):
        t.px(x + dx, y + dy, c)


def dalga(t, seviye, c):
    """Anten topunun iki yanına ses dalgası yayları."""
    for i in range(1, seviye + 1):
        for yan, x in ((-1, 20 - 2 * i), (1, 27 + 2 * i)):
            y0, y1 = 4 - i, 5 + i
            for y in range(y0 + 1, y1):
                t.px(x, y, c)
            t.px(x - yan, y0, c)
            t.px(x - yan, y1, c)


def z_harfi(t, x, y, c):
    t.rect(x, y, x + 3, y, c)
    t.px(x + 2, y + 1, c)
    t.px(x + 1, y + 2, c)
    t.rect(x, y + 3, x + 3, y + 3, c)


def ciz(durum, f):
    """Durum + kare no -> (Image, ekran ofseti)."""
    t = Tuval()
    uc = UC[durum]
    kafa_dy = 0
    tum_dx = tum_dy = 0
    kol_l = kol_r = 0
    uc_acik = True
    anten_dx = 0
    ekstra = []

    if durum == "bosta":
        kafa_dy = 1 if f == 1 else 0
        uc_acik = f != 3
    elif durum == "calisiyor":
        kol_l, kol_r = (1, 0) if f % 2 == 0 else (0, 1)
        kafa_dy = f % 2
        uc_acik = f in (0, 2)
        ekstra.append(lambda t: [t.px(4 + (f % 2), 38, M), t.px(43 - (f % 2), 38, M)])
    elif durum == "bitti":
        tum_dy = [1, -2, -2, 0][f]
        kafa_dy = 1 if f == 0 else 0
        kol_l = kol_r = 2 if f in (1, 2) else 0
        if f in (1, 2):
            ekstra.append(lambda t: [arti(t, 4, 10 - f, (251, 242, 54, 255)),
                                     arti(t, 43, 8 + f, (251, 242, 54, 255))])
    elif durum == "hata":
        tum_dx = [-1, 1, 0][f]
        kol_l, kol_r = (1, 0) if f == 0 else (0, 1) if f == 1 else (0, 0)
        uc_acik = f != 2
        kiv = (251, 242, 54, 255)
        ekstra.append(lambda t: [t.px(17 + f, 2 + (f % 2), kiv), t.px(18 + f, 4 - (f % 2), uc),
                                 t.px(29 - f, 3 + (f % 2), kiv), t.px(30 - f, 1 + (f % 2), uc),
                                 t.px(41, 12 - f, DUMAN), t.px(42, 10 - f, DUMAN)])
    elif durum == "kota":
        kafa_dy = 2
        uc_acik = f == 0
        ekstra.append(lambda t: [z_harfi(t, 32, 6 - f, C0), z_harfi(t, 37, 2 - f, C0)] if f == 0
                      else [z_harfi(t, 33, 5, C0), z_harfi(t, 38, 1, C0)])
    elif durum == "dinliyor":
        kafa_dy = 0
        kol_l = 1
        ekstra.append(lambda t: dalga(t, f + 1, uc))
    elif durum == "bildirim":
        anten_dx = [-1, 1, -1, 1][f]
        uc_acik = f % 2 == 0
        kol_r = 2 if f % 2 == 0 else 1
        if f % 2 == 0:
            ekstra.append(lambda t: [t.px(18, 1, uc), t.px(19, 2, uc), t.px(29, 1, uc),
                                     t.px(28, 2, uc), t.px(17, 5, uc), t.px(30, 5, uc)])

    # yer gölgesi sabit kalır (zıplama görünsün diye)
    t.dx, t.dy = 0, 0
    t.rect(15, 45, 32, 46, GOLGE)
    t.dx, t.dy = tum_dx, tum_dy
    govde(t, kol_l, kol_r)
    t.dy = tum_dy + kafa_dy
    kafa(t, uc, uc_acik, anten_dx)
    t.dx, t.dy = 0, 0
    for e in ekstra:
        e(t)
    return t.img, {"dx": tum_dx, "dy": tum_dy + kafa_dy}


DURUMLAR = [  # (anahtar, ad, kare süreleri ms)
    ("bosta", "Boşta", [500, 500, 500, 150]),
    ("calisiyor", "Çalışıyor", [150, 150, 150, 150]),
    ("bitti", "Bitti", [110, 140, 180, 220]),
    ("hata", "Hata", [90, 90, 250]),
    ("kota", "Kota doldu / bekliyor", [900, 900]),
    ("dinliyor", "Dinliyor (ses)", [200, 200, 260]),
    ("bildirim", "Bildirim", [140, 140, 140, 140]),
]


def main():
    kok = os.path.dirname(os.path.abspath(__file__))
    atlas = Image.new("RGBA", (KARE * SUTUN, KARE * len(DURUMLAR)), (0, 0, 0, 0))
    meta = {"ad": "maskot", "surum": 1, "kare": KARE, "sutun": SUTUN,
            "ekran": EKRAN, "resim": "atlas.png", "durumlar": {}}
    for satir, (anahtar, ad, sureler) in enumerate(DURUMLAR):
        ofsetler = []
        for f in range(len(sureler)):
            img, ofs = ciz(anahtar, f)
            atlas.paste(img, (f * KARE, satir * KARE))
            ofsetler.append(ofs)
        meta["durumlar"][anahtar] = {"ad": ad, "satir": satir, "sureler": sureler,
                                     "ekranOfset": ofsetler}
    atlas.save(os.path.join(kok, "atlas.png"))
    atlas.resize((atlas.width * 4, atlas.height * 4), Image.NEAREST).save(
        os.path.join(kok, "atlas-4x.png"))
    with open(os.path.join(kok, "atlas.json"), "w", encoding="utf-8") as fp:
        json.dump(meta, fp, ensure_ascii=False, indent=2)
    with open(os.path.join(kok, "atlas.js"), "w", encoding="utf-8") as fp:
        fp.write("// gen_atlas.py tarafından üretildi; elle düzenleme.\n")
        fp.write("window.MASKOT_ATLAS = " + json.dumps(meta, ensure_ascii=False) + ";\n")
    print("atlas:", atlas.size, "durum:", len(DURUMLAR))


if __name__ == "__main__":
    main()
