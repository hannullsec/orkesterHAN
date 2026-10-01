import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { upstreamUpdatesEnabled } from "./upstream-updates";

describe("upstreamUpdatesEnabled", () => {
	it("is open only for exactly 'on'", () => {
		expect(upstreamUpdatesEnabled({})).toBe(false);
		expect(upstreamUpdatesEnabled({ ORKESTRA_UPSTREAM_UPDATES: "1" })).toBe(false);
		expect(upstreamUpdatesEnabled({ ORKESTRA_UPSTREAM_UPDATES: "ON" })).toBe(false);
		expect(upstreamUpdatesEnabled({ ORKESTRA_UPSTREAM_UPDATES: "on" })).toBe(true);
	});
});

// main.ts cannot be imported under vitest (Electron), so pin the wiring by
// source: every IPC path that can reach the upstream release feed must check
// the gate before doing anything.
describe("main.ts upstream gate wiring", () => {
	const source = readFileSync(path.resolve(__dirname, "../main.ts"), "utf8").replace(/\r\n/g, "\n");

	function handler(channel: string): string {
		const start = source.indexOf(`ipcMain.handle("${channel}"`);
		expect(start, `${channel} handler`).toBeGreaterThanOrEqual(0);
		const end = source.indexOf("\nipcMain.handle(", start + 1);
		return source.slice(start, end < 0 ? undefined : end);
	}

	it.each(["featureBuilds:list", "featureBuilds:getActive", "updates:check", "updates:returnHome", "updates:download", "updates:install"])(
		"%s is gated",
		(channel) => {
			expect(handler(channel)).toContain("upstreamOpen()");
		},
	);

	it("auto-updates and the version floor are gated", () => {
		expect(source).not.toContain('process.env.ORKESTRA_UPSTREAM_UPDATES === "on"');
		expect(source).toMatch(/if \(upstreamUpdatesEnabled\(process\.env\)\) void ensureUpdatePrefs/);
		expect(source).toMatch(/app\.isPackaged && upstreamUpdatesEnabled\(process\.env\)/);
	});
});
