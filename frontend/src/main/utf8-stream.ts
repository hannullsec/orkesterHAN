import { StringDecoder } from "node:string_decoder";

/**
 * Decodes a byte stream as UTF-8 across chunk boundaries. Pipes split output
 * anywhere, so decoding each chunk alone turns a multi-byte character that
 * straddles two chunks (e.g. "ç" in C:\Users\koç) into two U+FFFD.
 */
export function createUtf8StreamDecoder(): { write(chunk: Buffer): string; end(): string } {
	const decoder = new StringDecoder("utf8");
	return {
		write: (chunk) => decoder.write(chunk),
		end: () => decoder.end(),
	};
}
