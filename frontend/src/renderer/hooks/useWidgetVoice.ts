import { useCallback, useEffect, useRef, useState } from "react";
import type { components } from "../../api/schema";
import { apiClient, apiErrorMessage } from "../lib/api-client";
import { transcribeWav, VoiceRecorder } from "../lib/voice-capture";
import { useMascotStore } from "../stores/mascot-store";
import { usePollWhilePreparing, useRecordingLimit, voicePreparing, voiceReady } from "./useVoiceReadiness";

type VoiceStatus = components["schemas"]["VoiceStatusResponse"];
export type WidgetVoicePhase = "idle" | "recording" | "transcribing";

export type WidgetVoiceDeps = {
	fetchStatus: () => Promise<VoiceStatus>;
	startServer: () => Promise<VoiceStatus>;
	recorder: Pick<VoiceRecorder, "start" | "stop" | "recording">;
	transcribe: (url: string, wav: Blob, language?: string) => Promise<string>;
};

const defaultDeps = (): WidgetVoiceDeps => ({
	fetchStatus: async () => {
		const { data, error } = await apiClient.GET("/api/v1/voice");
		if (error) throw new Error(apiErrorMessage(error, "Voice input is unavailable"));
		return data;
	},
	startServer: async () => {
		const { data, error } = await apiClient.POST("/api/v1/voice/start");
		if (error) throw new Error(apiErrorMessage(error, "Could not start voice input"));
		return data;
	},
	recorder: new VoiceRecorder(),
	transcribe: (url, wav, language) => transcribeWav(url, wav, language),
});

/**
 * Dictation for the desktop mascot (A9 whisper): press/release or toggle record,
 * then hand the transcript to onText. It never sends anything anywhere else.
 */
export function useWidgetVoice(onText: (text: string) => void, ready: boolean, deps?: WidgetVoiceDeps) {
	const depsRef = useRef<WidgetVoiceDeps>(deps ?? defaultDeps());
	const [status, setStatus] = useState<VoiceStatus | null>(null);
	const [phase, setPhase] = useState<WidgetVoicePhase>("idle");
	const [error, setError] = useState("");
	const onTextRef = useRef(onText);
	onTextRef.current = onText;

	useEffect(() => {
		if (!ready) return undefined;
		let live = true;
		depsRef.current
			.fetchStatus()
			.then((next) => live && setStatus(next))
			.catch((err: unknown) => live && setStatus({ available: false, running: false, language: "tr", reason: String((err as Error)?.message ?? err) }));
		return () => {
			live = false;
		};
	}, [ready]);

	const available = status?.available === true;
	// orkesterHAN: record (and show "listening") only once the warmed server runs.
	const serverReady = voiceReady(status);
	const preparing = voicePreparing(status);
	usePollWhilePreparing(status, depsRef.current.fetchStatus, setStatus);

	useEffect(() => {
		useMascotStore.getState().setVoiceAvailable(serverReady);
	}, [serverReady]);
	useEffect(() => {
		useMascotStore.getState().setListening(phase === "recording");
	}, [phase]);

	const fail = useCallback((err: unknown) => {
		setPhase("idle");
		setError(err instanceof Error ? err.message : String(err));
	}, []);

	const start = useCallback(() => {
		const { recorder, startServer } = depsRef.current;
		if (!available || recorder.recording) return;
		setError("");
		if (!serverReady) {
			// Still warming: kick a start if none is in flight; polling reports readiness.
			if (!status?.starting) {
				setStatus((current) => (current ? { ...current, starting: true } : current));
				startServer().then(setStatus, fail);
			}
			return;
		}
		setPhase("recording");
		recorder.start().catch(fail);
	}, [available, serverReady, status?.starting, fail]);

	const stop = useCallback(async () => {
		const { recorder, startServer, transcribe } = depsRef.current;
		if (!recorder.recording) return;
		setPhase("transcribing");
		try {
			const wav = await recorder.stop();
			const st = await startServer(); // immediate when running; restarts a crashed child
			setStatus(st);
			if (!st.url) throw new Error(st.reason || "Voice server is not running");
			if (wav) {
				const text = await transcribe(st.url, wav, st.language);
				if (text) onTextRef.current(text);
			}
			setPhase("idle");
		} catch (err) {
			fail(err);
		}
	}, [fail]);

	useRecordingLimit(phase === "recording", stop);

	const toggle = useCallback(() => {
		if (depsRef.current.recorder.recording) void stop();
		else start();
	}, [start, stop]);

	return { status, available, serverReady, preparing, phase, error, start, stop, toggle };
}
