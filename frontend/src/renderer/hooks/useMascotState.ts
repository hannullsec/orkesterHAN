import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { DaemonStatus } from "../../shared/daemon-status";
import { apiClient, getApiDaemonStatus, subscribeApiDaemonStatus, subscribeSpawnFailures } from "../lib/api-client";
import { getCachedUnreadCount } from "../lib/notifications";
import {
	deriveMascotView,
	finishedWorkerIds,
	type MascotCodexAccount,
	type MascotView,
	type MascotWorker,
} from "../lib/mascot-state";
import { useMascotStore } from "../stores/mascot-store";
import { workerSessions } from "../types/workspace";
import { useCodexAccountsQuery } from "./useCodexAccountsQuery";
import { useCodexSlots } from "./useCodexSlots";
import { useNotificationsQuery } from "./useNotificationsQuery";
import { useWorkspaceQuery } from "./useWorkspaceQuery";

/** How long a transient event (new notification, finished worker) stays on the mascot. */
export const MASCOT_EVENT_MS = 6000;

function useTransientFlag(): [boolean, () => void] {
	const [on, setOn] = useState(false);
	const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	useEffect(() => () => clearTimeout(timer.current), []);
	const trigger = () => {
		clearTimeout(timer.current);
		setOn(true);
		timer.current = setTimeout(() => setOn(false), MASCOT_EVENT_MS);
	};
	return [on, trigger];
}

export type MascotData = MascotView & { unreadCount: number };

/** O7: the daemon exited or failed (a clean, user-requested stop has no code). */
export function daemonIsDown(status: DaemonStatus): boolean {
	return (status.state === "stopped" || status.state === "error") && status.code !== undefined;
}

const PLAYBOOK_POLL_MS = 5000;

/** D2: playbook tasks run as plain CLI workers, not AO sessions; count them here. */
function usePlaybookWorkingCount(enabled: boolean): number {
	const runs = useQuery({
		queryKey: ["orkestra", "playbook-runs", "mascot"],
		queryFn: async () => {
			const { data, error } = await apiClient.GET("/api/v1/playbook-runs");
			if (error) throw new Error("playbook runs unavailable");
			return data.runs;
		},
		enabled,
		refetchInterval: PLAYBOOK_POLL_MS,
		retry: false,
	}).data;
	return (runs ?? [])
		.filter((run) => run.status === "running")
		.reduce((count, run) => count + run.tasks.filter((task) => task.status === "running").length, 0);
}

export function useMascotState(): MascotData {
	const workspaces = useWorkspaceQuery().data;
	const codex = useCodexAccountsQuery().data;
	// orkesterHAN: quota comes from the A6 slot registry; AO's global accounts are
	// only the fallback when the daemon has no /codex-slots route.
	const slots = useCodexSlots().data;
	const unreadQuery = useNotificationsQuery("unread");
	const listening = useMascotStore((state) => state.listening);
	const daemonDown = daemonIsDown(useSyncExternalStore(subscribeApiDaemonStatus, getApiDaemonStatus));
	const playbookWorking = usePlaybookWorkingCount(!daemonDown);
	const unreadCount = unreadQuery.data ? getCachedUnreadCount(unreadQuery.data) : 0;

	const workers = useMemo<MascotWorker[]>(
		() =>
			(workspaces ?? []).flatMap((workspace) =>
				workerSessions(workspace.sessions).map((session) => ({
					id: session.id,
					status: session.status,
					activityState: session.activity?.state,
					provisionState: session.provisionState,
					isTerminated: session.isTerminated,
				})),
			),
		[workspaces],
	);
	const codexAccounts = useMemo<MascotCodexAccount[]>(() => {
		if (slots) {
			return slots
				.filter((slot) => slot.loggedIn !== false)
				.map((slot) => ({ capacityState: slot.exhausted ? "exhausted" : "available", resetsAt: slot.resetsAt }));
		}
		return (codex?.accounts ?? []).map((account) => ({
			capacityState: account.capacity.state,
			resetsAt: account.capacity.resetsAt,
		}));
	}, [codex, slots]);

	const [recentDone, triggerDone] = useTransientFlag();
	const previousWorkers = useRef<MascotWorker[] | undefined>(undefined);
	useEffect(() => {
		if (workspaces === undefined) return;
		const previous = previousWorkers.current;
		previousWorkers.current = workers;
		if (previous && finishedWorkerIds(previous, workers).length > 0) triggerDone();
	}, [workers, workspaces]); // eslint-disable-line react-hooks/exhaustive-deps

	const [recentNotification, triggerNotification] = useTransientFlag();
	const previousUnread = useRef<number | undefined>(undefined);
	useEffect(() => {
		if (!unreadQuery.data) return;
		const previous = previousUnread.current;
		previousUnread.current = unreadCount;
		if (previous !== undefined && unreadCount > previous) triggerNotification();
	}, [unreadCount, unreadQuery.data]); // eslint-disable-line react-hooks/exhaustive-deps

	const [recentStartFailure, triggerStartFailure] = useTransientFlag();
	useEffect(() => subscribeSpawnFailures(triggerStartFailure), []); // eslint-disable-line react-hooks/exhaustive-deps

	const view = deriveMascotView({
		workers,
		codexAccounts,
		listening,
		recentNotification,
		recentDone,
		daemonDown,
		recentStartFailure,
		playbookWorking,
	});
	return { ...view, unreadCount };
}
