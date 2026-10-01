import { readFileSync } from "node:fs";
import nodePath from "node:path";
import { describe, expect, it } from "vitest";

// orkesterHAN H2: the desktop app must not contact GitHub on its own. `gh api`
// calls may only run behind an IPC handler the user triggers (project import
// with "create a GitHub repository" switched on), never at startup.
describe("GitHub calls in main process", () => {
	const source = readFileSync(nodePath.join(__dirname, "..", "main.ts"), "utf8");

	it("does not refresh GitHub owners at startup", () => {
		const calls = source
			.split(/\r?\n/)
			.filter((line) => line.includes("refreshGitHubOwners("))
			.filter((line) => !line.includes("async function refreshGitHubOwners(") && !line.includes("ipcMain.handle("));
		expect(calls).toEqual([]);
	});

	it("only calls gh from inside IPC handlers", () => {
		const whenReady = source.indexOf("app.whenReady().then(");
		expect(whenReady).toBeGreaterThan(0);
		const startup = source.slice(whenReady, source.indexOf("\n});", whenReady));
		expect(startup).not.toMatch(/GitHubOwners\(|GitHubLogin\(|execFileAsync\("gh"/);
	});
});
