import type { Session, WebContents } from "electron";

type PermissionDetails = { mediaTypes?: ReadonlyArray<string> };

/**
 * Decides a shell-session permission request. Only "media" is gated, and only
 * microphone capture from the trusted app shell is granted (speech-to-prompt);
 * camera or screen capture and any other page asking for media are denied.
 * Every other permission keeps Electron's default grant, unchanged from before
 * this handler existed.
 */
export function decideShellPermission(
	permission: string,
	details: PermissionDetails,
	fromTrustedShell: boolean,
): boolean {
	if (permission !== "media") return true;
	const types = details.mediaTypes ?? [];
	return fromTrustedShell && types.length > 0 && types.every((type) => type === "audio");
}

export function installShellMediaPermission(
	session: Pick<Session, "setPermissionRequestHandler">,
	isTrustedShell: (contents: WebContents) => boolean,
): void {
	session.setPermissionRequestHandler((contents, permission, callback, details) => {
		callback(decideShellPermission(permission, details as PermissionDetails, isTrustedShell(contents)));
	});
}
