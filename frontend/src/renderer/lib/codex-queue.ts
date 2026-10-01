// orkesterHAN: every Codex slot was full, so the daemon queued the spawn (202 +
// `queued`) and will start it at the earliest reset. The UI must say so rather
// than report a failure, or the user retries into a second session (review Y3).
import type { components } from "../../api/schema";

type QueuedSpawn = components["schemas"]["CodexQueuedSpawnView"];
type Translate = (key: "codexQueue.queuedTitle" | "codexQueue.queuedBody", options?: { time: string }) => string;

export type QueuedSpawnNotice = { title: string; body: string; queueId: string };

export function queuedSpawnNotice(data: { queued?: QueuedSpawn } | undefined, t: Translate): QueuedSpawnNotice | null {
	const queued = data?.queued;
	if (!queued?.id) return null;
	const at = new Date(queued.retryAt);
	const time = Number.isNaN(at.getTime()) ? queued.retryAt : at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
	return { title: t("codexQueue.queuedTitle"), body: t("codexQueue.queuedBody", { time }), queueId: queued.id };
}
