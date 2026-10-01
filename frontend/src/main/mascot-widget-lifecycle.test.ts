// @vitest-environment node
import { EventEmitter } from "node:events";
import { mkdir, mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MASCOT_WIDGET_FILE_NAME, writeMascotWidgetPrefs } from "./mascot-widget-prefs";

const fake = vi.hoisted(() => ({ windows: [] as unknown[] }));

vi.mock("electron", async () => {
	const { EventEmitter } = await import("node:events");
	class FakeWindow extends EventEmitter {
		visible = false;
		destroyed = false;
		webContents = Object.assign(new EventEmitter(), {
			setWindowOpenHandler: () => undefined,
			isLoading: () => false,
			send: () => undefined,
		});
		bounds = { x: 0, y: 0, width: 200, height: 200 };
		constructor() {
			super();
			fake.windows.push(this);
		}
		setAlwaysOnTop() {}
		loadURL() {
			return Promise.resolve();
		}
		showInactive() {
			this.visible = true;
		}
		hide() {
			this.visible = false;
		}
		isVisible() {
			return this.visible;
		}
		isDestroyed() {
			return this.destroyed;
		}
		destroy() {
			this.destroyed = true;
		}
		getBounds() {
			return this.bounds;
		}
		setBounds() {}
		static getAllWindows() {
			return [];
		}
	}
	const workArea = { x: 0, y: 0, width: 1920, height: 1040 };
	return {
		app: { isPackaged: false, quit: () => undefined },
		BrowserWindow: FakeWindow,
		globalShortcut: { register: () => true, unregister: () => undefined },
		ipcMain: { handle: () => undefined, on: () => undefined, removeHandler: () => undefined, removeAllListeners: () => undefined },
		Menu: { buildFromTemplate: () => ({}) },
		nativeImage: { createFromPath: () => ({}) },
		screen: {
			getAllDisplays: () => [{ workArea }],
			getPrimaryDisplay: () => ({ workArea }),
			on: () => undefined,
			off: () => undefined,
		},
		Tray: class {},
	};
});
vi.mock("./push-to-talk", () => ({
	loadUiohook: () => null,
	startPushToTalk: () => ({ mode: "off", dispose: () => undefined }),
}));

const { createMascotWidget } = await import("./mascot-widget");

async function readSaved(dir: string) {
	return JSON.parse(await readFile(path.join(dir, MASCOT_WIDGET_FILE_NAME), "utf8")) as { enabled: boolean };
}

async function settle() {
	await new Promise((resolve) => setTimeout(resolve, 50));
}

afterEach(() => {
	fake.windows = [];
});

describe("mascot widget lifecycle (orkesterHAN D5)", () => {
	it("does not save enabled:false when the widget window is closed without quitting", async () => {
		const dir = await mkdtemp(path.join(os.tmpdir(), "mascot-widget-life-"));
		await writeMascotWidgetPrefs(dir, { enabled: true, alwaysOnTop: true, x: 10, y: 20 });
		const controller = await createMascotWidget({
			stateDir: dir,
			rendererUrl: "http://127.0.0.1/index.html",
			preload: "preload.js",
			openMain: () => undefined,
			hasAppTray: true,
			isQuitting: () => false,
			isTrustedShell: () => false,
		});
		const win = fake.windows[0] as EventEmitter & { isVisible: () => boolean; showInactive: () => void };
		win.showInactive();
		win.emit("close", { preventDefault: () => undefined });
		await settle();

		expect(win.isVisible()).toBe(false); // hidden for this run
		expect((await readSaved(dir)).enabled).toBe(true); // but not switched off for good
		controller.dispose();
		await settle();
		expect((await readSaved(dir)).enabled).toBe(true);
	});

	it("removes its temp file when the save fails", async () => {
		const dir = await mkdtemp(path.join(os.tmpdir(), "mascot-widget-fail-"));
		await mkdir(path.join(dir, MASCOT_WIDGET_FILE_NAME)); // a directory: rename cannot replace it
		await expect(writeMascotWidgetPrefs(dir, { enabled: true, alwaysOnTop: true })).rejects.toThrow();
		expect((await readdir(dir)).filter((name) => name.startsWith(".mascot-widget-"))).toEqual([]);
	});

	it("cleans up temp files a failed save left behind", async () => {
		const dir = await mkdtemp(path.join(os.tmpdir(), "mascot-widget-temp-"));
		await writeFile(path.join(dir, ".mascot-widget-1234-1700000000000.json"), "{}");
		const controller = await createMascotWidget({
			stateDir: dir,
			rendererUrl: "http://127.0.0.1/index.html",
			preload: "preload.js",
			openMain: () => undefined,
			hasAppTray: true,
			isQuitting: () => false,
			isTrustedShell: () => false,
		});
		controller.dispose();
		await settle();
		expect((await readdir(dir)).filter((name) => name.startsWith(".mascot-widget-"))).toEqual([]);
	});
});
