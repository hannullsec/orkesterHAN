import { describe, expect, it } from "vitest";
import { daemonFailureMessage, daemonFailureTitle, formatExitCode } from "./daemon-failure";

describe("daemonFailureTitle", () => {
	it.each([
		{ code: "not_ready" as const, title: "orkesterHAN daemon is not ready yet" },
		{ code: "port_unconfirmed" as const, title: "orkesterHAN daemon is not ready yet" },
		{ code: "not_configured" as const, title: "orkesterHAN daemon is not configured" },
		{ code: "daemon_unreachable" as const, title: "orkesterHAN daemon is unreachable" },
		{ code: "identity_mismatch" as const, title: "orkesterHAN daemon identity check failed" },
		{ code: "binary_missing" as const, title: "orkesterHAN daemon binary is missing" },
		{ code: "spawn_failed" as const, title: "orkesterHAN daemon failed to start" },
		// O7: it was running and died; "failed to start" was misleading.
		{ code: "exited" as const, title: "orkesterHAN daemon stopped unexpectedly" },
	])("returns $title for $code", ({ code, title }) => {
		expect(daemonFailureTitle({ state: "error", code })).toBe(title);
	});
});

describe("daemonFailureMessage for a dead daemon (orkesterHAN O7)", () => {
	it("shows a killed daemon's exit code readably instead of 4294967295", () => {
		expect(formatExitCode(4294967295)).toBe("-1 (0xFFFFFFFF)");
		expect(formatExitCode(1)).toBe("1");
		const message = daemonFailureMessage({
			state: "stopped",
			code: "exited",
			exitCode: 4294967295,
			message: "Daemon exited with code 4294967295",
		});
		expect(message).toBe("The daemon process exited (exit code -1 (0xFFFFFFFF)). You can restart it below.");
		expect(message).not.toContain("4294967295");
	});

	it("names the signal when the daemon was stopped by one", () => {
		expect(daemonFailureMessage({ state: "stopped", code: "exited", signal: "SIGKILL" })).toContain("SIGKILL");
	});
});
