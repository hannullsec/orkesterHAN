import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { agentReadiness } from "../src/renderer/test/agent-readiness-fixtures";
import { installFakeAgent } from "./support/fake-bridge";

// Acceptance for speech-to-prompt: Chromium's fake microphone plays a real
// Turkish recording, the user holds Ctrl+Space, a real whisper-server
// transcribes it, and the text lands in the composer without being sent.
// Needs the local binary, model, and sample (not in git); skipped otherwise.
//   ORKESTRA_WHISPER_BIN / ORKESTRA_WHISPER_MODEL / ORKESTRA_VOICE_SAMPLE
//   default: ~/.orkestra/voice/{bin/cuda|cpu/whisper-server.exe, models/ggml-large-v3-turbo.bin, samples/iyi-gunler.wav}

const voiceRoot = path.join(os.homedir(), ".orkestra", "voice");
const exe = process.platform === "win32" ? "whisper-server.exe" : "whisper-server";
const whisperBin =
	process.env.ORKESTRA_WHISPER_BIN ??
	[path.join(voiceRoot, "bin", "cuda", exe), path.join(voiceRoot, "bin", "cpu", exe)].find((p) => existsSync(p)) ??
	"";
const whisperModel = process.env.ORKESTRA_WHISPER_MODEL ?? path.join(voiceRoot, "models", "ggml-large-v3-turbo.bin");
const sample = process.env.ORKESTRA_VOICE_SAMPLE ?? path.join(voiceRoot, "samples", "iyi-gunler.wav");
const expected = new RegExp(process.env.ORKESTRA_VOICE_EXPECT ?? "iyi günler", "i");
const ready = [whisperBin, whisperModel, sample].every((p) => p && existsSync(p));

const projectId = "voice-dictation";
const sessionId = "voice-dictation-worker";

test.skip(!ready, "whisper-server, model, or Turkish sample not installed");
test.use({
	permissions: ["microphone"],
	launchOptions: {
		args: [
			"--use-fake-ui-for-media-stream",
			"--use-fake-device-for-media-stream",
			`--use-file-for-fake-audio-capture=${sample}`,
		],
	},
});

let whisper: ChildProcess | undefined;
let whisperUrl = "";

async function freePort(): Promise<number> {
	return new Promise((resolve, reject) => {
		const server = net.createServer();
		server.listen(0, "127.0.0.1", () => {
			const { port } = server.address() as net.AddressInfo;
			server.close(() => resolve(port));
		});
		server.on("error", reject);
	});
}

async function waitListening(port: number, child: ChildProcess, timeoutMs: number): Promise<void> {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		if (child.exitCode !== null) throw new Error(`whisper-server exited with ${child.exitCode}`);
		const ok = await new Promise<boolean>((resolve) => {
			const socket = net.connect(port, "127.0.0.1", () => {
				socket.end();
				resolve(true);
			});
			socket.on("error", () => resolve(false));
		});
		if (ok) return;
		await new Promise((r) => setTimeout(r, 250));
	}
	throw new Error("whisper-server did not start listening");
}

test.beforeAll(async () => {
	test.setTimeout(120_000);
	const port = await freePort();
	// Same launch the daemon uses: loopback only, model by bare name from its dir.
	whisper = spawn(whisperBin, ["--host", "127.0.0.1", "--port", String(port), "-m", path.basename(whisperModel), "-l", "tr"], {
		cwd: path.dirname(whisperModel),
		stdio: "ignore",
		windowsHide: true,
	});
	await waitListening(port, whisper, 90_000);
	whisperUrl = `http://127.0.0.1:${port}`;
});

test.afterAll(() => {
	whisper?.kill();
});

test("holding Ctrl+Space dictates Turkish into the composer without sending", async ({ page }, testInfo) => {
	test.setTimeout(240_000);
	await installFakeAgent(page, {
		projectId,
		projectName: projectId,
		workers: [{ id: sessionId, provider: "codex", title: "Voice dictation", mode: "chat" }],
	});
	const sent: string[] = [];
	await page.route("http://127.0.0.1:8080/api/v1/**", async (route) => {
		const request = route.request();
		const pathname = new URL(request.url()).pathname;
		if (pathname === "/api/v1/voice") {
			await route.fulfill({ json: { available: true, running: false, language: "tr" } });
			return;
		}
		if (pathname === "/api/v1/voice/start") {
			await route.fulfill({ json: { available: true, running: true, language: "tr", url: whisperUrl } });
			return;
		}
		if (pathname === `/api/v1/sessions/${sessionId}/conversation/messages` && request.method() === "POST") {
			sent.push(request.postData() ?? "");
			await route.fulfill({ status: 500, json: { error: "must not send" } });
			return;
		}
		if (pathname === "/api/v1/agents/readiness" || pathname === "/api/v1/agents/readiness/ensure") {
			await route.fulfill({ json: { agents: [agentReadiness("codex", "Codex")] } });
			return;
		}
		if (pathname === `/api/v1/projects/${projectId}`) {
			await route.fulfill({
				json: { status: "ok", project: { id: projectId, agent: "codex", config: { worker: { agent: "codex" } } } },
			});
			return;
		}
		if (pathname === `/api/v1/sessions/${sessionId}/conversation`) {
			await route.fulfill({
				json: {
					conversationId: "conversation-voice",
					sessionId,
					harness: "codex",
					mode: "chat",
					controller: "ready",
					latestSequence: 0,
					oldestSequence: 0,
					hasMoreBefore: false,
					turns: [],
					messages: [],
					activities: [],
					settings: {},
				},
			});
			return;
		}
		if (pathname === `/api/v1/sessions/${sessionId}/conversation/models`) {
			await route.fulfill({ json: { models: [], selected: {} } });
			return;
		}
		if (pathname === `/api/v1/sessions/${sessionId}/conversation/skills`) {
			await route.fulfill({ json: { skills: [] } });
			return;
		}
		if (pathname === `/api/v1/sessions/${sessionId}/workspace/files`) {
			await route.fulfill({ json: { files: [], truncated: false } });
			return;
		}
		await route.fulfill({ json: { status: "ok" } });
	});

	await page.goto(`/#/projects/${projectId}/sessions/${sessionId}`);
	const composer = page.getByRole("combobox", { name: "Message the agent" });
	await expect(composer).toBeVisible();
	const mic = page.getByRole("button", { name: "Dictate" });
	await expect(mic).toBeEnabled();
	await composer.click();
	await composer.pressSequentially("Not:");

	await page.keyboard.down("Control");
	await page.keyboard.down("Space");
	await expect(page.getByRole("button", { name: "Stop dictation" })).toHaveAttribute("data-voice-phase", "recording");
	await page.waitForTimeout(2_500);
	await page.keyboard.up("Space");
	await page.keyboard.up("Control");

	await expect(composer).toHaveText(expected, { timeout: 180_000 });
	await expect(composer).toHaveText(/^Not: /);
	await expect(mic).toHaveAttribute("data-voice-phase", "idle");
	expect(sent).toEqual([]);

	const shot = testInfo.outputPath("voice-dictation.png");
	await page.screenshot({ path: shot });
	await testInfo.attach("voice-dictation", { path: shot, contentType: "image/png" });
	console.log(`voice-dictation screenshot: ${shot}\ncomposer: ${await composer.textContent()}`);
});
