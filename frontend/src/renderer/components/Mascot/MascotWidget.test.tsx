import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WidgetVoiceDeps } from "../../hooks/useWidgetVoice";
import type { SpeechTarget } from "../../lib/mascot-send";
import { SPEECH_HISTORY_LIMIT, loadSpeechHistory, rememberSpeech } from "../../lib/speech-history";
import type { PushToTalkEvent } from "../../../shared/mascot-widget";
import { useMascotStore } from "../../stores/mascot-store";
import { MascotWidget } from "./MascotWidget";

const TURKISH = "İyi günler, yarın saat üçte toplantı var mı?";

const fake = vi.hoisted(() => ({
	pushToTalk: null as ((event: PushToTalkEvent) => void) | null,
	setExpanded: vi.fn(),
}));

vi.mock("../../hooks/useMascotState", () => ({
	useMascotState: () => ({ state: "idle", workingCount: 1, slotCount: 3, unreadCount: 0 }),
}));
vi.mock("../../hooks/useWorkspaceQuery", () => ({
	useWorkspaceQuery: () => ({
		data: [
			{
				id: "p1",
				name: "orkestra",
				sessions: [{ id: "s1", title: "Planlama", status: "idle", isTerminated: false }],
			},
		],
	}),
}));
vi.mock("../../lib/bridge", async (importOriginal) => {
	const original = await importOriginal<typeof import("../../lib/bridge")>();
	return {
		aoBridge: {
			...original.aoBridge,
			mascotWidget: {
				...original.aoBridge.mascotWidget,
				setExpanded: fake.setExpanded,
				onPushToTalk: (callback: (event: PushToTalkEvent) => void) => {
					fake.pushToTalk = callback;
					return () => {
						fake.pushToTalk = null;
					};
				},
			},
		},
	};
});

function voiceDeps(transcript: string): WidgetVoiceDeps & { transcribe: ReturnType<typeof vi.fn> } {
	let recording = false;
	return {
		fetchStatus: async () => ({ available: true, running: true, language: "tr", url: "http://127.0.0.1:9999" }),
		startServer: async () => ({ available: true, running: true, language: "tr", url: "http://127.0.0.1:9999" }),
		recorder: {
			get recording() {
				return recording;
			},
			start: async () => {
				recording = true;
				return undefined;
			},
			stop: async () => {
				recording = false;
				return new Blob(["RIFF"], { type: "audio/wav" });
			},
		},
		transcribe: vi.fn(async () => transcript),
	};
}

function wrapper({ children }: { children: ReactNode }) {
	return <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
}

let fetchSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
	window.localStorage.clear();
	fake.setExpanded.mockClear();
	fetchSpy = vi.spyOn(globalThis, "fetch");
});
afterEach(() => {
	cleanup();
	fetchSpy.mockRestore();
});

