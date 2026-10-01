import { describe, expect, it, vi } from "vitest";
import { coerceUiSettings, DEFAULT_UI_SETTINGS } from "../shared/ui-locale";
import { stopRunningAgents } from "./quit-agents";

describe("stopRunningAgents (orkesterHAN O6)", () => {
	it("kills every active session through the daemon API", async () => {
		const fetchImpl = vi.fn(async (url: string, _init?: RequestInit) => {
			if (url.endsWith("/api/v1/sessions?active=true")) {
				return new Response(JSON.stringify({ sessions: [{ id: "proj-1" }, { id: "proj 2" }] }), { status: 200 });
			}
			return new Response(null, { status: url.includes("proj%202") ? 500 : 200 });
		});

		await expect(stopRunningAgents("http://127.0.0.1:3101", fetchImpl)).resolves.toBe(1);
		expect(fetchImpl).toHaveBeenCalledWith("http://127.0.0.1:3101/api/v1/sessions/proj-1/kill", expect.objectContaining({ method: "POST" }));
		expect(fetchImpl).toHaveBeenCalledWith("http://127.0.0.1:3101/api/v1/sessions/proj%202/kill", expect.objectContaining({ method: "POST" }));
	});

	it("never throws when the daemon is unreachable", async () => {
		const fetchImpl = vi.fn(async () => {
			throw new Error("ECONNREFUSED");
		});
		await expect(stopRunningAgents("http://127.0.0.1:3101", fetchImpl)).resolves.toBe(0);
	});

	it("defaults the quit setting to on and keeps an explicit off", () => {
		expect(DEFAULT_UI_SETTINGS.stopAgentsOnQuit).toBe(true);
		expect(coerceUiSettings({}).stopAgentsOnQuit).toBe(true);
		expect(coerceUiSettings({ stopAgentsOnQuit: false }).stopAgentsOnQuit).toBe(false);
	});
});
