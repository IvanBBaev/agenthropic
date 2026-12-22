/**
 * Zoom arithmetic (2026-12-22). Panning is the browser's own scrolling and has
 * nothing here to test; what is pinned is the scale and the one calculation
 * that keeps a point still while the picture changes size around it.
 */
import { describe, expect, it } from 'vitest';
import {
  clampScale,
  fitWidthScale,
  MAX_SCALE,
  MIN_SCALE,
  scrollAfterZoom,
  wheelZoom,
  zoomLabel,
  zoomStep,
  ZOOM_STEP,
} from '../src/views/layout/viewport';

describe('clampScale', () => {
  it('keeps a scale between the two limits', () => {
    expect(clampScale(0.5)).toBe(0.5);
    expect(clampScale(0)).toBe(MIN_SCALE);
    expect(clampScale(-3)).toBe(MIN_SCALE);
    expect(clampScale(50)).toBe(MAX_SCALE);
  });

  it('keeps four decimals', () => {
    expect(clampScale(0.123456)).toBe(0.1235);
  });
});

describe('zoomStep', () => {
  it('multiplies or divides by the step', () => {
    expect(zoomStep(1, 1)).toBe(ZOOM_STEP);
    expect(zoomStep(1, -1)).toBe(0.8);
  });

  it('comes back to the scale it left', () => {
    let scale = 1;
    for (let i = 0; i < 3; i += 1) scale = zoomStep(scale, -1);
    for (let i = 0; i < 3; i += 1) scale = zoomStep(scale, 1);

    expect(scale).toBe(1);
  });

  it('stops at the limits', () => {
    expect(zoomStep(MAX_SCALE, 1)).toBe(MAX_SCALE);
    expect(zoomStep(MIN_SCALE, -1)).toBe(MIN_SCALE);
  });
});

describe('fitWidthScale', () => {
  it('is the ratio of the box to the picture', () => {
    expect(fitWidthScale(4000, 1000)).toBe(0.25);
  });

  it('never enlarges a picture that already fits', () => {
    expect(fitWidthScale(280, 1000)).toBe(1);
  });

  it('stops at the smallest scale for a picture too wide to fit at it', () => {
    expect(fitWidthScale(100_000, 1000)).toBe(MIN_SCALE);
  });

  it('answers full size for a box with no width to fit to', () => {
    // Not laid out, or hidden. The smallest scale would be the arithmetic
    // answer and the wrong one.
    expect(fitWidthScale(4000, 0)).toBe(1);
  });
});

describe('scrollAfterZoom', () => {
  it('keeps the point under the pointer where it is', () => {
    // Scrolled 100 with the pointer 50 into the box: content point 150. At
    // twice the size that point is at 300, and it must still be 50 into the box.
    expect(scrollAfterZoom(100, 50, 1, 2)).toBe(250);
    // And back.
    expect(scrollAfterZoom(250, 50, 2, 1)).toBe(100);
  });

  it('never asks for a position before the start', () => {
    // Zooming out with the pointer near the right edge of an unscrolled box.
    expect(scrollAfterZoom(0, 400, 1, 0.5)).toBe(0);
  });
});

describe('wheelZoom', () => {
  it('zooms in on a wheel turned away and out on one turned toward', () => {
    expect(wheelZoom(1, -100, 0)).toBe(1.1618);
    expect(wheelZoom(1, 100, 0)).toBe(0.8607);
  });

  it('is nearly continuous for the small steps of a pinch', () => {
    expect(wheelZoom(1, -2, 0)).toBe(1.003);
  });

  it('reads a distance in lines as 33 pixels a line', () => {
    expect(wheelZoom(1, -3, 1)).toBe(wheelZoom(1, -99, 0));
  });

  it('stops at the limits', () => {
    expect(wheelZoom(MAX_SCALE, -10_000, 0)).toBe(MAX_SCALE);
    expect(wheelZoom(MIN_SCALE, 10_000, 0)).toBe(MIN_SCALE);
  });
});

describe('zoomLabel', () => {
  it('is the scale as a whole percentage', () => {
    expect(zoomLabel(1)).toBe('100%');
    expect(zoomLabel(0.3277)).toBe('33%');
    expect(zoomLabel(1.25)).toBe('125%');
  });
});
