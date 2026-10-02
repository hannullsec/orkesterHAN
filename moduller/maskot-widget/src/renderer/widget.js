// Widget arayüzü: maskot animasyonu, ekran yazısı, ses düğmesi ve konuşma balonu.
/* global Ekran, Balon, Kayit */
(function () {
	const { ATLAS, RENK, ekranSayfalari, kayar, donem, pikseller } = Ekran;
	const SAYFA_MS = 1300;
	let sayfa = 0;
	let sayfaZaman = null;
	let sonSayfalar = "";
	const OLCEK = 3;
	const KAYAN_MS = 110;
	const ETIKET = {
		idle: "Hazır",
		working: "Çalışıyor",
		done: "Bitti",
		error: "Hata",
		quota: "Kota dolu",
		listening: "Dinliyor",
		notification: "Bildirim",
	};
	const $ = (id) => document.getElementById(id);
	const SVG = "http://www.w3.org/2000/svg";

	let gorunum = { durum: "idle", calisan: 0, slot: 3, bildirim: 0, mesaj: "", kaynak: "dosya" };
	let kisayol = "Ctrl+Alt+Space";
	let sesVar = false;
	let sesEvre = "bos"; // bos | kayit | cevir
	let sesHata = "";

	// --- maskot -----------------------------------------------------------
	let satir = "idle";
	let kare = 0;
	let tur = 0;
	let kareZaman;
	let kayma = 0;
	let kaymaZaman;
	let sonYazi = "";

	const etkinDurum = () => (sesEvre === "kayit" ? "listening" : gorunum.durum);

	function kareCiz() {
		const m = ATLAS.satirlar[satir];
		const boy = ATLAS.kare * OLCEK;
		const sprite = $("sprite");
		sprite.style.backgroundPosition = `${-kare * boy}px ${-m.satir * boy}px`;
		const [dx, dy] = m.kayma[kare] ?? [0, 0];
		const ekran = $("ekran");
		ekran.style.left = `${(ATLAS.ekran.x + dx) * OLCEK}px`;
		ekran.style.top = `${(ATLAS.ekran.y + dy) * OLCEK}px`;
	}

	function kareIlerle() {
		const sure = ATLAS.satirlar[satir].sure;
		kareZaman = setTimeout(() => {
			if (kare + 1 < sure.length) kare += 1;
			else {
				kare = 0;
				tur += 1;
				// "bitti" iki kez zıplar, sonra boşta döngüsüne oturur.
				if (satir === "done" && tur >= 2) satir = "idle";
			}
			kareCiz();
			kareIlerle();
		}, sure[kare]);
	}

	function yaziCiz() {
		const d = etkinDurum();
		const sayfalar = ekranSayfalari(d, gorunum);
		const tum = sayfalar.join(" ");
		if (tum !== sonSayfalar) {
			sonSayfalar = tum;
			sayfa = 0;
			clearInterval(sayfaZaman);
			if (sayfalar.length > 1) {
				sayfaZaman = setInterval(() => {
					sayfa = (sayfa + 1) % sayfalar.length;
					yaziCiz();
				}, SAYFA_MS);
			}
		}
		const yazi = sayfalar[Math.min(sayfa, sayfalar.length - 1)];
		const { w, h } = ATLAS.ekran;
		const ekran = $("ekran");
		ekran.setAttribute("viewBox", `0 0 ${w} ${h}`);
		ekran.setAttribute("width", w * OLCEK);
		ekran.setAttribute("height", h * OLCEK);
		ekran.dataset.yazi = tum;
		ekran.dataset.sayfa = yazi;
		ekran.style.filter = `drop-shadow(0 0 ${OLCEK}px ${RENK[d]}88)`;
		ekran.replaceChildren(
			...pikseller(yazi, w, h, kayma).map(([x, y]) => {
				const r = document.createElementNS(SVG, "rect");
				r.setAttribute("x", x);
				r.setAttribute("y", y);
				r.setAttribute("width", 1);
				r.setAttribute("height", 1);
				r.setAttribute("fill", RENK[d]);
				return r;
			}),
		);
		if (yazi !== sonYazi) {
			sonYazi = yazi;
			kayma = 0;
			clearInterval(kaymaZaman);
			if (kayar(yazi, w)) {
				kaymaZaman = setInterval(() => {
					kayma = (kayma + 1) % donem(yazi, w);
					yaziCiz();
				}, KAYAN_MS);
			}
		}
	}

	function maskotCiz() {
		const d = etkinDurum();
		const kok = $("maskot");
		if (kok.dataset.durum !== d) {
			kok.dataset.durum = d;
			satir = d;
			kare = 0;
			tur = 0;
			clearTimeout(kareZaman);
			kareCiz();
			kareIlerle();
		}
		const ek = [gorunum.mesaj, gorunum.kaynak === "ao" ? "kaynak: AO" : "kaynak: durum.json"].filter(Boolean).join(" · ");
		kok.title = `${ETIKET[d]}${d === "working" ? ` ${gorunum.calisan}/${gorunum.slot}` : ""} — ${ek}`;
		kok.setAttribute("aria-label", `Maskot: ${ETIKET[d]}`);
		yaziCiz();
		const ses = $("sesBtn");
		ses.disabled = !sesVar;
		ses.title = sesVar ? `Ses (${kisayol})` : "Ses kullanılamıyor (whisper-server yanıt vermiyor)";
		ses.setAttribute("aria-pressed", String(sesEvre === "kayit"));
	}

	// --- balon ------------------------------------------------------------
	const balon = Balon.balonOlustur({
		gonder: (metin) => window.maskot.gonder(metin),
		kopyala: (metin) => window.maskot.kopyala(metin),
		degisti: balonCiz,
	});
	let acikti = false;

	function balonCiz(b) {
		$("balon").hidden = !b.acik;
		if (b.acik !== acikti) {
			acikti = b.acik;
			window.maskot.genislet(b.acik);
		}
		const metin = $("metin");
		if (metin.value !== b.metin) metin.value = b.metin;
		const bos = b.metin.trim() === "";
		$("kopyala").disabled = bos;
		$("sil").disabled = bos;
		$("gonder").disabled = bos || b.gonderiliyor;
		$("geri").hidden = !b.geri;
		$("geri").textContent = b.geri;
		const sd = $("sesDurum");
		const yazi =
			sesEvre === "kayit" ? `Dinliyor… bitirmek için ${kisayol} ya da mikrofon` : sesEvre === "cevir" ? "Yazıya çevriliyor…" : sesHata ? `Ses hatası: ${sesHata}` : "";
		sd.hidden = !yazi;
		sd.textContent = yazi;
	}

	$("notBtn").addEventListener("click", () => {
		balon.ac();
		$("metin").focus();
	});
	$("kapat").addEventListener("click", () => balon.kapat());
	$("metin").addEventListener("input", (e) => balon.duzenle(e.currentTarget.value));
	$("kopyala").addEventListener("click", () => void balon.kopyala());
	$("duzenle").addEventListener("click", () => $("metin").focus());
	$("sil").addEventListener("click", () => balon.sil());
	$("gonder").addEventListener("click", () => void balon.gonder());

	// --- ses --------------------------------------------------------------
	const kayit = Kayit.kaydedici();
	const sesCiz = () => {
		maskotCiz();
		balonCiz(balon.durum());
	};

	async function sesAcKapa() {
		if (kayit.kayitta) {
			sesEvre = "cevir";
			sesCiz();
			try {
				const wav = await kayit.dur();
				if (wav) balon.dikteEkle(await window.maskot.yaziyaCevir(wav));
				sesHata = "";
			} catch (e) {
				sesHata = e?.message ?? String(e);
			}
			sesEvre = "bos";
			sesCiz();
			return;
		}
		if (!sesVar) return;
		sesHata = "";
		sesEvre = "kayit";
		balon.ac();
		sesCiz();
		kayit.baslat().catch((e) => {
			sesHata = e?.message ?? String(e);
			sesEvre = "bos";
			sesCiz();
		});
	}

	$("sesBtn").addEventListener("click", () => void sesAcKapa());

	// --- köprü ------------------------------------------------------------
	window.maskot.onDurum((g) => {
		gorunum = g;
		maskotCiz();
	});
	window.maskot.onSes((var_) => {
		sesVar = var_;
		maskotCiz();
	});
	window.maskot.onKisayol(() => void sesAcKapa());
	window.maskot.ilk().then((ilk) => {
		if (!ilk) return;
		if (ilk.gorunum) gorunum = ilk.gorunum;
		sesVar = ilk.ses;
		kisayol = ilk.kisayol.replace("Control", "Ctrl");
		maskotCiz();
	});
	maskotCiz();
	balonCiz(balon.durum());
})();
