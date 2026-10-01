import type { PushToTalkEvent, PushToTalkMode } from "../shared/mascot-widget";

// Global Ctrl+Alt+Space push-to-talk for the mascot widget. Electron's
// globalShortcut only reports key-down, so holding needs a low-level hook
// (uiohook-napi, MIT). Without it the chord falls back to press-to-toggle.

export type HookKeyEvent = { keycode: number; ctrlKey: boolean; altKey: boolean; metaKey?: boolean; shiftKey?: boolean };

export type KeyboardHook = {
	on(event: "keydown" | "keyup", listener: (event: HookKeyEvent) => void): unknown;
	start(): void;
	stop(): void;
	removeAllListeners?(): unknown;
};

export type HookKeycodes = { space: number; modifiers: number[] };

export type PushToTalkDeps = {
	/** Returns the hook and its keycodes, or null when the native module is unavailable. */
	loadHook: () => { hook: KeyboardHook; keys: HookKeycodes } | null;
	registerShortcut: (accelerator: string, callback: () => void) => boolean;
	unregisterShortcut: (accelerator: string) => void;
	accelerator: string;
	emit: (event: PushToTalkEvent) => void;
	log?: (message: string) => void;
};

export type PushToTalk = { mode: PushToTalkMode; dispose: () => void };

export function startPushToTalk(deps: PushToTalkDeps): PushToTalk {
	let loaded: ReturnType<PushToTalkDeps["loadHook"]> = null;
	try {
		loaded = deps.loadHook();
	} catch (error) {
		deps.log?.(`push-to-talk hook unavailable: ${String(error)}`);
	}
	if (loaded) {
		const { hook, keys } = loaded;
		let held = false;
		hook.on("keydown", (event) => {
			if (held || event.keycode !== keys.space || !event.ctrlKey || !event.altKey || event.metaKey) return;
			held = true;
			deps.emit("press");
		});
		hook.on("keyup", (event) => {
			if (!held || (event.keycode !== keys.space && !keys.modifiers.includes(event.keycode))) return;
			held = false;
			deps.emit("release");
		});
		try {
			hook.start();
			return {
				mode: "hold",
				dispose: () => {
					hook.removeAllListeners?.();
					hook.stop();
				},
			};
		} catch (error) {
			deps.log?.(`push-to-talk hook failed to start: ${String(error)}`);
		}
	}
	if (deps.registerShortcut(deps.accelerator, () => deps.emit("toggle"))) {
		return { mode: "toggle", dispose: () => deps.unregisterShortcut(deps.accelerator) };
	}
	return { mode: "off", dispose: () => undefined };
}

/** Loads uiohook-napi lazily so a missing/incompatible native binary never breaks startup. */
export function loadUiohook(): { hook: KeyboardHook; keys: HookKeycodes } | null {
	// eslint-disable-next-line @typescript-eslint/no-require-imports
	const mod = require("uiohook-napi") as {
		uIOhook: KeyboardHook;
		UiohookKey: Record<string, number>;
	};
	const k = mod.UiohookKey;
	return {
		hook: mod.uIOhook,
		keys: { space: k.Space, modifiers: [k.Ctrl, k.CtrlRight, k.Alt, k.AltRight].filter((code) => typeof code === "number") },
	};
}
