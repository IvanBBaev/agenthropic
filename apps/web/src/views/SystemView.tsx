/**
 * The System view (SYS-1): the four facts of the shell strip with their
 * explanations, then everything the server read, skipped or left out. It reads
 * the shell's own health reading, so it never contradicts the strip above it.
 */
import { useContext } from 'react';
import { useNowMs } from '../clock';
import type { FormatDriftDto, HealthDto } from '../dto';
import { formatRelativeMs, nameOrBlank } from '../format';
import { TONES } from '../SystemStatusStrip';
import { SystemHealthContext } from '../system-health';
import {
  countRows,
  countText,
  driftFindings,
  isNotable,
  NOT_REPORTED,
  retentionFact,
  skipReasonText,
  systemFacts,
} from './system/system-model';
import { HookDeliveryPanel } from './system/HookDeliveryPanel';
import { HookHealthPanel } from './system/HookHealthPanel';
import { McpProblemsPanel } from './system/McpProblemsPanel';
import { PeerSessionsPanel } from './system/PeerSessionsPanel';
import { ToolLatencyPanel } from './system/ToolLatencyPanel';
import { ToolDenialsPanel } from './system/ToolDenialsPanel';
import type { ViewProps } from './types';

function Coverage({ report }: { readonly report: HealthDto }) {
  const rows = [
    {
      label: 'Sessions excluded',
      count: report.sessionsExcluded,
      note: 'Their latest read failed, so they are missing or shown as of an older read. While this is above zero every total is a lower bound.',
    },
    {
      label: 'Sessions quarantined',
      count: report.sessionsQuarantined,
      note: 'The excluded sessions that are not retried until their file or the pricing table changes. The usual cause is a model with no price.',
    },
    {
      label: 'Usage collisions',
      count: report.crossSessionUsageCollisions,
      note: 'Messages found in more than one session since the server started. Each is counted once, under the session that started first.',
    },
  ];
  return (
    <>
      <h2>Sessions and usage</h2>
      <div className="table-scroll">
        <table className="data-table" aria-label="session coverage">
          <thead>
            <tr>
              <th>What</th>
              <th className="num">Count</th>
              <th>Meaning</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ label, count, note }) => (
              <tr key={label}>
                <td>{label}</td>
                <td className="num">
                  {count === undefined ? (
                    <span className="muted">{NOT_REPORTED}</span>
                  ) : (
                    countText(count)
                  )}
                </td>
                <td className="muted">{note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Skips({ skips }: { readonly skips: HealthDto['ingestSkips'] }) {
  const rows = countRows(skips ?? {}).filter(([, count]) => isNotable(count));
  return (
    <>
      <h2>Skipped files</h2>
      {skips === undefined && <p className="muted">Skipped files: {NOT_REPORTED}.</p>}
      {skips !== undefined && rows.length === 0 && (
        <p className="muted">No file was skipped since the server started.</p>
      )}
      {rows.length > 0 && (
        <>
          <p className="muted">
            Times a file was passed over since the server started. One file can count more than
            once.
          </p>
          <div className="table-scroll">
            <table className="data-table" aria-label="skipped files by reason">
              <thead>
                <tr>
                  <th>Reason</th>
                  <th className="num">Skips</th>
                  <th>Meaning</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(([reason, count]) => (
                  <tr key={reason}>
                    <td>
                      <code>{nameOrBlank(reason, 'reason')}</code>
                    </td>
                    <td className="num">{countText(count)}</td>
                    <td className="muted">{skipReasonText(reason)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}

function Drift({ drift }: { readonly drift: FormatDriftDto }) {
  const findings = driftFindings(drift);
  const versions = countRows(drift.claudeCodeVersions);
  return (
    <>
      <p data-testid="drift-summary">
        {countText(drift.sessionsWithDrift)} of {countText(drift.sessionsCensused)} checked sessions
        carry something this build does not fully read. Lines skipped because they are not JSON:{' '}
        {countText(drift.malformedLinesSkipped)}.
        {isNotable(drift.malformedLinesSkipped) &&
          ' Each may have carried tokens, so totals are a lower bound.'}
      </p>
      {findings.length > 0 && (
        <>
          <p className="muted">
            An unknown usage key may be tokens that are not counted. Usage with no rate is priced as
            standard, so its dollars may be low.
          </p>
          <div className="table-scroll">
            <table className="data-table" aria-label="format drift by Claude Code version">
              <thead>
                <tr>
                  <th>Claude Code</th>
                  <th>Finding</th>
                  <th>Name</th>
                  <th className="num">Records</th>
                </tr>
              </thead>
              <tbody>
                {findings.map(({ version, kind, name, count }) => (
                  <tr key={JSON.stringify([version, kind, name])}>
                    <td>{nameOrBlank(version, 'version')}</td>
                    <td>{kind}</td>
                    <td>{name !== null && <code>{nameOrBlank(name, 'name')}</code>}</td>
                    <td className="num">{countText(count)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {versions.length > 0 && (
        <div className="table-scroll">
          <table className="data-table" aria-label="sessions by Claude Code version">
            <thead>
              <tr>
                <th>Claude Code</th>
                <th className="num">Sessions</th>
              </tr>
            </thead>
            <tbody>
              {versions.map(([version, count]) => (
                <tr key={version}>
                  <td>{nameOrBlank(version, 'version')}</td>
                  <td className="num">{countText(count)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function SystemStatus() {
  const { report, readAtMs, error } = useContext(SystemHealthContext);
  const nowMs = useNowMs();
  if (report === null) {
    return error === null ? (
      <p className="muted">Loading the system status…</p>
    ) : (
      <p className="empty-state">
        <span className="status-error">✕</span> Could not load the system status: {error}
      </p>
    );
  }
  return (
    <>
      <p className="muted" data-testid="system-read-at">
        Read {formatRelativeMs(readAtMs, nowMs)}.
        {error !== null && ` The latest refresh failed, so this may be out of date: ${error}`}
      </p>
      <dl className="system-facts">
        {[...systemFacts(report, readAtMs), retentionFact(report)].map((fact) => (
          <div key={fact.id} className="system-fact">
            <dt>{fact.label}</dt>
            <dd data-testid={`fact-${fact.id}`}>
              <strong>
                <span aria-hidden="true">{TONES[fact.tone].symbol}</span> {fact.value}
              </strong>{' '}
              <span className="muted">{fact.detail}</span>
            </dd>
          </div>
        ))}
      </dl>
      <Coverage report={report} />
      <Skips skips={report.ingestSkips} />
      <h2>Format drift</h2>
      {report.formatDrift === undefined ? (
        <p className="muted">Format drift: {NOT_REPORTED}.</p>
      ) : (
        <Drift drift={report.formatDrift} />
      )}
    </>
  );
}

export function SystemView(props: ViewProps) {
  return (
    <>
      <SystemStatus />
      <HookHealthPanel {...props} />
      <HookDeliveryPanel {...props} />
      <ToolLatencyPanel {...props} />
      <McpProblemsPanel {...props} />
      <ToolDenialsPanel {...props} />
      <PeerSessionsPanel {...props} />
    </>
  );
}
