/** The pure half of the context panel (LIM-2). */
import { describe, expect, it } from 'vitest';
import {
  requestText,
  settingsText,
  sliceText,
  windowShare,
  windowText,
} from '../src/views/limits/context-model';
import { contextRequest } from './fixtures';

describe('windowText', () => {
  it('names the number and where it comes from, or why there is none', () => {
    expect(windowText({ tokens: 400_000, source: 'default' })).toBe('400.0k (default)');
    expect(windowText({ tokens: 149_000, source: 'settings' })).toBe('149.0k (settings)');
    expect(windowText({ tokens: null, source: 'settings' })).toBe('auto-compact is off');
    expect(windowText({ tokens: null, source: 'default' })).toBe('no default known');
  });
});

describe('windowShare', () => {
  it('rounds, says so under one per cent and is never clamped', () => {
    expect(windowShare(contextRequest())).toBe('25%');
    expect(windowShare(contextRequest({ context: 10 }))).toBe('under 1%');
    expect(windowShare(contextRequest({ context: 600_000 }))).toBe('150%');
  });

  it('is absent without a window', () => {
    const request = contextRequest({ window: { tokens: null, source: 'default' } });
    expect(windowShare(request)).toBeNull();
    expect(requestText(request)).toBe('100.0k, no default known');
    expect(requestText(contextRequest())).toBe('100.0k, 25% of 400.0k (default)');
  });
});

describe('settingsText', () => {
  it('says what the windows rest on', () => {
    expect(settingsText({ file: 'read', autoCompact: true })).toContain('marked settings');
    expect(settingsText({ file: 'read', autoCompact: false })).toContain('switch auto-compact off');
    expect(settingsText({ file: 'missing', autoCompact: true })).toContain('were not found');
    expect(settingsText({ file: 'unreadable', autoCompact: true })).toContain('could not be read');
  });
});

describe('sliceText', () => {
  it('speaks only when rows are left out', () => {
    expect(sliceText(2, 2, 'agents')).toBeNull();
    expect(sliceText(50, 1200, 'agents')).toBe(
      'Showing 50 of 1,200 agents, the most recent first.',
    );
  });
});
