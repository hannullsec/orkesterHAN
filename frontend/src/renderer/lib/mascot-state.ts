// Mascot state derivation (PLAN A10). Pure functions so every state can be
// driven by a test; `useMascotState` feeds them with live daemon data.

export const MASCOT_STATES = ["idle", "working", "done", "error", "quota", "listening", "notification", "waiting"] as const;

export type MascotState = (typeof MASCOT_STATES)[number];

/** The subset of a worker session the mascot reads. */
export type MascotWorker = {
	id: string;
	status: string;
	activityState?: string;
	provisionState?: "provisioning" | "ready" | "failed";
	isTerminated?: boolean;
};

export type MascotCodexAccount = {
	capacityState: string;
	resetsAt?: string | null;
};

export type MascotInput = {
	workers: MascotWorker[];
	codexAccounts: MascotCodexAccount[];
	/** Voice capture in progress (A9 sets this through the mascot store). */
	listening: boolean;
	/** A new unread notification arrived recently. */
	recentNotification: boolean;
	/** A worker finished recently. */
	recentDone: boolean;
	/** orkesterHAN O7: the daemon exited or failed; worker data is stale. */
	daemonDown?: boolean;
	/** orkesterHAN D2: the daemon rejected a worker start recently. */
	recentStartFailure?: boolean;
	/** orkesterHAN D2: playbook tasks running right now (they are not AO sessions). */
	playbookWorking?: number;
};

export type MascotView = {
	state: MascotState;
	workingCount: number;
	slotCount: number;
	/** Earliest reset time when every Codex slot is exhausted. */
	quotaResetsAt?: string;
};

const DEFAULT_SLOT_COUNT = 3;

export function workerIsLive(worker: MascotWorker): boolean {
	return worker.isTerminated !== true && worker.status !== "terminated";
}

export function workerIsWorking(worker: MascotWorker): boolean {
	return workerIsLive(worker) && (worker.status === "working" || worker.activityState === "active");
}

/** orkesterHAN D2: the worker stopped to ask the user (approval, question). */
export function workerIsWaiting(worker: MascotWorker): boolean {
	return (
		workerIsLive(worker) &&
		(worker.status === "needs_input" || worker.activityState === "waiting_input" || worker.activityState === "blocked")
	);
}

export function workerHasFailed(worker: MascotWorker): boolean {
	return workerIsLive(worker) && (worker.status === "ci_failed" || worker.provisionState === "failed");
}

export function allCodexSlotsExhausted(accounts: MascotCodexAccount[]): boolean {
	return accounts.length > 0 && accounts.every((account) => account.capacityState === "exhausted");
}

function earliestReset(accounts: MascotCodexAccount[]): string | undefined {
	const times = accounts
		.map((account) => account.resetsAt)
		.filter((value): value is string => typeof value === "string" && value !== "")
		.sort();
	return times[0];
}

/**
 * Priority: listening > daemon down > new notification > quota > error >
 * waiting for the user > done > working > idle. Transient events
 * (notification, done, start failure) win briefly, then the steady state returns.
 */
export function deriveMascotView(input: MascotInput): MascotView {
	const slotCount = input.codexAccounts.length || DEFAULT_SLOT_COUNT;
	const workingCount = input.workers.filter(workerIsWorking).length + (input.playbookWorking ?? 0);
	const base = { workingCount, slotCount };
	if (input.listening) return { ...base, state: "listening" };
	// Daemon gone: the last worker list is stale, so no "working n/m" from it.
	if (input.daemonDown) return { state: "error", workingCount: 0, slotCount };
	if (input.recentNotification) return { ...base, state: "notification" };
	if (allCodexSlotsExhausted(input.codexAccounts)) {
		return { ...base, state: "quota", quotaResetsAt: earliestReset(input.codexAccounts) };
	}
	if (input.workers.some(workerHasFailed) || input.recentStartFailure) return { ...base, state: "error" };
	if (input.workers.some(workerIsWaiting)) return { ...base, state: "waiting" };
	if (input.recentDone) return { ...base, state: "done" };
	if (workingCount > 0) return { ...base, state: "working" };
	return { ...base, state: "idle" };
}

/** Ids of workers that were working in `previous` and have finished (not failed, not waiting on the user). */
export function finishedWorkerIds(previous: MascotWorker[], next: MascotWorker[]): string[] {
	const wasWorking = new Set(previous.filter(workerIsWorking).map((worker) => worker.id));
	return next
		.filter(
			(worker) =>
				wasWorking.has(worker.id) && !workerIsWorking(worker) && !workerHasFailed(worker) && !workerIsWaiting(worker),
		)
		.map((worker) => worker.id);
}
