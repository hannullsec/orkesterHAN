import { Bell, Mic, SquarePen } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import atlasUrl from "../../assets/mascot/atlas.png";
import type { MascotState } from "../../lib/mascot-state";
import { cn } from "../../lib/utils";
import { MASCOT_ATLAS } from "./mascot-atlas";
import { marqueePeriod, mascotScreenPages, mascotScreenText, screenTextScrolls, textPixels, type MascotScreenInput } from "./mascot-screen";

const SCREEN_COLOR: Record<MascotState, string> = {
	idle: "#00ff41",
	working: "#6abe30",
	done: "#6abe30",
	error: "#d95763",
	quota: "#df7126",
	listening: "#b46ef0",
	notification: "#fbf236",
	waiting: "#fbf236",
};

/** Marquee step for text wider than the screen (orkesterHAN). */
const MARQUEE_MS = 110;

function useMarquee(active: boolean, period: number): number {
	const [scroll, setScroll] = useState(0);
	useEffect(() => {
		setScroll(0);
		if (!active) return undefined;
		const timer = setInterval(() => setScroll((value) => (value + 1) % period), MARQUEE_MS);
		return () => clearInterval(timer);
	}, [active, period]);
	return scroll;
}

/** How long each status page (e.g. "AKTİF" then "2/3") stays on the screen. */
const PAGE_MS = 1300;

function usePage(count: number, key: string): number {
	const [page, setPage] = useState(0);
	useEffect(() => {
		setPage(0);
		if (count < 2) return undefined;
		const timer = setInterval(() => setPage((value) => (value + 1) % count), PAGE_MS);
		return () => clearInterval(timer);
	}, [count, key]);
	return Math.min(page, Math.max(0, count - 1));
}

/** Plays one atlas row; "done" jumps twice and then settles into the idle loop. */
function useAtlasFrame(state: MascotState): { row: MascotState; frame: number } {
	const [row, setRow] = useState<MascotState>(state);
	const [frame, setFrame] = useState(0);
	const loops = useRef(0);
	useEffect(() => {
		setRow(state);
		setFrame(0);
		loops.current = 0;
	}, [state]);
	const durations = MASCOT_ATLAS.rows[row].durations;
	const current = frame % durations.length;
	useEffect(() => {
		const timer = setTimeout(() => {
			if (current + 1 < durations.length) {
				setFrame(current + 1);
				return;
			}
			loops.current += 1;
			if (row === "done" && loops.current >= 2) setRow("idle");
			setFrame(0);
		}, durations[current]);
		return () => clearTimeout(timer);
	}, [row, current, durations]);
	return { row, frame: current };
}

export type MascotProps = MascotScreenInput & {
	state: MascotState;
	quotaResetsAt?: string;
	scale?: number;
	voiceAvailable?: boolean;
	/** Why the mic is off (preparing, missing model…); replaces the generic label. */
	voiceLabel?: string;
	onNewTask?: () => void;
	onVoice?: () => void;
	onNotifications?: () => void;
	className?: string;
};

export function Mascot({
	state,
	workingCount,
	slotCount,
	notificationCount,
	quotaResetsAt,
	scale = 3,
	voiceAvailable = false,
	voiceLabel,
	onNewTask,
	onVoice,
	onNotifications,
	className,
}: MascotProps) {
	const { t } = useTranslation();
	const { row, frame } = useAtlasFrame(state);
	const atlas = MASCOT_ATLAS;
	const rowMeta = atlas.rows[row];
	const [dx, dy] = rowMeta.screenOffsets[frame] ?? [0, 0];
	const size = atlas.frameSize * scale;
	const screen = atlas.screen;
	const screenInput = { workingCount, slotCount, notificationCount };
	const pages = mascotScreenPages(state, screenInput);
	const fullText = mascotScreenText(state, screenInput);
	const text = pages[usePage(pages.length, fullText)] ?? "";
	const scrolls = screenTextScrolls(text, screen.w);
	const scroll = useMarquee(scrolls, marqueePeriod(text, screen.w));
	const pixels = textPixels(text, screen.w, screen.h, scroll);
	const color = SCREEN_COLOR[state];
	const stateLabel = t(`mascot.state.${state}`);
	const tooltip =
		state === "quota" && quotaResetsAt
			? t("mascot.quotaResets", { time: new Date(quotaResetsAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) })
			: stateLabel;

	return (
		<div className={cn("flex flex-col items-center gap-1.5", className)} data-testid="mascot" data-state={state}>
			<div
				aria-label={t("mascot.label", { state: stateLabel })}
				className="relative"
				role="img"
				style={{ height: size, width: size }}
				title={tooltip}
			>
				<div
					data-testid="mascot-sprite"
					data-row={row}
					data-frame={frame}
					style={{
						backgroundImage: `url(${atlasUrl})`,
						backgroundPosition: `${-frame * size}px ${-rowMeta.row * size}px`,
						backgroundRepeat: "no-repeat",
						backgroundSize: `${atlas.frameSize * atlas.columns * scale}px auto`,
						height: size,
						imageRendering: "pixelated",
						width: size,
					}}
				/>
				<svg
					aria-hidden="true"
					data-screen-text={fullText}
					data-screen-page={text}
					data-screen-scrolls={scrolls ? "true" : "false"}
					data-testid="mascot-screen"
					height={screen.h * scale}
					shapeRendering="crispEdges"
					style={{
						filter: `drop-shadow(0 0 ${scale}px ${color}88)`,
						left: (screen.x + dx) * scale,
						pointerEvents: "none",
						position: "absolute",
						top: (screen.y + dy) * scale,
					}}
					viewBox={`0 0 ${screen.w} ${screen.h}`}
					width={screen.w * scale}
				>
					{pixels.map(([x, y]) => (
						<rect fill={color} height={1} key={`${x}-${y}`} width={1} x={x} y={y} />
					))}
				</svg>
			</div>
			<div className="flex items-center gap-0.5 rounded-lg border border-border bg-background/60 p-0.5">
				<MascotButton label={t("mascot.newTask")} onClick={onNewTask}>
					<SquarePen />
				</MascotButton>
				<MascotButton
					disabled={!voiceAvailable}
					label={voiceLabel ?? (voiceAvailable ? t("mascot.voice") : t("mascot.voiceUnavailable"))}
					onClick={onVoice}
					pressed={voiceAvailable ? state === "listening" : undefined}
				>
					<Mic />
				</MascotButton>
				<MascotButton badge={notificationCount} label={t("mascot.notifications")} onClick={onNotifications}>
					<Bell />
				</MascotButton>
			</div>
		</div>
	);
}

function MascotButton({
	badge,
	children,
	disabled,
	label,
	onClick,
	pressed,
}: {
	badge?: number;
	children: ReactNode;
	disabled?: boolean;
	label: string;
	onClick?: () => void;
	pressed?: boolean;
}) {
	return (
		<button
			aria-label={label}
			aria-pressed={pressed}
			className={cn(
				"relative grid size-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40 [&_svg]:size-icon-base",
				pressed && "bg-accent text-foreground",
			)}
			disabled={disabled}
			onClick={onClick}
			title={label}
			type="button"
		>
			{children}
			{badge ? (
				<span className="absolute -right-0.5 -top-0.5 min-w-3.5 rounded-full bg-primary px-0.5 text-center text-[9px] font-semibold leading-3.5 text-primary-foreground">
					{badge > 9 ? "9+" : badge}
				</span>
			) : null}
		</button>
	);
}
