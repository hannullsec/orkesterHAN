// Veri klasörü ve JSON dosyaları. Electron'suz da çalışır: CLI aynı yolu kullanır.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

function veriKlasoru(env = process.env) {
	if (env.MASKOT_WIDGET_DIR) return env.MASKOT_WIDGET_DIR;
	if (process.platform === "win32" && env.APPDATA) return path.join(env.APPDATA, "maskot-widget");
	return path.join(env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "maskot-widget");
}

function jsonOku(dosya, varsayilan) {
	try {
		return JSON.parse(fs.readFileSync(dosya, "utf8").replace(/^﻿/, ""));
	} catch {
		return varsayilan;
	}
}

/** Geçici dosya + rename: okuyan taraf yarım dosya görmez. */
function jsonYaz(dosya, veri) {
	fs.mkdirSync(path.dirname(dosya), { recursive: true });
	const gecici = `${dosya}.${process.pid}.${Date.now()}.tmp`;
	fs.writeFileSync(gecici, `${JSON.stringify(veri, null, 2)}\n`);
	fs.renameSync(gecici, dosya);
}

module.exports = { veriKlasoru, jsonOku, jsonYaz };
