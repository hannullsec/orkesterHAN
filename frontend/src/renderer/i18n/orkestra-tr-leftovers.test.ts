import { readFileSync } from "node:fs";
import nodePath from "node:path";
import { describe, expect, it } from "vitest";
import { daemonFailureMessage } from "../lib/daemon-failure";
import en from "./en.json";
import { appI18n } from "./instance";
import tr from "./tr.json";

// orkesterHAN D5: strings the field test saw in English on the Turkish UI.
const KEYS = [
	"chat.composer.label",
	"chat.composer.placeholder",
	"chat.composer.disconnected",
	"chat.composer.willQueue",
	"chat.approval.allowOnce",
	"chat.approval.deny",
	"chat.approval.alwaysDeny",
	"chat.approval.alwaysAllowFiles",
	"chat.approval.alwaysAllowCommand",
	"chat.turnFiles.review",
	"daemon.message.apiNotReady",
	"daemon.message.exitedCode",
	"daemon.message.exitedSignal",
	"daemon.message.exitedWithSignal",
] as const;

describe("Turkish UI leftovers (orkesterHAN D5)", () => {
	it("has a Turkish translation for every former hard-coded string", () => {
		const enCatalog = en as Record<string, string>;
		const trCatalog = tr as Record<string, string>;
		for (const key of KEYS) {
			expect(trCatalog[key], key).toBeTruthy();
			expect(trCatalog[key], key).not.toBe(enCatalog[key]);
		}
	});

	it("no longer hard-codes the English literals in the chat components", () => {
		const read = (file: string) => readFileSync(nodePath.join(__dirname, "..", "components", "chat", file), "utf8");
		expect(read("ChatTimelineItems.tsx")).not.toMatch(/return "(Allow once|Deny|Always deny)";|>\s*(Allow once|Review)\s*</);
		expect(read("ChatComposer.tsx")).not.toMatch(/"Message the agent/);
		expect(read("ChatWorkspace.tsx")).not.toMatch(/"Message the agent/);
	});

	it("localizes the desktop's daemon exit message", () => {
		const t = appI18n.getFixedT("tr");
		expect(daemonFailureMessage({ state: "error", code: "exited", message: "Daemon exited with code 1" }, t)).toBe("Daemon 1 çıkış koduyla kapandı");
		expect(daemonFailureMessage({ state: "error", code: "exited", message: "Daemon exited with SIGKILL" }, t)).toBe("Daemon SIGKILL sinyaliyle kapandı");
		expect(daemonFailureMessage({ state: "error", code: "spawn_failed", message: "boom" }, t)).toBe("boom");
	});
});
