/**
 * Zoom arithmetic for a scrollable chart (2026-12-22) - pure, no DOM.
 *
 * The chart is zoomed by drawing its SVG larger or smaller inside a box that
 * scrolls, so panning is the browser's own scrolling: scrollbars, a trackpad,
 * touch and the arrow keys all work without any code here. What is left for
 * this module is the scale itself and the one piece of arithmetic scrolling
 * cannot do alone - keeping the point under the pointer where it is while the
 * picture changes size around it.
 */

/** A tenth of full size: below this a node is a pixel and the picture says nothing. */
export const MIN_SCALE = 0.1;
export const MAX_SCALE = 2;
/** Each step multiplies or divides the scale by this. */
export const ZOOM_STEP = 1.25;

/** Kept to four decimals, so stepping out and back in lands on the scale it left. */
export function clampScale(scale: number): number {
  return Math.round(Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale)) * 1e4) / 1e4;
}

export function zoomStep(scale: number, direction: 1 | -1): number {
  return clampScale(direction === 1 ? scale * ZOOM_STEP : scale / ZOOM_STEP);
}

/**
 * The scale at which `contentWidth` is exactly as wide as the box showing it.
 * Never above full size: fitting a two-node graph must not blow it up. A box
 * with no measurable width (not laid out, or hidden) has nothing to fit to,
 * and the answer is full size, not the smallest scale there is.
 */
export function fitWidthScale(contentWidth: number, boxWidth: number): number {
  return boxWidth > 0 ? clampScale(Math.min(1, boxWidth / contentWidth)) : 1;
}

/**
 * Where to scroll to after a zoom so that the content point that was `offset`
 * pixels into the box is still `offset` pixels into it. Never negative: a box
 * cannot scroll before its start, and asking it to leaves the browser to clamp
 * a value this module can clamp itself.
 */
export function scrollAfterZoom(scroll: number, offset: number, from: number, to: number): number {
  return Math.max(0, ((scroll + offset) / from) * to - offset);
}

/**
 * The scale after one wheel event. Proportional to the distance scrolled, so a
 * trackpad pinch (many small events) and a mouse wheel (few large ones) both
 * feel continuous. `deltaMode` 1 means the distance is in lines, which is how
 * some browsers report a mouse wheel; a line is taken as 33 pixels.
 */
export function wheelZoom(scale: number, deltaY: number, deltaMode: number): number {
  const pixels = deltaMode === 1 ? deltaY * 33 : deltaY;
  return clampScale(scale * Math.exp(-pixels * 0.0015));
}

/** `45%` */
export function zoomLabel(scale: number): string {
  return `${String(Math.round(scale * 100))}%`;
}
