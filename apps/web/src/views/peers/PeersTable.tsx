/**
 * The table both panels on messages between sessions share (LAT-6). A stored
 * session is a link; an unknown one is text, since there is nothing to open.
 */
import type { PeerSessionRefDto, PeerSessionsDto } from '../../dto';
import { formatTokens } from '../../format';
import { sessionHash } from '../../router';
import { SessionName } from '../SessionName';
import { utcMinuteLabel } from '../session/throughput-model';
import { hookSlice } from '../system/hook-health-model';
import { unknownPeerText } from './peers-model';

function SessionCell({ session }: { readonly session: PeerSessionRefDto }) {
  return (
    <td>
      <a
        href={sessionHash(session.sessionId)}
        title={`Open this session's agent tree${session.project === null ? '' : ` (project ${session.project})`}`}
      >
        <SessionName
          id={session.sessionId}
          title={session.title}
          customTitle={session.customTitle}
        />
      </a>
    </td>
  );
}

export function PeersTable({ read }: { readonly read: PeerSessionsDto }) {
  const ofOne = read.sessionId !== null;
  const slice = hookSlice(read.pairs.length, read.pairCount, 'pairs', 'the most messages');
  return (
    <>
      {slice !== null && <p className="muted">{slice}</p>}
      <div className="table-scroll">
        <table
          className="data-table"
          aria-label={ofOne ? 'peers of the session' : 'sessions that message each other'}
        >
          <thead>
            <tr>
              {!ofOne && <th>Session A</th>}
              <th>{ofOne ? 'Peer session' : 'Session B'}</th>
              <th className="num">{ofOne ? 'Sent to it' : 'A to B'}</th>
              <th className="num">{ofOne ? 'Received from it' : 'B to A'}</th>
              <th className="num">Not delivered</th>
              <th>Last message</th>
            </tr>
          </thead>
          <tbody>
            {read.pairs.map((pair) => (
              <tr
                key={JSON.stringify([pair.session.sessionId, pair.peer?.sessionId, pair.peerName])}
              >
                {!ofOne && <SessionCell session={pair.session} />}
                {pair.peer === null ? (
                  <td className="muted">{unknownPeerText(pair)}</td>
                ) : (
                  <SessionCell session={pair.peer} />
                )}
                <td className="num">{formatTokens(pair.sent)}</td>
                <td className="num">{formatTokens(pair.received)}</td>
                <td className="num">{formatTokens(pair.notDelivered)}</td>
                <td>{utcMinuteLabel(pair.lastAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
