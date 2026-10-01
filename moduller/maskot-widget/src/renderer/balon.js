// Konuşma balonu durumu. Dikte metni yalnız balona eklenir; dışarı çıkış tek yerden:
// gonder() — o da yalnız Gönder düğmesinin tıklamasına bağlıdır. Otomatik gönderim yok.
(function (kok, kur) {
	const m = kur();
	if (typeof module === "object" && module.exports) module.exports = m;
	else kok.Balon = m;
})(globalThis, function () {
	/** deps: { gonder(metin), kopyala(metin), degisti(durum) } */
	function balonOlustur(deps) {
		let durum = { acik: false, metin: "", geri: "", gonderiliyor: false };
		const guncelle = (yama) => {
			durum = { ...durum, ...yama };
			deps.degisti({ ...durum });
		};

		return {
			durum: () => ({ ...durum }),
			ac: () => !durum.acik && guncelle({ acik: true, metin: "", geri: "" }),
			/** Dikte sonucu: balonu açar, metne ekler. Asla göndermez. */
			dikteEkle(yazi) {
				const t = String(yazi ?? "").trim();
				if (!t) return;
				guncelle({ acik: true, metin: durum.acik && durum.metin ? `${durum.metin} ${t}` : t, geri: "" });
			},
			duzenle: (metin) => guncelle({ metin: String(metin), geri: "" }),
			async kopyala() {
				if (!durum.metin.trim()) return;
				await deps.kopyala(durum.metin);
				guncelle({ geri: "Panoya kopyalandı" });
			},
			sil: () => guncelle({ metin: "", geri: "" }),
			kapat: () => guncelle({ acik: false, metin: "", geri: "" }),
			/** Yalnız Gönder düğmesinden çağrılır. */
			async gonder() {
				if (!durum.acik || !durum.metin.trim() || durum.gonderiliyor) return;
				guncelle({ gonderiliyor: true, geri: "" });
				try {
					const r = await deps.gonder(durum.metin);
					guncelle({ gonderiliyor: false, geri: r?.yol === "komut" ? "Komuta gönderildi" : "Panoya kopyalandı — yapıştırabilirsin" });
				} catch (e) {
					guncelle({ gonderiliyor: false, geri: `Gönderilemedi: ${e?.message ?? e}` });
				}
			},
		};
	}

	return { balonOlustur };
});
