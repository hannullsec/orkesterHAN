import { describe, expect, it } from "vitest";
import { deriveMascotView, finishedWorkerIds, type MascotInput, type MascotWorker } from "./mascot-state";

const quiet: MascotInput = {
	workers: [],
	codexAccounts: [],
	listening: false,
	recentNotification: false,
	recentDone: false,
};

const working: MascotWorker = { id: "w1", status: "working", activityState: "active" };
const idle: MascotWorker = { id: "w2", status: "idle", activityState: "idle" };

describe("deriveMascotView", () => {
	it("is idle with no workers", () => {
		expect(deriveMascotView(quiet)).toMatchObject({ state: "idle", workingCount: 0, slotCount: 3 });
	});

	it("is working and counts running workers against Codex slots", () => {
		const view = deriveMascotView({
			...quiet,
			workers: [working, { ...working, id: "w3" }, idle, { ...working, id: "gone", isTerminated: true }],
			codexAccounts: [{ capacityState: "available" }, { capacityState: "near_limit" }, { capacityState: "available" }],
		});
		expect(view).toMatchObject({ state: "working", workingCount: 2, slotCount: 3 });
	});

	it("shows done after a worker finished", () => {
		expect(deriveMascotView({ ...quiet, recentDone: true }).state).toBe("done");
	});

	it("shows error for a CI failure or a failed start", () => {
		expect(deriveMascotView({ ...quiet, workers: [working, { id: "x", status: "ci_failed" }] }).state).toBe("error");
		expect(deriveMascotView({ ...quiet, workers: [{ id: "y", status: "idle", provisionState: "failed" }] }).state).toBe("error");
		expect(deriveMascotView({ ...quiet, workers: [{ id: "z", status: "ci_failed", isTerminated: true }] }).state).toBe("idle");
	});

	it("shows quota only when every Codex slot is exhausted", () => {
		const exhausted = [
			{ capacityState: "exhausted", resetsAt: "2026-09-30T15:00:00Z" },
			{ capacityState: "exhausted", resetsAt: "2026-09-30T14:30:00Z" },
		];
		expect(deriveMascotView({ ...quiet, workers: [working], codexAccounts: exhausted })).toMatchObject({
			state: "quota",
			quotaResetsAt: "2026-09-30T14:30:00Z",
		});
		expect(
			deriveMascotView({ ...quiet, codexAccounts: [...exhausted, { capacityState: "available" }] }).state,
		).toBe("idle");
	});

	it("shows listening while voice capture runs", () => {
		expect(deriveMascotView({ ...quiet, listening: true, recentNotification: true }).state).toBe("listening");
	});

	it("shows a new notification above steady states", () => {
		expect(deriveMascotView({ ...quiet, workers: [working], recentNotification: true }).state).toBe("notification");
	});
});

describe("finishedWorkerIds", () => {
	it("reports workers that stopped working without failing", () => {
		const before = [working, { ...working, id: "w4" }, idle];
		const after = [{ ...working, status: "pr_open", activityState: "idle" }, { ...working, id: "w4", status: "ci_failed", activityState: "idle" }, idle];
		expect(finishedWorkerIds(before, after)).toEqual(["w1"]);
		expect(finishedWorkerIds(before, before)).toEqual([]);
	});
});
