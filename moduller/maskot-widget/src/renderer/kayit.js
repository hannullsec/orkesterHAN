// Mikrofon → 16 kHz mono PCM16 WAV (Orkestra voice-capture.ts). Ses makinede kalır.
(function (kok, kur) {
	const m = kur();
	if (typeof module === "object" && module.exports) module.exports = m;
	else kok.Kayit = m;
})(globalThis, function () {
	const HIZ = 16000;

	async function mono16k(blob) {
		const ctx = new AudioContext();
		let tampon;
		try {
			tampon = await ctx.decodeAudioData(await blob.arrayBuffer());
		} finally {
			void ctx.close();
		}
		const offline = new OfflineAudioContext(1, Math.max(1, Math.ceil(tampon.duration * HIZ)), HIZ);
		const kaynak = offline.createBufferSource();
		kaynak.buffer = tampon;
		kaynak.connect(offline.destination);
		kaynak.start();
		return (await offline.startRendering()).getChannelData(0);
	}

	/** Float örnekleri 16 bit PCM mono WAV baytlarına çevirir. */
	function wavKodla(ornekler, hiz = HIZ) {
		const buf = new ArrayBuffer(44 + ornekler.length * 2);
		const v = new DataView(buf);
		const yaz = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
		yaz(0, "RIFF");
		v.setUint32(4, 36 + ornekler.length * 2, true);
		yaz(8, "WAVE");
		yaz(12, "fmt ");
		v.setUint32(16, 16, true);
		v.setUint16(20, 1, true);
		v.setUint16(22, 1, true);
		v.setUint32(24, hiz, true);
		v.setUint32(28, hiz * 2, true);
		v.setUint16(32, 2, true);
		v.setUint16(34, 16, true);
		yaz(36, "data");
		v.setUint32(40, ornekler.length * 2, true);
		for (let i = 0, o = 44; i < ornekler.length; i++, o += 2) {
			const s = Math.max(-1, Math.min(1, ornekler[i] ?? 0));
			v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
		}
		return new Uint8Array(buf);
	}

	/** Tek seferde bir kayıt. dur() başlat()'tan önce gelirse (kısa dokunuş) onu bekler. */
	function kaydedici() {
		let bekleyen = null;
		return {
			get kayitta() {
				return bekleyen !== null;
			},
			baslat() {
				if (bekleyen) return bekleyen;
				const p = (async () => {
					const akis = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
					const rec = new MediaRecorder(akis);
					const parca = [];
					rec.ondataavailable = (e) => e.data.size && parca.push(e.data);
					const bitti = new Promise((r) => {
						rec.onstop = () => {
							akis.getTracks().forEach((t) => t.stop());
							r(new Blob(parca, { type: rec.mimeType }));
						};
					});
					rec.start();
					return { rec, bitti };
				})();
				bekleyen = p;
				p.catch(() => bekleyen === p && (bekleyen = null));
				return p;
			},
			/** Kaydı durdurur; WAV baytları ya da ses yoksa null. */
			async dur() {
				const p = bekleyen;
				if (!p) return null;
				bekleyen = null;
				const { rec, bitti } = await p;
				if (rec.state !== "inactive") rec.stop();
				const blob = await bitti;
				return blob.size ? wavKodla(await mono16k(blob)) : null;
			},
		};
	}

	return { wavKodla, kaydedici };
});
