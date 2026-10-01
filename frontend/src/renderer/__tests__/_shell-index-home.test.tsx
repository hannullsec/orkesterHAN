import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	STANDALONE_PROJECT_KIND,
	STANDALONE_WORKSPACE_ID,
	type WorkspaceSession,
	type WorkspaceSummary,
} from "../types/workspace";

const routeMocks = vi.hoisted(() => ({
	createProjectFlowProps: null as null | {
		existingProjectPaths?: readonly string[];
		onOpenExistingProject?: (path: string) => void | Promise<void>;
		sourceSignal?: { source: string; nonce: number } | null;
	},
	navigate: vi.fn(),
	workspaces: [] as WorkspaceSummary[],
	requirements: [] as Array<{ id: string; label: string; satisfied: boolean; required: boolean; detail: string }>,
	authRequirement: undefined as { id: string; label: string; satisfied: boolean; required: boolean; detail: string } | undefined,
	startGitHubAuth: vi.fn(),
	markAutoLoginOffered: vi.fn(),
	closeTerminal: vi.fn(),
	slots: { data: null, isLoading: false } as { data: unknown; isLoading: boolean },
}));

vi.mock("../hooks/useCodexSlots", () => ({
	useCodexSlots: () => routeMocks.slots,
}));

vi.mock("@tanstack/react-router", async (importOriginal) => ({
	...(await importOriginal<typeof import("@tanstack/react-router")>()),
	useNavigate: () => routeMocks.navigate,
}));

vi.mock("../hooks/useWorkspaceQuery", () => ({
	useWorkspaceQuery: () => ({ data: routeMocks.workspaces, isSuccess: true }),
}));

vi.mock("../hooks/useSystemRequirementsGate", () => ({
	useSystemRequirementsGate: () => ({ blocked: false, requirements: routeMocks.requirements, query: { refetch: vi.fn() } }),
	useGitHubAuthRequirement: () => ({ data: routeMocks.authRequirement, isFetching: false, refetch: vi.fn() }),
	useGitHubAuthAutoLoginOffered: () => ({ offered: false, markOffered: routeMocks.markAutoLoginOffered }),
	useGitHubAuthTerminal: () => ({ data: null, clear: vi.fn() }),
	useStartGitHubAuthTerminal: () => ({ mutate: routeMocks.startGitHubAuth, isPending: false, isError: false }),
}));

vi.mock("../hooks/useShellTerminals", () => ({
	useCloseShellTerminal: () => ({ mutate: routeMocks.closeTerminal }),
}));

vi.mock("../lib/shell-context", () => ({
	useShell: () => ({
		daemonStatus: { state: "ready" },
		workspaceStartupState: "ready",
		cloneProject: vi.fn(),
		createProject: vi.fn(),
		initializeProjectRepository: vi.fn(),
	}),
	useShellMaybe: () => ({ daemonStatus: { state: "ready" } }),
}));

vi.mock("../components/CreateProjectFlow", () => ({
	CreateProjectFlow: (props: NonNullable<typeof routeMocks.createProjectFlowProps>) => {
		routeMocks.createProjectFlowProps = props;
		return null;
	},
}));

import { HomePage } from "../components/HomePage";

const standaloneSession = (overrides: Partial<WorkspaceSession>): WorkspaceSession => ({
	id: "standalone-1",
	workspaceId: STANDALONE_WORKSPACE_ID,
	workspaceName: "Scratchpad",
	title: "Ad hoc task",
	provider: "codex",
	kind: "worker",
	status: "idle",
	updatedAt: "2026-06-15T00:00:00Z",
	prs: [],
	...overrides,
});

beforeEach(() => {
	routeMocks.navigate.mockReset();
	routeMocks.workspaces = [];
	routeMocks.createProjectFlowProps = null;
	routeMocks.requirements = [];
	routeMocks.authRequirement = undefined;
	routeMocks.startGitHubAuth.mockReset();
	routeMocks.markAutoLoginOffered.mockReset();
	routeMocks.closeTerminal.mockReset();
	routeMocks.slots = { data: null, isLoading: false };
});

