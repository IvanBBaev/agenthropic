/**
 * WP-IN5 disk → substrate adapter. Two pure-ish functions over a {@link CorpusFs}:
 *
 *  - {@link enumerateSessions} keys sessions on the project-root `<uuid>.jsonl`
 *    regular file (NEVER on `<uuid>/` directories — an orphan workflow dir with
 *    no root transcript is not a session), deriving `projectSlug` from the slug
 *    directory basename VERBATIM.
 *  - {@link buildSessionSubstrate} assembles ONE {@link SessionSubstrate} per
 *    session feeding ONLY the five parser-spec section-2 artifact types: the
 *    bare `<uuid>.jsonl` main plus, under `<uuid>/subagents/**`,
 *    `agent-<hex>.jsonl`, `agent-<hex>.meta.json`, `journal.jsonl` and
 *    `model-calls/calls.jsonl.record`. Every file is classified by the parser's own {@link classifyRelativePath}, so the
 *    reader's allowlist can never drift from what the parser accepts.
 *
 * Hazard posture: every per-file I/O hazard (EACCES on a read OR on the lstat
 * probe, oversize, a non-regular entry, a symlink, a directory past `maxDepth`,
 * a directory that could not be listed) is recorded as a {@link SkippedFile}
 * and the walk continues — one unreadable artifact never sinks a session. The
 * one thing skipped SILENTLY is an entry that is gone (ENOENT / ENOTDIR between
 * `readdir` and `lstat`): there is nothing there to miss, and reporting it
 * would only teach the watcher to re-read nothing. The SOLE exception to
 * "record and continue" is {@link ContainmentError} (a traversal-shaped entry
 * name or a resolved path escaping the root): that is not swallowed, it aborts
 * the run, because it signals a crafted / compromised corpus.
 */
import { basename, join, relative } from 'node:path';
import { classifyRelativePath, type SubstrateFile } from '@agenthropic/core';
import {
  ContainmentError,
  OversizeError,
  errnoCodeOf,
  type CorpusFs,
  type ReadLimits,
  type SessionEnumeration,
  type SessionRef,
  type SkipReason,
  type SkippedFile,
  type SubstrateBuild,
} from './fs-port';
import {
  assertWithinRoot,
  isRealDir,
  isSafeEntryName,
  isSessionUuid,
  probeLstat,
  resolveSubagentsDir,
  splitTranscriptLines,
  toPosix,
} from './corpus-paths';

const JSONL_SUFFIX = '.jsonl';

/**
 * The launch settings Claude Code keeps beside a subagent that runs a skill
 * (skill name, allowed tools). They carry no usage and no lineage, so nothing is
 * missing from the totals without them and reporting them as skipped would say
 * the opposite. Any other unknown name is still reported.
 */
const FORKED_SKILL_SIDECAR = /(?:^|\/)agent-[0-9a-f]+\.forked-skill(?:\.marker)?\.json$/;

/** Map a caught read hazard to its {@link SkipReason}. */
function reasonFor(err: unknown): SkipReason {
  if (err instanceof OversizeError) {
    return 'oversize';
  }
  // O_NOFOLLOW rejects a symlink swapped in after lstat with ELOOP.
  if (errnoCodeOf(err) === 'ELOOP') {
    return 'symlink';
  }
  return 'unreadable';
}

/**
 * The skip record for a caught read hazard: its reason, its errno code and -
 * for an {@link OversizeError} only - the size the cap refused, which is what
 * lets an oversize MAIN transcript be reported as a partial session with its
 * skipped byte count rather than just "skipped".
 */
function skipFor(relativePath: string, err: unknown): SkippedFile {
  const base = { relativePath, reason: reasonFor(err), code: errnoCodeOf(err) };
  return err instanceof OversizeError ? { ...base, sizeBytes: err.sizeBytes } : base;
}

/**
 * Enumerate every session under the canonical corpus root. A session exists iff
 * a slug directory holds a regular, non-symlink `<uuid>.jsonl` file whose stem
 * is a canonical session UUID. `<uuid>/` subdirectories are NOT sessions on
 * their own (an orphan workflow dir with no root transcript is skipped).
 *
 * Never throws on a per-entry hazard. A slug or `<uuid>.jsonl` that VANISHED
 * is simply skipped; one whose `readdir` / `lstat` failed for any other reason
 * is recorded in `skipped` as `unreadable` (slug-relative path, errno code),
 * because a slug that cannot be probed hides every session under it and a main
 * transcript that cannot be probed is a session the dashboard cannot see.
 * Propagates {@link ContainmentError} for a traversal-shaped name — the one
 * non-recoverable signal.
 *
 * The ROOT read is the one hazard that is not per-entry, and it gets its own
 * verdict: a root that VANISHED (ENOENT) reports zero sessions — that is true,
 * and the caller's next root resolution will see it gone — but any other
 * failure reports {@link UnreadableRoot}, because "I could not look" must
 * never be spelled "there is nothing there".
 */
