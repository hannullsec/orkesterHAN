import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { components } from "../../api/schema";
import { apiClient } from "../lib/api-client";

// orkesterHAN A7: ccusage report for Claude Code and the three Codex slots.
export type CcusageReport = components["schemas"]["CcusageReport"];
export type CcusageSource = CcusageReport["sources"][number];

export const ccusageQueryKey = ["usage", "ccusage"] as const;

async function fetchCcusageReport(refresh: boolean): Promise<CcusageReport> {
	const { data, error } = await apiClient.GET("/api/v1/usage/ccusage", {
		params: { query: refresh ? { refresh: true } : {} },
	});
	if (error) throw error;
	return data;
}

/** The daemon caches for five minutes; match it so revisits do not re-run ccusage. */
export function useCcusageReport() {
	return useQuery({
		queryKey: ccusageQueryKey,
		queryFn: () => fetchCcusageReport(false),
		staleTime: 5 * 60_000,
		retry: 1,
	});
}

export function useRefreshCcusageReport() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: () => fetchCcusageReport(true),
		onSuccess: (report) => queryClient.setQueryData(ccusageQueryKey, report),
	});
}
