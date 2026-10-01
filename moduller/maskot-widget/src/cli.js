#!/usr/bin/env node
// Komut satırı: durum yazar/okur, widget'ı başlatır. Electron gerektirmez (yalnız "ac" için).
const path = require("node:path");
const { veriKlasoru } = require("./lib/dosya");
const durum = require("./lib/durum");

const YARDIM = `kullanım:
  maskot-widget durum <ad> [calisan] [slot] [--mesaj metin] [--bildirim n]
  maskot-widget durum            şu anki durum.json'u yazdırır
  maskot-widget ac               widget'ı başlatır (çalışıyorsa öne getirir)
  maskot-widget yol              veri klasörünü yazdırır
durumlar: ${Object.values(durum.DURUMLAR).join(", ")}`;

function ana(args, { klasor = veriKlasoru(), cikti = console.log, hata = console.error } = {}) {
	const [komut, ...geri] = args;
	if (komut === "durum") {
		if (geri.length === 0) {
			const g = durum.dosyadanOku(klasor);
			cikti(JSON.stringify({ ...g, durum: durum.DURUMLAR[g.durum] }));
			return 0;
		}
		const r = durum.durumArgumanlari(geri);
		if (r.hata) {
			hata(r.hata);
			return 2;
		}
		const g = durum.dosyayaYaz(klasor, r.gorunum);
		cikti(`maskot: ${durum.DURUMLAR[g.durum]}${g.durum === "working" ? ` ${g.calisan}/${g.slot}` : ""}`);
		return 0;
	}
	if (komut === "yol") {
		cikti(klasor);
		return 0;
	}
	if (komut === "ac") {
		const { spawn } = require("node:child_process");
		const electron = require("electron"); // Node'dan çağrılınca Electron ikili yolunu verir.
		spawn(electron, [path.join(__dirname, "..")], { detached: true, stdio: "ignore", windowsHide: false }).unref();
		return 0;
	}
	(komut ? hata : cikti)(YARDIM);
	return komut && komut !== "yardim" && komut !== "--help" ? 2 : 0;
}

if (require.main === module) process.exitCode = ana(process.argv.slice(2));

module.exports = { ana };
