import { describe, expect, it, vi } from "vitest";
import { bindPushToTalk, encodeWav, isPushToTalkKey, transcribeWav, VOICE_TIMEOUT_ERROR } from "./voice-capture";

describe("encodeWav", () => {
	it("writes a 16 kHz mono PCM16 header and clamps samples", async () => {
		const wav = encodeWav(new Float32Array([0, 1, -1, 2]));
		const view = new DataView(await wav.arrayBuffer());
		const ascii = (offset: number) => String.fromCharCode(...new Uint8Array(view.buffer, offset, 4));
		expect(ascii(0)).toBe("RIFF");
		expect(ascii(8)).toBe("WAVE");
		expect(view.getUint16(22, true)).toBe(1);
		expect(view.getUint32(24, true)).toBe(16000);
		expect(view.getUint16(34, true)).toBe(16);
		expect(view.getUint32(40, true)).toBe(8);
		expect(view.getInt16(46, true)).toBe(0x7fff);
		expect(view.getInt16(48, true)).toBe(-0x8000);
		expect(view.getInt16(50, true)).toBe(0x7fff);
	});
});

describe("transcribeWav", () => {
	it("posts the WAV with language=tr to /inference and trims the text", async () => {
		const fetchImpl = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) =>
			new Response(JSON.stringify({ text: " iyi günler\n" }), { status: 200 }),
		);
		const text = await transcribeWav("http://127.0.0.1:5000/", new Blob(["x"]), "tr", fetchImpl as typeof fetch);
		expect(text).toBe("iyi günler");
		const [url, init] = fetchImpl.mock.calls[0]!;
		expect(url).toBe("http://127.0.0.1:5000/inference");
		const body = init?.body as FormData;
		expect(body.get("language")).toBe("tr");
		expect(body.get("file")).toBeInstanceOf(Blob);
	});

	it("surfaces server errors", async () => {
		const fetchImpl = vi.fn(async () => new Response("boom", { status: 500 }));
		await expect(transcribeWav("http://127.0.0.1:1", new Blob(), "tr", fetchImpl as typeof fetch)).rejects.toThrow(
			"whisper-server 500: boom",
		);
	});
	it("gives up on a hung whisper-server instead of spinning forever (H1)", async () => {
		const fetchImpl = vi.fn(
			(_url: string | URL | Request, init?: RequestInit) =>
				new Promise<Response>((_resolve, reject) => {
					init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
				}),
		);
		await expect(
			transcribeWav("http://127.0.0.1:1", new Blob(["x"]), "tr", fetchImpl as typeof fetch, 20),
		).rejects.toThrow(VOICE_TIMEOUT_ERROR);
	});
});

describe("bindPushToTalk", () => {
	it("presses once on Ctrl+Space and releases on key up or blur", () => {
		const press = vi.fn();
		const release = vi.fn();
		const unbind = bindPushToTalk(window, { press, release });
		const down = new KeyboardEvent("keydown", { code: "Space", ctrlKey: true, cancelable: true });
		window.dispatchEvent(down);
		window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space", ctrlKey: true, repeat: true }));
		expect(press).toHaveBeenCalledTimes(1);
		expect(down.defaultPrevented).toBe(true);
		window.dispatchEvent(new KeyboardEvent("keyup", { code: "Space" }));
		expect(release).toHaveBeenCalledTimes(1);

		window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space", ctrlKey: true }));
		window.dispatchEvent(new Event("blur"));
		expect(release).toHaveBeenCalledTimes(2);

		unbind();
		window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space", ctrlKey: true }));
		expect(press).toHaveBeenCalledTimes(2);
	});

	it("ignores plain Space and other chords", () => {
		expect(isPushToTalkKey({ code: "Space", ctrlKey: false, altKey: false, metaKey: false })).toBe(false);
		expect(isPushToTalkKey({ code: "Space", ctrlKey: true, altKey: true, metaKey: false })).toBe(false);
		expect(isPushToTalkKey({ code: "KeyA", ctrlKey: true, altKey: false, metaKey: false })).toBe(false);
	});
});