export function enumerateSessions(fs: CorpusFs, corpusRoot: string): SessionEnumeration {
  const refs: SessionRef[] = [];
  const unreadableSlugs: SkippedFile[] = [];

  let slugNames: string[];
  try {
    slugNames = fs.readDirNames(corpusRoot);
  } catch (err) {
    if (errnoCodeOf(err) === 'ENOENT') {
      return { kind: 'sessions', refs, skipped: [] }; // vanished root → genuinely no sessions
    }
    return { kind: 'unreadable-root', code: errnoCodeOf(err) };
  }

  for (const slug of slugNames) {
    if (!isSafeEntryName(slug)) {
      throw new ContainmentError(join(corpusRoot, slug), corpusRoot);
    }
    const slugDirAbs = join(corpusRoot, slug);
    assertWithinRoot(corpusRoot, slugDirAbs);

    const slugProbe = probeLstat(fs, slugDirAbs);
    if (slugProbe.kind === 'unreadable') {
      // Same consequence as a slug whose listing fails below: every session
      // under it is invisible, so "could not look" is recorded, not silenced.
      unreadableSlugs.push({ relativePath: slug, reason: 'unreadable', code: slugProbe.code });
      continue;
    }
    if (slugProbe.kind === 'gone' || !isRealDir(slugProbe.info)) {
      continue; // vanished, a stray file (e.g. .DS_Store) or a symlinked slug dir → skip
    }

    let entries: string[];
    try {
      entries = fs.readDirNames(slugDirAbs);
    } catch (err) {
      // A slug that vanished holds nothing. Any other failure hides every
      // session under it, so it is recorded: "could not look" is not "empty".
      const code = errnoCodeOf(err);
      if (code !== 'ENOENT') {
        unreadableSlugs.push({ relativePath: slug, reason: 'unreadable', code });
      }
      continue;
    }

    for (const entry of entries) {
      if (!entry.endsWith(JSONL_SUFFIX)) {
        continue;
      }
      const stem = entry.slice(0, -JSONL_SUFFIX.length);
      if (!isSessionUuid(stem)) {
        continue; // a non-session *.jsonl at the slug root is not a main transcript
      }
      const mainAbsPath = join(slugDirAbs, entry);
      assertWithinRoot(corpusRoot, mainAbsPath);

      const main = probeLstat(fs, mainAbsPath);
      if (main.kind === 'unreadable') {
        // The transcript is there and cannot be probed: a session the
        // dashboard cannot see, which is not the same as no session.
        unreadableSlugs.push({
          relativePath: `${slug}/${entry}`,
          reason: 'unreadable',
          code: main.code,
        });
        continue;
      }
      if (main.kind === 'gone' || !main.info.isFile || main.info.isSymbolicLink) {
        continue; // gone, a directory, or a symlinked transcript → not a session
      }

      refs.push({
        sessionId: stem,
        projectSlug: slug,
        mainAbsPath,
        sessionDirAbs: join(slugDirAbs, stem),
      });
    }
  }

  return dedupeSessionRefs(refs, unreadableSlugs);
}

/**
 * Collapse a duplicated session uuid (the same `<uuid>.jsonl` under more than
 * one slug directory — a copied project dir) to ONE deterministic ref, and
 * record every losing copy as `duplicate-session` (review M-14). Without this,
 * the fingerprint map keyed on sessionId alone flip-flopped between the copies:
 * whichever ref enumerated LAST won that tick, so the session re-ingested every
 * pass forever and its `project_slug` flapped in the UI.
 *
 * The winner is the ref whose `projectSlug` sorts FIRST lexicographically —
 * deterministic regardless of `readdir` order, and stable across ticks (which
 * is the property that stops the flap). A copied dir usually gains a suffix
 * ("-backup", " copy"), so the shortest-sorting slug tends to be the original;
 * when it is not, the pick is still one honest, stable choice, and the skipped
 * copies are reported rather than silently shadowed.
 */
