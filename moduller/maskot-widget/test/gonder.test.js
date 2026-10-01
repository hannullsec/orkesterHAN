// Gönder'siz gönderim yok: dikte ve düzenleme hiçbir zaman dışarı çıkmaz; yalnız gonder() çıkar.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { balonOlustur } = require("../src/renderer/balon");
const { gonder } = require("../src/lib/gonder");

function sahte() {
	const giden = [];
	const kopya = [];
	const b = balonOlustur({
		gonder: async (m) => {
			giden.push(m);
			return { yol: "pano" };
		},
		kopyala: async (m) => kopya.push(m),
		degisti: () => {},
	});
	return { b, giden, kopya };
}

test("dikte balona düşer, Gönder'e basılana kadar hiçbir şey gönderilmez", async () => {
	const { b, giden, kopya } = sahte();
	b.dikteEkle("merhaba dünya");
	b.dikteEkle("ikinci cümle");
	assert.equal(b.durum().acik, true);
	assert.equal(b.durum().metin, "merhaba dünya ikinci cümle");
	b.duzenle("düzeltilmiş şöyle");
	await b.kopyala();
	b.sil();
	b.dikteEkle("son hâli");
	assert.deepEqual(giden, [], "gonder çağrılmadı");
	assert.deepEqual(kopya, ["düzeltilmiş şöyle"]);

	await b.gonder();
	assert.deepEqual(giden, ["son hâli"]);
	assert.match(b.durum().geri, /Panoya/);
});

test("boş ya da kapalı balon gönderilmez; Sil ve Kapat metni atar", async () => {
	const { b, giden } = sahte();
	await b.gonder();
	b.ac();
	b.duzenle("   ");
	await b.gonder();
	b.duzenle("x");
	b.kapat();
	await b.gonder();
	assert.deepEqual(giden, []);
	assert.equal(b.durum().metin, "");
});

test("gonder: komut yoksa panoya, varsa stdin'e; boş metin reddedilir", async () => {
	const pano = [];
	const calisan = [];
	const deps = { panoyaYaz: (t) => pano.push(t), calistir: async (k, stdin) => calisan.push([k, stdin]) };
	assert.deepEqual(await gonder("  selam ", { gonder: { komut: [] } }, deps), { yol: "pano" });
	assert.deepEqual(pano, ["selam"]);
	assert.deepEqual(await gonder("iş", { gonder: { komut: ["ao", "send"] } }, deps), { yol: "komut" });
	assert.deepEqual(calisan, [[["ao", "send"], "iş"]]);
	await assert.rejects(gonder(" ", { gonder: { komut: [] } }, deps));
});

test("komutCalistir metni stdin'den verir, kabuk kullanmaz", async () => {
	const { komutCalistir } = require("../src/lib/gonder");
	const kod = "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>process.exit(s==='a & b | c'?0:3))";
	await komutCalistir([process.execPath, "-e", kod], "a & b | c");
	await assert.rejects(komutCalistir([process.execPath, "-e", "process.exit(4)"], "x"), /4/);
});
