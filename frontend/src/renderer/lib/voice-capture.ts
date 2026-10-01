// Local speech-to-prompt: MediaRecorder → 16 kHz mono PCM16 WAV → the daemon's
// loopback whisper-server (POST /inference, language=tr). Audio and text stay
// on the machine; the caller only inserts the text, it never sends it.

export const VOICE_SAMPLE_RATE = 16000;

// orkesterHAN H1: a lost stop click must not keep the microphone open for minutes
// (whisper then returns garbage after ~90 s). Recording stops by itself at the
// limit and a transcription that hangs fails instead of spinning forever.
export const MAX_RECORDING_MS = 60_000;
export const TRANSCRIBE_TIMEOUT_MS = 60_000;
/** Error message the voice UIs map to the localized "took too long" text. */
export const VOICE_TIMEOUT_ERROR = "voice-timeout";

/** Downmixes and resamples any decodable audio blob to 16 kHz mono. */
export async function decodeToMono16k(blob: Blob): Promise<Float32Array> {
	const data = await blob.arrayBuffer();
	const ctx = new AudioContext();
	let buffer: AudioBuffer;
	try {
		buffer = await ctx.decodeAudioData(data);
	} finally {
		void ctx.close();
	}
	const length = Math.max(1, Math.ceil(buffer.duration * VOICE_SAMPLE_RATE));
	const offline = new OfflineAudioContext(1, length, VOICE_SAMPLE_RATE);
	const source = offline.createBufferSource();
	source.buffer = buffer; // multi-channel sources mix down to the single output channel
	source.connect(offline.destination);
	source.start();
	return (await offline.startRendering()).getChannelData(0);
}

/** Encodes float samples as a 16-bit PCM mono WAV. */
export function encodeWav(samples: Float32Array, sampleRate = VOICE_SAMPLE_RATE): Blob {
	const buffer = new ArrayBuffer(44 + samples.length * 2);
	const view = new DataView(buffer);
	const ascii = (offset: number, text: string) => {
		for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
	};
	ascii(0, "RIFF");
	view.setUint32(4, 36 + samples.length * 2, true);
	ascii(8, "WAVE");
	ascii(12, "fmt ");
	view.setUint32(16, 16, true);
	view.setUint16(20, 1, true); // PCM
	view.setUint16(22, 1, true); // mono
	view.setUint32(24, sampleRate, true);
	view.setUint32(28, sampleRate * 2, true);
	view.setUint16(32, 2, true);
	view.setUint16(34, 16, true);
	ascii(36, "data");
	view.setUint32(40, samples.length * 2, true);
	for (let i = 0, offset = 44; i < samples.length; i++, offset += 2) {
		const s = Math.max(-1, Math.min(1, samples[i] ?? 0));
		view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
	}
	return new Blob([buffer], { type: "audio/wav" });
}

/** Sends a WAV to whisper-server and returns the trimmed transcript. */
export async function transcribeWav(
	serverUrl: string,
	wav: Blob,
	language = "tr",
	fetchImpl: typeof fetch = fetch,
	timeoutMs = TRANSCRIBE_TIMEOUT_MS,
): Promise<string> {
	const form = new FormData();
	form.append("file", wav, "voice.wav");
	form.append("language", language);
	form.append("temperature", "0.0");
	form.append("response_format", "json");
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), timeoutMs);
	let response: Response;
	try {
		response = await fetchImpl(`${serverUrl.replace(/\/+$/, "")}/inference`, {
			method: "POST",
			body: form,
			signal: controller.signal,
		});
	} catch (err) {
		if (controller.signal.aborted) throw new Error(VOICE_TIMEOUT_ERROR);
		throw err;
	} finally {
		clearTimeout(timer);
	}
	if (!response.ok) throw new Error(`whisper-server ${response.status}: ${await response.text()}`);
	const body = (await response.json()) as { text?: unknown; error?: unknown };
	if (typeof body.error === "string" && body.error) throw new Error(body.error);
	return String(body.text ?? "").trim();
}

/**
 * One recording at a time. stop() may arrive before start() resolved (a very
 * short key tap); it then waits for the recorder and stops it immediately.
 */
export class VoiceRecorder {
	private pending: Promise<{ recorder: MediaRecorder; done: Promise<Blob> }> | null = null;

	get recording(): boolean {
		return this.pending !== null;
	}

	start(): Promise<unknown> {
		if (this.pending) return this.pending;
		const pending = (async () => {
			const stream = await navigator.mediaDevices.getUserMedia({
				audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
			});
			const recorder = new MediaRecorder(stream);
			const chunks: Blob[] = [];
			recorder.ondataavailable = (event) => {
				if (event.data.size) chunks.push(event.data);
			};
			const done = new Promise<Blob>((resolve) => {
				recorder.onstop = () => {
					for (const track of stream.getTracks()) track.stop();
					resolve(new Blob(chunks, { type: recorder.mimeType }));
				};
			});
			recorder.start();
			return { recorder, done };
		})();
		this.pending = pending;
		pending.catch(() => {
			if (this.pending === pending) this.pending = null;
		});
		return pending;
	}

	/** Stops and returns the recording as a 16 kHz WAV, or null if there is none. */
	async stop(): Promise<Blob | null> {
		const pending = this.pending;
		if (!pending) return null;
		this.pending = null;
		const { recorder, done } = await pending;
		if (recorder.state !== "inactive") recorder.stop();
		const blob = await done;
		if (!blob.size) return null;
		return encodeWav(await decodeToMono16k(blob));
	}
}

/** True for the push-to-talk chord: Ctrl+Space without other modifiers. */
export function isPushToTalkKey(event: Pick<KeyboardEvent, "code" | "ctrlKey" | "altKey" | "metaKey">): boolean {
	return event.code === "Space" && event.ctrlKey && !event.altKey && !event.metaKey;
}

/**
 * Binds hold-to-talk on a window: press starts, releasing Space or Control (or
 * the window losing focus) ends. Returns the unbind function.
 */
export function bindPushToTalk(target: Window, handlers: { press: () => void; release: () => void }): () => void {
	let held = false;
	const down = (event: KeyboardEvent) => {
		if (!isPushToTalkKey(event)) return;
		event.preventDefault();
		if (held || event.repeat) return;
		held = true;
		handlers.press();
	};
	const up = (event: KeyboardEvent) => {
		if (!held || (event.code !== "Space" && event.key !== "Control")) return;
		held = false;
		handlers.release();
	};
	const blur = () => {
		if (!held) return;
		held = false;
		handlers.release();
	};
	target.addEventListener("keydown", down, true);
	target.addEventListener("keyup", up, true);
	target.addEventListener("blur", blur);
	return () => {
		target.removeEventListener("keydown", down, true);
		target.removeEventListener("keyup", up, true);
		target.removeEventListener("blur", blur);
	};
}
