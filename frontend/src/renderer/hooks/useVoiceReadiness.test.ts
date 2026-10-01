import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_RECORDING_MS, VOICE_TIMEOUT_ERROR } from "../lib/voice-capture";
import { useRecordingLimit, voiceErrorReason } from "./useVoiceReadiness";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("useRecordingLimit (orkesterHAN H1)", () => {
	it("stops a recording whose stop click was lost", () => {
		const stop = vi.fn();
		const { rerender } = renderHook(({ recording }) => useRecordingLimit(recording, stop), {
			initialProps: { recording: true },
		});
		vi.advanceTimersByTime(MAX_RECORDING_MS - 1);
		expect(stop).not.toHaveBeenCalled();
		vi.advanceTimersByTime(1);
		expect(stop).toHaveBeenCalledOnce();

		rerender({ recording: false });
		vi.advanceTimersByTime(MAX_RECORDING_MS * 2);
		expect(stop).toHaveBeenCalledOnce();
	});

	it("does not stop a recording that ended in time", () => {
		const stop = vi.fn();
		const { rerender } = renderHook(({ recording }) => useRecordingLimit(recording, stop), {
			initialProps: { recording: true },
		});
		vi.advanceTimersByTime(3_000);
		rerender({ recording: false });
		vi.advanceTimersByTime(MAX_RECORDING_MS);
		expect(stop).not.toHaveBeenCalled();
	});

	it("localizes the timeout reason", () => {
		expect(voiceErrorReason(VOICE_TIMEOUT_ERROR, () => "çok uzun sürdü")).toBe("çok uzun sürdü");
		expect(voiceErrorReason("boom", () => "x")).toBe("boom");
	});
});
