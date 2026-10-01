import { cn } from "../../lib/utils";

// orkesterHAN: one quota bar for the Usage page and the home account summary.
// Colour carries one meaning only — how much is left — using the status tokens.

export type QuotaTone = "ok" | "low" | "out";

/** Tone for a window given its used percentage (0–100). */
export function quotaTone(usedPercent: number): QuotaTone {
	const left = 100 - clampPercent(usedPercent);
	if (left <= 10) return "out";
	if (left <= 30) return "low";
	return "ok";
}

export function clampPercent(value: number): number {
	return Math.min(100, Math.max(0, Number.isFinite(value) ? value : 0));
}

const FILL: Record<QuotaTone, string> = {
	ok: "bg-success",
	low: "bg-warning",
	out: "bg-destructive",
};

export const QUOTA_TEXT: Record<QuotaTone, string> = {
	ok: "text-foreground",
	low: "text-warning",
	out: "text-destructive",
};

/** Bar whose filled part is what is LEFT, so a full bar means a fresh slot. */
export function QuotaMeter({ usedPercent, size = "md", className }: { usedPercent: number; size?: "sm" | "md"; className?: string }) {
	const used = clampPercent(usedPercent);
	const tone = quotaTone(used);
	return (
		<div
			className={cn("overflow-hidden rounded-full bg-muted", size === "sm" ? "h-1" : "h-2", className)}
			role="meter"
			aria-valuemin={0}
			aria-valuemax={100}
			aria-valuenow={Math.round(100 - used)}
			data-tone={tone}
		>
			<div className={cn("h-full rounded-full transition-[width] duration-normal ease-out", FILL[tone])} style={{ width: `${100 - used}%` }} />
		</div>
	);
}
