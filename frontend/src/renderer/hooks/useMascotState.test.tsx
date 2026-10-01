import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiDaemonStatus } from "../lib/api-client";
import { useMascotStore } from "../stores/mascot-store";
import { MASCOT_EVENT_MS, useMascotState } from "./useMascotState";

type FakeSession = { id: string; status: string; activity?: { state: string }; provisionState?: string; kind?: string };

const fake = vi.hoisted(() => ({
	sessions: [] as FakeSession[],
	accounts: [] as Array<{ capacity: { state: string; resetsAt?: string } }>,
	slots: null as null | Array<{ slot: string; exhausted?: boolean; resetsAt?: string; loggedIn?: boolean }>,
	unread: 0,
	playbookRuns: [] as Array<{ status: string; tasks: Array<{ status: string }> }>,
	spawnFailure: null as null | (() => void),
}));

vi.mock("@tanstack/react-query", async (importOriginal) => ({
	...(await importOriginal<typeof import("@tanstack/react-query")>()),
	useQuery: () => ({ data: fake.playbookRuns }),
}));
vi.mock("../lib/api-client", async (importOriginal) => ({
	...(await importOriginal<typeof import("../lib/api-client")>()),
	subscribeSpawnFailures: (listener: () => void) => {
		fake.spawnFailure = listener;
		return () => {
			fake.spawnFailure = null;
		};
	},
}));

vi.mock("./useWorkspaceQuery", () => ({
	useWorkspaceQuery: () => ({ data: [{ id: "p1", sessions: fake.sessions }] }),
}));
vi.mock("./useCodexAccountsQuery", () => ({
	useCodexAccountsQuery: () => ({ data: { accounts: fake.accounts } }),
}));
vi.mock("./useCodexSlots", () => ({
	useCodexSlots: () => ({ data: fake.slots }),
}));
vi.mock("./useNotificationsQuery", () => ({
	useNotificationsQuery: () => ({ data: { unread: fake.unread } }),
}));
vi.mock("../lib/notifications", () => ({
	getCachedUnreadCount: (data: { unread: number }) => data.unread,
}));
vi.mock("../types/workspace", () => ({
	workerSessions: (sessions: FakeSession[]) => sessions.filter((session) => session.kind !== "orchestrator"),
}));

beforeEach(() => {
	vi.useFakeTimers();
	fake.sessions = [];
	fake.accounts = [];
	fake.slots = null;
	fake.unread = 0;
	fake.playbookRuns = [];
	setApiDaemonStatus({ state: "ready", port: 3101 });
	useMascotStore.setState({ listening: false });
});

afterEach(() => {
	cleanup();
	vi.useRealTimers();
});

describe("useMascotState", () => {
	it("follows real session, notification, quota and voice events through all seven states", () => {
		const { result, rerender } = renderHook(() => useMascotState());
		expect(result.current.state).toBe("idle");

		fake.sessions = [
			{ id: "orch", status: "working", activity: { state: "active" }, kind: "orchestrator" },
			{ id: "w1", status: "working", activity: { state: "active" } },
			{ id: "w2", status: "working", activity: { state: "active" } },
		];
		rerender();
		expect(result.current).toMatchObject({ state: "working", workingCount: 2, slotCount: 3 });

		fake.sessions = [fake.sessions[0], { id: "w1", status: "pr_open", activity: { state: "idle" } }, fake.sessions[2]];
		rerender();
		expect(result.current.state).toBe("done");
		act(() => {
			vi.advanceTimersByTime(MASCOT_EVENT_MS);
		});
		expect(result.current.state).toBe("working");

		fake.sessions = [...fake.sessions, { id: "w3", status: "ci_failed" }];
		rerender();
		expect(result.current.state).toBe("error");

		fake.accounts = [{ capacity: { state: "exhausted", resetsAt: "2026-09-30T14:30:00Z" } }];
		rerender();
		expect(result.current).toMatchObject({ state: "quota", quotaResetsAt: "2026-09-30T14:30:00Z" });

		fake.unread = 2;
		rerender();
		expect(result.current).toMatchObject({ state: "notification", unreadCount: 2 });

		act(() => useMascotStore.getState().setListening(true));
		expect(result.current.state).toBe("listening");
		act(() => useMascotStore.getState().setListening(false));
		act(() => {
			vi.advanceTimersByTime(MASCOT_EVENT_MS);
		});
		expect(result.current.state).toBe("quota");
	});

	it("does not treat the first unread count as a new notification", () => {
		fake.unread = 5;
		const { result } = renderHook(() => useMascotState());
		expect(result.current).toMatchObject({ state: "idle", unreadCount: 5 });
	});
	it("takes the quota state from the A6 codex-slots registry", () => {
		// AO's global account says available; the per-worker slots are what counts.
		fake.accounts = [{ capacity: { state: "available" } }];
		fake.slots = [
			{ slot: "1", exhausted: true, resetsAt: "2026-10-03T08:13:48Z" },
			{ slot: "2", exhausted: true, resetsAt: "2026-09-30T05:22:09Z" },
			{ slot: "3", exhausted: false, loggedIn: false },
		];
		const { result, rerender } = renderHook(() => useMascotState());
		expect(result.current).toMatchObject({ state: "quota", quotaResetsAt: "2026-09-30T05:22:09Z", slotCount: 2 });

		fake.slots = [...fake.slots.slice(0, 2), { slot: "3", exhausted: false, loggedIn: true }];
		rerender();
		expect(result.current.state).toBe("idle");
	});

	it("shows HATA and drops the stale working count when the daemon dies (O7)", () => {
		fake.sessions = [{ id: "w1", status: "working", activity: { state: "active" } }];
		const { result } = renderHook(() => useMascotState());
		expect(result.current).toMatchObject({ state: "working", workingCount: 1 });
		act(() => setApiDaemonStatus({ state: "stopped", code: "exited", exitCode: 4294967295 }));
		expect(result.current).toMatchObject({ state: "error", workingCount: 0 });
		act(() => setApiDaemonStatus({ state: "starting" }));
		expect(result.current.state).toBe("working");
	});

	it("waits instead of saying BİTTİ when a worker stops for approval (D2)", () => {
		fake.sessions = [{ id: "w1", status: "working", activity: { state: "active" } }];
		const { result, rerender } = renderHook(() => useMascotState());
		fake.sessions = [{ id: "w1", status: "needs_input", activity: { state: "waiting_input" } }];
		rerender();
		expect(result.current.state).toBe("waiting");
		fake.sessions = [{ id: "w1", status: "idle", activity: { state: "idle" } }];
		rerender();
		expect(result.current.state).toBe("idle");
	});

	it("shows HATA for a rejected worker start (D2)", () => {
		const { result } = renderHook(() => useMascotState());
		act(() => fake.spawnFailure?.());
		expect(result.current.state).toBe("error");
		act(() => {
			vi.advanceTimersByTime(MASCOT_EVENT_MS);
		});
		expect(result.current.state).toBe("idle");
	});

	it("counts running playbook tasks as working (D2)", () => {
		fake.playbookRuns = [
			{ status: "running", tasks: [{ status: "running" }, { status: "pending" }, { status: "passed" }] },
			{ status: "completed", tasks: [{ status: "running" }] },
		];
		const { result } = renderHook(() => useMascotState());
		expect(result.current).toMatchObject({ state: "working", workingCount: 1, slotCount: 3 });
	});
});
