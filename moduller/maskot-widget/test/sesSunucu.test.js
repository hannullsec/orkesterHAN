// Widget'ın moduller/ses'i bulup whisper-server'ı sessizce başlatması (paketlenmiş kurulumda no-op olmalı).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { portCikar, sesModuluBul, baslat } = require("../src/lib/sesSunucu");

test("portCikar: url'den port okur, yoksa/bozuksa varsayılana düşer", () => {
	assert.equal(portCikar("http://127.0.0.1:8178"), 8178);
	assert.equal(portCikar("http://127.0.0.1"), 8178);
	assert.equal(portCikar(""), 8178);
	assert.equal(portCikar("gecersiz url"), 8178);
	assert.equal(portCikar("http://127.0.0.1:9000"), 9000);
});

test("sesModuluBul: start-whisper.ps1 içeren ilk klasörü bulur", () => {
	const kok = fs.mkdtempSync(path.join(os.tmpdir(), "ses-modul-"));
	fs.writeFileSync(path.join(kok, "start-whisper.ps1"), "# test");
	const yokKlasor = fs.mkdtempSync(path.join(os.tmpdir(), "ses-yok-"));
	assert.equal(sesModuluBul([yokKlasor, kok]), kok);
	assert.equal(sesModuluBul([yokKlasor]), null, "hiçbir aday yoksa null döner, hata fırlatmaz");
});

test("baslat: modül bulunamazsa süreç başlatmadan null döner", () => {
	const yokKlasor = fs.mkdtempSync(path.join(os.tmpdir(), "ses-yok2-"));
	let cagrildi = false;
	const surec = baslat("http://127.0.0.1:8178", { kokler: [yokKlasor], spawnImpl: () => (cagrildi = true) });
	assert.equal(surec, null);
	assert.equal(cagrildi, false, "spawn hiç çağrılmamalı");
});

test("baslat: modül bulunursa doğru port ve gizli pencere ile powershell çağırır", () => {
	const kok = fs.mkdtempSync(path.join(os.tmpdir(), "ses-modul2-"));
	fs.writeFileSync(path.join(kok, "start-whisper.ps1"), "# test");
	let alinanArgumanlar = null;
	let alinanSecenekler = null;
	const sahteSurec = { on: () => {}, pid: 4242 };
	const surec = baslat("http://127.0.0.1:9100", {
		kokler: [kok],
		spawnImpl: (komut, args, secenekler) => {
			assert.equal(komut, "powershell.exe");
			alinanArgumanlar = args;
			alinanSecenekler = secenekler;
			return sahteSurec;
		},
	});
	assert.equal(surec, sahteSurec);
	assert.ok(alinanArgumanlar.includes("-WindowStyle") && alinanArgumanlar.includes("Hidden"), "pencere gizli başlatılmalı");
	assert.ok(alinanArgumanlar.includes("-Port") && alinanArgumanlar.includes("9100"), "url'deki port iletilmeli");
	assert.ok(alinanArgumanlar.some((a) => a.endsWith("start-whisper.ps1")));
	assert.equal(alinanSecenekler.windowsHide, true);
});
