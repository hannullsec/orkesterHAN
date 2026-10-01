import { useParams } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { useMascotState } from "../../hooks/useMascotState";
import { useVoiceStatusQuery, voicePreparing, voiceReady } from "../../hooks/useVoiceReadiness";
import { aoBridge } from "../../lib/bridge";
import { MASCOT_STATES, type MascotState } from "../../lib/mascot-state";
import { usesPreviewWorkspaceData } from "../../lib/preview-mode";
import { useWorkspaceQuery } from "../../hooks/useWorkspaceQuery";
import { useMascotStore } from "../../stores/mascot-store";
import { useUiStore } from "../../stores/ui-store";
import { STANDALONE_WORKSPACE_ID } from "../../types/workspace";
import { Mascot } from "./Mascot";

/** Live mascot under the sidebar: state comes from sessions, notifications and Codex slots. */
export function MascotDock() {
	const visible = useUiStore((state) => state.mascotVisible);
	if (!visible) return null;
	return <LiveMascot />;
}

// Browser-only preview (`npm run dev:web`) has no daemon events; `?mascot=<state>`
// pins a state there so every row can be reviewed. Ignored in the desktop app.
function previewOverride(): MascotState | undefined {
	if (!usesPreviewWorkspaceData || typeof window === "undefined") return undefined;
	const requested = new URLSearchParams(window.location.search).get("mascot");
	return MASCOT_STATES.find((state) => state === requested);
}

function LiveMascot() {
	const view = useMascotState();
	const state = previewOverride() ?? view.state;
	const params = useParams({ strict: false }) as { projectId?: string; sessionId?: string };
	const workspaces = useWorkspaceQuery().data;
	const requestNewTask = useUiStore((state) => state.requestNewTask);
	const requestNotificationCenter = useUiStore((state) => state.requestNotificationCenter);
	const { t } = useTranslation();
	const composerVoice = useMascotStore((state) => state.voiceAvailable);
	const requestVoiceToggle = useMascotStore((state) => state.requestVoiceToggle);
	// D1: the mic follows the daemon's voice status, not only an open composer.
	// Without a composer, dictation goes to the desktop widget's bubble.
	const voiceStatus = useVoiceStatusQuery().data;
	const voiceAvailable = composerVoice || voiceReady(voiceStatus);
	const voiceLabel = composerVoice
		? undefined
		: voicePreparing(voiceStatus)
			? t("mascot.voicePreparing")
			: voiceStatus && !voiceStatus.available
				? t("chat.voice.unavailable", { reason: voiceStatus.reason || t("chat.voice.notConfigured") })
				: voiceAvailable
					? t("mascot.voiceToWidget")
					: undefined;

	// Same scope rule as the ⌘N shortcut: the route's project, else the project
	// owning the open session, else a standalone agent.
	const scopedProjectId =
		params.projectId ??
		(params.sessionId
			? workspaces?.find((workspace) => workspace.sessions.some((session) => session.id === params.sessionId))?.id
			: undefined) ??
		STANDALONE_WORKSPACE_ID;

	return (
		<Mascot
			className="py-2"
			notificationCount={view.unreadCount}
			onNewTask={() => requestNewTask(scopedProjectId)}
			onNotifications={requestNotificationCenter}
			onVoice={composerVoice ? requestVoiceToggle : () => aoBridge.mascotWidget.dictate()}
			quotaResetsAt={view.quotaResetsAt}
			slotCount={view.slotCount}
			state={state}
			voiceAvailable={voiceAvailable}
			voiceLabel={voiceLabel}
			workingCount={view.workingCount}
		/>
	);
}