function dedupeSessionRefs(
  refs: readonly SessionRef[],
  alreadySkipped: readonly SkippedFile[],
): SessionEnumeration {
  const bySession = new Map<string, SessionRef>();
  const skipped: SkippedFile[] = [...alreadySkipped];
  for (const ref of refs) {
    const incumbent = bySession.get(ref.sessionId);
    if (incumbent === undefined) {
      bySession.set(ref.sessionId, ref);
      continue;
    }
    const loser = incumbent.projectSlug <= ref.projectSlug ? ref : incumbent;
    if (loser !== ref) {
      bySession.set(ref.sessionId, ref);
    }
    // The relative path (slug/<uuid>.jsonl) names WHICH copy lost — path-free
    // above the corpus root, so it is safe for logs and SSE.
    skipped.push({
      relativePath: `${loser.projectSlug}/${loser.sessionId}${JSONL_SUFFIX}`,
      reason: 'duplicate-session',
    });
  }
  return { kind: 'sessions', refs: [...bySession.values()], skipped };
}

/** Mutable accumulator threaded through the artifact walk. */
interface BuildState {
  readonly files: SubstrateFile[];
  readonly skipped: SkippedFile[];
  hasAgent: boolean;
}

/**
 * Depth-bounded, symlink-skipping walk of `<uuid>/subagents/**`. Every entry is
 * `lstat`ed; symlinks and non-regular entries are recorded and skipped, real
 * subdirectories are recursed (up to `maxDepth`), and every regular file is
 * classified by {@link classifyRelativePath} on the SAME relative-path string
 * that is later stored ("one string, two uses" — the stored path is exactly the
 * one the parser will re-classify). A traversal-shaped entry name throws
 * {@link ContainmentError}.
 */
function walkArtifacts(
  fs: CorpusFs,
  sessionDirAbs: string,
  dirAbs: string,
  depth: number,
  limits: ReadLimits,
  state: BuildState,
): void {
  if (depth > limits.maxDepth) {
    // Belt-and-braces against a symlink cycle the lstat guard already blocks —
    // but a REAL directory this deep is not a cycle, and every artifact under
    // it is dropped. Record the directory the walk declined to enter, so the
    // drop is counted like any other skip instead of vanishing.
    state.skipped.push({
      relativePath: toPosix(relative(sessionDirAbs, dirAbs)),
      reason: 'too-deep',
    });
    return;
  }

  let names: string[];
  try {
    names = fs.readDirNames(dirAbs);
  } catch (err) {
    // A directory that vanished mid-walk is benign. Any other failure hides
    // every artifact beneath it, so it is recorded rather than swallowed.
    const code = errnoCodeOf(err);
    if (code !== 'ENOENT') {
      state.skipped.push({
        relativePath: toPosix(relative(sessionDirAbs, dirAbs)),
        reason: 'unreadable',
        code,
      });
    }
    return;
  }

  for (const name of names) {
    if (!isSafeEntryName(name)) {
      throw new ContainmentError(join(dirAbs, name), sessionDirAbs);
    }
    const abs = join(dirAbs, name);
    assertWithinRoot(sessionDirAbs, abs);

    const relPath = toPosix(relative(sessionDirAbs, abs));
    const probe = probeLstat(fs, abs);
    if (probe.kind === 'gone') {
      continue; // vanished between readdir and lstat — nothing to miss
    }
    if (probe.kind === 'unreadable') {
      // The artifact exists and could not even be probed — the same hazard as
      // a read that fails, and recorded the same way, so the watcher holds
      // the session un-checkpointed and re-reads it once the probe recovers.
      state.skipped.push({ relativePath: relPath, reason: 'unreadable', code: probe.code });
      continue;
    }
    const st = probe.info;

    if (st.isSymbolicLink) {
      state.skipped.push({ relativePath: relPath, reason: 'symlink' });
      continue;
    }
    if (st.isDirectory) {
      walkArtifacts(fs, sessionDirAbs, abs, depth + 1, limits, state);
      continue;
    }
    if (!st.isFile) {
      state.skipped.push({ relativePath: relPath, reason: 'not-regular-file' });
      continue;
    }

    if (FORKED_SKILL_SIDECAR.test(relPath)) {
      continue;
    }
    const kind = classifyRelativePath(relPath);
    if (kind === 'other' || kind === 'main') {
      // 'other' (a stray .txt/.js/.DS_Store) — or the structurally-impossible
      // 'main' (a bare no-slash name can never appear under subagents/). Neither
      // is a section-2 artifact, so it is recorded and skipped, never ingested.
      state.skipped.push({ relativePath: relPath, reason: 'non-artifact' });
      continue;
    }

    let content: string;
    try {
      content = fs.readFileConfined(abs, limits.maxFileBytes);
    } catch (err) {
      state.skipped.push(skipFor(relPath, err));
      continue;
    }

    if (kind === 'agent') {
      // Guard on the SPLIT lines, not the raw content: a live append caught
      // mid-first-record (`{"a":1}` with no terminating newline) is non-blank
      // as text but yields zero complete records. An agent transcript with no
      // timestamped record makes parseSession throw for the WHOLE session, so
      // it is dropped here. `parseFile` tolerates blank lines, so an all-blank
      // file is equivalent to no records.
      const lines = splitTranscriptLines(content, true);
      if (lines.every((line) => line.trim() === '')) {
        state.skipped.push({ relativePath: relPath, reason: 'empty-agent' });
        continue;
      }
      state.files.push({ relativePath: relPath, lines });
      state.hasAgent = true;
      continue;
    }

    // journal and model-calls are JSONL (tail-trim a live partial); meta is a
    // single-object sidecar (no trailing newline — must not be tail-trimmed).
    state.files.push({
      relativePath: relPath,
      lines: splitTranscriptLines(content, kind !== 'meta'),
    });
  }
}

