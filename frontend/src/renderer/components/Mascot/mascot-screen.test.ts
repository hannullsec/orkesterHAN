import { describe, expect, it } from "vitest";
import { MASCOT_STATES } from "../../lib/mascot-state";
import { FONT, marqueePeriod, mascotScreenPages, mascotScreenText, screenTextScrolls, SCREEN_PAGE_MAX, textPixels } from "./mascot-screen";

const input = { workingCount: 2, slotCount: 3, notificationCount: 12 };
const SCREEN = { w: 22, h: 13 };

describe("mascot screen (orkesterHAN)", () => {
	it("shows short Turkish status words, never the old NULL", () => {
		const texts = MASCOT_STATES.map((state) => mascotScreenText(state, input));
		expect(texts).toEqual(["HAZIR", "AKTİF 2/3", "BİTTİ", "HATA", "KOTA", "KAYIT", "YENİ 9+", "ONAY?"]);
		expect(texts.join(" ")).not.toContain("NULL");
	});

	it("fits every page on the screen without scrolling", () => {
		const many = { workingCount: 12, slotCount: 10, notificationCount: 99 };
		for (const state of MASCOT_STATES) {
			for (const page of [...mascotScreenPages(state, input), ...mascotScreenPages(state, many)]) {
				expect(Array.from(page).length, `${state}: ${page}`).toBeLessThanOrEqual(SCREEN_PAGE_MAX);
				expect(screenTextScrolls(page, SCREEN.w), `${state}: ${page}`).toBe(false);
			}
		}
	});

	it("has a glyph for every character it can show", () => {
		for (const state of MASCOT_STATES) {
			for (const char of mascotScreenText(state, input)) expect(FONT[char], `${state}: ${char}`).toBeDefined();
		}
	});

	it("centres short words and scrolls long ones inside the screen", () => {
		expect(screenTextScrolls("HAZIR", SCREEN.w)).toBe(false);
		expect(screenTextScrolls("ÇALIŞIYOR 2/3", SCREEN.w)).toBe(true);
		const still = textPixels("HAZIR", SCREEN.w, SCREEN.h);
		expect(Math.min(...still.map(([x]) => x))).toBe(1);
		const period = marqueePeriod("DİNLİYOR", SCREEN.w);
		const frames = [0, 7, 20, period - 1].map((scroll) => textPixels("DİNLİYOR", SCREEN.w, SCREEN.h, scroll));
		for (const pixels of frames) {
			for (const [x, y] of pixels) {
				expect(x).toBeGreaterThanOrEqual(0);
				expect(x).toBeLessThan(SCREEN.w);
				expect(y).toBeGreaterThanOrEqual(0);
				expect(y).toBeLessThan(SCREEN.h);
			}
		}
		expect(frames[0]).toEqual([]); // enters from the right edge
		expect(frames[2].length).toBeGreaterThan(0);
	});

	it("draws Turkish marks above and below the letter body", () => {
		const dotted = textPixels("İ", SCREEN.w, SCREEN.h);
		const plain = textPixels("I", SCREEN.w, SCREEN.h);
		expect(dotted.length).toBe(plain.length + 1);
		const cedilla = textPixels("Ç", SCREEN.w, SCREEN.h);
		expect(Math.max(...cedilla.map(([, y]) => y))).toBeGreaterThan(Math.max(...textPixels("C", SCREEN.w, SCREEN.h).map(([, y]) => y)));
	});
});
