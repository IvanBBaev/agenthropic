/**
 * What the "Where it came from" panel says (LAT-5), as pure functions over the
 * `GET /api/sessions/:id/lineage` answer.
 *
 * A fact without a record is "not recorded", never "no".
 */
import type { LineageLinkDto, SessionLineageDto } from '../../dto';

/** What is recorded about the session itself, or that nothing is. */
export function lineageFactsText({ resumed, compacted, coverage }: SessionLineageDto): string {
  if (resumed || compacted) {
    const facts = [resumed ? 'resumed' : '', compacted ? 'compacted' : ''].filter(Boolean);
    return `This session was ${facts.join(' and ')}, and it kept its id.`;
  }
  return coverage.sources + coverage.derived === 0
    ? 'No resume, no compaction and no link to another session is recorded.'
    : 'No resume and no compaction is recorded for this session.';
}

export function relationText(relation: LineageLinkDto['relation']): string {
  return relation === 'subprocess' ? 'as a subprocess' : 'in a way this version does not know';
}
