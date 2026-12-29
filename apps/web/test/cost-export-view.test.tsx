/**
 * The cost page's download controls (2026-12-22, src/views/cost/ExportControls.tsx).
 *
 * What this suite pins:
 *  - each rendered table has a CSV control whose label names the table and,
 *    for a slice, the part of the population it holds;
 *  - a table the page does not render has no control - a withheld per-branch
 *    breakdown and an empty table alike;
 *  - a click hands the browser exactly the file export.ts built, through a
 *    temporary `<a download>` that is removed again, and the object URL is
 *    revoked afterwards;
 *  - the JSON control downloads the served summary, and no file or name ever
 *    carries the access token.
 * The CSV bytes themselves are pinned in cost-export.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { CostView } from '../src/views/CostView';
import { REVOKE_AFTER_MS, saveFile } from '../src/views/cost/ExportControls';
import { createSseClient } from '../src/sse';
import type { CostSummaryDto } from '../src/dto';
import {
  aggregateSavings,
  branchBreakdown,
  branchCost,
  changes,
  costScope,
  costSummary,
  jsonResponse,
  projectCost,
  sessionCost,
  topAgents,
} from './fixtures';
import { MockEventSource } from './mock-event-source';

const TOKEN = 'secret-token';

interface Download {
  readonly fileName: string;
  readonly href: string;
  readonly blob: Blob;
  readonly attached: boolean;
}

const fetchMock = vi.fn();
let downloads: Download[];
let blobs: Map<string, Blob>;
let revoked: string[];

beforeEach(() => {
  MockEventSource.reset();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('EventSource', MockEventSource);
  downloads = [];
  blobs = new Map();
  revoked = [];
  // jsdom has no object URLs and does not navigate; both are stood in for
  // here, recording what the page handed the browser.
  let next = 0;
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    value: (blob: Blob) => {
      next += 1;
      const url = `blob:test/${String(next)}`;
      blobs.set(url, blob);
      return url;
    },
  });
  Object.defineProperty(URL, 'revokeObjectURL', {
    configurable: true,
    value: (url: string) => {
      revoked.push(url);
    },
  });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    downloads.push({
      fileName: this.download,
      href: this.href,
      blob: blobs.get(this.href) as Blob,
      attached: this.isConnected,
    });
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function routeFetch(summary: CostSummaryDto) {
  fetchMock.mockImplementation((url: string) => {
    if (url.startsWith('/api/changes')) return Promise.resolve(jsonResponse(200, changes()));
    if (url.includes('/api/cost/top-agents'))
      return Promise.resolve(jsonResponse(200, topAgents()));
    if (url.includes('/api/cost/delegation-savings')) {
      return Promise.resolve(jsonResponse(200, aggregateSavings()));
    }
    return Promise.resolve(jsonResponse(200, summary));
  });
}

async function renderView(summary: CostSummaryDto) {
  routeFetch(summary);
  render(<CostView token={TOKEN} sse={createSseClient(TOKEN)} onAuthRejected={vi.fn()} />);
  await screen.findByRole('group', { name: 'totals' });
}

const FULL = costSummary({
  scope: costScope({ from: '2026-12-01', to: '2026-12-22', project: 'myproject' }),
  totals: { tokens: 3000, costUsd: 3, unpricedTokens: 0 },
  perModel: [{ model: 'claude-opus-4-1', tokens: 3000, costUsd: 3, unpricedTokens: 0 }],
  perDay: [{ day: '2026-12-22', tokens: 3000, costUsd: 3, unpricedTokens: 0 }],
  perProject: [projectCost({ projectSlug: 'myproject', costUsd: 3, tokens: 3000 })],
  topSessions: [sessionCost({ projectSlug: 'myproject', costUsd: 3, tokens: 3000 })],
  sessionCount: 51,
  branches: branchBreakdown({
    top: [branchCost({ projectSlug: 'myproject', costUsd: 3, tokens: 3000 })],
    count: 14,
  }),
});

const label = (testId: string): string => screen.getByTestId(testId).textContent;

describe('export controls on the cost page', () => {
  it('offers one CSV per table, naming a slice as a slice, and one JSON', async () => {
    await renderView(FULL);

    expect(label('export-per-model')).toBe('Download per-model CSV');
    expect(label('export-per-project')).toBe('Download per-project CSV');
    expect(label('export-per-branch')).toBe('Download per-branch CSV (top 1 of 14)');
    expect(label('export-per-day')).toBe('Download per-day CSV');
    expect(label('export-sessions')).toBe('Download sessions CSV (top 1 of 51)');
    expect(label('export-summary-json')).toBe('Download summary JSON');
    expect(screen.getByTestId('export-summary-json').parentElement?.textContent).toContain(
      'The whole summary behind this page, 2026-12-01 to 2026-12-22 UTC · myproject, as the server served it',
    );
  });

  it('downloads a table through a temporary link, then revokes its URL', async () => {
    await renderView(FULL);
    vi.useFakeTimers();

    fireEvent.click(screen.getByTestId('export-per-branch'));

    expect(downloads).toHaveLength(1);
    const [download] = downloads;
    expect(download?.fileName).toBe(
      'agenthropic-cost-per-branch-top-1-of-14-2026-12-01_2026-12-22-myproject.csv',
    );
    expect(download?.attached).toBe(true);
    expect(download?.blob.type).toBe('text/csv;charset=utf-8');
    // The link is gone; the URL outlives the click, then is revoked.
    expect(document.querySelectorAll('a[download]')).toHaveLength(0);
    expect(revoked).toEqual([]);
    vi.advanceTimersByTime(REVOKE_AFTER_MS);
    expect(revoked).toEqual([download?.href]);
    vi.useRealTimers();
    expect((await download?.blob.text())?.split('\r\n')[1]).toBe(
      'myproject,true,main,true,1,3000,3,0,payment not recorded',
    );
  });

  it('downloads the served summary as JSON, and no file or name carries the token', async () => {
    await renderView(FULL);

    for (const testId of [
      'export-per-model',
      'export-per-project',
      'export-per-branch',
      'export-per-day',
      'export-sessions',
      'export-summary-json',
    ]) {
      fireEvent.click(screen.getByTestId(testId));
    }

    expect(downloads.map((download) => download.fileName)).toEqual([
      'agenthropic-cost-per-model-2026-12-01_2026-12-22-myproject.csv',
      'agenthropic-cost-per-project-2026-12-01_2026-12-22.csv',
      'agenthropic-cost-per-branch-top-1-of-14-2026-12-01_2026-12-22-myproject.csv',
      'agenthropic-cost-per-day-2026-12-01_2026-12-22-myproject.csv',
      'agenthropic-cost-sessions-top-1-of-51-2026-12-01_2026-12-22-myproject.csv',
      'agenthropic-cost-summary-2026-12-01_2026-12-22-myproject.json',
    ]);
    const json = downloads.at(-1);
    expect(json?.blob.type).toBe('application/json;charset=utf-8');
    expect(JSON.parse((await json?.blob.text()) ?? '')).toEqual(FULL);
    for (const download of downloads) {
      expect(download.fileName).not.toContain(TOKEN);
      expect(await download.blob.text()).not.toContain(TOKEN);
    }
  });

  it('has no per-branch control when the breakdown is withheld', async () => {
    await renderView({ ...FULL, branches: null });

    expect(screen.getByTestId('perbranch-withheld')).toBeTruthy();
    expect(screen.queryByTestId('export-per-branch')).toBeNull();
    // The rest of the page still exports, the summary included.
    expect(screen.getByTestId('export-sessions')).toBeTruthy();
    expect(screen.getByTestId('export-summary-json')).toBeTruthy();
  });

  it('has no CSV control for a table the page does not render', async () => {
    await renderView(costSummary());

    for (const testId of [
      'export-per-model',
      'export-per-project',
      'export-per-branch',
      'export-per-day',
      'export-sessions',
    ]) {
      expect(screen.queryByTestId(testId)).toBeNull();
    }
    expect(screen.getByTestId('export-summary-json')).toBeTruthy();
  });
});

describe('saveFile', () => {
  it('hands the content to the browser under its name and type', async () => {
    vi.useFakeTimers();
    saveFile({ fileName: 'a.csv', mimeType: 'text/csv;charset=utf-8', content: 'x\r\n' });

    expect(downloads.map((download) => download.fileName)).toEqual(['a.csv']);
    vi.advanceTimersByTime(REVOKE_AFTER_MS - 1);
    expect(revoked).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(revoked).toEqual(['blob:test/1']);
    vi.useRealTimers();
    expect(await downloads[0]?.blob.text()).toBe('x\r\n');
  });
});
