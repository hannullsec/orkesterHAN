// Maskot ekranındaki Türkçe durum yazısı (Orkestra mascot-screen.ts). 3x5 piksel yazı tipi;
// İ noktası, Ö/Ü noktaları, Ğ şapkası, Ç/Ş çengeli bir satır üstte/altta: hücre 3x7.
// Durum yazısı en çok 5 harflik sayfalardır, sırayla gösterilir; sığmayan yazı yine kayar. Tarayıcıda window.Ekran, Node'da module.exports.
(function (kok, kur) {
	const m = kur();
	if (typeof module === "object" && module.exports) module.exports = m;
	else kok.Ekran = m;
})(globalThis, function () {
	const C = "011100100100011";
	const G = "011100101101011";
	const I = "111010010010111";
	const O = "010101101101010";
	const S = "011100010001110";
	const U = "101101101101111";

	const FONT = {
		0: { body: "111101101101111" }, 1: { body: "010110010010111" }, 2: { body: "111001111100111" },
		3: { body: "111001011001111" }, 4: { body: "101101111001001" }, 5: { body: "111100111001111" },
		6: { body: "111100111101111" }, 7: { body: "111001001010010" }, 8: { body: "111101111101111" },
		9: { body: "111101111001111" },
		A: { body: "010101111101101" }, B: { body: "110101110101110" }, C: { body: C }, Ç: { body: C, bottom: "010" },
		D: { body: "110101101101110" }, E: { body: "111100110100111" }, F: { body: "111100110100100" }, G: { body: G }, Ğ: { body: G, top: "111" },
		H: { body: "101101111101101" }, I: { body: I }, İ: { body: I, top: "010" }, K: { body: "101101110101101" },
		L: { body: "100100100100111" }, M: { body: "101111101101101" }, N: { body: "110101101101101" },
		O: { body: O }, Ö: { body: O, top: "101" }, P: { body: "110101110100100" }, R: { body: "110101110101101" },
		S: { body: S }, Ş: { body: S, bottom: "010" }, T: { body: "111010010010010" }, U: { body: U },
		Ü: { body: U, top: "101" }, V: { body: "101101101101010" }, Y: { body: "101101010010010" },
		Z: { body: "111001010100111" },
		"?": { body: "111001011000010" }, "!": { body: "010010010000010" }, "/": { body: "001001010100100" },
		"+": { body: "000010111010000" }, " ": { body: "000000000000000" },
	};

	/** Ekrana kaymadan sığan en uzun sayfa: 5 harf (22 px). */
	const SAYFA_EN_COK = 5;

	/**
	 * Durum başına kısa Türkçe sayfalar; her sayfa ekrana sığar. Sayılı durumlar kelime ile sayıyı
	 * sırayla gösterir ("ÇALIŞIYOR 2/3" kayarken çoğu an yarım görünüyordu). Tam ad ipucunda kalır.
	 */
	function ekranSayfalari(durum, g) {
		switch (durum) {
			case "working":
				return ["AKTİF", `${g.calisan}/${g.slot}`];
			case "done":
				return ["BİTTİ"];
			case "error":
				return ["HATA"];
			case "quota":
				return ["KOTA"];
			case "listening":
				return ["KAYIT"];
			case "notification":
				return g.bildirim > 0 ? ["YENİ", g.bildirim > 9 ? "9+" : String(g.bildirim)] : ["YENİ"];
			default:
				return ["HAZIR"];
		}
	}

	/** Sayfaların birleşimi, ör. "AKTİF 2/3". */
	function ekranYazisi(durum, g) {
		return ekranSayfalari(durum, g).join(" ");
	}

	const HUCRE = 4; // 3 px harf + 1 px boşluk
	const HUCRE_Y = 7;

	const genislik = (yazi) => Math.max(0, Array.from(yazi).length * HUCRE - 1);
	const kayar = (yazi, w) => genislik(yazi) > w;
	const donem = (yazi, w) => genislik(yazi) + w;

	/** w x h ekranda yazının pikselleri. Sığan ortalanır; uzun yazı sağdan girip `kayma` kadar sola gider. */
	function pikseller(yazi, w, h, kayma = 0) {
		const harfler = Array.from(yazi.toLocaleUpperCase("tr-TR"));
		const yw = genislik(yazi);
		const x0 = yw <= w ? Math.floor((w - yw) / 2) : w - (kayma % donem(yazi, w));
		const y0 = Math.floor((h - HUCRE_Y) / 2);
		const sonuc = [];
		const koy = (x, y) => {
			if (x >= 0 && x < w && y >= 0 && y < h) sonuc.push([x, y]);
		};
		harfler.forEach((harf, i) => {
			const g = FONT[harf] ?? FONT["?"];
			const sol = x0 + i * HUCRE;
			for (let b = 0; b < 3; b++) {
				if (g.top?.[b] === "1") koy(sol + b, y0);
				if (g.bottom?.[b] === "1") koy(sol + b, y0 + 6);
			}
			for (let b = 0; b < 15; b++) if (g.body[b] === "1") koy(sol + (b % 3), y0 + 1 + Math.floor(b / 3));
		});
		return sonuc;
	}

	/** assets/mascot/atlas.png düzeni: 48 px kare, 4 sütun, durum başına bir satır. */
	const ATLAS = {
		kare: 48,
		sutun: 4,
		ekran: { x: 13, y: 14, w: 22, h: 13 },
		satirlar: {
			idle: { satir: 0, sure: [500, 500, 500, 150], kayma: [[0, 0], [0, 1], [0, 0], [0, 0]] },
			working: { satir: 1, sure: [150, 150, 150, 150], kayma: [[0, 0], [0, 1], [0, 0], [0, 1]] },
			done: { satir: 2, sure: [110, 140, 180, 220], kayma: [[0, 2], [0, -2], [0, -2], [0, 0]] },
			error: { satir: 3, sure: [90, 90, 250], kayma: [[-1, 0], [1, 0], [0, 0]] },
			quota: { satir: 4, sure: [900, 900], kayma: [[0, 2], [0, 2]] },
			listening: { satir: 5, sure: [200, 200, 260], kayma: [[0, 0], [0, 0], [0, 0]] },
			notification: { satir: 6, sure: [140, 140, 140, 140], kayma: [[0, 0], [0, 0], [0, 0], [0, 0]] },
		},
	};

	const RENK = {
		idle: "#00ff41",
		working: "#6abe30",
		done: "#6abe30",
		error: "#d95763",
		quota: "#df7126",
		listening: "#b46ef0",
		notification: "#fbf236",
	};

	return { FONT, ATLAS, RENK, SAYFA_EN_COK, ekranSayfalari, ekranYazisi, genislik, kayar, donem, pikseller };
});
