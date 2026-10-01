// Gönder düğmesinin tek çıkışı. Başka hiçbir yol metni dışarı vermez.
const { spawn } = require("node:child_process");

/**
 * komut boşsa panoya yazar; doluysa komutu kabuksuz başlatıp metni stdin'e yazar.
 * Dönüş: { yol: "pano" | "komut" }.
 */
async function gonder(metin, ayar, { panoyaYaz, calistir = komutCalistir }) {
	const temiz = String(metin ?? "").trim();
	if (!temiz) throw new Error("boş metin gönderilmez");
	const komut = ayar.gonder?.komut ?? [];
	if (komut.length === 0) {
		panoyaYaz(temiz);
		return { yol: "pano" };
	}
	await calistir(komut, temiz);
	return { yol: "komut" };
}

function komutCalistir([dosya, ...args], stdin, zamanAsimi = 30_000) {
	return new Promise((resolve, reject) => {
		const cocuk = spawn(dosya, args, { shell: false, windowsHide: true, timeout: zamanAsimi });
		let hata = "";
		cocuk.stderr.on("data", (d) => (hata = (hata + d).slice(-2000)));
		cocuk.on("error", reject);
		cocuk.on("close", (kod) => (kod === 0 ? resolve() : reject(new Error(`komut ${kod} ile bitti: ${hata.trim()}`))));
		cocuk.stdin.end(stdin);
	});
}

module.exports = { gonder, komutCalistir };
