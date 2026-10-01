import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { quotaTone } from "./usage/QuotaMeter";

const mocks = vi.hoisted(() => ({
	slots: { data: undefined as unknown, isLoading: false, error: null as unknown },
	report: { data: undefined as unknown, isLoading: false, isFetching: false, error: null as unknown },
}));

vi.mock("@tanstack/react-router", () => ({ useNavigate: () => vi.fn() }));
vi.mock("../hooks/useCodexSlots", () => ({ useCodexSlots: () => mocks.slots }));
vi.mock("../hooks/useCcusageReport", () => ({
	useCcusageReport: () => mocks.report,
	useRefreshCcusageReport: () => ({ mutate: vi.fn(), isPending: false, error: null }),
}));
vi.mock("../hooks/useSessionUsageSummaries", () => ({ useSessionUsageSummaries: () => ({ data: new Map(), isLoading: false, error: null }) }));
vi.mock("../hooks/useWorkspaceQuery", () => ({ useWorkspaceQuery: () => ({ data: [] }) }));

import { UsageView } from "./UsageView";

const day = (totalTokens: number, costUsd: number) => ({ totalTokens, costUsd });

beforeEach(() => {
	mocks.slots = { data: undefined, isLoading: false, error: null };
	mocks.report = { data: undefined, isLoading: false, isFetching: false, error: null };
});

describe("quotaTone", () => {
	it("colours by what is left: >30% ok, 11–30% low, ≤10% out", () => {
		expect([0, 69, 70, 89, 90, 100].map(quotaTone)).toEqual(["ok", "ok", "low", "low", "out", "out"]);
	});
});

describe("UsageView (orkesterHAN cila)", () => {
	it("shows summary tiles with ccusage totals and ready slots", () => {
		mocks.slots.data = [
			{ slot: "1", primary: { usedPercent: 20 } },
			{ slot: "2", exhausted: true, primary: { usedPercent: 100 } },
			{ slot: "3", error: "context canceled" },
		];
		mocks.report.data = {
			available: true,
			generatedAt: "2026-09-30T10:00:00Z",
			since: "20260923",
			sources: [
				{ name: "claude", agent: "claude", today: day(1_000, 1), last7Days: day(10_000, 5) },
				{ name: "slot1", agent: "codex", today: day(500, 0.5), last7Days: day(2_000, 1) },
				{ name: "slot3", agent: "codex", error: "x", today: day(0, 0), last7Days: day(0, 0) },
			],
		};
		render(<UsageView />);
		const [today, week, slots] = screen.getAllByTestId("usage-stat");
		expect(today).toHaveTextContent("1,500 tokens · $1.50");
		expect(week).toHaveTextContent("12,000 tokens · $6.00");
		expect(slots).toHaveTextContent("1 / 3");
	});

	it("renders coloured quota meters and a readable slot error", () => {
		mocks.slots.data = [
			{ slot: "1", primary: { usedPercent: 20 }, secondary: { usedPercent: 80 } },
			{ slot: "2", exhausted: true, primary: { usedPercent: 100 } },
			{ slot: "3", error: "chat driver incompatible" },
		];
		render(<UsageView />);
		const tiles = screen.getAllByTestId("usage-slot");
		const meters = within(tiles[0]!).getAllByRole("meter");
		expect(meters.map((m) => m.getAttribute("data-tone"))).toEqual(["ok", "low"]);
		expect(meters[0]).toHaveAttribute("aria-valuenow", "80");
		expect(tiles[1]).toHaveTextContent("Quota full"); // kredi rozeti (ExhaustedBadge)
		expect(within(tiles[1]!).getByRole("meter")).toHaveAttribute("data-tone", "out");
		expect(tiles[2]).toHaveTextContent("Quota could not be read");
		expect(tiles[2]).toHaveTextContent("chat driver incompatible");
	});
	it("shows a credit-exhausted slot in red with its reason, not as a read failure (orkesterHAN)", () => {
		mocks.slots.data = [
			{ slot: "1", exhausted: true, exhaustedReason: "credits", error: "exhausted: credits", primary: { usedPercent: 39 } },
			{ slot: "2", primary: { usedPercent: 41 } },
		];
		render(<UsageView />);
		const [first] = screen.getAllByTestId("usage-slot");
		expect(within(first).getByTestId("usage-slot-exhausted")).toHaveTextContent("Out of credits");
		expect(first.className).toContain("border-destructive");
		expect(first).not.toHaveTextContent("exhausted: credits");
	});
});
