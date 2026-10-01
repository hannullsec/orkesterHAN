import { useMemo, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "./ui/card";
import { QuotaMeter, QUOTA_TEXT, clampPercent, quotaTone } from "./usage/QuotaMeter";
import { useCcusageReport, useRefreshCcusageReport, type CcusageSource } from "../hooks/useCcusageReport";
import { useCodexSlots, type CodexSlot, type CodexSlotWindow } from "../hooks/useCodexSlots";
import { useSessionUsageSummaries } from "../hooks/useSessionUsageSummaries";
import { useWorkspaceQuery } from "../hooks/useWorkspaceQuery";
import { apiErrorMessage } from "../lib/api-client";
import { formatEstimatedCost } from "../lib/format-cost";
import { cn } from "../lib/utils";
import { STANDALONE_WORKSPACE_ID } from "../types/workspace";

// orkesterHAN A7 panel: summary tiles, Codex slot quota (A6), ccusage totals with
// a 7-day share chart, and per-session tokens. Colour is reserved for quota
// state (success / warning / destructive); charts stay neutral.

const SESSION_ROW_LIMIT = 25;

function useFormatters() {
	const { i18n } = useTranslation();
	return useMemo(() => {
		const tokens = new Intl.NumberFormat(i18n.language);
		const compact = new Intl.NumberFormat(i18n.language, { notation: "compact", maximumFractionDigits: 1 });
		const usd = new Intl.NumberFormat(i18n.language, { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
		const time = new Intl.DateTimeFormat(i18n.language, { dateStyle: "short", timeStyle: "short" });
		return {
			tokens: (value: number) => tokens.format(value),
			compact: (value: number) => compact.format(value),
			usd: (value: number) => usd.format(value),
			time: (value: string | Date) => {
				const date = typeof value === "string" ? new Date(value) : value;
				return Number.isNaN(date.getTime()) ? "" : time.format(date);
			},
		};
	}, [i18n.language]);
}

export function UsageView() {
	const { t } = useTranslation();
	return (
		<div className="flex min-h-0 flex-1 flex-col overflow-auto bg-background" data-testid="usage-view">
			<main className="mx-auto flex w-full max-w-5xl flex-col gap-5 px-8 pb-10 pt-8">
				<header>
					<h1 className="text-xl font-semibold tracking-tight">{t("usage.title")}</h1>
					<p className="mt-1 text-sm text-muted-foreground">{t("usage.description")}</p>
				</header>
				<SummaryTiles />
				<SlotsCard />
				<CcusageCard />
				<SessionTokensCard />
			</main>
		</div>
	);
}

function EmptyNote({ children }: { children: ReactNode }) {
	return <p className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">{children}</p>;
}

function ErrorNote({ children }: { children: ReactNode }) {
	return (
		<p role="alert" className="flex items-start gap-2 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
			<AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
			<span className="min-w-0 break-words">{children}</span>
		</p>
	);
}

function StatTile({ label, value, detail, children }: { label: string; value: ReactNode; detail?: ReactNode; children?: ReactNode }) {
	return (
		<div className="rounded-xl border border-border bg-card p-4" data-testid="usage-stat">
			<p className="text-xs font-medium text-muted-foreground">{label}</p>
			<p className="mt-1.5 text-2xl font-semibold tabular-nums tracking-tight">{value}</p>
			{detail ? <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">{detail}</p> : null}
			{children}
		</div>
	);
}

function SummaryTiles() {
	const { t } = useTranslation();
	const fmt = useFormatters();
	const report = useCcusageReport().data;
	const slots = useCodexSlots().data;
	const totals = useMemo(() => {
		if (!report?.available) return null;
		const ok = report.sources.filter((s) => !s.error);
		const sum = (pick: (s: CcusageSource) => number) => ok.reduce((acc, s) => acc + pick(s), 0);
		return {
			todayTokens: sum((s) => s.today.totalTokens),
			todayCost: sum((s) => s.today.costUsd),
			weekTokens: sum((s) => s.last7Days.totalTokens),
			weekCost: sum((s) => s.last7Days.costUsd),
		};
	}, [report]);
	const slotList = slots ?? [];
	const ready = slotList.filter((s) => !s.exhausted && !s.error && (s.primary || s.secondary)).length;
	const dash = "—";
	return (
		<div className="grid gap-3 sm:grid-cols-3">
			<StatTile
				label={t("usage.summary.today")}
				value={totals ? fmt.compact(totals.todayTokens) : dash}
				detail={totals ? t("usage.summary.tokensCost", { tokens: fmt.tokens(totals.todayTokens), cost: fmt.usd(totals.todayCost) }) : t("usage.summary.pending")}
			/>
			<StatTile
				label={t("usage.summary.week")}
				value={totals ? fmt.compact(totals.weekTokens) : dash}
				detail={totals ? t("usage.summary.tokensCost", { tokens: fmt.tokens(totals.weekTokens), cost: fmt.usd(totals.weekCost) }) : t("usage.summary.pending")}
			/>
			<StatTile
				label={t("usage.summary.slotsReady")}
				value={slotList.length ? t("usage.summary.slotsCount", { ready, total: slotList.length }) : dash}
			>
				{slotList.length ? (
					<div className="mt-2.5 flex gap-1.5" aria-hidden="true">
						{slotList.map((slot) => (
							<span
								key={slot.slot}
								className={cn("h-1.5 flex-1 rounded-full", slot.error ? "bg-muted" : slot.exhausted ? "bg-destructive" : worstTone(slot) === "low" ? "bg-warning" : "bg-success")}
							/>
						))}
					</div>
				) : null}
			</StatTile>
		</div>
	);
}

function worstTone(slot: CodexSlot) {
	const used = Math.max(slot.primary?.usedPercent ?? 0, slot.secondary?.usedPercent ?? 0);
	return quotaTone(used);
}

function SlotsCard() {
	const { t } = useTranslation();
	const query = useCodexSlots();
	return (
		<Card>
			<CardHeader>
				<CardTitle>{t("usage.slots.title")}</CardTitle>
				<CardDescription>{t("usage.slots.description")}</CardDescription>
			</CardHeader>
			<CardContent>
				{query.isLoading ? <p className="text-sm text-muted-foreground">{t("usage.loading")}</p> : null}
				{query.error ? <ErrorNote>{t("usage.error", { error: apiErrorMessage(query.error) })}</ErrorNote> : null}
				{query.data === null ? <EmptyNote>{t("usage.slots.unavailable")}</EmptyNote> : null}
				{query.data && query.data.length === 0 ? <EmptyNote>{t("usage.slots.empty")}</EmptyNote> : null}
				{query.data && query.data.length > 0 ? (
					<div className="grid gap-3 sm:grid-cols-3">
						{query.data.map((slot) => <SlotTile key={slot.slot} slot={slot} />)}
					</div>
				) : null}
			</CardContent>
		</Card>
	);
}

/** Red badge for a slot Pick() skips; credits exhaustion is learned from provider errors. */
export function ExhaustedBadge({ slot }: { slot: CodexSlot }) {
	const { t } = useTranslation();
	const text = slot.exhaustedReason === "credits" ? t("usage.slots.exhaustedCredits") : t("usage.slots.exhaustedQuota");
	const title = slot.resetsAt ? t("usage.slots.retryAt", { time: new Date(slot.resetsAt).toLocaleString() }) : undefined;
	return <Badge variant="error" title={title} data-testid="usage-slot-exhausted">{text}</Badge>;
}

function SlotTile({ slot }: { slot: CodexSlot }) {
	const { t } = useTranslation();
	const label = /^\d+$/.test(slot.slot) ? t("usage.slots.slot", { slot: slot.slot }) : slot.slot;
	const who = slot.account ?? slot.codexHome;
	return (
		<div
			className={cn("flex flex-col rounded-lg border border-border bg-background/40 p-3.5", slot.exhausted && "border-destructive/40")}
			data-testid="usage-slot"
		>
			<div className="flex items-center justify-between gap-2">
				<span className="font-medium">{label}</span>
				<span className="flex items-center gap-1.5">
					{slot.exhausted ? <ExhaustedBadge slot={slot} /> : null}
					{slot.planType ? <span className="rounded-full bg-muted px-2 py-0.5 text-2xs font-medium text-muted-foreground">{slot.planType}</span> : null}
				</span>
			</div>
			{who ? <p className="mt-0.5 truncate text-xs text-muted-foreground" title={who}>{who}</p> : null}
			{slot.error && !slot.exhausted ? ( /* orkesterHAN: exhausted already explains itself */
				<p className="mt-3 text-xs text-muted-foreground" title={slot.error}>
					<span className="font-medium text-destructive">{t("usage.slots.readFailed")}</span>
					<span className="mt-0.5 line-clamp-2 block break-words">{slot.error}</span>
				</p>
			) : null}
			{!slot.primary && !slot.secondary && !slot.error ? <p className="mt-3 text-xs text-muted-foreground">{t("usage.slots.noData")}</p> : null}
			{slot.primary ? <QuotaRow label={t("usage.slots.primary")} window={slot.primary} /> : null}
			{slot.secondary ? <QuotaRow label={t("usage.slots.secondary")} window={slot.secondary} /> : null}
		</div>
	);
}

function QuotaRow({ label, window }: { label: string; window: CodexSlotWindow }) {
	const { t } = useTranslation();
	const fmt = useFormatters();
	const used = clampPercent(window.usedPercent);
	const left = Math.round(100 - used);
	return (
		<div className="mt-3">
			<div className="flex items-baseline justify-between text-xs">
				<span className="text-muted-foreground">{label}</span>
				<span className={cn("font-medium tabular-nums", QUOTA_TEXT[quotaTone(used)])}>{t("usage.slots.remaining", { percent: left })}</span>
			</div>
			<QuotaMeter usedPercent={used} className="mt-1.5" />
			{window.resetsAt ? <p className="mt-1 text-2xs text-muted-foreground">{t("usage.slots.resets", { time: fmt.time(window.resetsAt) })}</p> : null}
		</div>
	);
}

function CcusageCard() {
	const { t } = useTranslation();
	const fmt = useFormatters();
	const query = useCcusageReport();
	const refresh = useRefreshCcusageReport();
	const report = query.data;
	const busy = query.isFetching || refresh.isPending;
	const maxWeek = report?.available ? Math.max(1, ...report.sources.filter((s) => !s.error).map((s) => s.last7Days.totalTokens)) : 1;
	return (
		<Card>
			<CardHeader>
				<CardTitle>{t("usage.ccusage.title")}</CardTitle>
				<CardDescription>
					{report?.available ? t("usage.ccusage.generated", { time: fmt.time(report.generatedAt), since: report.since }) : t("usage.ccusage.description")}
				</CardDescription>
				<CardAction>
					<Button variant="outline" size="sm" disabled={busy} onClick={() => refresh.mutate()}>
						<RefreshCw aria-hidden="true" className={cn(busy && "animate-spin")} />
						{t("usage.ccusage.refresh")}
					</Button>
				</CardAction>
			</CardHeader>
			<CardContent>
				{query.isLoading || refresh.isPending ? <p className="mb-3 text-sm text-muted-foreground">{t("usage.ccusage.loading")}</p> : null}
				{query.error ?? refresh.error ? <ErrorNote>{t("usage.error", { error: apiErrorMessage(query.error ?? refresh.error) })}</ErrorNote> : null}
				{report && !report.available ? <EmptyNote>{t("usage.ccusage.unavailable", { error: report.error ?? "" })}</EmptyNote> : null}
				{report?.available ? (
					<table className="w-full text-sm" data-testid="usage-ccusage-table">
						<thead className="text-left text-xs text-muted-foreground">
							<tr>
								<th className="py-2 font-medium">{t("usage.ccusage.source")}</th>
								<th className="w-2/5 py-2 font-medium">{t("usage.chart.weekShare")}</th>
								<th className="py-2 text-right font-medium">{t("usage.ccusage.todayTokens")}</th>
								<th className="py-2 text-right font-medium">{t("usage.ccusage.weekTokens")}</th>
								<th className="py-2 text-right font-medium">{t("usage.ccusage.weekCost")}</th>
							</tr>
						</thead>
						<tbody>
							{report.sources.map((source) => <CcusageRow key={source.name} source={source} max={maxWeek} />)}
						</tbody>
					</table>
				) : null}
			</CardContent>
		</Card>
	);
}

function MiniBar({ value, max }: { value: number; max: number }) {
	const width = max > 0 ? Math.max(value > 0 ? 2 : 0, Math.round((value / max) * 100)) : 0;
	return (
		<div className="h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden="true">
			<div className="h-full rounded-full bg-foreground/60" style={{ width: `${width}%` }} />
		</div>
	);
}

function CcusageRow({ source, max }: { source: CcusageSource; max: number }) {
	const { t } = useTranslation();
	const fmt = useFormatters();
	const label = source.agent === "claude" ? t("usage.ccusage.claude") : t("usage.ccusage.codexSlot", { name: source.name });
	return (
		<tr className="border-t border-border" data-testid={`usage-ccusage-${source.name}`}>
			<td className="py-2.5 pr-3">
				<div className="font-medium">{label}</div>
				{source.codexHome ? <div className="truncate text-xs text-muted-foreground">{source.codexHome}</div> : null}
			</td>
			{source.error ? (
				<td colSpan={4} className="py-2.5 text-right text-xs text-muted-foreground">{source.error}</td>
			) : (
				<>
					<td className="py-2.5 pr-4">
						<MiniBar value={source.last7Days.totalTokens} max={max} />
					</td>
					<td className="py-2.5 text-right tabular-nums">{fmt.tokens(source.today.totalTokens)}</td>
					<td className="py-2.5 text-right tabular-nums">{fmt.tokens(source.last7Days.totalTokens)}</td>
					<td className="py-2.5 text-right tabular-nums text-muted-foreground">{fmt.usd(source.last7Days.costUsd)}</td>
				</>
			)}
		</tr>
	);
}

function SessionTokensCard() {
	const { t } = useTranslation();
	const fmt = useFormatters();
	const navigate = useNavigate();
	const usage = useSessionUsageSummaries();
	const workspaces = useWorkspaceQuery().data;
	const rows = useMemo(() => {
		const sessions = new Map((workspaces ?? []).flatMap((ws) => ws.sessions.map((s) => [s.id, s] as const)));
		return [...(usage.data?.values() ?? [])]
			.filter((item) => (item.processedTokens ?? 0) > 0)
			.sort((a, b) => (b.processedTokens ?? 0) - (a.processedTokens ?? 0))
			.map((item) => ({ item, session: sessions.get(item.sessionId) }));
	}, [usage.data, workspaces]);
	const total = rows.reduce((sum, row) => sum + (row.item.processedTokens ?? 0), 0);
	const max = rows[0]?.item.processedTokens ?? 0;
	const open = (sessionId: string, workspaceId?: string) => {
		if (!workspaceId || workspaceId === STANDALONE_WORKSPACE_ID) {
			void navigate({ to: "/sessions/$sessionId", params: { sessionId } });
			return;
		}
		void navigate({ to: "/projects/$projectId/sessions/$sessionId", params: { projectId: workspaceId, sessionId } });
	};
	return (
		<Card>
			<CardHeader>
				<CardTitle>{t("usage.sessions.title")}</CardTitle>
				<CardDescription>{t("usage.sessions.description", { total: fmt.tokens(total), sessions: rows.length })}</CardDescription>
			</CardHeader>
			<CardContent>
				{usage.isLoading ? <p className="text-sm text-muted-foreground">{t("usage.loading")}</p> : null}
				{usage.error ? <ErrorNote>{t("usage.error", { error: apiErrorMessage(usage.error) })}</ErrorNote> : null}
				{!usage.isLoading && !usage.error && rows.length === 0 ? <EmptyNote>{t("usage.sessions.empty")}</EmptyNote> : null}
				{rows.length > 0 ? (
					<table className="w-full text-sm" data-testid="usage-sessions-table">
						<thead className="text-left text-xs text-muted-foreground">
							<tr>
								<th className="py-2 font-medium">{t("usage.sessions.session")}</th>
								<th className="py-2 font-medium">{t("usage.sessions.project")}</th>
								<th className="w-1/4 py-2 font-medium" aria-hidden="true" />
								<th className="py-2 text-right font-medium">{t("usage.sessions.tokens")}</th>
								<th className="py-2 text-right font-medium">{t("usage.sessions.cost")}</th>
							</tr>
						</thead>
						<tbody>
							{rows.slice(0, SESSION_ROW_LIMIT).map(({ item, session }) => (
								<tr
									key={item.sessionId}
									className="cursor-pointer border-t border-border hover:bg-interactive-hover"
									onClick={() => open(item.sessionId, session?.workspaceId)}
								>
									<td className="max-w-80 truncate py-2.5">{session?.title ?? item.sessionId}</td>
									<td className="py-2.5 text-muted-foreground">{session?.workspaceName ?? ""}</td>
									<td className="py-2.5 pr-4">
										<MiniBar value={item.processedTokens ?? 0} max={max} />
									</td>
									<td className="py-2.5 text-right tabular-nums">
										{fmt.tokens(item.processedTokens ?? 0)}
										{item.incomplete ? <span className="ml-1 text-xs text-muted-foreground">{t("usage.sessions.incomplete")}</span> : null}
									</td>
									<td className="py-2.5 text-right tabular-nums text-muted-foreground">{formatEstimatedCost(item.estimatedCost) ?? ""}</td>
								</tr>
							))}
						</tbody>
					</table>
				) : null}
			</CardContent>
		</Card>
	);
}