describe("MascotWidget speech bubble", () => {
	it("shows Turkish dictation as editable text and sends nothing until Send is pressed", async () => {
		const send = vi.fn(async (_target: SpeechTarget, _text: string) => undefined);
		const deps = voiceDeps(TURKISH);
		render(<MascotWidget daemonReady send={send} voiceDeps={deps} />, { wrapper });

		// Global Ctrl+Alt+Space hold: press, speak, release.
		await waitFor(() => expect(screen.getByRole("button", { name: "Voice input" })).toBeEnabled());
		act(() => fake.pushToTalk?.("press"));
		act(() => fake.pushToTalk?.("release"));

		const textbox = await screen.findByRole("textbox", { name: "Dictated text" });
		expect(textbox).toHaveValue(TURKISH);
		expect(deps.transcribe).toHaveBeenCalledWith("http://127.0.0.1:9999", expect.any(Blob), "tr");
		expect(fake.setExpanded).toHaveBeenLastCalledWith(true);

		// Editing, copying and target picking never send.
		await userEvent.type(textbox, " Evet.");
		await userEvent.selectOptions(screen.getByRole("combobox", { name: "Send to" }), "session:s1");
		await userEvent.click(screen.getByRole("button", { name: "Edit" }));
		expect(send).not.toHaveBeenCalled();
		expect(fetchSpy).not.toHaveBeenCalled();

		await userEvent.click(screen.getByRole("button", { name: "Send" }));
		expect(send).toHaveBeenCalledOnce();
		expect(send).toHaveBeenCalledWith(expect.objectContaining({ kind: "session", sessionId: "s1" }), `${TURKISH} Evet.`);
		expect(await screen.findByRole("status")).toHaveTextContent("Sent");
	});

	it("keeps a closed bubble's text in history and deletes on Delete", async () => {
		const send = vi.fn();
		render(<MascotWidget daemonReady send={send} voiceDeps={voiceDeps(TURKISH)} />, { wrapper });
		await waitFor(() => expect(screen.getByRole("button", { name: "Voice input" })).toBeEnabled());
		await userEvent.click(screen.getByRole("button", { name: "Voice input" }));
		await userEvent.click(screen.getByRole("button", { name: "Voice input" }));
		await screen.findByRole("textbox", { name: "Dictated text" });

		await userEvent.click(screen.getByRole("button", { name: "Close" }));
		expect(screen.queryByTestId("speech-bubble")).not.toBeInTheDocument();
		expect(loadSpeechHistory().map((entry) => entry.text)).toEqual([TURKISH]);
		expect(fake.setExpanded).toHaveBeenLastCalledWith(false);

		await userEvent.click(screen.getByRole("button", { name: "New task" }));
		await userEvent.click(screen.getByRole("button", { name: "History" }));
		await userEvent.click(screen.getByRole("button", { name: TURKISH }));
		expect(screen.getByRole("textbox", { name: "Dictated text" })).toHaveValue(TURKISH);
		await userEvent.click(screen.getByRole("button", { name: "Delete" }));
		expect(loadSpeechHistory()).toEqual([]);
		expect(send).not.toHaveBeenCalled();
	});

	it("keeps only the last 20 notes", () => {
		for (let i = 0; i < 25; i++) rememberSpeech({ id: String(i), text: `not ${i}`, createdAt: new Date().toISOString() });
		const history = loadSpeechHistory();
		expect(history).toHaveLength(SPEECH_HISTORY_LIMIT);
		expect(history[0].text).toBe("not 24");
	});
});

describe("MascotWidget while whisper warms up (orkesterHAN)", () => {
	it("shows preparing, does not record or listen, and records once the server is ready", async () => {
		useMascotStore.setState({ listening: false, voiceAvailable: false });
		const deps = voiceDeps(TURKISH);
		let running = false;
		deps.fetchStatus = async () =>
			running
				? { available: true, running: true, language: "tr", url: "http://127.0.0.1:9999" }
				: { available: true, running: false, starting: true, language: "tr" };
		const startSpy = vi.fn(deps.startServer);
		deps.startServer = startSpy;
		render(<MascotWidget daemonReady send={vi.fn()} voiceDeps={deps} />, { wrapper });
		// H1: the mic is off while warming, with the reason as its label.
		const mic = await screen.findByRole("button", { name: "Preparing voice…" });
		expect(mic).toBeDisabled();
		await userEvent.click(mic);
		expect(deps.recorder.recording).toBe(false);

		act(() => fake.pushToTalk?.("press"));
		expect(deps.recorder.recording).toBe(false);
		expect(useMascotStore.getState().listening).toBe(false);
		expect(useMascotStore.getState().voiceAvailable).toBe(false);
		expect(startSpy).not.toHaveBeenCalled(); // a start is already in flight (preload)
		expect(await screen.findByText(/Preparing voice/)).toBeInTheDocument();
		act(() => fake.pushToTalk?.("release"));

		running = true;
		await waitFor(() => expect(useMascotStore.getState().voiceAvailable).toBe(true), { timeout: 4000 });
		expect(screen.getByRole("button", { name: "Voice input" })).toBeEnabled();
		act(() => fake.pushToTalk?.("press"));
		expect(deps.recorder.recording).toBe(true);
		expect(useMascotStore.getState().listening).toBe(true);
		act(() => fake.pushToTalk?.("release"));
		await waitFor(() => expect(screen.getByRole("textbox", { name: "Dictated text" })).toHaveValue(TURKISH));
	});
});

describe("MascotWidget voice reasons (orkesterHAN D1)", () => {
	it("says why the mic is off when the whisper model is missing", async () => {
		const deps = voiceDeps(TURKISH);
		deps.fetchStatus = async () => ({
			available: false,
			running: false,
			language: "tr",
			reason: "whisper model not found at C:/voice/models/ggml.bin",
		});
		render(<MascotWidget daemonReady send={vi.fn()} voiceDeps={deps} />, { wrapper });
		const mic = await screen.findByRole("button", { name: /whisper model not found/ });
		expect(mic).toBeDisabled();
	});
});
