// @vitest-environment node
import { mkdtemp, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { coerceMascotWidgetPrefs, DEFAULT_MASCOT_WIDGET_PREFS } from "../shared/mascot-widget";
import {
	anchorBottomRight,
	clampToWorkAreas,
	compactOrigin,
	defaultCompactRect,
	WIDGET_COMPACT_SIZE,
	WIDGET_EXPANDED_SIZE,
} from "./mascot-widget-geometry";
import { MASCOT_WIDGET_FILE_NAME, readMascotWidgetPrefs, writeMascotWidgetPrefs } from "./mascot-widget-prefs";
import { startPushToTalk, type HookKeyEvent, type KeyboardHook } from "./push-to-talk";

const left = { x: -1920, y: 0, width: 1920, height: 1040 };
const primary = { x: 0, y: 0, width: 2560, height: 1400 };

describe("mascot widget geometry", () => {
	it("keeps a rect that is already on a monitor (including a left-hand second monitor)", () => {
		const rect = { x: -600, y: 300, ...WIDGET_COMPACT_SIZE };
		expect(clampToWorkAreas(rect, [primary, left])).toEqual(rect);
	});

	it("pulls a rect straddling the screen edge fully back inside", () => {
		expect(clampToWorkAreas({ x: 2500, y: 1350, ...WIDGET_COMPACT_SIZE }, [primary])).toMatchObject({
			x: 2560 - WIDGET_COMPACT_SIZE.width,
			y: 1400 - WIDGET_COMPACT_SIZE.height,
		});
	});

	it("moves a widget from an unplugged monitor to the nearest remaining one", () => {
		const onRemovedMonitor = { x: -1000, y: 500, ...WIDGET_COMPACT_SIZE };
		expect(clampToWorkAreas(onRemovedMonitor, [primary])).toMatchObject({ x: 0, y: 500 });
	});

	it("expands and collapses around the bottom-right corner, persisting the same compact origin", () => {
		const compact = { x: 1000, y: 800, ...WIDGET_COMPACT_SIZE };
		const expanded = anchorBottomRight(compact, WIDGET_EXPANDED_SIZE);
		expect(expanded.x + expanded.width).toBe(compact.x + compact.width);
		expect(expanded.y + expanded.height).toBe(compact.y + compact.height);
		expect(compactOrigin(expanded)).toEqual({ x: 1000, y: 800 });
		expect(anchorBottomRight(expanded, WIDGET_COMPACT_SIZE)).toEqual(compact);
	});

	it("defaults to the primary monitor's bottom-right corner", () => {
		const rect = defaultCompactRect(primary);
		expect(clampToWorkAreas(rect, [primary])).toEqual(rect);
		expect(rect.x).toBeGreaterThan(primary.width / 2);
	});
});

describe("mascot widget prefs", () => {
	it("round-trips the dragged position so a reopened widget lands in the same place", async () => {
		const dir = await mkdtemp(path.join(os.tmpdir(), "mascot-widget-"));
		expect(await readMascotWidgetPrefs(dir)).toEqual(DEFAULT_MASCOT_WIDGET_PREFS);
		await writeMascotWidgetPrefs(dir, { enabled: true, alwaysOnTop: false, x: -640.4, y: 220 });
		expect(await readMascotWidgetPrefs(dir)).toEqual({ enabled: true, alwaysOnTop: false, x: -640, y: 220 });
		expect(JSON.parse(await readFile(path.join(dir, MASCOT_WIDGET_FILE_NAME), "utf8"))).toMatchObject({ x: -640 });
	});

	it("ignores corrupt values", () => {
		expect(coerceMascotWidgetPrefs({ enabled: "yes", x: Number.NaN, y: 4 })).toEqual(DEFAULT_MASCOT_WIDGET_PREFS);
	});
});

function fakeHook() {
	const listeners: Record<string, ((event: HookKeyEvent) => void)[]> = { keydown: [], keyup: [] };
	const hook: KeyboardHook & { fire: (type: "keydown" | "keyup", event: HookKeyEvent) => void } = {
		on: (type, listener) => listeners[type].push(listener),
		start: vi.fn(),
		stop: vi.fn(),
		fire: (type, event) => listeners[type].forEach((listener) => listener(event)),
	};
	return hook;
}

const KEYS = { space: 57, modifiers: [29, 3613, 56, 3640] };

describe("push-to-talk", () => {
	it("holds Ctrl+Alt+Space: press on key-down, release on key-up", () => {
		const hook = fakeHook();
		const emit = vi.fn();
		const ptt = startPushToTalk({
			loadHook: () => ({ hook, keys: KEYS }),
			registerShortcut: vi.fn(() => true),
			unregisterShortcut: vi.fn(),
			accelerator: "Control+Alt+Space",
			emit,
		});
		expect(ptt.mode).toBe("hold");
		hook.fire("keydown", { keycode: 57, ctrlKey: true, altKey: false });
		expect(emit).not.toHaveBeenCalled();
		hook.fire("keydown", { keycode: 57, ctrlKey: true, altKey: true });
		hook.fire("keydown", { keycode: 57, ctrlKey: true, altKey: true }); // auto-repeat
		hook.fire("keyup", { keycode: 56, ctrlKey: true, altKey: false });
		expect(emit.mock.calls).toEqual([["press"], ["release"]]);
		ptt.dispose();
		expect(hook.stop).toHaveBeenCalled();
	});

	it("falls back to a toggle shortcut when the native hook is missing", () => {
		let shortcut: (() => void) | undefined;
		const emit = vi.fn();
		const ptt = startPushToTalk({
			loadHook: () => {
				throw new Error("Cannot find module 'uiohook-napi'");
			},
			registerShortcut: (_accelerator, callback) => {
				shortcut = callback;
				return true;
			},
			unregisterShortcut: vi.fn(),
			accelerator: "Control+Alt+Space",
			emit,
		});
		expect(ptt.mode).toBe("toggle");
		shortcut?.();
		expect(emit).toHaveBeenCalledWith("toggle");
	});
});
