import { create } from "zustand";

// Signals the mascot cannot read from the daemon. The A9 composer voice button
// publishes `listening` (recording) and `voiceAvailable` (a composer with a
// working microphone is mounted); the mascot's mic button asks that composer
// to start/stop through `voiceToggleSeq`.
type MascotSignalsState = {
	listening: boolean;
	voiceAvailable: boolean;
	voiceToggleSeq: number;
	setListening: (listening: boolean) => void;
	setVoiceAvailable: (available: boolean) => void;
	requestVoiceToggle: () => void;
};

export const useMascotStore = create<MascotSignalsState>((set) => ({
	listening: false,
	voiceAvailable: false,
	voiceToggleSeq: 0,
	setListening: (listening) => set({ listening }),
	setVoiceAvailable: (voiceAvailable) => set({ voiceAvailable }),
	requestVoiceToggle: () => set((state) => ({ voiceToggleSeq: state.voiceToggleSeq + 1 })),
}));
