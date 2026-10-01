// orkesterHAN O6: on quit, optionally stop the agents that would otherwise keep
// running (persistent chat hosts outlive the daemon by design). Uses the
// daemon's own kill endpoint, which keeps worktrees with changes so the
// session can be restored later.

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export async function stopRunningAgents(baseUrl: string, fetchImpl: Fetch, timeoutMs = 10_000): Promise<number> {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), timeoutMs);
	try {
		const response = await fetchImpl(`${baseUrl}/api/v1/sessions?active=true`, { signal: controller.signal });
		if (!response.ok) return 0;
		const body = (await response.json()) as { sessions?: Array<{ id?: unknown }> };
		const ids = (body.sessions ?? []).map((session) => session.id).filter((id): id is string => typeof id === "string" && id !== "");
		const results = await Promise.allSettled(ids.map(async (id) => {
			const kill = await fetchImpl(`${baseUrl}/api/v1/sessions/${encodeURIComponent(id)}/kill`, {
				method: "POST",
				signal: controller.signal,
			});
			if (!kill.ok) throw new Error(`kill ${id}: ${kill.status}`);
		}));
		return results.filter((result) => result.status === "fulfilled").length;
	} catch {
		return 0;
	} finally {
		clearTimeout(timer);
	}
}
