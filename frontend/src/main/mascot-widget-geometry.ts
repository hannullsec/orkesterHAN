// Pure placement math for the desktop mascot widget (multi-monitor safe).

export type Rect = { x: number; y: number; width: number; height: number };
export type Size = { width: number; height: number };

/** Window sizes: compact (mascot + buttons) and expanded (speech bubble above). */
export const WIDGET_COMPACT_SIZE: Size = { width: 184, height: 212 };
export const WIDGET_EXPANDED_SIZE: Size = { width: 380, height: 470 };

/** Keeps at least this much of the widget from sitting in a screen margin. */
const EDGE_MARGIN = 8;

function overlapArea(a: Rect, b: Rect): number {
	const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
	const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
	return w > 0 && h > 0 ? w * h : 0;
}

function centerDistance(rect: Rect, area: Rect): number {
	const cx = rect.x + rect.width / 2;
	const cy = rect.y + rect.height / 2;
	const dx = Math.max(area.x - cx, 0, cx - (area.x + area.width));
	const dy = Math.max(area.y - cy, 0, cy - (area.y + area.height));
	return Math.hypot(dx, dy);
}

/**
 * Moves `rect` fully inside the work area it overlaps most (or the nearest one
 * when it is off every screen, e.g. a monitor was unplugged). Size is kept.
 */
export function clampToWorkAreas(rect: Rect, workAreas: Rect[]): Rect {
	if (workAreas.length === 0) return rect;
	const target = [...workAreas].sort(
		(a, b) => overlapArea(rect, b) - overlapArea(rect, a) || centerDistance(rect, a) - centerDistance(rect, b),
	)[0];
	const maxX = target.x + target.width - rect.width;
	const maxY = target.y + target.height - rect.height;
	return {
		...rect,
		x: Math.round(Math.max(target.x, Math.min(rect.x, maxX))),
		y: Math.round(Math.max(target.y, Math.min(rect.y, maxY))),
	};
}

/** Resizes while keeping the bottom-right corner (where the mascot sits) fixed. */
export function anchorBottomRight(current: Rect, size: Size): Rect {
	return {
		x: current.x + current.width - size.width,
		y: current.y + current.height - size.height,
		width: size.width,
		height: size.height,
	};
}

/** Default spot: bottom-right of the primary work area. */
export function defaultCompactRect(primary: Rect): Rect {
	return {
		x: primary.x + primary.width - WIDGET_COMPACT_SIZE.width - EDGE_MARGIN * 3,
		y: primary.y + primary.height - WIDGET_COMPACT_SIZE.height - EDGE_MARGIN * 3,
		...WIDGET_COMPACT_SIZE,
	};
}

/** Compact top-left equivalent of any widget bounds (what gets persisted). */
export function compactOrigin(bounds: Rect, compact: Size = WIDGET_COMPACT_SIZE): { x: number; y: number } {
	return {
		x: bounds.x + bounds.width - compact.width,
		y: bounds.y + bounds.height - compact.height,
	};
}