// orkesterHAN cila: greeting header and account/quota summary.
describe("home greeting and accounts", () => {
	it("maps the hour to a greeting bucket", async () => {
		const { greetingPart } = await import("../components/HomePage");
		expect([5, 11, 12, 17, 18, 22, 23, 4].map(greetingPart)).toEqual([
			"morning", "morning", "afternoon", "afternoon", "evening", "evening", "night", "night",
		]);
	});

	it("shows the greeting and no upstream star link", () => {
		render(<HomePage />);
		expect(screen.getByTestId("home-greeting")).toBeInTheDocument();
		expect(screen.getByText("What should the agents work on today?")).toBeInTheDocument();
		expect(screen.queryByText("Star Us")).not.toBeInTheDocument();
	});

	it("summarizes each Codex slot's remaining quota and opens Usage", () => {
		routeMocks.slots = {
			isLoading: false,
			data: [
				{ slot: "1", account: "a@example.com", primary: { usedPercent: 20 }, secondary: { usedPercent: 40 } },
				{ slot: "2", exhausted: true, primary: { usedPercent: 100 } },
				{ slot: "3", error: "boom" },
				{ slot: "4", exhausted: true, exhaustedReason: "credits", error: "exhausted: credits" },
			],
		};
		render(<HomePage />);
		const rows = screen.getAllByTestId("home-account");
		expect(rows).toHaveLength(4);
		expect(rows[0]).toHaveTextContent("60% left");
		expect(rows[1]).toHaveTextContent("Quota full");
		expect(rows[2]).toHaveTextContent("Quota could not be read");
		expect(rows[3]).toHaveTextContent("Out of credits"); // orkesterHAN: red, not a read failure
		expect(rows[3]).not.toHaveTextContent("could not be read");
		fireEvent.click(screen.getByRole("button", { name: /Usage details/ }));
		expect(routeMocks.navigate).toHaveBeenCalledWith({ to: "/usage" });
	});

	it("hides the accounts section when the daemon has no slot registry", () => {
		render(<HomePage />);
		expect(screen.queryByTestId("home-accounts")).not.toBeInTheDocument();
	});
});

