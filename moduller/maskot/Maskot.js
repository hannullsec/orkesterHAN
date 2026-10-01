/* Maskot — bağımlılıksız React bileşeni (yalnızca React gerekir, JSX/derleme yok).
 * Kullanım: <Maskot durum="calisiyor" isciSayisi={2} />
 * Durumlar: bosta | calisiyor | bitti | hata | kota | dinliyor | bildirim
 * Sprite atlas.png'den (gen_atlas.py) gelir; ekran yazısı HTML/SVG katmanıdır.
 */
(function (kok) {
  "use strict";
  var React = kok.React || (typeof require === "function" ? require("react") : null);
  var h = React.createElement;

  // 3x5 piksel yazı tipi
  var FONT = {
    "0": "111101101101111", "1": "010110010010111", "2": "111001111100111",
    "3": "111001011001111", "4": "101101111001001", "5": "111100111001111",
    "6": "111100111101111", "7": "111001001010010", "8": "111101111101111",
    "9": "111101111001111", A: "010101111101101", C: "111100100100111",
    E: "111100110100111", K: "101101110101101", L: "100100100100111",
    M: "101111101101101", N: "101111111101101", O: "010101101101010",
    R: "110101110101101", T: "111010010010010", U: "101101101101111",
    "?": "111001011000010", "!": "010010010000010", "/": "001001010100100",
    "+": "000010111010000", ":": "000010000010000", " ": "000000000000000",
  };

  var DURUM = {
    bosta: { renk: "#5fcde4", yazi: function () { return "NULL"; } },
    calisiyor: { renk: "#6abe30", yazi: function (p) { return p.isciSayisi + "/" + p.slotSayisi; } },
    bitti: { renk: "#6abe30", yazi: function () { return "OK"; } },
    hata: { renk: "#d95763", yazi: function () { return "ERR"; } },
    kota: { renk: "#df7126", yazi: function () { return "KOTA"; } },
    dinliyor: { renk: "#b46ef0", yazi: null },
    bildirim: { renk: "#fbf236", yazi: function (p) { return "!" + (p.bildirimSayisi > 9 ? "9+" : p.bildirimSayisi || ""); } },
  };

  function pikseller(metin, gen, yuk) {
    var harfler = String(metin).toUpperCase().split("");
    var toplam = harfler.length * 4 - 1;
    var x0 = Math.floor((gen - toplam) / 2), y0 = Math.floor((yuk - 5) / 2);
    var out = [];
    harfler.forEach(function (c, i) {
      var g = FONT[c] || FONT["?"];
      for (var j = 0; j < 15; j++) {
        if (g[j] === "1") out.push([x0 + i * 4 + (j % 3), y0 + Math.floor(j / 3)]);
      }
    });
    return out;
  }

  function esitleyici(kare, gen, yuk) {
    // ses dinlerken ekranda zıplayan çubuklar
    var desen = [[1, 3, 5, 3, 1], [3, 5, 2, 5, 3], [2, 4, 5, 4, 2]][kare % 3];
    var out = [], x0 = Math.floor((gen - 9) / 2), taban = Math.floor(yuk / 2) + 3;
    desen.forEach(function (boy, i) {
      for (var y = 0; y < boy; y++) out.push([x0 + i * 2, taban - y]);
    });
    return out;
  }

  function Ekran(props) {
    var e = props.ekran;
    var noktalar = props.metin == null ? esitleyici(props.kare, e.w, e.h) : pikseller(props.metin, e.w, e.h);
    return h("svg", {
      viewBox: "0 0 " + e.w + " " + e.h, width: e.w * props.olcek, height: e.h * props.olcek,
      shapeRendering: "crispEdges", "aria-hidden": true,
      style: { position: "absolute", left: (e.x + props.ofset.dx) * props.olcek,
        top: (e.y + props.ofset.dy) * props.olcek, pointerEvents: "none",
        filter: "drop-shadow(0 0 " + props.olcek + "px " + props.renk + "88)" },
    }, noktalar.map(function (p, i) {
      return h("rect", { key: i, x: p[0], y: p[1], width: 1, height: 1, fill: props.renk });
    }));
  }

  var IKON = {
    yeni: "M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4",
    ses: "M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3",
    bildirim: "M6 16V11a6 6 0 0 1 12 0v5l2 2H4l2-2zM10 21h4",
  };

  function Buton(props) {
    return h("button", {
      type: "button", title: props.etiket, "aria-label": props.etiket,
      "aria-pressed": props.basili == null ? undefined : !!props.basili, onClick: props.onClick,
      style: { position: "relative", width: 36, height: 32, border: 0, borderRadius: 10, cursor: "pointer",
        display: "grid", placeItems: "center", color: props.basili ? "#1a1c2c" : "#e8e4d8",
        background: props.basili ? "#b46ef0" : "transparent" },
    },
    h("svg", { viewBox: "0 0 24 24", width: 18, height: 18, fill: "none", stroke: "currentColor",
      strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" }, h("path", { d: IKON[props.ikon] })),
    props.rozet ? h("span", { style: { position: "absolute", top: 1, right: 2, minWidth: 15, height: 15,
      padding: "0 3px", borderRadius: 8, background: "#3b82f6", color: "#fff", font: "bold 10px/15px sans-serif",
      boxSizing: "border-box" } }, props.rozet > 9 ? "9+" : props.rozet) : null);
  }

  function Maskot(props) {
    var atlas = props.atlas || kok.MASKOT_ATLAS;
    var durum = DURUM[props.durum] ? props.durum : "bosta";
    var olcek = props.olcek || 4;
    var p = { isciSayisi: props.isciSayisi || 0, slotSayisi: props.slotSayisi || 3,
      bildirimSayisi: props.bildirimSayisi || 0 };

    // "bitti" iki tur zıplar, sonra boşta animasyonuna döner (yazı OK kalır)
    var s1 = React.useState(durum), anim = s1[0], setAnim = s1[1];
    var s2 = React.useState(0), kare = s2[0], setKare = s2[1];
    var tur = React.useRef(0);
    React.useEffect(function () { setAnim(durum); setKare(0); tur.current = 0; }, [durum]);

    var satir = atlas.durumlar[anim] || atlas.durumlar.bosta;
    var k = kare % satir.sureler.length;
    React.useEffect(function () {
      var t = setTimeout(function () {
        if (k + 1 < satir.sureler.length) return setKare(k + 1);
        tur.current += 1;
        if (anim === "bitti" && tur.current >= 2) setAnim("bosta");
        setKare(0);
      }, satir.sureler[k]);
      return function () { clearTimeout(t); };
    }, [anim, k]);

    var boyut = atlas.kare * olcek;
    var d = DURUM[durum];
    var ipucu = durum === "kota" && props.kotaSifirlanma ? "Kota sıfırlanma: " + props.kotaSifirlanma
      : atlas.durumlar[durum].ad;

    return h("div", { className: "maskot", "data-durum": durum,
      style: { display: "inline-flex", flexDirection: "column", alignItems: "center", gap: 8 } },
      h("div", { role: "img", "aria-label": "Maskot: " + atlas.durumlar[durum].ad, title: ipucu,
        style: { position: "relative", width: boyut, height: boyut } },
        h("div", { style: { width: boyut, height: boyut, imageRendering: "pixelated",
          backgroundImage: "url(" + (props.resimYolu || atlas.resim) + ")", backgroundRepeat: "no-repeat",
          backgroundSize: atlas.kare * atlas.sutun * olcek + "px auto",
          backgroundPosition: -k * boyut + "px " + -satir.satir * boyut + "px" } }),
        h(Ekran, { ekran: atlas.ekran, ofset: satir.ekranOfset[k], olcek: olcek, renk: d.renk, kare: k,
          metin: d.yazi ? d.yazi(p) : null })),
      h("div", { style: { display: "flex", gap: 2, padding: 4, borderRadius: 14, background: "#1f2430",
        boxShadow: "0 2px 8px #0006" } },
        h(Buton, { ikon: "yeni", etiket: "Yeni görev", onClick: props.onYeniGorev }),
        h(Buton, { ikon: "ses", etiket: "Ses ile yaz", basili: durum === "dinliyor", onClick: props.onSes }),
        h(Buton, { ikon: "bildirim", etiket: "Bildirimler", rozet: p.bildirimSayisi, onClick: props.onBildirim })));
  }

  Maskot.DURUMLAR = Object.keys(DURUM);
  kok.Maskot = Maskot;
  if (typeof module === "object" && module.exports) module.exports = Maskot;
})(typeof window !== "undefined" ? window : globalThis);
