// <SesButonu onMetin={(metin) => ...} sunucu="http://127.0.0.1:PORT" />
// Tıkla: kaydı başlat/durdur. Ctrl+Space basılı tut: bas-konuş.
// Metni yalnız onMetin'e verir; hiçbir şeyi otomatik göndermez. React dışında bağımlılık yok.
import { useEffect, useRef, useState } from "react";
import "./ses-kayit.js";

const { SesKaydedici, basKonusBagla } = globalThis.SesKayit;

export default function SesButonu({ onMetin, sunucu = "http://127.0.0.1:8178", kisayol = true, onHata }) {
  const [durum, setDurum] = useState("hazir"); // hazir | kayit | isleniyor
  const [hata, setHata] = useState("");
  const kaydedici = useRef(null);
  if (!kaydedici.current) kaydedici.current = new SesKaydedici();
  const son = useRef({ onMetin, onHata, sunucu });
  son.current = { onMetin, onHata, sunucu };

  const basla = () => {
    if (kaydedici.current.kaydediyor) return;
    setHata("");
    setDurum("kayit");
    kaydedici.current.baslat().catch(hataVer);
  };

  const birak = async () => {
    if (!kaydedici.current.kaydediyor) return;
    setDurum("isleniyor");
    try {
      const metin = await kaydedici.current.bitir(son.current.sunucu);
      if (metin) son.current.onMetin?.(metin);
      setDurum("hazir");
    } catch (e) {
      hataVer(e);
    }
  };

  function hataVer(e) {
    setDurum("hazir");
    setHata(e?.message || String(e));
    son.current.onHata?.(e);
  }

  useEffect(() => {
    if (!kisayol) return undefined;
    return basKonusBagla(window, { basla, birak });
  }, [kisayol]);

  const etiket = { hazir: "🎤", kayit: "⏺", isleniyor: "…" }[durum];
  return (
    <button
      type="button"
      className={"ses-butonu ses-" + durum}
      disabled={durum === "isleniyor"}
      onClick={() => (durum === "kayit" ? birak() : basla())}
      title={hata || "Konuş (tıkla ya da Ctrl+Space basılı tut)"}
      aria-label={durum === "kayit" ? "Kaydı bitir" : "Sesle yaz"}
      aria-pressed={durum === "kayit"}
    >
      {etiket}
    </button>
  );
}
