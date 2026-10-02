// Durum değişimi: CLI → durum.json → kaynak → görünüm; AO önceliği ve 7 durumun ekran yazısı.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { ana } = require("../src/cli");
const durum = require("../src/lib/durum");
const { kaynakOlustur } = require("../src/lib/kaynak");
const { ayarOku } = require("../src/lib/ayar");
const Ekran = require("../src/renderer/ekran");

const gecici = () => fs.mkdtempSync(path.join(os.tmpdir(), "maskot-"));
const sessiz = { cikti: () => {}, hata: () => {} };

test("durum adları: Türkçe, Türkçe karakterli ve İngilizce kabul edilir", () => {
	assert.equal(durum.durumCoz("calisiyor"), "working");
	assert.equal(durum.durumCoz("ÇALIŞIYOR"), "working");
	assert.equal(durum.durumCoz("Hazır"), "idle");
	assert.equal(durum.durumCoz("notification"), "notification");
	assert.equal(durum.durumCoz("uyku"), null);
});

test("CLI durum yazar, kaynak değişimi yayınlar", async () => {
	const klasor = gecici();
	const yayin = [];
	const k = kaynakOlustur({ klasor, ayar: { ...ayarOku(klasor), kaynak: "dosya" }, yayinla: (g) => yayin.push(g) });
	await k.yokla();
	assert.equal(yayin.at(-1).durum, "idle", "dosya yokken hazır");

	assert.equal(ana(["durum", "calisiyor", "2"], { klasor, ...sessiz }), 0);
	await k.yokla();
	assert.deepEqual(yayin.at(-1), { durum: "working", calisan: 2, slot: 3, bildirim: 0, mesaj: "", kaynak: "dosya" });

	await k.yokla();
	assert.equal(yayin.length, 2, "değişmeyen durum yeniden yayınlanmaz");

	fs.writeFileSync(path.join(klasor, "ayar.json"), '{"slot":5}');
	assert.equal(durum.dosyadanOku(klasor, ayarOku(klasor).slot).slot, 5, "slot verilmezse ayar.json'daki kullanılır");
	ana(["durum", "calisiyor", "2", "4"], { klasor, ...sessiz });
	assert.equal(durum.dosyadanOku(klasor, 5).slot, 4, "açık slot ayarı ezer");

	assert.equal(ana(["durum", "bildirim", "--bildirim", "12", "--mesaj", "PR hazır"], { klasor, ...sessiz }), 0);
	await k.yokla();
	assert.equal(yayin.at(-1).durum, "notification");
	assert.equal(Ekran.ekranYazisi("notification", yayin.at(-1)), "YENİ 9+");
	assert.equal(yayin.at(-1).mesaj, "PR hazır");
});

test("CLI hatalı girdide 2 döner ve dosyaya dokunmaz", () => {
	const klasor = gecici();
	assert.equal(ana(["durum", "uyku"], { klasor, ...sessiz }), 2);
	assert.equal(ana(["durum", "calisiyor", "-1"], { klasor, ...sessiz }), 2);
	assert.equal(fs.existsSync(durum.durumDosyasi(klasor)), false);
});

test("bin/maskot-widget.cmd playbook'tan çağrılabilir", { skip: process.platform !== "win32" }, () => {
	const klasor = gecici();
	const r = spawnSync("cmd.exe", ["/c", path.join(__dirname, "..", "bin", "maskot-widget.cmd"), "durum", "hata", "--mesaj", "test kırıldı"], {
		env: { ...process.env, MASKOT_WIDGET_DIR: klasor },
		encoding: "utf8",
	});
	assert.equal(r.status, 0, r.stderr);
	assert.equal(durum.dosyadanOku(klasor).durum, "error");
});

