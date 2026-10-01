// Widget yerleşim hesabı (çoklu monitör). Orkestra mascot-widget-geometry.ts'den.

/** Pencere boyutları: kompakt (maskot + düğmeler) ve açık (üstte konuşma balonu). */
const KOMPAKT = { width: 184, height: 212 };
const GENIS = { width: 380, height: 460 };
const KENAR = 8;

function kesisim(a, b) {
	const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
	const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
	return w > 0 && h > 0 ? w * h : 0;
}

function merkezUzaklik(rect, alan) {
	const cx = rect.x + rect.width / 2;
	const cy = rect.y + rect.height / 2;
	const dx = Math.max(alan.x - cx, 0, cx - (alan.x + alan.width));
	const dy = Math.max(alan.y - cy, 0, cy - (alan.y + alan.height));
	return Math.hypot(dx, dy);
}

/**
 * rect'i en çok örtüştüğü çalışma alanının (hiçbiriyle örtüşmüyorsa en yakının,
 * ör. monitör söküldü) tamamen içine çeker. Boyut korunur.
 */
function ekranaKenetle(rect, alanlar) {
	if (alanlar.length === 0) return rect;
	const hedef = [...alanlar].sort(
		(a, b) => kesisim(rect, b) - kesisim(rect, a) || merkezUzaklik(rect, a) - merkezUzaklik(rect, b),
	)[0];
	const maxX = hedef.x + hedef.width - rect.width;
	const maxY = hedef.y + hedef.height - rect.height;
	return {
		...rect,
		x: Math.round(Math.max(hedef.x, Math.min(rect.x, maxX))),
		y: Math.round(Math.max(hedef.y, Math.min(rect.y, maxY))),
	};
}

/** Boyut değişirken sağ-alt köşe (maskotun yeri) sabit kalır. */
function sagAltaSabitle(mevcut, boyut) {
	return {
		x: mevcut.x + mevcut.width - boyut.width,
		y: mevcut.y + mevcut.height - boyut.height,
		width: boyut.width,
		height: boyut.height,
	};
}

/** Varsayılan yer: birincil çalışma alanının sağ-altı. */
function varsayilanKonum(birincil) {
	return {
		x: birincil.x + birincil.width - KOMPAKT.width - KENAR * 3,
		y: birincil.y + birincil.height - KOMPAKT.height - KENAR * 3,
		...KOMPAKT,
	};
}

/** Herhangi bir pencere sınırının kompakt sol-üst karşılığı (kaydedilen değer). */
function kompaktKoken(sinir, kompakt = KOMPAKT) {
	return { x: sinir.x + sinir.width - kompakt.width, y: sinir.y + sinir.height - kompakt.height };
}

module.exports = { KOMPAKT, GENIS, ekranaKenetle, sagAltaSabitle, varsayilanKonum, kompaktKoken };
