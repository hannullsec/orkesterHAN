import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { DEFAULT_UI_SETTINGS } from "../../../shared/ui-locale";
import { aoBridge } from "../../lib/bridge";
import { Switch } from "../ui/switch";
import { SettingsRow } from "./SettingsRow";

/** orkesterHAN O6: whether quitting the app also stops running agent sessions. */
export function StopAgentsOnQuitRow() {
	const { t } = useTranslation();
	const [enabled, setEnabled] = useState(DEFAULT_UI_SETTINGS.stopAgentsOnQuit);
	const [saving, setSaving] = useState(false);
	useEffect(() => {
		let live = true;
		void aoBridge.uiSettings.get()
			.then((settings) => live && setEnabled(settings.stopAgentsOnQuit))
			.catch(() => undefined);
		return () => {
			live = false;
		};
	}, []);
	return (
		<SettingsRow label={t("settings.stopAgentsOnQuit")} description={t("settings.stopAgentsOnQuit.description")}>
			<Switch
				aria-label={t("settings.stopAgentsOnQuit")}
				checked={enabled}
				disabled={saving}
				onCheckedChange={(next) => {
					setSaving(true);
					void aoBridge.uiSettings.set({ stopAgentsOnQuit: next })
						.then((settings) => setEnabled(settings.stopAgentsOnQuit))
						.catch(() => undefined)
						.finally(() => setSaving(false));
				}}
			/>
		</SettingsRow>
	);
}
