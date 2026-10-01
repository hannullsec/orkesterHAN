import { QueryClientProvider } from "@tanstack/react-query";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { appI18n } from "../../i18n";
import { queryClient } from "../../lib/query-client";
import { useLocaleStore } from "../../stores/locale-store";
import { MASCOT_WIDGET_QUERY, MASCOT_WIDGET_QUERY_VALUE } from "../../../shared/mascot-widget";
import { MascotWidget } from "./MascotWidget";

export function isMascotWidgetWindow(search = window.location.search): boolean {
	return new URLSearchParams(search).get(MASCOT_WIDGET_QUERY) === MASCOT_WIDGET_QUERY_VALUE;
}

// The widget window is transparent: only the mascot and its bubble paint.
const WIDGET_CSS = `
html.mascot-widget, html.mascot-widget body, html.mascot-widget #root {
	background: transparent !important;
	overflow: hidden;
	height: 100%;
	user-select: none;
}
.mascot-widget-drag [role="img"] { -webkit-app-region: drag; cursor: grab; }
.mascot-widget-drag button { -webkit-app-region: no-drag; }
`;

export function renderMascotWidget(): void {
	document.documentElement.classList.add("mascot-widget");
	const style = document.createElement("style");
	style.textContent = WIDGET_CSS;
	document.head.appendChild(style);
	void useLocaleStore.getState().load();
	createRoot(document.getElementById("root") as HTMLElement).render(
		<I18nextProvider i18n={appI18n}>
			<QueryClientProvider client={queryClient}>
				<MascotWidget />
			</QueryClientProvider>
		</I18nextProvider>,
	);
}
