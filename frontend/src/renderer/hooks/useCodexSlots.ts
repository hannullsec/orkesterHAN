import { useQuery } from "@tanstack/react-query";
import { apiClient } from "../lib/api-client";

// orkesterHAN A7 reads the A6 slot registry. GET /api/v1/codex-slots is owned by
// A6 and may not be mounted yet, so the call is untyped and the response is
// normalized defensively; a missing route resolves to `null` (empty state).

export type CodexSlotWindow = {
	usedPercent: number;
	windowMinutes?: number;
	resetsAt?: string;
};

export type CodexSlot = {
	slot: string;
	codexHome?: string;
	account?: string;
	planType?: string;
	primary?: CodexSlotWindow;
	secondary?: CodexSlotWindow;
	exhausted?: boolean;
	/** orkesterHAN: "credits" or "quota" when learned from a provider error. */
	exhaustedReason?: string;
	error?: string;
	/** A6: when an exhausted slot accepts work again. */
	resetsAt?: string;
	/** A6: false when the slot has no credential. */
	loggedIn?: boolean;
};

type UntypedGet = (path: string) => Promise<{ data?: unknown; error?: unknown; response: Response }>;

function record(value: unknown): Record<string, unknown> | undefined {
	return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}

function num(value: unknown): number | undefined {
	return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function str(value: unknown): string | undefined {
	return typeof value === "string" && value !== "" ? value : undefined;
}

function resetTime(value: unknown): string | undefined {
	const seconds = num(value);
	if (seconds !== undefined) return new Date(seconds < 1e12 ? seconds * 1000 : seconds).toISOString();
	return str(value);
}

function normalizeWindow(value: unknown): CodexSlotWindow | undefined {
	const w = record(value);
	if (!w) return undefined;
	const usedPercent = num(w.usedPercent ?? w.used_percent);
	if (usedPercent === undefined) return undefined;
	return {
		usedPercent,
		windowMinutes: num(w.windowMinutes ?? w.windowDurationMins ?? w.window_minutes),
		resetsAt: resetTime(w.resetsAt ?? w.resets_at),
	};
}

export function normalizeCodexSlots(body: unknown): CodexSlot[] {
	const root = record(body);
	const list = Array.isArray(body) ? body : Array.isArray(root?.slots) ? root.slots : [];
	return list.flatMap((item, index): CodexSlot[] => {
		const s = record(item);
		if (!s) return [];
		const limits = record(s.rateLimits ?? s.rate_limits) ?? s;
		return [{
			slot: String(s.slot ?? s.id ?? s.name ?? index + 1),
			codexHome: str(s.codexHome ?? s.codex_home),
			account: str(s.account ?? s.email),
			planType: str(s.planType ?? s.plan_type ?? limits.planType),
			primary: normalizeWindow(limits.primary),
			secondary: normalizeWindow(limits.secondary),
			exhausted: typeof s.exhausted === "boolean" ? s.exhausted : undefined,
			...(str(s.exhaustedReason) ? { exhaustedReason: str(s.exhaustedReason) } : {}),
			error: str(s.error),
			resetsAt: resetTime(s.resetsAt ?? s.resets_at),
			loggedIn: typeof s.loggedIn === "boolean" ? s.loggedIn : undefined,
		}];
	});
}

async function fetchCodexSlots(): Promise<CodexSlot[] | null> {
	const get = apiClient.GET as unknown as UntypedGet;
	const { data, error, response } = await get("/api/v1/codex-slots");
	if (response.status === 404 || response.status === 405 || response.status === 501) return null;
	if (error) throw error;
	return normalizeCodexSlots(data);
}

/** `data === null` means the daemon has no slot registry (A6 not present). */
export function useCodexSlots() {
	return useQuery({
		queryKey: ["codex-slots"] as const,
		queryFn: fetchCodexSlots,
		refetchInterval: 60_000,
		retry: 1,
	});
}
