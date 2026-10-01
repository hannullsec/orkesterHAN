import { useEffect, useState } from "react";
import { aoBridge } from "../lib/bridge";

let cached: boolean | undefined;
let pending: Promise<boolean> | undefined;

function load(): Promise<boolean> {
	pending ??= Promise.resolve()
		.then(() => aoBridge.updates.isEnabled?.() ?? false)
		.then((enabled) => (cached = enabled === true))
		.catch(() => (cached = false));
	return pending;
}

/**
 * Whether this orkesterHAN build may talk to the upstream release feed
 * (ORKESTRA_UPSTREAM_UPDATES=on in the main process). False until known, so
 * the Updates section never flashes into view on a closed build.
 */
export function useUpstreamUpdatesEnabled(): boolean {
	const [enabled, setEnabled] = useState(cached ?? false);
	useEffect(() => {
		if (cached !== undefined) return undefined;
		let live = true;
		void load().then((value) => live && setEnabled(value));
		return () => {
			live = false;
		};
	}, []);
	return enabled;
}

/** Test seam: forget the cached answer. */
export function resetUpstreamUpdatesEnabledForTests(): void {
	cached = undefined;
	pending = undefined;
}
