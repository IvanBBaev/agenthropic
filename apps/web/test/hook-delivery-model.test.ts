/** The delivery check's sentences (HK-2): the runs are "at most", the events are exact. */
import { describe, expect, it } from 'vitest';
import {
  countedRuns,
  deliveryVerdict,
  receiverHistory,
  withoutSession,
} from '../src/views/system/hook-delivery-model';
import { hookDelivery } from './fixtures';

describe('deliveryVerdict', () => {
  it('says plainly that no event arrived', () => {
    expect(deliveryVerdict(hookDelivery())).toEqual({
      warns: true,
      text: "No event arrived. The transcripts record at most 12 runs of this dashboard's own hooks here, and the receiver stored none. Either the hooks do not reach the dashboard, or they are not installed and the runs belong to other tools.",
    });
  });

  it('says that almost nothing arrives below one event in ten runs', () => {
    expect(deliveryVerdict(hookDelivery({ runs: 2829, received: 1, gap: 2828 }))).toEqual({
      warns: true,
      text: "Almost nothing arrives: 1 event arrived against at most 2,829 runs of this dashboard's own hooks. For 2,828 of those runs no event is stored for the same session and hook event.",
    });
  });

  it('gives a smaller gap its size only', () => {
    expect(deliveryVerdict(hookDelivery({ runs: 20, received: 2, gap: 18 }))).toEqual({
      warns: true,
      text: "2 events arrived against at most 20 runs of this dashboard's own hooks. For 18 of those runs no event is stored for the same session and hook event.",
    });
  });

  it('does not take the absence of a gap for proof', () => {
    expect(deliveryVerdict(hookDelivery({ runs: 1, received: 1, gap: 0 }))).toEqual({
      warns: false,
      text: "No gap shows: 1 event arrived against at most 1 run of this dashboard's own hooks. This does not prove that every event arrived, because a transcript can miss a run.",
    });
  });

  it('has nothing to compare without a run', () => {
    const none = { runs: 0, asyncRuns: 0, gap: 0 };
    expect(deliveryVerdict(hookDelivery(none))).toEqual({
      warns: false,
      text: "Nothing to compare. The transcripts record no run that can be one of this dashboard's own hooks here, and the receiver stored no event.",
    });
    expect(deliveryVerdict(hookDelivery({ ...none, received: 3 }))).toEqual({
      warns: false,
      text: '3 events arrived. The transcripts record no run here to compare with.',
    });
  });
});

describe('countedRuns', () => {
  it('names the kinds that were counted', () => {
    expect(countedRuns(hookDelivery())).toBe(
      'Counted runs: 12 asynchronous (no script is recorded). A transcript does not say whose hook ran, so hooks of other tools can be among them.',
    );
    expect(
      countedRuns(hookDelivery({ runs: 6, asyncRuns: 1, curlRuns: 2, unnamedRuns: 3 })),
    ).toContain(
      '1 asynchronous (no script is recorded), 2 named curl, the program our hooks run, 3 without a recorded name.',
    );
    expect(countedRuns(hookDelivery({ runs: 0, asyncRuns: 0 }))).toBeNull();
  });
});

describe('withoutSession', () => {
  it.each([
    [null, null],
    [0, null],
    [1, '1 received event named no session and is in no row below.'],
    [2, '2 received events named no session and are in no row below.'],
  ])('for %s says %s', (receivedWithoutSession, text) => {
    expect(withoutSession(hookDelivery({ receivedWithoutSession }))).toBe(text);
  });
});

describe('receiverHistory', () => {
  it('gives the ends of the log, or says that it is empty', () => {
    expect(receiverHistory(hookDelivery())).toBe(
      'The receiver has never stored an event of these hooks.',
    );
    expect(
      receiverHistory(
        hookDelivery({
          firstReceivedAt: '2026-03-01T08:00:00.000Z',
          lastReceivedAt: '2026-04-02T00:05:00.000Z',
        }),
      ),
    ).toBe(
      'Of all time, the receiver stored the first event of these hooks at 2026-03-01 08:00 UTC and the last at 2026-04-02 00:05 UTC. Runs before the first can be older than the installation.',
    );
  });
});
