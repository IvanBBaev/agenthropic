/** The words of the "Where it came from" panel (LAT-5). */
import { describe, expect, it } from 'vitest';
import { lineageFactsText, relationText } from '../src/views/session/lineage-model';
import { lineageLink, sessionLineage } from './fixtures';

describe('lineageFactsText', () => {
  it.each([
    [true, true, 'This session was resumed and compacted, and it kept its id.'],
    [true, false, 'This session was resumed, and it kept its id.'],
    [false, true, 'This session was compacted, and it kept its id.'],
    [false, false, 'No resume, no compaction and no link to another session is recorded.'],
  ])('resumed %s, compacted %s', (resumed, compacted, text) => {
    expect(lineageFactsText(sessionLineage({ resumed, compacted }))).toBe(text);
  });

  it('does not deny a link that is listed', () => {
    const text = 'No resume and no compaction is recorded for this session.';
    expect(lineageFactsText(sessionLineage({ sources: [lineageLink()] }))).toBe(text);
    expect(lineageFactsText(sessionLineage({ derived: [lineageLink()] }))).toBe(text);
  });
});

describe('relationText', () => {
  it('does not put a word it does not know into the page', () => {
    expect(relationText('subprocess')).toBe('as a subprocess');
    expect(relationText('other')).toBe('in a way this version does not know');
  });
});
