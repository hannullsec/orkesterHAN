// orkesterHAN desktop mascot widget: IPC contract shared by main, preload and renderer.

/** Query flag that makes the renderer mount the widget instead of the app shell. */
export const MASCOT_WIDGET_QUERY = "widget";
export const MASCOT_WIDGET_QUERY_VALUE = "mascot";

export const MASCOT_WIDGET_CHANNELS = {
	getState: "mascotWidget:getState",
	setPrefs: "mascotWidget:setPrefs",
	setExpanded: "mascotWidget:setExpanded",
	openMain: "mascotWidget:openMain",
	state: "mascotWidget:state",
	pushToTalk: "mascotWidget:pushToTalk",
	/** Main window mascot mic without a composer: dictate into the widget bubble (D1). */
	dictate: "mascotWidget:dictate",
} as const;

export type MascotWidgetPrefs = {
	/** Widget window shown on the desktop. */
	enabled: boolean;
	/** Keep the widget above other windows. */
	alwaysOnTop: boolean;
	/** Top-left of the compact widget, in screen DIPs. Absent until first placed. */
	x?: number;
	y?: number;
};

export const DEFAULT_MASCOT_WIDGET_PREFS: MascotWidgetPrefs = { enabled: true, alwaysOnTop: true };

/** Push-to-talk backend: hold (key-up detected), toggle (press twice) or none. */
export type PushToTalkMode = "hold" | "toggle" | "off";

export type MascotWidgetState = MascotWidgetPrefs & { pushToTalk: PushToTalkMode; shortcut: string };

/** Global push-to-talk events sent to the widget renderer. */
export type PushToTalkEvent = "press" | "release" | "toggle";

export const PUSH_TO_TALK_ACCELERATOR = "Control+Alt+Space";

export function coerceMascotWidgetPrefs(raw: unknown): MascotWidgetPrefs {
	if (typeof raw !== "object" || raw === null) return { ...DEFAULT_MASCOT_WIDGET_PREFS };
	const record = raw as Record<string, unknown>;
	const prefs: MascotWidgetPrefs = {
		enabled: typeof record.enabled === "boolean" ? record.enabled : DEFAULT_MASCOT_WIDGET_PREFS.enabled,
		alwaysOnTop: typeof record.alwaysOnTop === "boolean" ? record.alwaysOnTop : DEFAULT_MASCOT_WIDGET_PREFS.alwaysOnTop,
	};
	if (Number.isFinite(record.x) && Number.isFinite(record.y)) {
		prefs.x = Math.round(record.x as number);
		prefs.y = Math.round(record.y as number);
	}
	return prefs;
}
