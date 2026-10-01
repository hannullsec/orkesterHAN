import path from "node:path";
import { describe, expect, it } from "vitest";
import { supervisorPipeFromRunFile } from "./supervisor-pipe";

const win = path.win32;
const home = "C:\\Users\\koç";

describe("supervisorPipeFromRunFile", () => {
	it.each([
		[null, "\\\\.\\pipe\\ao-supervise"],
		[`${home}\\.ao\\running.json`, "\\\\.\\pipe\\ao-supervise"],
		[`${home}\\.ao\\dev\\running.json`, "\\\\.\\pipe\\ao-supervise-dev"],
		[`${home}\\.orkestra\\running.json`, "\\\\.\\pipe\\ao-supervise--orkestra"],
		[`${home}\\.orkestra\\dev\\running.json`, "\\\\.\\pipe\\ao-supervise--orkestra-dev"],
		["C:\\tmp\\lab data\\running.json", "\\\\.\\pipe\\ao-supervise-lab-data"],
	])("%s → %s (matches daemon runfile.PipeSuffix)", (runFile, expected) => {
		expect(supervisorPipeFromRunFile(runFile, win)).toBe(expected);
	});

	it("keeps orkesterHAN dev off the installed AO dev pipe", () => {
		expect(supervisorPipeFromRunFile(`${home}\\.orkestra\\dev\\running.json`, win)).not.toBe(
			supervisorPipeFromRunFile(`${home}\\.ao\\dev\\running.json`, win),
		);
	});
});
