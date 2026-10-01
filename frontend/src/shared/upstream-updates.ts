/**
 * orkesterHAN is a local fork: nothing may reach the upstream AO release feed
 * (api.github.com / github.com release assets) unless the user opts in with
 * ORKESTRA_UPSTREAM_UPDATES=on. Every update and feature-build path in the
 * main process checks this single gate, and the renderer hides the Updates
 * settings section when it is closed.
 */
export const UPSTREAM_UPDATES_ENV = "ORKESTRA_UPSTREAM_UPDATES";

export function upstreamUpdatesEnabled(env: Record<string, string | undefined>): boolean {
	return env[UPSTREAM_UPDATES_ENV] === "on";
}
