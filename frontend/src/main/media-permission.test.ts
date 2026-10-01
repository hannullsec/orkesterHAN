import { describe, expect, it } from "vitest";
import { decideShellPermission } from "./media-permission";

describe("decideShellPermission", () => {
	it("grants microphone-only capture to the trusted shell", () => {
		expect(decideShellPermission("media", { mediaTypes: ["audio"] }, true)).toBe(true);
	});

	it("denies camera, mixed, or unspecified capture", () => {
		expect(decideShellPermission("media", { mediaTypes: ["video"] }, true)).toBe(false);
		expect(decideShellPermission("media", { mediaTypes: ["audio", "video"] }, true)).toBe(false);
		expect(decideShellPermission("media", {}, true)).toBe(false);
	});

	it("denies media to anything but the trusted shell", () => {
		expect(decideShellPermission("media", { mediaTypes: ["audio"] }, false)).toBe(false);
	});

	it("leaves non-media permissions at Electron's default grant", () => {
		expect(decideShellPermission("clipboard-sanitized-write", {}, false)).toBe(true);
	});
});
