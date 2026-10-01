import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "../ui/tooltip";

const { getMock, postMock, transcribeMock, recorderState } = vi.hoisted(() => ({
	getMock: vi.fn(),
	postMock: vi.fn(),
	transcribeMock: vi.fn(),
	recorderState: { recording: false },
}));

vi.mock("../../lib/api-client", () => ({
	apiClient: { GET: getMock, POST: postMock },
	apiErrorMessage: (_error: unknown, fallback: string) => fallback,
}));

vi.mock("../../lib/voice-capture", async (importOriginal) => {
	const actual = await importOriginal<typeof import("../../lib/voice-capture")>();
	class FakeRecorder {
		get recording() {
			return recorderState.recording;
		}
		async start() {
			recorderState.recording = true;
		}
		async stop() {
			recorderState.recording = false;
			return new Blob(["wav"], { type: "audio/wav" });
		}
	}
	return { ...actual, VoiceRecorder: FakeRecorder, transcribeWav: transcribeMock };
});

import { useMascotStore } from "../../stores/mascot-store";
import { VoiceButton } from "./VoiceButton";

function renderButton(onText = vi.fn()) {
	render(
		<TooltipProvider>
			<form>
				<VoiceButton onText={onText} />
			</form>
		</TooltipProvider>,
	);
	return onText;
}

describe("VoiceButton", () => {
	beforeEach(() => {
		getMock.mockReset();
		postMock.mockReset();
		transcribeMock.mockReset();
		recorderState.recording = false;
	});

	it("is disabled with the daemon's reason when voice is unavailable", async () => {
		getMock.mockResolvedValue({ data: { available: false, running: false, language: "tr", reason: "whisper model not found" } });
		renderButton();
		const button = await screen.findByRole("button", { name: "Dictate" });
		expect(button).toBeDisabled();
		fireEvent.keyDown(window, { code: "Space", ctrlKey: true });
		expect(postMock).not.toHaveBeenCalled();
	});

	it("hold Ctrl+Space records when the warmed server runs and hands Turkish text to onText", async () => {
		getMock.mockResolvedValue({ data: { available: true, running: true, language: "tr", url: "http://127.0.0.1:4321" } });
		postMock.mockResolvedValue({ data: { available: true, running: true, language: "tr", url: "http://127.0.0.1:4321" } });
		transcribeMock.mockResolvedValue("iyi günler");
		const onText = renderButton();
		const button = await screen.findByRole("button", { name: "Dictate" });
		await waitFor(() => expect(button).toBeEnabled());

		act(() => {
			fireEvent.keyDown(window, { code: "Space", ctrlKey: true });
		});
		expect(button).toHaveAttribute("data-voice-phase", "recording");

		await act(async () => {
			fireEvent.keyUp(window, { code: "Space" });
		});
		await waitFor(() => expect(onText).toHaveBeenCalledWith("iyi günler"));
		expect(postMock).toHaveBeenCalledWith("/api/v1/voice/start");
		expect(transcribeMock).toHaveBeenCalledWith("http://127.0.0.1:4321", expect.any(Blob), "tr");
		expect(button).toHaveAttribute("data-voice-phase", "idle");
	});
	it("drives the mascot: listening while recording, and the mascot mic toggles dictation (orkesterHAN A9×A10)", async () => {
		useMascotStore.setState({ listening: false, voiceAvailable: false, voiceToggleSeq: 0 });
		getMock.mockResolvedValue({ data: { available: true, running: true, language: "tr", url: "http://127.0.0.1:4321" } });
		postMock.mockResolvedValue({ data: { available: true, running: true, language: "tr", url: "http://127.0.0.1:4321" } });
		transcribeMock.mockResolvedValue("merhaba");
		const onText = renderButton();
		const button = await screen.findByRole("button", { name: "Dictate" });
		await waitFor(() => expect(button).toBeEnabled());
		expect(useMascotStore.getState().voiceAvailable).toBe(true);

		act(() => useMascotStore.getState().requestVoiceToggle());
		expect(button).toHaveAttribute("data-voice-phase", "recording");
		expect(useMascotStore.getState().listening).toBe(true);

		await act(async () => useMascotStore.getState().requestVoiceToggle());
		await waitFor(() => expect(onText).toHaveBeenCalledWith("merhaba"));
		expect(useMascotStore.getState().listening).toBe(false);
	});

	it("does not record or show listening while the server is still warming (orkesterHAN)", async () => {
		useMascotStore.setState({ listening: false, voiceAvailable: false, voiceToggleSeq: 0 });
		getMock.mockResolvedValueOnce({ data: { available: true, running: false, starting: true, language: "tr" } });
		getMock.mockResolvedValue({ data: { available: true, running: true, language: "tr", url: "http://127.0.0.1:4321" } });
		renderButton();
		const button = await screen.findByRole("button", { name: "Dictate" });
		expect(button).toHaveAttribute("data-voice-preparing", "true");
		expect(button).toBeDisabled();
		expect(useMascotStore.getState().voiceAvailable).toBe(false);
		act(() => {
			fireEvent.keyDown(window, { code: "Space", ctrlKey: true });
		});
		expect(button).toHaveAttribute("data-voice-phase", "idle");
		expect(useMascotStore.getState().listening).toBe(false);
		expect(postMock).not.toHaveBeenCalled();

		// Polling sees the warmed server; now the mascot mic is enabled and recording works.
		await waitFor(() => expect(button).not.toHaveAttribute("data-voice-preparing"), { timeout: 4000 });
		expect(button).toBeEnabled();
		expect(useMascotStore.getState().voiceAvailable).toBe(true);
		act(() => {
			fireEvent.keyDown(window, { code: "Space", ctrlKey: true });
		});
		expect(button).toHaveAttribute("data-voice-phase", "recording");
		expect(useMascotStore.getState().listening).toBe(true);
	});

	it("kicks a start when voice is installed but not started (preload off)", async () => {
		getMock.mockResolvedValue({ data: { available: true, running: false, language: "tr" } });
		postMock.mockResolvedValue({ data: { available: true, running: true, language: "tr", url: "http://127.0.0.1:4321" } });
		renderButton();
		const button = await screen.findByRole("button", { name: "Dictate" });
		expect(button).toBeEnabled();
		act(() => {
			fireEvent.click(button);
		});
		expect(button).toHaveAttribute("data-voice-phase", "idle");
		expect(postMock).toHaveBeenCalledWith("/api/v1/voice/start");
		await waitFor(() => expect(button).not.toHaveAttribute("data-voice-preparing"));
	});
});
