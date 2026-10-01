// Widget'ın yanında moduller/ses varsa (geliştirme ağacı), whisper-server'ı sessizce kendisi başlatır.
// Paketlenmiş kurulumda moduller/ses bulunmaz; bu durumda no-op (kullanıcı ayrıca whisper-baslat.vbs'i açar).
const fs = require("node:fs");
const path = require("node:path");
const { spawn, execFileSync } = require("node:child_process");

function portCikar(url, varsayilan = 8178) {
	try {
		const p = Number(new URL(url).port);
		return Number.isInteger(p) && p > 0 ? p : varsayilan;
	} catch {
		return varsayilan;
	}
}

/** start-whisper.ps1'i birkaç olası yerde arar; bulamazsa null döner (hata fırlatmaz). */
function sesModuluBul(kokler = [path.join(__dirname, "..", "..", "..", "ses"), path.join(process.resourcesPath ?? "", "ses")]) {
	for (const kok of kokler) {
		try {
			if (kok && fs.existsSync(path.join(kok, "start-whisper.ps1"))) return kok;
		} catch {
			// erişilemeyen yol: sıradaki adaya geç
		}
	}
	return null;
}

/** whisper-server'ı gizli pencerede başlatır; modül yoksa ya da başlatılamazsa null döner. */
function baslat(sesUrl, { kokler, spawnImpl = spawn } = {}) {
	const kok = sesModuluBul(kokler);
	if (!kok) return null;
	const port = portCikar(sesUrl);
	try {
		const surec = spawnImpl(
			"powershell.exe",
			["-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File", path.join(kok, "start-whisper.ps1"), "-Port", String(port)],
			{ windowsHide: true, stdio: "ignore" },
		);
		surec.on?.("error", () => {});
		return surec;
	} catch {
		return null;
	}
}

/** Windows'ta `&` ile başlatılan whisper-server.exe, powershell.exe'nin alt süreci olur; kill() yalnız
 * powershell'i kapatır. Süreç ağacının tamamını kapatmak için taskkill /T gerekir. */
function durdur(surec) {
	if (!surec || surec.killed || !surec.pid) return;
	try {
		execFileSync("taskkill", ["/PID", String(surec.pid), "/T", "/F"], { stdio: "ignore" });
	} catch {
		try {
			surec.kill();
		} catch {
			// süreç zaten kapanmış olabilir
		}
	}
}

module.exports = { portCikar, sesModuluBul, baslat, durdur };
