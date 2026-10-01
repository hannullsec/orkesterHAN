import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import type { components } from "../../api/schema";
import { apiClient, apiErrorMessage } from "../lib/api-client";
import { MAX_RECORDING_MS, VOICE_TIMEOUT_ERROR } from "../lib/voice-capture";

// orkesterHAN: the daemon preloads and warms whisper-server at start-up (first
// inference ~80 s on a small GPU). Until it is running, voice UIs show
// "preparing", do not record, and do not put the mascot into "listening".

type VoiceStatus = components["schemas"]["VoiceStatusResponse"];

export const VOICE_POLL_MS = 1500;

/** Server is up and warmed: recording may start. */
export function voiceReady(status: VoiceStatus | null | undefined): boolean {
	return status?.available === true && status.running === true && Boolean(status.url);
}

/** Voice is installed but the server is still loading (or not started yet). */
export function voicePreparing(status: VoiceStatus | null | undefined): boolean {
	return status?.available === true && !voiceReady(status);
}

/**
 * Voice status for surfaces without their own recorder (the main window
 * mascot, D1): polled fast while warming, slowly otherwise.
 */
export function useVoiceStatusQuery() {
	return useQuery({
		queryKey: ["orkestra", "voice-status"],
		queryFn: async (): Promise<VoiceStatus> => {
			const { data, error } = await apiClient.GET("/api/v1/voice");
			if (error) throw new Error(apiErrorMessage(error, "Voice input is unavailable"));
			return data;
		},
		refetchInterval: (query) => (voicePreparing(query.state.data) ? VOICE_POLL_MS : 30_000),
	});
}

/** Stops a recording that runs past MAX_RECORDING_MS (lost stop click, H1). */
export function useRecordingLimit(recording: boolean, stop: () => unknown) {
	const stopRef = useRef(stop);
	stopRef.current = stop;
	useEffect(() => {
		if (!recording) return undefined;
		const timer = setTimeout(() => void stopRef.current(), MAX_RECORDING_MS);
		return () => clearTimeout(timer);
	}, [recording]);
}

/** Voice error for display: the timeout sentinel becomes localized text. */
export function voiceErrorReason(error: string, t: (key: "chat.voice.timeout") => string): string {
	return error === VOICE_TIMEOUT_ERROR ? t("chat.voice.timeout") : error;
}

/** Re-reads the status while voice is preparing; stops once ready or unavailable. */
export function usePollWhilePreparing(
	status: VoiceStatus | null,
	fetchStatus: () => Promise<VoiceStatus>,
	onStatus: (next: VoiceStatus) => void,
) {
	const preparing = voicePreparing(status);
	useEffect(() => {
		if (!preparing) return undefined;
		let live = true;
		const timer = setInterval(() => {
			fetchStatus()
				.then((next) => live && onStatus(next))
				.catch(() => undefined); // keep polling; the next tick may succeed
		}, VOICE_POLL_MS);
		return () => {
			live = false;
			clearInterval(timer);
		};
	}, [preparing]); // eslint-disable-line react-hooks/exhaustive-deps
}
