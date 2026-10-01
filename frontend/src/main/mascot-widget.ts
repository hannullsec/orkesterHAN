import { existsSync } from "node:fs";
import path from "node:path";
import {
	app,
	BrowserWindow,
	globalShortcut,
	ipcMain,
	Menu,
	nativeImage,
	screen,
	Tray,
	type IpcMainEvent,
	type IpcMainInvokeEvent,
	type WebContents,
} from "electron";
import {
	coerceMascotWidgetPrefs,
	MASCOT_WIDGET_CHANNELS,
	MASCOT_WIDGET_QUERY,
	MASCOT_WIDGET_QUERY_VALUE,
	PUSH_TO_TALK_ACCELERATOR,
	type MascotWidgetPrefs,
	type MascotWidgetState,
} from "../shared/mascot-widget";
import {
	anchorBottomRight,
	clampToWorkAreas,
	compactOrigin,
	defaultCompactRect,
	WIDGET_COMPACT_SIZE,
	WIDGET_EXPANDED_SIZE,
	type Rect,
} from "./mascot-widget-geometry";
import { readMascotWidgetPrefs, removeStaleMascotWidgetTemps, writeMascotWidgetPrefs } from "./mascot-widget-prefs";
import { loadUiohook, startPushToTalk, type PushToTalk } from "./push-to-talk";

// orkesterHAN desktop mascot: a frameless, transparent, optionally always-on-top
// window that loads the same renderer with `?widget=mascot`. It outlives the
// main window (tray keeps the app running) and remembers where it was dragged.

export type MascotWidgetOptions = {
	stateDir: string;
	rendererUrl: string;
	preload: string;
	icon?: string;
	/** Opens or focuses the main orkesterHAN window. */
	openMain: () => void;
	/** Whether the app's own (macOS dev) tray already exists. */
	hasAppTray: boolean;
	isQuitting: () => boolean;
	/** The main window's shell; only it may ask the widget to dictate. */
	isTrustedShell: (contents: WebContents) => boolean;
	log?: (message: string) => void;
};

export type MascotWidgetController = {
	isWidgetContents: (contents: WebContents) => boolean;
	/** True while the widget is enabled, so closing the main window keeps the app in the tray. */
	keepsAppAlive: () => boolean;
	dispose: () => void;
};

const TRAY_LABELS = {
	show: "Maskotu göster",
	alwaysOnTop: "Her zaman üstte",
	openMain: "orkesterHAN'ı aç",
	quit: "Çık",
	tooltip: "orkesterHAN maskotu",
};

function widgetUrl(rendererUrl: string): string {
	const url = new URL(rendererUrl);
	url.searchParams.set(MASCOT_WIDGET_QUERY, MASCOT_WIDGET_QUERY_VALUE);
	return url.toString();
}

function workAreas(): Rect[] {
	return screen.getAllDisplays().map((display) => display.workArea);
}

