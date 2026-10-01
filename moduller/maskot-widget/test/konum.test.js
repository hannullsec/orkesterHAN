// Sürükle → konum kalıcı: taşınan pencere konumu diske yazılır, yeniden açılışta aynı yerde başlar.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { tercihOku, tercihYaz } = require("../src/lib/ayar");
const { konumYoneticisi } = require("../src/lib/konum");
const geo = require("../src/lib/geometry");

const EKRAN = { x: 0, y: 0, width: 1920, height: 1040 };
const IKINCI = { x: 1920, y: 0, width: 1280, height: 984 };
const bekle = (ms) => new Promise((r) => setTimeout(r, ms));

function yonetici(klasor) {
	let tercih = tercihOku(klasor);
	return konumYoneticisi({
		tercih: () => tercih,
		kaydet: (k) => {
			tercih = { ...tercih, ...k };
			tercihYaz(klasor, tercih);
		},
		gecikme: 5,
	});
}

test("sürüklenen konum kaydedilir ve yeniden açılışta geri gelir", async () => {
	const klasor = fs.mkdtempSync(path.join(os.tmpdir(), "maskot-"));
	const ilk = yonetici(klasor);
	const b = ilk.baslangic([EKRAN], EKRAN);
	assert.deepEqual(b, geo.varsayilanKonum(EKRAN), "ilk açılış sağ-alt");
	// Sürükleme boyunca bir dizi move olayı; yalnız sonuncusu kalır.
	for (const x of [1500, 1200, 900]) ilk.tasindi({ ...b, x, y: 300 });
	await bekle(30);
	assert.deepEqual(JSON.parse(fs.readFileSync(path.join(klasor, "konum.json"), "utf8")), { gorunur: true, ustte: true, x: 900, y: 300 });

	const ikinci = yonetici(klasor); // uygulama yeniden başladı
	assert.deepEqual(ikinci.baslangic([EKRAN], EKRAN), { x: 900, y: 300, ...geo.KOMPAKT });
});

test("DPI yuvarlaması: balon açıkken taşınınca kompakt köken gerçek boyuttan hesaplanır", async () => {
	const klasor = fs.mkdtempSync(path.join(os.tmpdir(), "maskot-"));
	const y = yonetici(klasor);
	const yuvarlanmis = { x: 500, y: 500, width: 185, height: 213 }; // %125'te OS'un verdiği boyut
	y.tasindi(yuvarlanmis);
	const genis = y.genislet(true, yuvarlanmis, [EKRAN]);
	assert.equal(genis.x + genis.width, 685, "sağ kenar sabit");
	assert.equal(genis.y + genis.height, 713, "alt kenar sabit");
	y.tasindi({ ...genis, x: genis.x + 10 });
	await bekle(30);
	assert.deepEqual(tercihOku(klasor), { gorunur: true, ustte: true, x: 510, y: 500 });
	const kompakt = y.genislet(false, { ...genis, x: genis.x + 10 }, [EKRAN]);
	assert.deepEqual(kompakt, { x: 510, y: 500, width: 185, height: 213 });
});

test("sökülen monitördeki kayıtlı konum ekrana kenetlenir", () => {
	const klasor = fs.mkdtempSync(path.join(os.tmpdir(), "maskot-"));
	tercihYaz(klasor, { gorunur: true, ustte: false, x: 2500, y: 400 }); // ikinci ekranda kaydedildi
	const y = yonetici(klasor);
	assert.deepEqual(y.baslangic([EKRAN, IKINCI], EKRAN), { x: 2500, y: 400, ...geo.KOMPAKT });
	const tek = y.baslangic([EKRAN], EKRAN);
	assert.equal(tek.x, EKRAN.width - geo.KOMPAKT.width);
	assert.equal(tek.y, 400);
});

test("bozuk konum.json varsayılana düşer", () => {
	const klasor = fs.mkdtempSync(path.join(os.tmpdir(), "maskot-"));
	fs.writeFileSync(path.join(klasor, "konum.json"), "{bozuk");
	assert.deepEqual(tercihOku(klasor), { gorunur: true, ustte: true });
});
