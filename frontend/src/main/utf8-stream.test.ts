import { describe, expect, it } from "vitest";
import { createUtf8StreamDecoder } from "./utf8-stream";

describe("createUtf8StreamDecoder", () => {
	it("keeps a multi-byte character split across chunks intact", () => {
		const env = "USERPROFILE=C:\\Users\\koç\nHOME=C:\\Users\\koç\n";
		const bytes = Buffer.from(env, "utf8");
		const split = bytes.indexOf(0xc3) + 1; // between the two bytes of "ç"
		const decoder = createUtf8StreamDecoder();
		const text = decoder.write(bytes.subarray(0, split)) + decoder.write(bytes.subarray(split)) + decoder.end();
		expect(text).toBe(env);
		expect(text).not.toContain("\uFFFD");
	});

	it("decodes byte-by-byte delivery", () => {
		const source = "şğüöıİ çalışma dizini";
		const decoder = createUtf8StreamDecoder();
		let text = "";
		for (const byte of Buffer.from(source, "utf8")) text += decoder.write(Buffer.from([byte]));
		expect(text + decoder.end()).toBe(source);
	});
});
