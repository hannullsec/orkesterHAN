import { apiClient, apiErrorMessage } from "./api-client";
import { CLOUD_PROJECT_KIND, STANDALONE_WORKSPACE_ID, sessionIsActive, type WorkspaceSummary } from "../types/workspace";

// Where the desktop mascot's speech bubble may send its text. The bubble only
// calls sendSpeech from its explicit Send button.

export type SpeechTarget =
	| { kind: "session"; key: string; sessionId: string; title: string; projectName: string }
	| { kind: "new-task"; key: string; projectId: string; projectName: string };

export function speechTargets(workspaces: WorkspaceSummary[] | undefined): SpeechTarget[] {
	const targets: SpeechTarget[] = [];
	for (const workspace of workspaces ?? []) {
		if (workspace.kind === CLOUD_PROJECT_KIND) continue;
		targets.push({ kind: "new-task", key: `new:${workspace.id}`, projectId: workspace.id, projectName: workspace.name });
		for (const session of workspace.sessions) {
			if (!sessionIsActive(session)) continue;
			targets.push({
				kind: "session",
				key: `session:${session.id}`,
				sessionId: session.id,
				title: session.title || session.id,
				projectName: workspace.name,
			});
		}
	}
	return targets;
}

export async function sendSpeech(target: SpeechTarget, text: string): Promise<void> {
	const message = text.trim();
	if (!message) throw new Error("empty");
	if (target.kind === "session") {
		const { error } = await apiClient.POST("/api/v1/sessions/{sessionId}/send", {
			params: { path: { sessionId: target.sessionId } },
			body: { message, userAuthored: true },
		});
		if (error) throw new Error(apiErrorMessage(error, "send failed"));
		return;
	}
	const { error } = await apiClient.POST("/api/v1/sessions", {
		body: {
			kind: "worker",
			prompt: message,
			displayName: message.slice(0, 100),
			...(target.projectId === STANDALONE_WORKSPACE_ID ? {} : { projectId: target.projectId }),
		},
	});
	if (error) throw new Error(apiErrorMessage(error, "spawn failed"));
}
