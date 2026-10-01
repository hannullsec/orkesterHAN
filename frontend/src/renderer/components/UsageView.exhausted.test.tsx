import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { ExhaustedBadge } from "./UsageView";

describe("ExhaustedBadge", () => {
	it("shows a red out-of-credits badge with the retry time", () => {
		render(<ExhaustedBadge slot={{ slot: "1", exhausted: true, exhaustedReason: "credits", resetsAt: "2026-09-30T23:00:00Z" }} />);
		const badge = screen.getByTestId("usage-slot-exhausted");
		expect(badge.textContent).toBe("Out of credits");
		expect(badge.className).toContain("text-destructive");
		expect(badge.getAttribute("title")).toMatch(/^Retry after /);
	});

	it("falls back to the quota label", () => {
		render(<ExhaustedBadge slot={{ slot: "2", exhausted: true }} />);
		expect(screen.getByTestId("usage-slot-exhausted").textContent).toBe("Quota full");
	});
});
