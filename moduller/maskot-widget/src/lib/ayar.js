// Kullanıcı ayarı (ayar.json, elle düzenlenir) ve pencere tercihi (konum.json, uygulama yazar).
const path = require("node:path");
const { jsonOku, jsonYaz } = require("./dosya");

const AYAR_VARSAYILAN = {
	/** "otomatik": AO yanıt veriyorsa AO, yoksa durum.json. "ao" | "dosya" zorlar. */
	kaynak: "otomatik",
	ao: { url: "http://127.0.0.1:3001" },
	/** moduller/ses whisper-server adresi; boş ya da yanıtsızsa ses düğmesi pasif. */
	ses: { url: "http://127.0.0.1:8178", dil: "tr" },
	/** Gönder: komut boşsa panoya kopyalar; doluysa metin komutun stdin'ine yazılır (kabuk yok). */
	gonder: { komut: [] },
	slot: 3,
	kisayol: "Control+Alt+Space",
};

function ayarOku(klasor) {
	const ham = jsonOku(path.join(klasor, "ayar.json"), {});
	const nesne = (v) => (typeof v === "object" && v !== null && !Array.isArray(v) ? v : {});
	const r = nesne(ham);
	const ayar = {
		kaynak: ["otomatik", "ao", "dosya"].includes(r.kaynak) ? r.kaynak : AYAR_VARSAYILAN.kaynak,
		ao: { ...AYAR_VARSAYILAN.ao, ...nesne(r.ao) },
		ses: { ...AYAR_VARSAYILAN.ses, ...nesne(r.ses) },
		gonder: { ...AYAR_VARSAYILAN.gonder, ...nesne(r.gonder) },
		slot: Number.isInteger(r.slot) && r.slot > 0 ? r.slot : AYAR_VARSAYILAN.slot,
		kisayol: typeof r.kisayol === "string" ? r.kisayol : AYAR_VARSAYILAN.kisayol,
	};
	if (!Array.isArray(ayar.gonder.komut) || !ayar.gonder.komut.every((p) => typeof p === "string")) ayar.gonder.komut = [];
	return ayar;
}

const TERCIH_VARSAYILAN = { gorunur: true, ustte: true };

function tercihDuzelt(ham) {
	const r = typeof ham === "object" && ham !== null ? ham : {};
	const t = {
		gorunur: typeof r.gorunur === "boolean" ? r.gorunur : TERCIH_VARSAYILAN.gorunur,
		ustte: typeof r.ustte === "boolean" ? r.ustte : TERCIH_VARSAYILAN.ustte,
	};
	if (Number.isFinite(r.x) && Number.isFinite(r.y)) {
		t.x = Math.round(r.x);
		t.y = Math.round(r.y);
	}
	return t;
}

const tercihOku = (klasor) => tercihDuzelt(jsonOku(path.join(klasor, "konum.json"), {}));
const tercihYaz = (klasor, t) => jsonYaz(path.join(klasor, "konum.json"), tercihDuzelt(t));

module.exports = { AYAR_VARSAYILAN, ayarOku, tercihDuzelt, tercihOku, tercihYaz };