/**
 * Build the substrate for one enumerated session. Producer 1 reads the main
 * `<uuid>.jsonl`; Producer 2 walks `<uuid>/subagents/**` for the four nested
 * artifact types. Never throws except {@link ContainmentError}.
 *
 * Reports `kind: 'no-substrate'` — WITH the skip reasons — when neither a main
 * transcript nor any agent transcript survived, so the runner can skip the
 * session cleanly without the operator losing the explanation. See
 * {@link NoSubstrate} for why the reasons must survive that path.
 */
export function buildSessionSubstrate(
  fs: CorpusFs,
  ref: SessionRef,
  limits: ReadLimits,
): SubstrateBuild {
  const state: BuildState = { files: [], skipped: [], hasAgent: false };

  // Producer 1 — the project-root main transcript (bare `<uuid>.jsonl`).
  const mainRel = basename(ref.mainAbsPath);
  let hasMain = false;
  try {
    const content = fs.readFileConfined(ref.mainAbsPath, limits.maxFileBytes);
    // `mainRel` is `<uuid>.jsonl` by construction (enumerateSessions) → 'main'.
    // Same guard as the agent arm: a main that yields no complete record (a
    // just-created session whose first record is not flushed yet, or a live
    // append caught mid-record) would make parseSession throw for the whole
    // session. Dropping it lets any live subagents still ingest, and a session
    // with nothing else falls through to the `no-substrate` return below —
    // reported as skipped (with this reason attached), not as a failure.
    const lines = splitTranscriptLines(content, true);
    if (lines.every((line) => line.trim() === '')) {
      state.skipped.push({ relativePath: mainRel, reason: 'empty-main' });
    } else {
      state.files.push({ relativePath: mainRel, lines });
      hasMain = true;
    }
  } catch (err) {
    state.skipped.push(skipFor(mainRel, err));
  }

  // Producer 2 — nested subagent artifacts, confined to `<uuid>/subagents/**`.
  // `resolveSubagentsDir` vets `<uuid>/` itself as well as `subagents/`: the
  // session dir is synthesised from the transcript stem rather than read off
  // disk, so it is the one component enumeration never lstat'ed, and a symlink
  // there is followed by the kernel before any check here would see it.
  // A probe that fails for a reason other than absence is recorded under the
  // subtree not walked, so an unprobeable `<uuid>/` is never a silently
  // main-only session.
  const subagents = resolveSubagentsDir(fs, ref.sessionDirAbs);
  if (subagents.kind === 'dir') {
    walkArtifacts(fs, ref.sessionDirAbs, subagents.abs, 1, limits, state);
  } else if (subagents.kind === 'unreadable') {
    state.skipped.push({
      relativePath: subagents.relativePath,
      reason: 'unreadable',
      code: subagents.code,
    });
  }

  if (!hasMain && !state.hasAgent) {
    // `skipped` travels with the verdict: this is the case where it is the ONLY
    // account of what happened to the session.
    return { kind: 'no-substrate', projectSlug: ref.projectSlug, skipped: state.skipped };
  }
  return {
    kind: 'built',
    substrate: { files: state.files },
    projectSlug: ref.projectSlug,
    skipped: state.skipped,
  };
}
