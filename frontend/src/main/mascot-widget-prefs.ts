import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { coerceMascotWidgetPrefs, DEFAULT_MASCOT_WIDGET_PREFS, type MascotWidgetPrefs } from "../shared/mascot-widget";

export const MASCOT_WIDGET_FILE_NAME = "mascot-widget.json";
const TEMP_PREFIX = ".mascot-widget-";

export async function readMascotWidgetPrefs(stateDir: string): Promise<MascotWidgetPrefs> {
	try {
		return coerceMascotWidgetPrefs(JSON.parse(await readFile(path.join(stateDir, MASCOT_WIDGET_FILE_NAME), "utf8")));
	} catch {
		return { ...DEFAULT_MASCOT_WIDGET_PREFS };
	}
}

/** orkesterHAN D5: removes temp files left behind by a failed or interrupted save. */
export async function removeStaleMascotWidgetTemps(stateDir: string): Promise<void> {
	let names: string[];
	try {
		names = await readdir(stateDir);
	} catch {
		return;
	}
	await Promise.all(
		names
			.filter((name) => name.startsWith(TEMP_PREFIX) && name.endsWith(".json"))
			.map((name) => rm(path.join(stateDir, name), { force: true }).catch(() => undefined)),
	);
}

const RENAME_RETRY_CODES = new Set(["EPERM", "EACCES", "EBUSY"]);

/** Windows refuses to replace a file another process (AV, indexer, reader) holds open for a moment. */
async function renameWithRetry(from: string, to: string, attempts = 5): Promise<void> {
	for (let attempt = 1; ; attempt++) {
		try {
			await rename(from, to);
			return;
		} catch (error) {
			const code = (error as NodeJS.ErrnoException).code ?? "";
			if (attempt >= attempts || !RENAME_RETRY_CODES.has(code)) throw error;
			await new Promise((resolve) => setTimeout(resolve, 40 * attempt));
		}
	}
}

let queue: Promise<unknown> = Promise.resolve();

/** Serially writes the full prefs (temp file + rename, like ui-settings). */
export function writeMascotWidgetPrefs(stateDir: string, prefs: MascotWidgetPrefs): Promise<void> {
	const write = async () => {
		await mkdir(stateDir, { recursive: true, mode: 0o750 });
		const tmp = path.join(stateDir, `${TEMP_PREFIX}${process.pid}-${Date.now()}.json`);
		try {
			await writeFile(tmp, `${JSON.stringify(coerceMascotWidgetPrefs(prefs), null, 2)}\n`, { mode: 0o600 });
			await renameWithRetry(tmp, path.join(stateDir, MASCOT_WIDGET_FILE_NAME));
		} catch (error) {
			// D5: never leave the temp file behind (they piled up in the data dir).
			await rm(tmp, { force: true }).catch(() => undefined);
			throw error;
		}
	};
	const next = queue.then(write, write);
	queue = next.catch(() => undefined);
	return next;
}
