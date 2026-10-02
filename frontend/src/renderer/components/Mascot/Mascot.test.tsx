import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MASCOT_STATES } from "../../lib/mascot-state";
import { Mascot } from "./Mascot";

afterEach(() => {
	cleanup();
	vi.useRealTimers();
});

const counts = { workingCount: 2, slotCount: 3, notificationCount: 4 };

describe("Mascot", () => {
	it.each([
		["idle", "HAZIR"],
		["working", "AKTİF 2/3"],
		["done", "BİTTİ"],
		["error", "HATA"],
		["quota", "KOTA"],
		["listening", "KAYIT"],
		["notification", "YENİ 4"],
	] as const)("renders the %s row with screen text %j", (state, text) => {
		render(<Mascot {...counts} state={state} />);
		expect(screen.getByTestId("mascot")).toHaveAttribute("data-state", state);
		expect(screen.getByTestId("mascot-sprite")).toHaveAttribute("data-row", state);
		expect(screen.getByTestId("mascot-screen")).toHaveAttribute("data-screen-text", text);
	});

	it("alternates pages so long states never scroll off the screen", () => {
		vi.useFakeTimers();
		render(<Mascot {...counts} state="working" />);
		const screenEl = screen.getByTestId("mascot-screen");
		expect(screenEl).toHaveAttribute("data-screen-page", "AKTİF");
		expect(screenEl).toHaveAttribute("data-screen-scrolls", "false");
		act(() => {
			vi.advanceTimersByTime(1300);
		});
		expect(screenEl).toHaveAttribute("data-screen-page", "2/3");
		act(() => {
			vi.advanceTimersByTime(1300);
		});
		expect(screenEl).toHaveAttribute("data-screen-page", "AKTİF");
	});

	it("covers every state", () => {
		expect(MASCOT_STATES).toHaveLength(8);
	});

	it("jumps twice when done, then settles into the idle animation", () => {
		vi.useFakeTimers();
		render(<Mascot {...counts} state="done" />);
		// Each frame schedules the next one after rendering, so step frame by frame.
		for (const ms of [110, 140, 180, 220, 110, 140, 180, 220]) {
			act(() => {
				vi.advanceTimersByTime(ms);
			});
		}
		expect(screen.getByTestId("mascot-sprite")).toHaveAttribute("data-row", "idle");
		expect(screen.getByTestId("mascot-screen")).toHaveAttribute("data-screen-text", "BİTTİ");
	});

	it("wires the three buttons and disables voice until it is available", async () => {
		const onNewTask = vi.fn();
		const onNotifications = vi.fn();
		const onVoice = vi.fn();
		const { rerender } = render(
			<Mascot {...counts} onNewTask={onNewTask} onNotifications={onNotifications} onVoice={onVoice} state="idle" />,
		);
		await userEvent.click(screen.getByRole("button", { name: "New task" }));
		await userEvent.click(screen.getByRole("button", { name: "Notifications" }));
		expect(onNewTask).toHaveBeenCalledOnce();
		expect(onNotifications).toHaveBeenCalledOnce();
		expect(screen.getByRole("button", { name: "Voice input (not available yet)" })).toBeDisabled();

		rerender(<Mascot {...counts} onVoice={onVoice} state="listening" voiceAvailable />);
		const voice = screen.getByRole("button", { name: "Voice input" });
		expect(voice).toHaveAttribute("aria-pressed", "true");
		await userEvent.click(voice);
		expect(onVoice).toHaveBeenCalledOnce();
	});
});