describe("shell index route", () => {
	it("shows the home actions when no projects exist", () => {
		render(<HomePage />);

		expect(screen.getByText("Get started")).toBeInTheDocument();
		expect(screen.queryByText("Jump back right in")).not.toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Clone from Git" })).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Import an existing project" })).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Import a workspace folder" })).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "New standalone agent" })).toBeInTheDocument();
		expect(screen.queryByText("Recent projects")).not.toBeInTheDocument();
		expect(routeMocks.navigate).not.toHaveBeenCalled();
	});

	it("opens the clone flow from the empty home page", () => {
		render(<HomePage />);

		fireEvent.click(screen.getByRole("button", { name: "Clone from Git" }));
		expect(routeMocks.createProjectFlowProps?.sourceSignal?.source).toBe("clone");
	});

	it("renders the home page instead of redirecting to a scratch board when projects exist", async () => {
		routeMocks.workspaces = [
			{
				id: "scratch",
				name: "Scratch",
				kind: "scratch",
				path: "/home/me/.ao/scratch/default",
				sessions: [],
			},
		];

		render(<HomePage />);

		expect(screen.getByText("Jump back right in")).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "New standalone agent" })).toBeInTheDocument();
		expect(screen.queryByRole("button", { name: "Connect mobile" })).not.toBeInTheDocument();
		expect(routeMocks.navigate).not.toHaveBeenCalled();
	});

	it("surfaces missing GitHub authentication on the seeded first-run home page", () => {
		routeMocks.workspaces = [
			{ id: "scratch", name: "Scratch", kind: "scratch", path: "/scratch", sessions: [] },
		];
		routeMocks.requirements = [
			{ id: "gh", label: "gh", satisfied: true, required: false, detail: "/usr/bin/gh" },
		];
		routeMocks.authRequirement = { id: "github-auth", label: "GitHub access", satisfied: false, required: false, detail: "Sign in." };

		render(<HomePage />);

		expect(screen.getByText("Connect GitHub for pull requests")).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Sign in with GitHub" })).toBeInTheDocument();
		expect(
			screen.getByRole("button", { name: /Scratch/ }).compareDocumentPosition(
				screen.getByText("Connect GitHub for pull requests"),
			) & Node.DOCUMENT_POSITION_FOLLOWING,
		).toBeTruthy();
	});

	it("opens a project from the recent-project list", async () => {
		routeMocks.workspaces = [
			{ id: "scratch", name: "Scratch", kind: "scratch", path: "/scratch", sessions: [] },
			{ id: "proj-1", name: "Project One", kind: "single_repo", path: "/repo/project-one", sessions: [] },
		];

		render(<HomePage />);

		fireEvent.click(screen.getByRole("button", { name: /Project One/ }));
		expect(routeMocks.navigate).toHaveBeenCalledWith({
			to: "/projects/$projectId",
			params: { projectId: "proj-1" },
		});
	});

	it("opens the most recent active ad hoc session from the recent-project list", async () => {
		routeMocks.workspaces = [
			{
				id: STANDALONE_WORKSPACE_ID,
				name: "Scratchpad",
				kind: STANDALONE_PROJECT_KIND,
				path: "Scratchpad",
				sessions: [
					standaloneSession({
						id: "standalone-oldest",
						createdAt: "2026-06-13T00:00:00Z",
						updatedAt: "2026-06-13T01:00:00Z",
					}),
					standaloneSession({
						id: "standalone-terminated",
						status: "terminated",
						isTerminated: true,
						createdAt: "2026-06-15T00:00:00Z",
						updatedAt: "2026-06-15T03:00:00Z",
						lastUserMessageAt: "2026-06-15T04:00:00Z",
					}),
					standaloneSession({
						id: "standalone-newest-active",
						createdAt: "2026-06-14T00:00:00Z",
						updatedAt: "2026-06-14T01:00:00Z",
						lastUserMessageAt: "2026-06-14T02:00:00Z",
					}),
				],
			},
		];

		render(<HomePage />);

		fireEvent.click(screen.getByRole("button", { name: /Scratchpad/ }));
		expect(routeMocks.navigate).toHaveBeenCalledWith({
			to: "/sessions/$sessionId",
			params: { sessionId: "standalone-newest-active" },
		});
	});

	it("opens an already registered path from the import flow", async () => {
		routeMocks.workspaces = [
			{ id: "proj-1", name: "Project One", kind: "single_repo", path: "/repo/project-one", sessions: [] },
		];

		render(<HomePage />);

		expect(routeMocks.createProjectFlowProps?.existingProjectPaths).toEqual(["/repo/project-one"]);
		await act(async () => routeMocks.createProjectFlowProps?.onOpenExistingProject?.("/repo/project-one"));
		expect(routeMocks.navigate).toHaveBeenCalledWith({
			to: "/projects/$projectId",
			params: { projectId: "proj-1" },
		});
	});

	it("shows only the first three projects", () => {
		routeMocks.workspaces = [
			{ id: "proj-1", name: "Project One", kind: "single_repo", path: "/repo/project-one", sessions: [] },
			{ id: "proj-2", name: "Project Two", kind: "single_repo", path: "/repo/project-two", sessions: [] },
			{ id: "proj-3", name: "Project Three", kind: "single_repo", path: "/repo/project-three", sessions: [] },
			{ id: "proj-4", name: "Project Four", kind: "single_repo", path: "/repo/project-four", sessions: [] },
		];

		render(<HomePage />);

		expect(screen.getByRole("button", { name: /Project One/ })).toBeInTheDocument();
		expect(screen.getByRole("button", { name: /Project Three/ })).toBeInTheDocument();
		expect(screen.queryByRole("button", { name: /Project Four/ })).not.toBeInTheDocument();
	});
});
