import { Fragment, Suspense } from "react";
import { useTranslation } from "react-i18next";
import type { GlobalSettingsSection as GlobalSettingsPage } from "../stores/ui-store";
import { useUpstreamUpdatesEnabled } from "../hooks/useUpstreamUpdatesEnabled";
import { globalSettingsItemsFor } from "./settings/settingsCatalog";

export type GlobalSettingsSection = GlobalSettingsPage | "all";

export function GlobalSettingsForm({
	cloudEnabled = true,
	updatesEnabled,
	focusAgentId,
	section = "all",
}: {
	cloudEnabled?: boolean;
	/** Defaults to the main-process gate (useUpstreamUpdatesEnabled). */
	updatesEnabled?: boolean;
	focusAgentId?: string;
	section?: GlobalSettingsSection;
}) {
	const { t } = useTranslation();
	const gateOpen = useUpstreamUpdatesEnabled();
	const context = { cloudEnabled, updatesEnabled: updatesEnabled ?? gateOpen, focusAgentId };
	const all = section === "all";
	// One section per page means the dialog header already names it, so a
	// leading in-page heading would just repeat that title.
	const titleHidden = !all;

	return (
		<div
			aria-label={t("settings.title")}
			className="flex w-full flex-col gap-(--size-settings-section-gap)"
			data-testid="settings-page"
		>
			{globalSettingsItemsFor(section, context).map((item) => (
				<Fragment key={item.id}>
					<Suspense fallback={null}>{item.render(t, titleHidden, context)}</Suspense>
				</Fragment>
			))}
		</div>
	);
}
