// Maskot widget: çerçevesiz, şeffaf, isteğe bağlı her zaman üstte Electron penceresi + tepsi.
const path = require("node:path");
const { app, BrowserWindow, clipboard, globalShortcut, ipcMain, Menu, nativeImage, screen, session, Tray } = require("electron");
const geo = require("./lib/geometry");
const { veriKlasoru } = require("./lib/dosya");
const { ayarOku, tercihOku, tercihYaz } = require("./lib/ayar");
const { kaynakOlustur } = require("./lib/kaynak");
const { konumYoneticisi } = require("./lib/konum");
const { gonder } = require("./lib/gonder");
const { sesHazir, yaziyaCevir } = require("./lib/ses");
const sesSunucu = require("./lib/sesSunucu");

const KLASOR = veriKlasoru();
const YOKLAMA_MS = 1500;
const SES_YOKLAMA_MS = 10_000;

if (!app.requestSingleInstanceLock()) {
	app.quit();
} else {
	app.whenReady().then(baslat);
}

function baslat() {
	const ayar = ayarOku(KLASOR);
	let tercih = tercihOku(KLASOR);
	let pencere = null;
	let tepsi = null;
	let cikiyor = false;
	let sonGorunum = null;
	let sesVar = false;
	let sesSurec = null;
	let sesBaslatmaDenendi = false;

	const tercihKaydet = (yama) => {
		tercih = { ...tercih, ...yama };
		tercihYaz(KLASOR, tercih);
	};
	const konum = konumYoneticisi({ tercih: () => tercih, kaydet: (k) => tercihKaydet(k) });
	const alanlar = () => screen.getAllDisplays().map((d) => d.workArea);
	const canli = () => pencere && !pencere.isDestroyed();
	const gonderRenderer = (kanal, veri) => canli() && pencere.webContents.send(kanal, veri);

	pencere = new BrowserWindow({
		...konum.baslangic(alanlar(), screen.getPrimaryDisplay().workArea),
		frame: false,
		transparent: true,
		backgroundColor: "#00000000",
		resizable: false,
		maximizable: false,
		minimizable: false,
		fullscreenable: false,
		skipTaskbar: true,
		hasShadow: false,
		alwaysOnTop: tercih.ustte,
		show: false,
		title: "Maskot",
		webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, nodeIntegration: false, sandbox: true },
	});
	if (tercih.ustte) pencere.setAlwaysOnTop(true, "floating");
	pencere.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
	pencere.webContents.on("will-navigate", (e) => e.preventDefault());
	pencere.on("move", () => konum.tasindi(pencere.getBounds()));
	pencere.on("close", (e) => {
		if (cikiyor) return;
		e.preventDefault(); // Alt+F4 gizler; çıkış tepsiden.
		gorunurYap(false);
	});
	pencere.once("ready-to-show", () => tercih.gorunur && pencere.showInactive());
	pencere.loadFile(path.join(__dirname, "renderer", "index.html"));

	// Mikrofon izni yalnız bu pencereye, yalnız ses için.
	session.defaultSession.setPermissionRequestHandler((wc, izin, cb, detay) =>
		cb(canli() && wc === pencere.webContents && izin === "media" && (detay.mediaTypes ?? []).every((t) => t === "audio")),
	);

	function gorunurYap(deger) {
		tercihKaydet({ gorunur: deger });
		if (!canli()) return;
		if (deger) pencere.showInactive();
		else pencere.hide();
		tepsiMenusu();
	}

	function ustteYap(deger) {
		tercihKaydet({ ustte: deger });
		if (canli()) pencere.setAlwaysOnTop(deger, "floating");
		tepsiMenusu();
	}

	function acilistaBaslatYap(deger) {
		tercihKaydet({ acilistaBaslat: deger });
		try {
			app.setLoginItemSettings({ openAtLogin: deger, path: process.execPath });
		} catch {
			// paketlenmemiş geliştirme ortamında (electron.exe ile çalışırken) görmezden gel
		}
		tepsiMenusu();
	}

	function konumuSifirla() {
		if (!canli()) return;
		const b = pencere.getBounds();
		// Sağ-alt köşe varsayılan yere; balon açıksa boyut korunur. "move" yeni konumu kaydeder.
		pencere.setBounds(geo.sagAltaSabitle(geo.varsayilanKonum(screen.getPrimaryDisplay().workArea), b));
	}

	function tepsiMenusu() {
		tepsi?.setContextMenu(
			Menu.buildFromTemplate([
				{ label: "Maskotu göster", type: "checkbox", checked: tercih.gorunur, click: (m) => gorunurYap(m.checked) },
				{ label: "Her zaman üstte", type: "checkbox", checked: tercih.ustte, click: (m) => ustteYap(m.checked) },
				{ label: "Windows açılışında başlat", type: "checkbox", checked: !!tercih.acilistaBaslat, click: (m) => acilistaBaslatYap(m.checked) },
				{ label: "Konumu sıfırla", click: konumuSifirla },
				{ type: "separator" },
				{ label: "Çık", click: () => app.quit() },
			]),
		);
	}

	// Tepsi simgesi: atlasın ilk karesi (ayrı görsel dosyası yok).
	const atlas = nativeImage.createFromPath(path.join(__dirname, "renderer", "atlas.png"));
	tepsi = new Tray(atlas.crop({ x: 0, y: 0, width: 48, height: 48 }).resize({ width: 16, height: 16, quality: "best" }));
	tepsi.setToolTip("Maskot");
	tepsi.on("click", () => gorunurYap(!tercih.gorunur));
	tepsiMenusu();

	// Durum yoklaması.
	const kaynak = kaynakOlustur({
		klasor: KLASOR,
		ayar,
		yayinla: (g) => {
			sonGorunum = g;
			gonderRenderer("maskot:durum", g);
			tepsi?.setToolTip(`Maskot — ${g.durum}${g.durum === "working" ? ` ${g.calisan}/${g.slot}` : ""} (${g.kaynak})`);
		},
	});
	const yoklaDongu = () => kaynak.yokla().finally(() => setTimeout(yoklaDongu, YOKLAMA_MS));
	yoklaDongu();

	// moduller/ses yanındaysa (geliştirme ağacı) whisper-server'ı gizlice kendisi başlatır; yoksa
	// ya da zaten çalışıyorsa dokunmaz. Paketlenmiş kurulumda moduller/ses bulunmaz: no-op.
	const sesOzBaslatmaDene = async () => {
		if (sesBaslatmaDenendi || (await sesHazir(ayar.ses.url))) return;
		sesBaslatmaDenendi = true;
		sesSurec = sesSunucu.baslat(ayar.ses.url);
	};
	const sesDongu = async () => {
		const simdi = await sesHazir(ayar.ses.url);
		if (simdi !== sesVar) {
			sesVar = simdi;
			gonderRenderer("maskot:ses", sesVar);
		}
		if (!simdi) await sesOzBaslatmaDene();
		setTimeout(sesDongu, SES_YOKLAMA_MS);
	};
	sesDongu();

	// Bas-konuş: Ctrl+Alt+Space aç/kapa. ORKESTRA-TODO: basılı tutma için uiohook-napi (Orkestra'da var) eklenmedi.
	if (ayar.kisayol) globalShortcut.register(ayar.kisayol, () => gonderRenderer("maskot:kisayol", "toggle"));

	const bizden = (e) => canli() && e.sender === pencere.webContents;
	ipcMain.handle("maskot:ilk", (e) => (bizden(e) ? { gorunum: sonGorunum, ses: sesVar, kisayol: ayar.kisayol } : null));
	ipcMain.on("maskot:genislet", (e, deger) => {
		if (!bizden(e) || typeof deger !== "boolean") return;
		const yeni = konum.genislet(deger, pencere.getBounds(), alanlar());
		if (yeni) pencere.setBounds(yeni);
	});
	ipcMain.handle("maskot:yaziyaCevir", async (e, wav) => {
		if (!bizden(e) || !(wav instanceof Uint8Array)) throw new Error("geçersiz ses");
		return yaziyaCevir(ayar.ses.url, wav, ayar.ses.dil);
	});
	ipcMain.handle("maskot:kopyala", (e, metin) => {
		if (bizden(e) && typeof metin === "string") clipboard.writeText(metin);
	});
	// Tek dışa çıkış: renderer bunu yalnız Gönder düğmesinden çağırır.
	ipcMain.handle("maskot:gonder", (e, metin) => {
		if (!bizden(e) || typeof metin !== "string") throw new Error("geçersiz");
		return gonder(metin, ayar, { panoyaYaz: (t) => clipboard.writeText(t) });
	});

	// Monitör söküldü / çözünürlük değişti: pencereyi ekrana geri çek.
	const yenidenKenetle = () => {
		if (!canli()) return;
		pencere.setBounds(geo.ekranaKenetle(pencere.getBounds(), alanlar()));
	};
	screen.on("display-removed", yenidenKenetle);
	screen.on("display-metrics-changed", yenidenKenetle);

	app.on("before-quit", () => {
		cikiyor = true;
		if (canli()) konum.bosalt(pencere.getBounds());
		globalShortcut.unregisterAll();
		sesSunucu.durdur(sesSurec); // widget'ın kendi başlattığı whisper-server varsa kapat
	});
	app.on("second-instance", () => gorunurYap(true));
	app.on("window-all-closed", () => app.quit());
}
