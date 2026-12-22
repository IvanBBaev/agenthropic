/**
 * The cost page's download controls (2026-12-22): one CSV control under each
 * table and one JSON control for the whole summary. What goes into a file is
 * decided in export.ts; this module only hands it to the browser.
 *
 * The file is built in the page from the summary already on screen - no second
 * read, so a download is exactly what the reader is looking at, captions and
 * all, and nothing is asked of the server. The hand-off is the standard one: a
 * Blob, an object URL, a temporary `<a download>` clicked and removed. The URL
 * is revoked a little later rather than at once, because a browser may still
 * be resolving it after `click()` returns, and revoking it then cancels the
 * download in some of them; until then it holds nothing but the file itself.
 */
import type { CostSummaryDto } from '../../dto';
import { csvLabel, summaryJson, type CsvExport, type ExportFile } from './export';
import { scopeNote } from './scope';

/** How long an object URL outlives its click - see the module header. */
export const REVOKE_AFTER_MS = 10_000;

/** Offer `file` to the browser as a download. */
export function saveFile(file: ExportFile): void {
  const url = URL.createObjectURL(new Blob([file.content], { type: file.mimeType }));
  const link = document.createElement('a');
  link.href = url;
  link.download = file.fileName;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, REVOKE_AFTER_MS);
}

/**
 * The CSV control under a table. Its label names the table and, for a slice,
 * the part of the population the file holds, as the file name does.
 */
export function CsvExportControl({
  table,
  file,
  testId,
}: {
  /** The table as the label names it, e.g. `per-branch`. */
  readonly table: string;
  readonly file: CsvExport;
  readonly testId: string;
}) {
  return (
    <p>
      <button type="button" data-testid={testId} onClick={() => saveFile(file)}>
        {csvLabel(table, file)}
      </button>
    </p>
  );
}

/** The JSON control: the whole summary in the scope it was computed in. */
export function SummaryExportControl({ summary }: { readonly summary: CostSummaryDto }) {
  return (
    <p className="muted">
      <button
        type="button"
        data-testid="export-summary-json"
        onClick={() => saveFile(summaryJson(summary))}
      >
        Download summary JSON
      </button>{' '}
      The whole summary behind this page, {scopeNote(summary.scope)}, as the server served it
      (pretty-printed). Each table below has a CSV of its own rows.
    </p>
  );
}
