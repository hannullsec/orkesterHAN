import type { ProjectSource } from "@aoagents/product-ui";
import { useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { AlertTriangle, Bot, ChevronRight, Folder, Folders, FolderOpen, GitFork } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import orkestraLogo from "../../../assets/orkestra-logo.svg";
import { useCodexSlots, type CodexSlot } from "../hooks/useCodexSlots";
import { useSystemRequirementsGate } from "../hooks/useSystemRequirementsGate";
import { useWorkspaceQuery } from "../hooks/useWorkspaceQuery";
import { getProjectLastOpenedAt } from "../lib/project-history";
import { usesPreviewWorkspaceData } from "../lib/preview-mode";
import { useShell } from "../lib/shell-context";
import { cn } from "../lib/utils";
import { useUiStore } from "../stores/ui-store";
import {
	STANDALONE_PROJECT_KIND,
	STANDALONE_WORKSPACE_ID,
	type WorkspaceSession,
	type WorkspaceSummary,
} from "../types/workspace";
import { CreateProjectFlow } from "./CreateProjectFlow";
import { DaemonStartupLoader } from "./DaemonStartupLoader";
import { GitHubOnboardingNotice } from "./GitHubOnboardingNotice";
import { NAV_ROW_HIGHLIGHT_HOST_CLASS, NavRowHighlight } from "./NavRowHighlight";
import { Badge } from "./ui/badge";
import { QuotaMeter, QUOTA_TEXT, clampPercent, quotaTone } from "./usage/QuotaMeter";

/**
 * Home landing layout contracts (do not regress without explicit design sign-off):
 * - One centered column (`max-w-[640px]`); no upward translate hack.
 * - orkesterHAN: a greeting header (logo + time-of-day greeting) opens the column
 *   and an account/quota summary follows the actions. The upstream "Star us"
 *   link is gone — it pointed at the upstream repository, not this fork.
 * - Primary actions are a 2×2 grid; standalone agent lives IN the grid (not a
 *   full-width accent CTA above). Connect Mobile is settings-only — not here.
 * - Recent rows use shared {@link NavRowHighlight} (same as sidebar), not a
 *   flat `hover:bg-interactive-hover` wash.
 * - Section titles share {@link HOME_SECTION_TITLE_CLASS}. With no projects the
 *   heading is Get started and Recent projects stays hidden; otherwise keep
 *   Jump back paired with Recent projects.
 */
const RECENT_PROJECT_LIMIT = 3;
const HOME_BUTTON_CLASS =
	"flex w-full items-center gap-3 rounded-lg bg-[var(--color-bg-import-card)] px-4 py-3 text-left transition-[scale] duration-fast ease-out hover:bg-interactive-hover hover:text-foreground active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 motion-reduce:transform-none";
const HOME_ICON_SLOT_CLASS =
	"grid size-8 shrink-0 place-items-center text-muted-foreground [&_svg]:size-4";
const HOME_PROJECT_ICON_CLASS =
	"grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground [&_svg]:size-4";
const HOME_SECTION_TITLE_CLASS =
	"text-base font-medium tracking-tight text-foreground";

function latestProjectTimestamp(project: WorkspaceSummary): string {
	return [
		getProjectLastOpenedAt(project.id),
		...project.sessions.flatMap((session) => [session.lastUserMessageAt, session.createdAt]),
	]
		.filter((timestamp): timestamp is string => Boolean(timestamp))
		.sort()
		.at(-1) ?? "";
}

function relativeProjectTime(timestamp: string | undefined, emptyLabel: string, justNowLabel: string): string {
	if (!timestamp) return emptyLabel;
	const elapsedMinutes = Math.floor((Date.now() - new Date(timestamp).getTime()) / 60_000);
	if (!Number.isFinite(elapsedMinutes) || elapsedMinutes < 1) return justNowLabel;
	const unit: Intl.RelativeTimeFormatUnit = elapsedMinutes < 60 ? "minute" : elapsedMinutes < 1_440 ? "hour" : "day";
	const amount = unit === "minute" ? elapsedMinutes : unit === "hour" ? Math.floor(elapsedMinutes / 60) : Math.floor(elapsedMinutes / 1_440);
	return new Intl.RelativeTimeFormat(undefined, { numeric: "always" }).format(-amount, unit);
}

function sortProjectsByActivity(projects: WorkspaceSummary[]): WorkspaceSummary[] {
	return projects
		.slice()
		.sort((left, right) => latestProjectTimestamp(right).localeCompare(latestProjectTimestamp(left)));
}

function standaloneSessionTimestamp(session: WorkspaceSession): number {
	for (const value of [session.lastUserMessageAt, session.updatedAt, session.createdAt]) {
		const parsed = value ? Date.parse(value) : Number.NaN;
		if (!Number.isNaN(parsed)) return parsed;
	}
	return 0;
}

function mostRecentStandaloneSession(sessions: WorkspaceSession[]): WorkspaceSession | undefined {
	const candidates = sessions.filter((session) => session.isTerminated !== true && session.status !== "terminated");
	return (candidates.length > 0 ? candidates : sessions).reduce<WorkspaceSession | undefined>((latest, session) => {
		if (!latest) return session;
		const sessionTime = standaloneSessionTimestamp(session);
		const latestTime = standaloneSessionTimestamp(latest);
		if (sessionTime !== latestTime) return sessionTime > latestTime ? session : latest;
		return session.id > latest.id ? session : latest;
	}, undefined);
}

function ProjectRow({ project, onClick, emptyTimeLabel, justNowLabel }: { project: WorkspaceSummary; onClick: () => void; emptyTimeLabel: string; justNowLabel: string }) {
	const { t } = useTranslation();
	const lastOpenedAt = getProjectLastOpenedAt(project.id);
	const latestProjectFact = latestProjectTimestamp(project) || lastOpenedAt;

	return (
		<button
			// Host must use NAV_ROW_HIGHLIGHT_HOST_CLASS — pill owns the fill.
			className={cn(
				"flex w-full items-center gap-3 rounded-lg px-4 py-3 text-left text-muted-foreground",
				"focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
				NAV_ROW_HIGHLIGHT_HOST_CLASS,
			)}
			onClick={onClick}
			type="button"
		>
			<NavRowHighlight />
			<span className={cn(HOME_PROJECT_ICON_CLASS, "relative z-[1]")} aria-hidden="true">
				{project.folderMissing ? <AlertTriangle strokeWidth={1.8} className="text-warning" /> : <Folder strokeWidth={1.8} />}
			</span>
			<span className="relative z-[1] min-w-0 text-sm leading-5">
				<span className="flex items-center gap-1.5">
					<span className="block truncate font-medium text-foreground">{project.name}</span>
					{project.folderMissing ? (
						<Badge variant="warning" className="h-4 shrink-0 px-1.5 text-2xs">{t("home.folderMissing")}</Badge>
					) : null}
				</span>
				<span className="block truncate text-caption text-muted-foreground">{project.path}</span>
			</span>
			<span className="relative z-[1] ml-auto shrink-0 text-right text-caption tabular-nums text-muted-foreground">
				{relativeProjectTime(latestProjectFact, emptyTimeLabel, justNowLabel)}
			</span>
		</button>
	);
}

function HomeActionCard({
	disabled,
	icon,
	label,
	onClick,
}: {
	disabled?: boolean;
	icon: ReactNode;
	label: string;
	onClick?: () => void;
}) {
	return (
		<button
			className={`${HOME_BUTTON_CLASS} disabled:pointer-events-none disabled:opacity-50`}
			disabled={disabled}
			onClick={onClick}
			type="button"
		>
			<span className={HOME_ICON_SLOT_CLASS} aria-hidden="true">
				{icon}
			</span>
			<span className="min-w-0 text-sm font-medium leading-5 text-foreground">{label}</span>
		</button>
	);
}

export type GreetingPart = "morning" | "afternoon" | "evening" | "night";

/** Time-of-day bucket for the home greeting. */
export function greetingPart(hour: number): GreetingPart {
	if (hour >= 5 && hour < 12) return "morning";
	if (hour >= 12 && hour < 18) return "afternoon";
	if (hour >= 18 && hour < 23) return "evening";
	return "night";
}

function HomeGreeting() {
	const { t } = useTranslation();
	const part = greetingPart(new Date().getHours());
	return (
		<header className="flex items-center gap-3.5 px-3" data-testid="home-greeting">
			<img src={orkestraLogo} alt="" aria-hidden="true" className="size-10 rounded-xl" />
			<div className="min-w-0">
				<h1 className="text-xl font-semibold tracking-tight text-foreground">{t(`home.greeting.${part}`)}</h1>
				<p className="text-sm text-muted-foreground">{t("home.greeting.subtitle")}</p>
			</div>
		</header>
	);
}

function slotUsed(slot: CodexSlot): number | undefined {
	const values = [slot.primary?.usedPercent, slot.secondary?.usedPercent].filter((v): v is number => typeof v === "number");
	return values.length ? Math.max(...values) : undefined;
}

/** Compact per-account quota rows; the full view lives on the Usage page. */
function HomeAccounts({ onOpenUsage }: { onOpenUsage: () => void }) {
	const { t } = useTranslation();
	const { data: slots, isLoading } = useCodexSlots();
	// null = the daemon has no slot registry (feature off): no section at all.
	if (!isLoading && !slots) return null;
	return (
		<section className="space-y-3 px-3" data-testid="home-accounts">
			<div className="flex items-baseline justify-between gap-4">
				<h2 className={HOME_SECTION_TITLE_CLASS}>{t("home.accounts.title")}</h2>
				<button
					className="inline-flex shrink-0 items-center gap-0.5 text-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
					onClick={onOpenUsage}
					type="button"
				>
					{t("home.accounts.details")}
					<ChevronRight className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
				</button>
			</div>
			{!slots ? (
				<p className="px-1 text-sm text-muted-foreground">{t("usage.loading")}</p>
			) : slots.length === 0 ? (
				<p className="px-1 text-sm text-muted-foreground">{t("home.accounts.empty")}</p>
			) : (
				<div className="grid gap-2 rounded-lg bg-[var(--color-bg-import-card)] p-3 sm:grid-cols-3">
					{slots.map((slot) => {
						const used = slotUsed(slot);
						const label = /^\d+$/.test(slot.slot) ? t("usage.slots.slot", { slot: slot.slot }) : slot.slot;
						return (
							<div key={slot.slot} className="min-w-0 rounded-md px-2 py-1.5" data-testid="home-account">
								<div className="flex items-baseline justify-between gap-2 text-sm">
									<span className="truncate font-medium text-foreground">{label}</span>
									<span
										className={cn(
											"shrink-0 text-xs tabular-nums",
											slot.exhausted ? "text-destructive" : slot.error ? "text-muted-foreground" : used === undefined ? "text-muted-foreground" : QUOTA_TEXT[quotaTone(used)],
										)}
									>
										{slot.exhausted // orkesterHAN: exhausted wins over the error text kredi writes ("exhausted: credits")
											? t(slot.exhaustedReason === "credits" ? "usage.slots.exhaustedCredits" : "usage.slots.exhaustedQuota")
											: slot.error
												? t("usage.slots.readFailed")
												: used === undefined
													? t("usage.slots.noData")
													: t("usage.slots.remaining", { percent: Math.round(100 - clampPercent(used)) })}
									</span>
								</div>
								<QuotaMeter usedPercent={slot.exhausted ? 100 : (used ?? 100)} size="sm" className="mt-1.5" />
								{slot.account ? <p className="mt-1 truncate text-2xs text-muted-foreground" title={slot.account}>{slot.account}</p> : null}
							</div>
						);
					})}
				</div>
			)}
		</section>
	);
}

export function HomePage() {
	const navigate = useNavigate();
	const { t } = useTranslation();
	const requestNewTask = useUiStore((state) => state.requestNewTask);
	const { cloneProject, createProject, daemonStatus, initializeProjectRepository, workspaceStartupState } =
		useShell();
	const { blocked: requirementsBlocked } = useSystemRequirementsGate();
	const workspaceQuery = useWorkspaceQuery();
	const [sourceSignal, setSourceSignal] = useState<{ source: ProjectSource; nonce: number } | null>(null);
	const projects = workspaceQuery.data ?? [];
	const recentProjects = useMemo(() => sortProjectsByActivity(projects).slice(0, RECENT_PROJECT_LIMIT), [projects]);

	const isDaemonReady = usesPreviewWorkspaceData || daemonStatus.state === "ready";
	const daemonHasFailed = Boolean(daemonStatus.code);
	const showStartup =
		!daemonHasFailed &&
		(!isDaemonReady ||
			workspaceStartupState === "loading" ||
			(!workspaceQuery.isSuccess && !workspaceQuery.isError) ||
			requirementsBlocked);

	if (showStartup) return <DaemonStartupLoader />;

	const requestSource = (source: ProjectSource) => {
		setSourceSignal({ source, nonce: Date.now() });
	};

	const openProject = (projectId: string) => {
		void navigate({ to: "/projects/$projectId", params: { projectId } });
	};
	const openExistingProject = (path: string) => {
		const project = projects.find((candidate) => candidate.path === path);
		if (project) void navigate({ to: "/projects/$projectId", params: { projectId: project.id } });
	};

	if (workspaceStartupState === "error" || workspaceQuery.isError) {
		return (
			<div className="flex min-h-full items-center justify-center px-6 py-16">
				<p className="text-center text-xs text-passive">{t("shell.couldNotLoadProjects")}</p>
			</div>
		);
	}

	return (
		<div className="flex min-h-full items-center justify-center px-6 py-16">
			<div className="w-full max-w-[640px]">
				<div className="space-y-8">
					<HomeGreeting />
					<section className="space-y-3 px-3">
						<h2 className={HOME_SECTION_TITLE_CLASS}>{projects.length === 0 ? t("home.getStarted") : t("home.jumpBack")}</h2>

						{/* 2×2 action grid; standalone agent is a cell here, not a hero CTA above. */}
						<div className="grid grid-cols-2 gap-3">
							<HomeActionCard
								icon={<GitFork strokeWidth={1.8} />}
								label={t("createProject.cloneFromGit")}
								onClick={() => requestSource("clone")}
							/>
							<HomeActionCard
								icon={<FolderOpen strokeWidth={1.8} />}
								label={t("createProject.openLocal")}
								onClick={() => requestSource("local")}
							/>
							<HomeActionCard
								icon={<Folders strokeWidth={1.8} />}
								label={t("createProject.addWorkspace")}
								onClick={() => requestSource("workspace")}
							/>
							<HomeActionCard
								icon={<Bot strokeWidth={1.8} />}
								label={t("home.newStandaloneAgent")}
								onClick={() => requestNewTask(STANDALONE_WORKSPACE_ID)}
							/>
						</div>
					</section>

					<HomeAccounts onOpenUsage={() => void navigate({ to: "/usage" })} />

					{recentProjects.length > 0 && (
						<section className="space-y-3 px-3">
							<h2 className={HOME_SECTION_TITLE_CLASS}>{t("home.recentProjects")}</h2>
							<div>
								{recentProjects.map((project) => (
									<ProjectRow
										key={project.id}
										project={project}
										onClick={() => {
											if (project.kind === STANDALONE_PROJECT_KIND) {
												const session = mostRecentStandaloneSession(project.sessions);
												session
													? void navigate({ to: "/sessions/$sessionId", params: { sessionId: session.id } })
													: requestNewTask(STANDALONE_WORKSPACE_ID);
												return;
											}
											openProject(project.id);
										}}
										emptyTimeLabel={t("home.never")}
										justNowLabel={t("time.justNow")}
									/>
								))}
							</div>
						</section>
					)}

					<GitHubOnboardingNotice />
				</div>

				<CreateProjectFlow
					existingProjectNames={projects.map((project) => project.name)}
					existingProjectPaths={projects.map((project) => project.path)}
					mode="choose"
					onCloneProject={cloneProject}
					onCreateProject={createProject}
					onCreateStandaloneAgent={() => requestNewTask(STANDALONE_WORKSPACE_ID)}
					onInitializeProject={initializeProjectRepository}
					onOpenExistingProject={openExistingProject}
					sourceSignal={sourceSignal}
				/>
			</div>
		</div>
	);
}
