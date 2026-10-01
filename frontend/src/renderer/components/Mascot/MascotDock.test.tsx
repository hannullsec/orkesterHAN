import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useMascotStore } from "../../stores/mascot-store";
import { useUiStore } from "../../stores/ui-store";
import { MascotDock } from "./MascotDock";

const fake = vi.hoisted(() => ({
	voice: undefined as undefined | { available: boolean; running: boolean; starting?: boolean; url?: string; reason?: string; language: string },
	dictate: vi.fn(),
}));

vi.mock("@tanstack/react-router", () => ({ useParams: () => ({}) }));
vi.mock("../../hooks/useMascotState", () => ({
	useMascotState: () => ({ state: "idle", workingCount: 0, slotCount: 3, unreadCount: 0 }),
}));
vi.mock("../../hooks/useWorkspaceQuery", () => ({ useWorkspaceQuery: () => ({ data: [] }) }));
vi.mock("../../hooks/useVoiceReadiness", async (importOriginal) => ({
	...(await importOriginal<typeof import("../../hooks/useVoiceReadiness")>()),
	useVoiceStatusQuery: () => ({ data: fake.voice }),
}));
vi.mock("../../lib/bridge", async (importOriginal) => {
	const original = await importOriginal<typeof import("../../lib/bridge")>();
	return {
		aoBridge: { ...original.aoBridge, mascotWidget: { ...original.aoBridge.mascotWidget, dictate: fake.dictate } },
	};
});

beforeEach(() => {
	fake.dictate.mockClear();
	fake.voice = undefined;
	useMascotStore.setState({ voiceAvailable: false, listening: false });
	useUiStore.setState({ mascotVisible: true });
});
afterEach(cleanup);

describe("MascotDock mic (orkesterHAN D1)", () => {
	it("is enabled when voice is ready even without a composer and dictates into the widget", async () => {
		fake.voice = { available: true, running: true, url: "http://127.0.0.1:9", language: "tr" };
		render(<MascotDock />);
		const mic = screen.getByRole("button", { name: /desktop mascot bubble/ });
		expect(mic).toBeEnabled();
		await userEvent.click(mic);
		expect(fake.dictate).toHaveBeenCalledOnce();
	});

	it("toggles the open composer's dictation when one has a working mic", async () => {
		fake.voice = { available: true, running: true, url: "http://127.0.0.1:9", language: "tr" };
		useMascotStore.setState({ voiceAvailable: true, voiceToggleSeq: 0 });
		render(<MascotDock />);
		await userEvent.click(screen.getByRole("button", { name: "Voice input" }));
		expect(useMascotStore.getState().voiceToggleSeq).toBe(1);
		expect(fake.dictate).not.toHaveBeenCalled();
	});

	it("is off while warming and says so", () => {
		fake.voice = { available: true, running: false, starting: true, language: "tr" };
		render(<MascotDock />);
		expect(screen.getByRole("button", { name: "Preparing voice…" })).toBeDisabled();
	});

	it("shows why voice is unavailable (missing model)", () => {
		fake.voice = { available: false, running: false, language: "tr", reason: "whisper model not found" };
		render(<MascotDock />);
		expect(screen.getByRole("button", { name: /whisper model not found/ })).toBeDisabled();
	});
});
