import { useEffect, useRef, useState } from "react";
import { Loader2, Mic, MicOff } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { components } from "../../../api/schema";
import { apiClient, apiErrorMessage } from "../../lib/api-client";
import { useMascotStore } from "../../stores/mascot-store";
import { bindPushToTalk, transcribeWav, VoiceRecorder } from "../../lib/voice-capture";
import { cn } from "../../lib/utils";
import { usePollWhilePreparing, useRecordingLimit, voiceErrorReason, voicePreparing, voiceReady } from "../../hooks/useVoiceReadiness";
import { Button } from "../ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";

type VoiceStatus = components["schemas"]["VoiceStatusResponse"];
type Phase = "idle" | "recording" | "transcribing";

// Several composers can be mounted at once (split panes). Ctrl+Space belongs to
// the one whose composer was focused last, falling back to the last mounted.
const pushToTalkOwners: symbol[] = [];

function promote(owner: symbol) {
	const index = pushToTalkOwners.indexOf(owner);
	if (index >= 0) pushToTalkOwners.splice(index, 1);
	pushToTalkOwners.push(owner);
}

async function fetchVoiceStatus(): Promise<VoiceStatus> {
	const { data, error } = await apiClient.GET("/api/v1/voice");
	if (error) throw new Error(apiErrorMessage(error, "Voice input is unavailable"));
	return data;
}

async function startVoiceServer(): Promise<VoiceStatus> {
	const { data, error } = await apiClient.POST("/api/v1/voice/start");
	if (error) throw new Error(apiErrorMessage(error, "Could not start voice input"));
	return data;
}

/**
 * Microphone button for the chat composer. Speech is transcribed by the
 * daemon's loopback whisper-server and handed to onText; nothing is sent.
 */
export function VoiceButton({ onText, disabled }: { onText: (text: string) => void; disabled?: boolean }) {
	const { t } = useTranslation();
	const [status, setStatus] = useState<VoiceStatus | null>(null);
	const [phase, setPhase] = useState<Phase>("idle");
	const [error, setError] = useState("");
	const recorder = useRef(new VoiceRecorder());
	const button = useRef<HTMLButtonElement>(null);
	const latest = useRef({ onText, disabled });
	latest.current = { onText, disabled };

	useEffect(() => {
		let live = true;
		fetchVoiceStatus()
			.then((next) => live && setStatus(next))
			.catch((err: unknown) => live && setStatus({ available: false, running: false, language: "tr", reason: String((err as Error)?.message ?? err) }));
		return () => {
			live = false;
		};
	}, []);

	const available = status?.available === true;
	// orkesterHAN: record only once the (preloaded, warmed) server is running.
	const ready = voiceReady(status);
	const preparing = voicePreparing(status);
	usePollWhilePreparing(status, fetchVoiceStatus, setStatus);

	const fail = (err: unknown) => {
		setPhase("idle");
		setError(err instanceof Error ? err.message : String(err));
	};

	const press = () => {
		if (!available || latest.current.disabled || recorder.current.recording) return;
		setError("");
		if (!ready) {
			// Not warmed yet: kick a start if none is running (preload off or failed); polling picks it up.
			if (!status?.starting) {
				setStatus((current) => (current ? { ...current, starting: true } : current));
				startVoiceServer().then(setStatus, fail);
			}
			return;
		}
		setPhase("recording");
		recorder.current.start().catch(fail);
	};

	const release = async () => {
		if (!recorder.current.recording) return;
		setPhase("transcribing");
		try {
			const wav = await recorder.current.stop();
			const st = await startVoiceServer(); // immediate when running; restarts a crashed child
			setStatus(st);
			if (!st.url) throw new Error(st.reason || "Voice server is not running");
			if (wav) {
				const text = await transcribeWav(st.url, wav, st.language);
				if (text) latest.current.onText(text);
			}
			setPhase("idle");
		} catch (err) {
			fail(err);
		}
	};

	useRecordingLimit(phase === "recording", release);

	const handlers = useRef({ press, release });
	handlers.current = { press, release };

	// orkesterHAN: the mascot shows "listening" while this composer records.
	useEffect(() => {
		useMascotStore.getState().setListening(phase === "recording");
	}, [phase]);
	useEffect(() => () => useMascotStore.getState().setListening(false), []);

	useEffect(() => {
		if (!available) return undefined;
		const owner = Symbol("voice");
		pushToTalkOwners.push(owner);
		const form = button.current?.closest("form");
		const onFocus = () => promote(owner);
		form?.addEventListener("focusin", onFocus);
		const unbind = bindPushToTalk(window, {
			press: () => pushToTalkOwners.at(-1) === owner && handlers.current.press(),
			release: () => void handlers.current.release(),
		});
		// orkesterHAN: the mascot's mic button toggles dictation in the owning composer, once ready.
		useMascotStore.getState().setVoiceAvailable(ready);
		const unsubscribe = useMascotStore.subscribe((next, prev) => {
			if (next.voiceToggleSeq === prev.voiceToggleSeq || pushToTalkOwners.at(-1) !== owner) return;
			if (recorder.current.recording) void handlers.current.release();
			else handlers.current.press();
		});
		return () => {
			unbind();
			unsubscribe();
			form?.removeEventListener("focusin", onFocus);
			pushToTalkOwners.splice(pushToTalkOwners.indexOf(owner), 1);
			if (pushToTalkOwners.length === 0) useMascotStore.getState().setVoiceAvailable(false);
		};
	}, [available, ready]);

	if (!status) return null;

	const label = !available
		? t("chat.voice.unavailable", { reason: status.reason ?? t("chat.voice.notConfigured") })
		: error
			? t("chat.voice.failed", { reason: voiceErrorReason(error, t) })
			: preparing
				? t("chat.voice.preparing")
			: phase === "recording"
				? t("chat.voice.listening")
				: phase === "transcribing"
					? t("chat.voice.transcribing")
					: t("chat.voice.hint");

	return (
		<Tooltip>
			<TooltipTrigger asChild>
				<span className="inline-flex">
					<Button
						ref={button}
						type="button"
						variant="ghost"
						size="icon-sm"
						disabled={!available || disabled || phase === "transcribing" || (preparing && status.starting === true)}
						onClick={() => (phase === "recording" ? void release() : press())}
						aria-label={phase === "recording" ? t("chat.voice.stop") : t("chat.voice.dictate")}
						aria-pressed={phase === "recording"}
						data-voice-phase={phase}
						data-voice-preparing={preparing ? "true" : undefined}
						className={cn(
							"size-7 shrink-0 rounded-full p-0 text-muted-foreground hover:bg-white/5! hover:text-foreground",
							phase === "recording" && "bg-destructive/15 text-destructive hover:text-destructive",
							error && "text-warning",
						)}
					>
						{phase === "transcribing" || (preparing && status.starting) ? (
							<Loader2 aria-hidden="true" className="size-3.5 animate-spin" />
						) : available ? (
							<Mic aria-hidden="true" className="size-3.5" />
						) : (
							<MicOff aria-hidden="true" className="size-3.5" />
						)}
					</Button>
				</span>
			</TooltipTrigger>
			<TooltipContent side="bottom">{label}</TooltipContent>
		</Tooltip>
	);
}
