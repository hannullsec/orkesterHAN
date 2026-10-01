// 7 maskot durumu ve iki kaynağı: durum.json (CLI/playbook yazar) ve AO HTTP API.
const path = require("node:path");
const { jsonOku, jsonYaz } = require("./dosya");

/** Dahili ad (atlas satırı) → CLI'daki Türkçe ad. */
const DURUMLAR = {
	idle: "hazir",
	working: "calisiyor",
	done: "bitti",
	error: "hata",
	quota: "kota",
	listening: "dinliyor",
	notification: "bildirim",
};
const TURKCE = Object.fromEntries(Object.entries(DURUMLAR).map(([ic, tr]) => [tr, ic]));

/** "Çalışıyor", "calisiyor", "working" → "working"; tanınmazsa null. */
function durumCoz(ad) {
	const sade = String(ad ?? "")
		.toLocaleLowerCase("tr-TR")
		.replace(/ç/g, "c").replace(/ğ/g, "g").replace(/ı/g, "i").replace(/ö/g, "o").replace(/ş/g, "s").replace(/ü/g, "u")
		.trim();
	if (TURKCE[sade]) return TURKCE[sade];
	return DURUMLAR[sade] ? sade : null;
}

function sayi(v, varsayilan) {
	const n = Number(v);
	return Number.isInteger(n) && n >= 0 ? n : varsayilan;
}

/** Her kaynaktan gelen görünümü tek biçime getirir. */
function gorunumDuzelt(ham, slotVarsayilan = 3) {
	const r = typeof ham === "object" && ham !== null ? ham : {};
	return {
		durum: durumCoz(r.durum) ?? "idle",
		calisan: sayi(r.calisan, 0),
		slot: sayi(r.slot, slotVarsayilan) || slotVarsayilan,
		bildirim: sayi(r.bildirim, 0),
		mesaj: typeof r.mesaj === "string" ? r.mesaj.slice(0, 200) : "",
	};
}

const durumDosyasi = (klasor) => path.join(klasor, "durum.json");

function dosyadanOku(klasor, slot) {
	return gorunumDuzelt(jsonOku(durumDosyasi(klasor), {}), slot);
}

function dosyayaYaz(klasor, gorunum) {
	const g = gorunumDuzelt(gorunum);
	const kayit = { ...g, durum: DURUMLAR[g.durum], zaman: new Date().toISOString() };
	if (gorunum.slot === undefined) delete kayit.slot; // okuyan taraf ayar.json'daki slotu kullanır
	jsonYaz(durumDosyasi(klasor), kayit);
	return g;
}

/**
 * CLI: `durum <ad> [calisan] [slot] [--mesaj metin] [--bildirim n]`.
 * Dönüş { gorunum } ya da { hata }.
 */
function durumArgumanlari(args) {
	const konumsal = [];
	const secenek = {};
	for (let i = 0; i < args.length; i++) {
		const a = args[i];
		if (a === "--mesaj" || a === "--bildirim") secenek[a.slice(2)] = args[++i];
		else konumsal.push(a);
	}
	const durum = durumCoz(konumsal[0]);
	if (!durum) return { hata: `bilinmeyen durum: ${konumsal[0] ?? "(yok)"} — geçerli: ${Object.values(DURUMLAR).join(", ")}` };
	for (const [ad, v] of [["calisan", konumsal[1]], ["slot", konumsal[2]], ["bildirim", secenek.bildirim]]) {
		if (v !== undefined && sayi(v, -1) < 0) return { hata: `${ad} negatif olmayan tam sayı olmalı: ${v}` };
	}
	return {
		gorunum: {
			durum,
			calisan: sayi(konumsal[1], 0),
			slot: sayi(konumsal[2], undefined),
			bildirim: sayi(secenek.bildirim, 0),
			mesaj: secenek.mesaj ?? "",
		},
	};
}

// --- AO ---------------------------------------------------------------------

const canli = (s) => s.isTerminated !== true && s.status !== "terminated";
const calisiyor = (s) => canli(s) && (s.status === "working" || s.activity?.state === "active");
const bozuk = (s) => canli(s) && (s.status === "ci_failed" || s.provisionState === "failed");

/**
 * AO oturum listesinden görünüm. Öncelik (Orkestra ile aynı): kota > hata > bitti > çalışıyor > hazır.
 * `onceki` bir önceki yoklamanın işçileri; çalışırken duran işçi "bitti" üretir.
 */
function aoGorunum(oturumlar, { slot = 3, kotaDolu = false, onceki = [] } = {}) {
	const isciler = (oturumlar ?? []).filter((s) => s && s.kind === "worker" && canli(s));
	const calisan = isciler.filter(calisiyor).length;
	const eskiCalisan = new Set(onceki.filter(calisiyor).map((s) => s.id));
	const biten = isciler.some((s) => eskiCalisan.has(s.id) && !calisiyor(s) && !bozuk(s));
	const temel = { calisan, slot, bildirim: 0, mesaj: "" };
	if (kotaDolu) return { ...temel, durum: "quota" };
	if (isciler.some(bozuk)) return { ...temel, durum: "error" };
	if (biten) return { ...temel, durum: "done" };
	if (calisan > 0) return { ...temel, durum: "working" };
	return { ...temel, durum: "idle" };
}

/** AO'dan bir kez okur; erişilemezse hata fırlatır. */
async function aoOku(url, { fetchImpl = fetch, zamanAsimi = 1500 } = {}) {
	const kok = String(url).replace(/\/+$/, "");
	const al = async (yol) => {
		const yanit = await fetchImpl(`${kok}${yol}`, { signal: AbortSignal.timeout(zamanAsimi) });
		return yanit.ok ? yanit.json() : null;
	};
	const oturum = await al("/api/v1/sessions");
	if (!oturum || !Array.isArray(oturum.sessions)) throw new Error("AO yanıtı beklenen biçimde değil");
	// Orkestra'nın slot kaydı; saf AO'da yok (404) → kota bilinmiyor.
	const slotlar = await al("/api/v1/codex-slots").catch(() => null);
	const liste = Array.isArray(slotlar) ? slotlar.filter((s) => s.loggedIn !== false) : [];
	return {
		oturumlar: oturum.sessions,
		kotaDolu: liste.length > 0 && liste.every((s) => s.exhausted === true),
		slot: liste.length || undefined,
	};
}

module.exports = {
	DURUMLAR,
	durumCoz,
	gorunumDuzelt,
	durumDosyasi,
	dosyadanOku,
	dosyayaYaz,
	durumArgumanlari,
	aoGorunum,
	aoOku,
};
