import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { aoBridge } from "../../lib/bridge";
import type { MascotWidgetState } from "../../../shared/mascot-widget";
import { Switch } from "../ui/switch";
import { SettingsRow } from "./SettingsRow";

/** orkesterHAN: desktop mascot widget toggles (window itself lives in the main process). */
export function DesktopMascotRows() {
	const { t } = useTranslation();
	const [state, setState] = useState<MascotWidgetState | null>(null);
	useEffect(() => {
		// The browser-only renderer (and tests with a partial bridge) has no widget.
		const widget = aoBridge.mascotWidget;
		if (!widget?.getState) return undefined;
		let live = true;
		void widget.getState().then((next) => live && setState(next)).catch(() => undefined);
		const unsubscribe = widget.onState?.(setState) ?? (() => undefined);
		return () => {
			live = false;
			unsubscribe();
		};
	}, []);
	if (!state) return null;
	const update = (patch: { enabled?: boolean; alwaysOnTop?: boolean }) => {
		void aoBridge.mascotWidget.setPrefs(patch).then(setState);
	};
	return (
		<>
			<SettingsRow label={t("settings.desktopMascot")}>
				<Switch aria-label={t("settings.desktopMascot")} checked={state.enabled} onCheckedChange={(enabled) => update({ enabled })} />
			</SettingsRow>
			<SettingsRow label={t("settings.desktopMascotOnTop")}>
				<Switch
					aria-label={t("settings.desktopMascotOnTop")}
					checked={state.alwaysOnTop}
					disabled={!state.enabled}
					onCheckedChange={(alwaysOnTop) => update({ alwaysOnTop })}
				/>
			</SettingsRow>
		</>
	);
}
