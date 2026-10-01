import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useMascotState } from "../../hooks/useMascotState";
import { voiceErrorReason } from "../../hooks/useVoiceReadiness";
import { useWidgetVoice, type WidgetVoiceDeps } from "../../hooks/useWidgetVoice";
import { useWorkspaceQuery } from "../../hooks/useWorkspaceQuery";
import { hasTrustedApiBaseUrl } from "../../lib/api-client";
import { aoBridge } from "../../lib/bridge";
import { refreshDaemonStatus } from "../../lib/daemon-status";
import { sendSpeech, speechTargets, type SpeechTarget } from "../../lib/mascot-send";
import { forgetSpeech, loadSpeechHistory, rememberSpeech, type SpeechEntry } from "../../lib/speech-history";
import { PUSH_TO_TALK_ACCELERATOR } from "../../../shared/mascot-widget";
import { Mascot } from "./Mascot";
import { SpeechBubble } from "./SpeechBubble";

const TARGET_STORAGE_KEY = "orkestra.mascot.speechTarget";

function newEntry(text: string): SpeechEntry {
	const id = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
	return { id, text, createdAt: new Date().toISOString() };
}

/** The widget window has no daemon status push; poll until the daemon answers. */
function useWidgetDaemonReady(): boolean {
	const queryClient = useQueryClient();
	const [ready, setReady] = useState(hasTrustedApiBaseUrl());
	useEffect(() => {
		let live = true;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const poll = async () => {
			try {
				await refreshDaemonStatus();
			} catch {
				// Main not reachable yet; keep polling.
			}
			if (!live) return;
			const next = hasTrustedApiBaseUrl();
			setReady((previous) => {
				if (next && !previous) void queryClient.invalidateQueries();
				return next;
			});
			// O7: 5 s so a dead daemon turns the widget to HATA quickly.
			timer = setTimeout(() => void poll(), next ? 5_000 : 2_000);
		};
		void poll();
		return () => {
			live = false;
			clearTimeout(timer);
		};
	}, [queryClient]);
	return ready;
}

export type MascotWidgetProps = {
	voiceDeps?: WidgetVoiceDeps;
	send?: (target: SpeechTarget, text: string) => Promise<void>;
	daemonReady?: boolean;
};

/** Desktop mascot: live state, three buttons and the dictation speech bubble. */
export function MascotWidget({ voiceDeps, send = sendSpeech, daemonReady }: MascotWidgetProps) {
	const { t } = useTranslation();
	const polledReady = useWidgetDaemonReady();
	const ready = daemonReady ?? polledReady;
	const view = useMascotState();
	const workspaces = useWorkspaceQuery().data;
	const targets = useMemo(() => speechTargets(workspaces), [workspaces]);
	const [entry, setEntry] = useState<SpeechEntry | null>(null);
	const [history, setHistory] = useState<SpeechEntry[]>(() => loadSpeechHistory());
	const [targetKey, setTargetKey] = useState(() => window.localStorage?.getItem(TARGET_STORAGE_KEY) ?? "");
	const effectiveKey = targets.some((item) => item.key === targetKey) ? targetKey : (targets[0]?.key ?? "");

	const onText = useCallback((text: string) => {
		setEntry((current) => (current ? { ...current, text: current.text ? `${current.text} ${text}` : text } : newEntry(text)));
	}, []);
	const voice = useWidgetVoice(onText, ready, voiceDeps);
	// While whisper warms up, a voice press opens the bubble so "preparing" is visible.
	const showPreparing = () => {
		if (voice.preparing) setEntry((current) => current ?? newEntry(""));
	};

	// H1: one subscription that always calls the latest handlers. Re-subscribing
	// on every status change left a window where a key press reached a stale
	// closure (voice "unavailable") and the dictation was silently dropped.
	const pushToTalk = useRef({ voice, showPreparing });
	pushToTalk.current = { voice, showPreparing };
	useEffect(
		() =>
			aoBridge.mascotWidget.onPushToTalk((event) => {
				const { voice: latest, showPreparing: prepare } = pushToTalk.current;
				prepare();
				if (event === "press") latest.start();
				else if (event === "release") void latest.stop();
				else latest.toggle();
			}),
		[],
	);

	const bubbleOpen = entry !== null;
	useEffect(() => {
		aoBridge.mascotWidget.setExpanded(bubbleOpen);
	}, [bubbleOpen]);

	const closeBubble = () => {
		if (entry) setHistory(rememberSpeech(entry));
		setEntry(null);
	};

	const voiceStatus =
		voice.phase === "recording"
			? t("mascotWidget.listening", { shortcut: PUSH_TO_TALK_ACCELERATOR.replaceAll("Control", "Ctrl") })
			: voice.phase === "transcribing"
				? t("mascotWidget.transcribing")
				: voice.error
					? t("chat.voice.failed", { reason: voiceErrorReason(voice.error, t) })
					: voice.preparing && bubbleOpen
						? t("chat.voice.preparing")
						: undefined;
	// H1/D1: while whisper loads/warms the mic is off (a click there used to be
	// lost and the next "stop" click started a runaway recording); say why.
	// With preload off (not starting yet) a click kicks the start.
	const voiceLabel =
		voice.preparing && voice.status?.starting === true
		? t("mascot.voicePreparing")
		: voice.status && !voice.available
			? t("chat.voice.unavailable", { reason: voice.status.reason || t("chat.voice.notConfigured") })
			: undefined;

	return (
		<div className="flex h-full w-full flex-col items-end justify-end gap-2 p-1" data-testid="mascot-widget">
			{entry ? (
				<SpeechBubble
					history={history}
					onClose={closeBubble}
					onCopy={() => void navigator.clipboard?.writeText(entry.text)}
					onDelete={() => {
						setHistory(forgetSpeech(entry.id));
						setEntry(null);
					}}
					onPickHistory={(picked) => setEntry(picked)}
					onSend={async () => {
						const target = targets.find((item) => item.key === effectiveKey);
						if (!target) return;
						await send(target, entry.text);
						setHistory(rememberSpeech(entry));
					}}
					onTargetChange={(key) => {
						setTargetKey(key);
						window.localStorage?.setItem(TARGET_STORAGE_KEY, key);
					}}
					onTextChange={(text) => setEntry({ ...entry, text })}
					status={voiceStatus}
					targetKey={effectiveKey}
					targets={targets}
					text={entry.text}
				/>
			) : null}
			<div className="mascot-widget-drag rounded-2xl bg-background/90 px-1 shadow-md backdrop-blur-sm">
				<Mascot
					className="py-1.5"
					notificationCount={view.unreadCount}
					onNewTask={() => setEntry((current) => current ?? newEntry(""))}
					onNotifications={() => aoBridge.mascotWidget.openMain()}
					onVoice={() => {
						showPreparing();
						voice.toggle();
					}}
					quotaResetsAt={view.quotaResetsAt}
					slotCount={view.slotCount}
					state={view.state}
					voiceAvailable={voice.serverReady || (voice.preparing && voice.status?.starting !== true)}
					voiceLabel={voiceLabel}
					workingCount={view.workingCount}
				/>
			</div>
		</div>
	);
}
