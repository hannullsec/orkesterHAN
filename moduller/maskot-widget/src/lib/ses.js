// moduller/ses whisper-server istemcisi (whisper.cpp server: GET / ve POST /inference).

const kok = (url) => String(url ?? "").replace(/\/+$/, "");

/** Sunucu yanıt veriyor mu? Adres boşsa ya da yanıtsızsa false (ses düğmesi pasif). */
async function sesHazir(url, { fetchImpl = fetch, zamanAsimi = 1500 } = {}) {
	if (!kok(url)) return false;
	try {
		const yanit = await fetchImpl(`${kok(url)}/`, { signal: AbortSignal.timeout(zamanAsimi) });
		return yanit.status < 500;
	} catch {
		return false;
	}
}

/** 16 kHz mono WAV baytlarını yazıya çevirir. */
async function yaziyaCevir(url, wav, dil = "tr", { fetchImpl = fetch } = {}) {
	const form = new FormData();
	form.append("file", new Blob([wav], { type: "audio/wav" }), "ses.wav");
	form.append("language", dil);
	form.append("temperature", "0.0");
	form.append("response_format", "json");
	const yanit = await fetchImpl(`${kok(url)}/inference`, { method: "POST", body: form, signal: AbortSignal.timeout(120_000) });
	if (!yanit.ok) throw new Error(`whisper-server ${yanit.status}: ${await yanit.text()}`);
	const govde = await yanit.json();
	if (typeof govde.error === "string" && govde.error) throw new Error(govde.error);
	return String(govde.text ?? "").trim();
}

module.exports = { sesHazir, yaziyaCevir };
