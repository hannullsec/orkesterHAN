import { afterEach, describe, expect, it, vi } from "vitest";
import {
	applyDocumentTheme,
	applyDocumentThemeStyle,
	readStoredThemePreference,
	resolveTheme,
	runThemeTransition,
	themeStorageKey,
} from "./theme";

// orkesterHAN cila: dark is the first-launch theme; a stored choice still wins.
describe("readStoredThemePreference", () => {
	afterEach(() => window.localStorage.removeItem(themeStorageKey));

	it("defaults to dark when nothing is stored", () => {
		window.localStorage.removeItem(themeStorageKey);
		expect(readStoredThemePreference()).toBe("dark");
		expect(resolveTheme()).toBe("dark");
	});

	it("keeps an explicit user choice", () => {
		window.localStorage.setItem(themeStorageKey, "system");
		expect(readStoredThemePreference()).toBe("system");
		window.localStorage.setItem(themeStorageKey, "light");
		expect(resolveTheme()).toBe("light");
	});
});

describe("runThemeTransition", () => {
	afterEach(() => {
		Reflect.deleteProperty(document, "startViewTransition");
		delete document.documentElement.dataset.theme;
		delete document.documentElement.dataset.styleTheme;
		delete document.documentElement.dataset.themeTransition;
		document.documentElement.style.colorScheme = "";
	});

	it("runs the update immediately when View Transitions are unavailable", () => {
		Reflect.deleteProperty(document, "startViewTransition");
		const update = vi.fn(() => {
			applyDocumentTheme("light");
		});

		runThemeTransition(update);

		expect(update).toHaveBeenCalledOnce();
		expect(document.documentElement.dataset.theme).toBe("light");
		expect(document.documentElement.style.colorScheme).toBe("light");
	});

	it("wraps the update in startViewTransition when available", () => {
		const startViewTransition = vi.fn((callback: () => void) => {
			callback();
			return {
				finished: Promise.resolve(),
				ready: Promise.resolve(),
				updateCallbackDone: Promise.resolve(),
				skipTransition: () => undefined,
			};
		});
		Object.defineProperty(document, "startViewTransition", {
			configurable: true,
			writable: true,
			value: startViewTransition,
		});
		const update = vi.fn(() => {
			applyDocumentThemeStyle("github");
		});

		runThemeTransition(update);

		expect(startViewTransition).toHaveBeenCalledOnce();
		expect(update).toHaveBeenCalledOnce();
		expect(document.documentElement.dataset.styleTheme).toBe("github");
		expect(document.documentElement.dataset.themeTransition).toBe("active");
	});

	it("suppresses per-element transitions while the theme tokens swap", async () => {
		Reflect.deleteProperty(document, "startViewTransition");
		const update = vi.fn(() => {
			applyDocumentTheme("dark");
		});

		runThemeTransition(update);

		expect(document.documentElement.dataset.themeTransition).toBe("active");
		await new Promise((resolve) => requestAnimationFrame(resolve));
		expect(document.documentElement.dataset.themeTransition).toBeUndefined();
	});
});

describe("applyDocumentThemeStyle", () => {
	afterEach(() => {
		delete document.documentElement.dataset.styleTheme;
	});

	it("clears data-style-theme for orchestrate", () => {
		document.documentElement.dataset.styleTheme = "nord";
		applyDocumentThemeStyle("orchestrate");
		expect(document.documentElement.dataset.styleTheme).toBeUndefined();
	});
});