export async function createMascotWidget(options: MascotWidgetOptions): Promise<MascotWidgetController> {
	await removeStaleMascotWidgetTemps(options.stateDir);
	let prefs = await readMascotWidgetPrefs(options.stateDir);
	// D5: what the user chose (tray, settings). A window close that is not a
	// quit (Alt+F4, or an OS/driver close the app did not see as quitting) only
	// hides the widget for this run; it must not silently save enabled:false.
	let savedEnabled = prefs.enabled;
	let window: BrowserWindow | null = null;
	let expanded = false;
	let tray: Tray | null = null;
	let saveTimer: ReturnType<typeof setTimeout> | undefined;
	// The OS may round the compact size (e.g. 125% DPI); remember what it really
	// was so the saved origin does not drift a few pixels on every launch.
	let compactSize = { ...WIDGET_COMPACT_SIZE };
	const currentOrigin = (bounds: Rect) => {
		if (!expanded) {
			compactSize = { width: bounds.width, height: bounds.height };
			return { x: bounds.x, y: bounds.y };
		}
		return compactOrigin(bounds, compactSize);
	};

	const pushToTalk: PushToTalk = startPushToTalk({
		loadHook: loadUiohook,
		registerShortcut: (accelerator, callback) => globalShortcut.register(accelerator, callback),
		unregisterShortcut: (accelerator) => globalShortcut.unregister(accelerator),
		accelerator: PUSH_TO_TALK_ACCELERATOR,
		emit: (event) => {
			if (!prefs.enabled || !window || window.isDestroyed()) return;
			window.webContents.send(MASCOT_WIDGET_CHANNELS.pushToTalk, event);
		},
		log: options.log,
	});

	const state = (): MascotWidgetState => ({ ...prefs, pushToTalk: pushToTalk.mode, shortcut: PUSH_TO_TALK_ACCELERATOR });

	const broadcast = () => {
		const next = state();
		for (const contents of BrowserWindow.getAllWindows().flatMap((w) => (w.isDestroyed() ? [] : [w.webContents]))) {
			contents.send(MASCOT_WIDGET_CHANNELS.state, next);
		}
		renderTray();
	};

	const persist = () => {
		void writeMascotWidgetPrefs(options.stateDir, { ...prefs, enabled: savedEnabled }).catch((error) => options.log?.(`mascot widget save failed: ${String(error)}`));
	};

	const compactRect = (): Rect => {
		const primary = screen.getPrimaryDisplay().workArea;
		const saved =
			prefs.x !== undefined && prefs.y !== undefined
				? { x: prefs.x, y: prefs.y, ...WIDGET_COMPACT_SIZE }
				: defaultCompactRect(primary);
		return clampToWorkAreas(saved, workAreas());
	};

	const applyBounds = (bounds: Rect) => {
		if (!window || window.isDestroyed()) return;
		window.setBounds(clampToWorkAreas(bounds, workAreas()));
	};

	const rememberPosition = () => {
		if (!window || window.isDestroyed()) return;
		const origin = currentOrigin(window.getBounds());
		prefs = { ...prefs, ...origin };
		clearTimeout(saveTimer);
		saveTimer = setTimeout(persist, 300);
	};

	const createWindow = () => {
		const bounds = compactRect();
		const win = new BrowserWindow({
			...bounds,
			frame: false,
			transparent: true,
			backgroundColor: "#00000000",
			resizable: false,
			maximizable: false,
			minimizable: false,
			fullscreenable: false,
			skipTaskbar: true,
			hasShadow: false,
			alwaysOnTop: prefs.alwaysOnTop,
			show: false,
			title: TRAY_LABELS.tooltip,
			icon: options.icon,
			webPreferences: { preload: options.preload, contextIsolation: true, nodeIntegration: false, sandbox: true },
		});
		if (prefs.alwaysOnTop) win.setAlwaysOnTop(true, "floating");
		win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
		win.webContents.on("will-navigate", (event) => event.preventDefault());
		win.on("move", rememberPosition);
		win.on("close", (event) => {
			if (options.isQuitting()) return;
			// Alt+F4 / close hides the widget instead of destroying it, for this run only.
			event.preventDefault();
			options.log?.("mascot widget hidden by a window close (not saved; tray brings it back)");
			setPrefs({ enabled: false }, { save: false });
		});
		win.on("closed", () => {
			if (window === win) window = null;
		});
		win.once("ready-to-show", () => {
			if (prefs.enabled) win.showInactive();
		});
		void win.loadURL(widgetUrl(options.rendererUrl));
		window = win;
	};

	const setPrefs = (patch: Partial<MascotWidgetPrefs>, { save = true }: { save?: boolean } = {}) => {
		prefs = coerceMascotWidgetPrefs({ ...prefs, ...patch });
		if (save && patch.enabled !== undefined && patch.enabled !== savedEnabled) {
			options.log?.(`mascot widget ${patch.enabled ? "enabled" : "disabled"} by the user`);
			savedEnabled = patch.enabled;
		}
		persist();
		if (prefs.enabled) {
			if (!window || window.isDestroyed()) createWindow();
			else {
				window.setAlwaysOnTop(prefs.alwaysOnTop, "floating");
				if (!window.isVisible()) window.showInactive();
			}
		} else if (window && !window.isDestroyed()) {
			window.hide();
		}
		window?.setAlwaysOnTop(prefs.alwaysOnTop, "floating");
		broadcast();
	};

	function renderTray() {
		if (!tray) return;
		tray.setContextMenu(
			Menu.buildFromTemplate([
				{ label: TRAY_LABELS.show, type: "checkbox", checked: prefs.enabled, click: (item) => setPrefs({ enabled: item.checked }) },
				{ label: TRAY_LABELS.alwaysOnTop, type: "checkbox", checked: prefs.alwaysOnTop, click: (item) => setPrefs({ alwaysOnTop: item.checked }) },
				{ type: "separator" },
				{ label: TRAY_LABELS.openMain, click: () => options.openMain() },
				{ label: TRAY_LABELS.quit, click: () => app.quit() },
			]),
		);
	}

	if (!options.hasAppTray) {
		const iconPath = app.isPackaged
			? path.join(process.resourcesPath, "trayIconTemplate.png")
			: path.join(__dirname, "../../assets/trayIconTemplate.png");
		const fallback = options.icon && existsSync(options.icon) ? options.icon : undefined;
		const source = existsSync(iconPath) ? iconPath : fallback;
		if (source) {
			tray = new Tray(nativeImage.createFromPath(source));
			tray.setToolTip(TRAY_LABELS.tooltip);
			tray.on("click", () => setPrefs({ enabled: !prefs.enabled }));
			renderTray();
		}
	}

	const fromWidget = (event: IpcMainEvent | IpcMainInvokeEvent) =>
		window !== null && !window.isDestroyed() && event.sender === window.webContents;

	ipcMain.handle(MASCOT_WIDGET_CHANNELS.getState, () => state());
	ipcMain.handle(MASCOT_WIDGET_CHANNELS.setPrefs, (_event, patch: unknown) => {
		const record = (typeof patch === "object" && patch !== null ? patch : {}) as Record<string, unknown>;
		const next: Partial<MascotWidgetPrefs> = {};
		if (typeof record.enabled === "boolean") next.enabled = record.enabled;
		if (typeof record.alwaysOnTop === "boolean") next.alwaysOnTop = record.alwaysOnTop;
		setPrefs(next);
		return state();
	});
	ipcMain.on(MASCOT_WIDGET_CHANNELS.setExpanded, (event, value: unknown) => {
		if (!fromWidget(event) || !window || typeof value !== "boolean" || value === expanded) return;
		if (value) compactSize = { width: window.getBounds().width, height: window.getBounds().height };
		expanded = value;
		applyBounds(anchorBottomRight(window.getBounds(), expanded ? WIDGET_EXPANDED_SIZE : compactSize));
	});
	ipcMain.on(MASCOT_WIDGET_CHANNELS.openMain, (event) => {
		if (fromWidget(event)) options.openMain();
	});
	// D1: the main window mascot's mic, with no composer open, dictates into the
	// widget bubble (shown if hidden) exactly like the push-to-talk toggle.
	ipcMain.on(MASCOT_WIDGET_CHANNELS.dictate, (event) => {
		if (!options.isTrustedShell(event.sender)) return;
		if (!prefs.enabled) setPrefs({ enabled: true });
		const win = window;
		if (!win || win.isDestroyed()) return;
		const toggle = () => win.webContents.send(MASCOT_WIDGET_CHANNELS.pushToTalk, "toggle");
		if (win.webContents.isLoading()) win.webContents.once("did-finish-load", toggle);
		else toggle();
	});

	// Monitor unplugged or resolution changed: pull the widget back on screen.
	const reclamp = () => {
		if (window && !window.isDestroyed()) {
			applyBounds(window.getBounds());
			rememberPosition();
		}
	};
	screen.on("display-removed", reclamp);
	screen.on("display-metrics-changed", reclamp);

	createWindow();

	return {
		keepsAppAlive: () => prefs.enabled && window !== null && !window.isDestroyed(),
		isWidgetContents: (contents) => window !== null && !window.isDestroyed() && contents === window.webContents,
		dispose: () => {
			clearTimeout(saveTimer);
			if (window && !window.isDestroyed()) {
				prefs = { ...prefs, ...currentOrigin(window.getBounds()) };
				persist();
			}
			pushToTalk.dispose();
			screen.off("display-removed", reclamp);
			screen.off("display-metrics-changed", reclamp);
			for (const channel of [MASCOT_WIDGET_CHANNELS.getState, MASCOT_WIDGET_CHANNELS.setPrefs]) ipcMain.removeHandler(channel);
			ipcMain.removeAllListeners(MASCOT_WIDGET_CHANNELS.setExpanded);
			ipcMain.removeAllListeners(MASCOT_WIDGET_CHANNELS.openMain);
			ipcMain.removeAllListeners(MASCOT_WIDGET_CHANNELS.dictate);
			tray?.destroy();
			tray = null;
			window?.destroy();
			window = null;
		},
	};
}
