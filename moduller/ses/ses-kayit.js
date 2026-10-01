// Bağımlılıksız ses → metin çekirdeği (tarayıcı).
// MediaRecorder → 16 kHz mono PCM16 WAV → whisper-server POST /inference (language=tr).
// Klasik <script> olarak da, bundler'da yan etkili import olarak da çalışır: globalThis.SesKayit.
(function () {
  "use strict";

  const HEDEF_HZ = 16000;

  // Herhangi bir tarayıcı ses blob'unu (webm/ogg/wav) 16 kHz mono Float32'ye indirger.
  async function blobu16kMonoYap(blob) {
    const veri = await blob.arrayBuffer();
    const ctx = new (globalThis.AudioContext || globalThis.webkitAudioContext)();
    let tampon;
    try {
      tampon = await ctx.decodeAudioData(veri);
    } finally {
      ctx.close();
    }
    const uzunluk = Math.max(1, Math.ceil(tampon.duration * HEDEF_HZ));
    const off = new OfflineAudioContext(1, uzunluk, HEDEF_HZ);
    const kaynak = off.createBufferSource();
    kaynak.buffer = tampon; // çok kanallı kaynak tek kanala otomatik karışır
    kaynak.connect(off.destination);
    kaynak.start();
    return (await off.startRendering()).getChannelData(0);
  }

  function wavKodla(ornekler, hz = HEDEF_HZ) {
    const buf = new ArrayBuffer(44 + ornekler.length * 2);
    const v = new DataView(buf);
    const yaz = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    yaz(0, "RIFF"); v.setUint32(4, 36 + ornekler.length * 2, true); yaz(8, "WAVE");
    yaz(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, hz, true); v.setUint32(28, hz * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    yaz(36, "data"); v.setUint32(40, ornekler.length * 2, true);
    for (let i = 0, o = 44; i < ornekler.length; i++, o += 2) {
      const s = Math.max(-1, Math.min(1, ornekler[i]));
      v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    return new Blob([buf], { type: "audio/wav" });
  }

  async function yaziyaCevir(wav, sunucu) {
    const form = new FormData();
    form.append("file", wav, "ses.wav");
    form.append("language", "tr");
    form.append("temperature", "0.0");
    form.append("response_format", "json");
    const yanit = await fetch(sunucu.replace(/\/+$/, "") + "/inference", { method: "POST", body: form });
    if (!yanit.ok) throw new Error("whisper-server " + yanit.status + ": " + (await yanit.text()));
    const json = await yanit.json();
    if (json.error) throw new Error(json.error);
    return String(json.text || "").trim();
  }

  // Tek kayıt oturumu. baslat() → bitir() → metin. bitir() baslat() bitmeden gelirse de doğru çalışır.
  class SesKaydedici {
    constructor() { this._hazir = null; this._iptal = false; }

    baslat() {
      if (this._hazir) return this._hazir;
      this._iptal = false;
      this._hazir = (async () => {
        const akis = await navigator.mediaDevices.getUserMedia({
          audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
        });
        const kayit = new MediaRecorder(akis);
        const parcalar = [];
        kayit.ondataavailable = (e) => { if (e.data.size) parcalar.push(e.data); };
        const bitti = new Promise((coz) => {
          kayit.onstop = () => {
            akis.getTracks().forEach((t) => t.stop());
            coz(new Blob(parcalar, { type: kayit.mimeType }));
          };
        });
        kayit.start();
        return { kayit, bitti };
      })();
      this._hazir.catch(() => { this._hazir = null; });
      return this._hazir;
    }

    get kaydediyor() { return this._hazir !== null; }

    // Kaydı durdurur, WAV'a çevirir ve sunucudan metni döndürür. Kayıt yoksa "".
    async bitir(sunucu) {
      if (!this._hazir) return "";
      const { kayit, bitti } = await this._hazir;
      this._hazir = null;
      if (kayit.state !== "inactive") kayit.stop();
      const blob = await bitti;
      if (!blob.size) return "";
      return yaziyaCevir(wavKodla(await blobu16kMonoYap(blob)), sunucu);
    }
  }

  // Ctrl+Space basılıyken kayıt. Döndürdüğü fonksiyon dinleyicileri söker.
  function basKonusBagla(hedef, { basla, birak }) {
    let basili = false;
    const asagi = (e) => {
      if (e.code === "Space" && e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault();
        if (!basili && !e.repeat) { basili = true; basla(); }
      }
    };
    const yukari = (e) => {
      if (basili && (e.code === "Space" || e.key === "Control")) { basili = false; birak(); }
    };
    const odakKaybi = () => { if (basili) { basili = false; birak(); } };
    hedef.addEventListener("keydown", asagi);
    hedef.addEventListener("keyup", yukari);
    globalThis.addEventListener("blur", odakKaybi);
    return () => {
      hedef.removeEventListener("keydown", asagi);
      hedef.removeEventListener("keyup", yukari);
      globalThis.removeEventListener("blur", odakKaybi);
    };
  }

  globalThis.SesKayit = { SesKaydedici, basKonusBagla, wavKodla, blobu16kMonoYap, yaziyaCevir };
})();
