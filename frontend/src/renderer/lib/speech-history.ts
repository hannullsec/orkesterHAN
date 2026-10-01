// Dictated texts the desktop mascot showed in its speech bubble. Kept locally
// (never sent anywhere) so a closed bubble can be reopened; newest first.

export const SPEECH_HISTORY_LIMIT = 20;
export const SPEECH_HISTORY_STORAGE_KEY = "orkestra.mascot.speechHistory";

export type SpeechEntry = { id: string; text: string; createdAt: string };

type StorageLike = Pick<Storage, "getItem" | "setItem">;

function storage(): StorageLike | null {
	return typeof window !== "undefined" && window.localStorage ? window.localStorage : null;
}

export function loadSpeechHistory(store: StorageLike | null = storage()): SpeechEntry[] {
	try {
		const raw = JSON.parse(store?.getItem(SPEECH_HISTORY_STORAGE_KEY) ?? "[]") as unknown;
		if (!Array.isArray(raw)) return [];
		return raw
			.filter(
				(entry): entry is SpeechEntry =>
					typeof entry === "object" &&
					entry !== null &&
					typeof (entry as SpeechEntry).id === "string" &&
					typeof (entry as SpeechEntry).text === "string" &&
					typeof (entry as SpeechEntry).createdAt === "string",
			)
			.slice(0, SPEECH_HISTORY_LIMIT);
	} catch {
		return [];
	}
}

function save(entries: SpeechEntry[], store: StorageLike | null): SpeechEntry[] {
	const trimmed = entries.slice(0, SPEECH_HISTORY_LIMIT);
	store?.setItem(SPEECH_HISTORY_STORAGE_KEY, JSON.stringify(trimmed));
	return trimmed;
}

/** Adds or updates (same id) an entry at the top; blank text is ignored. */
export function rememberSpeech(entry: SpeechEntry, store: StorageLike | null = storage()): SpeechEntry[] {
	const current = loadSpeechHistory(store);
	if (!entry.text.trim()) return current;
	return save([entry, ...current.filter((item) => item.id !== entry.id)], store);
}

export function forgetSpeech(id: string, store: StorageLike | null = storage()): SpeechEntry[] {
	return save(
		loadSpeechHistory(store).filter((item) => item.id !== id),
		store,
	);
}
