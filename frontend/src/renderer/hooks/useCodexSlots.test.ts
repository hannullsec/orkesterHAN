import { describe, expect, it } from "vitest";
import { normalizeCodexSlots } from "./useCodexSlots";

describe("normalizeCodexSlots", () => {
	it("reads the suggested A6 shape", () => {
		const slots = normalizeCodexSlots({
			slots: [{
				slot: "2", codexHome: "C:/u/.codex-2", account: "a@b", planType: "plus",
				primary: { usedPercent: 42, windowMinutes: 300, resetsAt: "2026-09-30T08:00:00Z" },
			}],
		});
		expect(slots).toEqual([{
			slot: "2", codexHome: "C:/u/.codex-2", account: "a@b", planType: "plus",
			primary: { usedPercent: 42, windowMinutes: 300, resetsAt: "2026-09-30T08:00:00Z" },
			secondary: undefined, exhausted: undefined, error: undefined,
		}]);
	});

	it("tolerates app-server rateLimits and unix reset seconds", () => {
		const [slot] = normalizeCodexSlots([{ id: 3, rateLimits: {
			primary: { used_percent: 100, windowDurationMins: 300, resets_at: 1_790_000_000 },
			secondary: { usedPercent: 10 },
		}, exhausted: true }]);
		expect(slot.slot).toBe("3");
		expect(slot.primary).toEqual({ usedPercent: 100, windowMinutes: 300, resetsAt: new Date(1_790_000_000_000).toISOString() });
		expect(slot.secondary?.usedPercent).toBe(10);
		expect(slot.exhausted).toBe(true);
	});

	it("keeps the provider-learned exhaustion reason", () => {
		const [slot] = normalizeCodexSlots({ slots: [{ slot: "1", exhausted: true, exhaustedReason: "credits", error: "exhausted: credits" }] });
		expect(slot.exhaustedReason).toBe("credits");
		expect(slot.error).toBe("exhausted: credits");
	});

	it("returns an empty list for unknown bodies", () => {
		expect(normalizeCodexSlots(null)).toEqual([]);
		expect(normalizeCodexSlots({ slots: "x" })).toEqual([]);
	});
});
