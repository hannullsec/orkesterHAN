import { describe, expect, it } from "vitest";
import { queuedSpawnNotice } from "./codex-queue";

const t = (key: string, options?: Record<string, unknown>) => `${key}${options ? JSON.stringify(options) : ""}`;

describe("queuedSpawnNotice", () => {
	it("describes a queued spawn with its start time", () => {
		const notice = queuedSpawnNotice({ queued: { id: "codexq-1", retryAt: "2026-09-30T15:30:00Z", attempts: 0, running: false } }, t);
		expect(notice?.queueId).toBe("codexq-1");
		expect(notice?.title).toBe("codexQueue.queuedTitle");
		expect(notice?.body).toContain("codexQueue.queuedBody");
		expect(notice?.body).toMatch(/\d{1,2}.\d{2}/);
	});

	it("is null for an ordinary spawn", () => {
		expect(queuedSpawnNotice(undefined, t)).toBeNull();
		expect(queuedSpawnNotice({}, t)).toBeNull();
	});
});
