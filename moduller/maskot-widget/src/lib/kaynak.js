// Durum kaynağı seçici: "otomatik" → AO yanıt veriyorsa AO, vermiyorsa durum.json.
const durum = require("./durum");

const AO_TEKRAR_MS = 10_000;

/**
 * Tek yoklama adımı üreten nesne. `yokla()` görünümü döndürür ve değiştiyse `yayinla` çağırır.
 * Zamanlayıcı dışarıda (main.js) kurulur; test doğrudan yokla() çağırır.
 */
function kaynakOlustur({ klasor, ayar, yayinla, aoOku = durum.aoOku, simdi = Date.now }) {
	let aoSonraki = 0;
	let oncekiIsciler = [];
	let son = "";

	async function aoDene() {
		if (ayar.kaynak === "dosya" || simdi() < aoSonraki) return null;
		try {
			const r = await aoOku(ayar.ao.url);
			const g = durum.aoGorunum(r.oturumlar, { slot: r.slot ?? ayar.slot, kotaDolu: r.kotaDolu, onceki: oncekiIsciler });
			oncekiIsciler = r.oturumlar;
			return g;
		} catch {
			aoSonraki = simdi() + AO_TEKRAR_MS;
			return null;
		}
	}

	async function yokla() {
		const ao = await aoDene();
		const g = ao
			? { ...ao, kaynak: "ao" }
			: ayar.kaynak === "ao"
				? { ...durum.gorunumDuzelt({ durum: "hata", mesaj: "AO'ya ulaşılamıyor" }, ayar.slot), kaynak: "ao" }
				: { ...durum.dosyadanOku(klasor, ayar.slot), kaynak: "dosya" };
		const anahtar = JSON.stringify(g);
		if (anahtar !== son) {
			son = anahtar;
			yayinla(g);
		}
		return g;
	}

	return { yokla };
}

module.exports = { kaynakOlustur, AO_TEKRAR_MS };
