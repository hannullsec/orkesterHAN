// Mascot screen text (orkesterHAN). Short Turkish status words drawn with a 3x5
// pixel font; Turkish marks (İ dot, Ö/Ü dots, Ğ breve, Ç/Ş cedilla) use one
// extra row above or below, so a glyph cell is 3x7. Status words are at most five
// glyphs and alternate as pages; anything wider would still scroll as a marquee.

import type { MascotState } from "../../lib/mascot-state";

export type MascotScreenInput = {
	workingCount: number;
	slotCount: number;
	notificationCount: number;
};

type Glyph = { body: string; top?: string; bottom?: string };

const C = "011100100100011";
const G = "011100101101011";
const I = "111010010010111";
const O = "010101101101010";
const S = "011100010001110";
const U = "101101101101111";

export const FONT: Record<string, Glyph> = {
	"0": { body: "111101101101111" }, "1": { body: "010110010010111" }, "2": { body: "111001111100111" },
	"3": { body: "111001011001111" }, "4": { body: "101101111001001" }, "5": { body: "111100111001111" },
	"6": { body: "111100111101111" }, "7": { body: "111001001010010" }, "8": { body: "111101111101111" },
	"9": { body: "111101111001111" },
	A: { body: "010101111101101" }, B: { body: "110101110101110" }, C: { body: C }, Ç: { body: C, bottom: "010" },
	D: { body: "110101101101110" }, E: { body: "111100110100111" }, F: { body: "111100110100100" }, G: { body: G }, Ğ: { body: G, top: "111" },
	H: { body: "101101111101101" }, I: { body: I }, İ: { body: I, top: "010" }, K: { body: "101101110101101" },
	L: { body: "100100100100111" }, M: { body: "101111101101101" }, N: { body: "110101101101101" },
	O: { body: O }, Ö: { body: O, top: "101" }, P: { body: "110101110100100" }, R: { body: "110101110101101" },
	S: { body: S }, Ş: { body: S, bottom: "010" }, T: { body: "111010010010010" }, U: { body: U },
	Ü: { body: U, top: "101" }, V: { body: "101101101101010" }, Y: { body: "101101010010010" },
	Z: { body: "111001010100111" },
	"?": { body: "111001011000010" }, "!": { body: "010010010000010" }, "/": { body: "001001010100100" },
	"+": { body: "000010111010000" }, " ": { body: "000000000000000" },
};

/** Longest word that fits the 22 px screen without scrolling (5 glyphs x 4 px - 1). */
export const SCREEN_PAGE_MAX = 5;

/**
 * Short Turkish status pages per state. Every page fits the screen (at most
 * five glyphs); states with a count show the word and the count in turn
 * (orkesterHAN: "ÇALIŞIYOR 2/3" used to scroll and was often caught cut off).
 * The full state name stays in the tooltip and aria label.
 */
export function mascotScreenPages(state: MascotState, input: MascotScreenInput): string[] {
	switch (state) {
		case "idle":
			return ["HAZIR"];
		case "working":
			return ["AKTİF", `${input.workingCount}/${input.slotCount}`];
		case "done":
			return ["BİTTİ"];
		case "error":
			return ["HATA"];
		case "quota":
			return ["KOTA"];
		case "listening":
			return ["KAYIT"];
		case "waiting":
			return ["ONAY?"];
		case "notification":
			return input.notificationCount > 0 ? ["YENİ", input.notificationCount > 9 ? "9+" : String(input.notificationCount)] : ["YENİ"];
	}
}

/** All pages joined, e.g. "AKTİF 2/3" (used for test ids and debugging). */
export function mascotScreenText(state: MascotState, input: MascotScreenInput): string {
	return mascotScreenPages(state, input).join(" ");
}

const CELL = 4; // 3 px glyph + 1 px gap
const CELL_HEIGHT = 7; // top mark + 5 px body + bottom mark

export function screenTextWidth(text: string): number {
	return Math.max(0, Array.from(text).length * CELL - 1);
}

/** True when the text does not fit and must scroll. */
export function screenTextScrolls(text: string, width: number): boolean {
	return screenTextWidth(text) > width;
}

/** Marquee period in pixels: the text plus one screen of blank space. */
export function marqueePeriod(text: string, width: number): number {
	return screenTextWidth(text) + width;
}

export type Pixel = [number, number];

/**
 * Pixels for `text` on a width x height screen. Text that fits is centred;
 * longer text enters from the right and moves left by `scroll` pixels.
 */
export function textPixels(text: string, width: number, height: number, scroll = 0): Pixel[] {
	const chars = Array.from(text.toLocaleUpperCase("tr-TR"));
	const textWidth = screenTextWidth(text);
	const x0 = textWidth <= width ? Math.floor((width - textWidth) / 2) : width - (scroll % marqueePeriod(text, width));
	const y0 = Math.floor((height - CELL_HEIGHT) / 2);
	const pixels: Pixel[] = [];
	const put = (x: number, y: number) => {
		if (x >= 0 && x < width && y >= 0 && y < height) pixels.push([x, y]);
	};
	chars.forEach((char, index) => {
		const glyph = FONT[char] ?? FONT["?"];
		const left = x0 + index * CELL;
		for (let bit = 0; bit < 3; bit++) {
			if (glyph.top?.[bit] === "1") put(left + bit, y0);
			if (glyph.bottom?.[bit] === "1") put(left + bit, y0 + 6);
		}
		for (let bit = 0; bit < 15; bit++) {
			if (glyph.body[bit] === "1") put(left + (bit % 3), y0 + 1 + Math.floor(bit / 3));
		}
	});
	return pixels;
}
