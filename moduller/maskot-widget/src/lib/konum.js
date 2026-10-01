// Sürüklenen konumun kaydı. Electron'dan bağımsız: main.js pencere olaylarını buraya aktarır.
const geo = require("./geometry");

/**
 * DPI düzeltmesi (Orkestra): %125 gibi ölçeklerde OS kompakt boyutu yuvarlar; gerçek
 * boyut saklanır, böylece kaydedilen sol-üst her açılışta birkaç piksel kaymaz.
 */
function konumYoneticisi({ tercih, kaydet, gecikme = 300 }) {
	let genis = false;
	let kompakt = { ...geo.KOMPAKT };
	let zamanlayici;

	const koken = (sinir) => {
		if (!genis) {
			kompakt = { width: sinir.width, height: sinir.height };
			return { x: sinir.x, y: sinir.y };
		}
		return geo.kompaktKoken(sinir, kompakt);
	};

	return {
		/** Açılıştaki pencere sınırı: kayıtlı konum ya da sağ-alt, ekrana kenetli. */
		baslangic(alanlar, birincil) {
			const t = tercih();
			const r = t.x !== undefined ? { x: t.x, y: t.y, ...geo.KOMPAKT } : geo.varsayilanKonum(birincil);
			return geo.ekranaKenetle(r, alanlar);
		},
		/** Pencere "move" olayı: konumu güncelle, gecikmeli yaz. */
		tasindi(sinir) {
			const k = koken(sinir);
			clearTimeout(zamanlayici);
			zamanlayici = setTimeout(() => kaydet(k), gecikme);
			return k;
		},
		/** Balon açılınca/kapanınca yeni sınır (sağ-alt sabit). */
		genislet(deger, sinir, alanlar) {
			if (deger === genis) return null;
			if (deger) kompakt = { width: sinir.width, height: sinir.height };
			genis = deger;
			return geo.ekranaKenetle(geo.sagAltaSabitle(sinir, genis ? geo.GENIS : kompakt), alanlar);
		},
		/** Çıkışta bekleyen yazımı hemen yap. */
		bosalt(sinir) {
			clearTimeout(zamanlayici);
			if (sinir) kaydet(koken(sinir));
		},
	};
}

module.exports = { konumYoneticisi };
