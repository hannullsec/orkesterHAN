import { defineConfig } from "vite";

// better-sqlite3 is a native module rebuilt for Electron by Forge. Keep it out
// of Vite's bundle so the packaged app loads the rebuilt binary from
// node_modules (the auto-unpack plugin moves that binary outside app.asar).
export default defineConfig({
	build: {
		rollupOptions: {
			// uiohook-napi (Orkestra push-to-talk) ships N-API prebuilds; load them from node_modules too.
			external: ["better-sqlite3", "uiohook-napi"],
		},
	},
});