test("otomatik kaynak: AO yanıt verirse AO, düşerse durum.json", async () => {
	const klasor = gecici();
	ana(["durum", "kota"], { klasor, ...sessiz });
	let aoAcik = true;
	let saat = 0;
	const oturumlar = [
		{ id: "a", kind: "worker", status: "working" },
		{ id: "b", kind: "worker", status: "idle", activity: { state: "active" } },
		{ id: "o", kind: "orchestrator", status: "working" },
		{ id: "t", kind: "worker", status: "terminated" },
	];
	const k = kaynakOlustur({
		klasor,
		ayar: ayarOku(klasor),
		yayinla: () => {},
		simdi: () => saat,
		aoOku: async () => {
			if (!aoAcik) throw new Error("ECONNREFUSED");
			return { oturumlar, kotaDolu: false };
		},
	});
	assert.deepEqual(await k.yokla(), { durum: "working", calisan: 2, slot: 3, bildirim: 0, mesaj: "", kaynak: "ao" });
	aoAcik = false;
	assert.equal((await k.yokla()).kaynak, "dosya");
	assert.equal((await k.yokla()).durum, "quota");
	aoAcik = true;
	assert.equal((await k.yokla()).kaynak, "dosya", "AO 10 sn boyunca yeniden denenmez");
	saat += 10_001;
	assert.equal((await k.yokla()).kaynak, "ao");
});

test("AO görünümü: hata > bitti > çalışıyor > hazır; kota en önde", () => {
	const w = (id, status, ek = {}) => ({ id, kind: "worker", status, ...ek });
	assert.equal(durum.aoGorunum([]).durum, "idle");
	assert.equal(durum.aoGorunum([w("a", "working")]).durum, "working");
	assert.equal(durum.aoGorunum([w("a", "idle")], { onceki: [w("a", "working")] }).durum, "done");
	assert.equal(durum.aoGorunum([w("a", "ci_failed"), w("b", "working")]).durum, "error");
	assert.equal(durum.aoGorunum([w("a", "working")], { kotaDolu: true }).durum, "quota");
	assert.equal(durum.aoGorunum([w("a", "ci_failed", { isTerminated: true })]).durum, "idle");
});

test("7 durumun hepsi atlasta satır ve ekranda Türkçe yazı alır", () => {
	const g = { calisan: 2, slot: 3, bildirim: 0 };
	const yazilar = Object.keys(durum.DURUMLAR).map((d) => {
		assert.ok(Ekran.ATLAS.satirlar[d], d);
		assert.ok(Ekran.RENK[d], d);
		return Ekran.ekranYazisi(d, g);
	});
	assert.deepEqual(yazilar, ["HAZIR", "AKTİF 2/3", "BİTTİ", "HATA", "KOTA", "KAYIT", "YENİ"]);
	for (const y of yazilar) for (const h of y) assert.ok(Ekran.FONT[h], `yazı tipinde yok: ${h}`);
	assert.ok(Ekran.kayar("ÇALIŞIYOR 2/3", Ekran.ATLAS.ekran.w), "uzun yazı kayar");
	const cok = { calisan: 12, slot: 10, bildirim: 99 };
	for (const d of Object.keys(durum.DURUMLAR)) {
		for (const s of [...Ekran.ekranSayfalari(d, g), ...Ekran.ekranSayfalari(d, cok)]) {
			assert.ok(Array.from(s).length <= Ekran.SAYFA_EN_COK, `${d}: ${s}`);
			assert.equal(Ekran.kayar(s, Ekran.ATLAS.ekran.w), false, `sayfa kaymadan sığar: ${s}`);
		}
	}
	assert.equal(Ekran.kayar("HATA", Ekran.ATLAS.ekran.w), false);
});

test("wavKodla 16 kHz mono PCM16 başlığı üretir", () => {
	const { wavKodla } = require("../src/renderer/kayit");
	const wav = wavKodla(new Float32Array([0, 1, -1]));
	const v = new DataView(wav.buffer);
	assert.equal(Buffer.from(wav.slice(0, 4)).toString(), "RIFF");
	assert.equal(v.getUint32(24, true), 16000);
	assert.equal(v.getUint16(22, true), 1);
	assert.equal(wav.length, 44 + 6);
	assert.equal(v.getInt16(46, true), 0x7fff);
});

test("ses: adres boş ya da yanıtsızsa pasif", async () => {
	const { sesHazir } = require("../src/lib/ses");
	assert.equal(await sesHazir(""), false);
	assert.equal(await sesHazir("http://127.0.0.1:9", { zamanAsimi: 300 }), false);
	assert.equal(await sesHazir("http://x", { fetchImpl: async () => ({ status: 200 }) }), true);
});
