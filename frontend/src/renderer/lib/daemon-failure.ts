import type { DaemonStatus } from "../../shared/daemon-status";
import type { TFunction } from "i18next";
import { appI18n } from "../i18n";

/**
 * orkesterHAN O7: Windows reports a killed daemon as 4294967295; show it as the
 * signed value with its hex form instead of the raw unsigned number.
 */
export function formatExitCode(code: number | null | undefined): string {
	if (code === null || code === undefined) return "?";
	if (code > 0x7fffffff && code <= 0xffffffff) {
		return `${code - 0x100000000} (0x${code.toString(16).toUpperCase()})`;
	}
	return String(code);
}

export function daemonFailureMessage(status: DaemonStatus, t: TFunction = appI18n.t): string {
	// O7: a daemon that was running and then died is not a start failure.
	if (status.code === "exited" && (status.signal || typeof status.exitCode === "number")) {
		return status.signal
			? t("daemon.message.exitedSignal", { signal: status.signal })
			: t("daemon.message.exited", { code: formatExitCode(status.exitCode) });
	}
	// Prefer the daemon-provided English diagnostic when present; the desktop's
	// own exit messages are localized (orkesterHAN D5).
	const exited = status.message?.match(/^Daemon exited with (?:code (\S+)|(\S+))$/);
	if (exited?.[1]) return t("daemon.message.exitedCode", { code: exited[1] });
	if (exited?.[2]) return t("daemon.message.exitedWithSignal", { signal: exited[2] });
	if (status.message) return status.message;
	if (status.state === "starting") return t("daemon.message.starting");
	return t("daemon.message.notReady");
}

export function daemonFailureTitle(status: DaemonStatus, t: TFunction = appI18n.t): string {
	switch (status.code) {
		case "not_ready":
		case "port_unconfirmed":
			return t("daemon.title.notReady");
		case "not_configured":
			return t("daemon.title.notConfigured");
		case "daemon_unreachable":
			return t("daemon.title.unreachable");
		case "identity_mismatch":
			return t("daemon.title.identityMismatch");
		case "binary_missing":
			return t("daemon.title.binaryMissing");
		case "exited":
			return t("daemon.title.exited");
		case "spawn_failed":
		default:
			return t("daemon.title.failed");
	}
}

export function daemonFailureHint(status: DaemonStatus, t: TFunction = appI18n.t): string {
	switch (status.code) {
		case "binary_missing":
			return t("daemon.hint.binaryMissing");
		case "spawn_failed":
		case "exited":
			return "";
		case "not_ready":
			return t("daemon.hint.notReady");
		case "not_configured":
			return t("daemon.hint.notConfigured");
		case "daemon_unreachable":
		case "identity_mismatch":
			return t("daemon.hint.conflict");
		default:
			return t("daemon.hint.default");
	}
}
