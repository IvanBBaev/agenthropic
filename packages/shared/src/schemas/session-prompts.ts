/**
 * `GET /api/sessions/:id/prompts` - the usage of one session per prompt
 * (LAT-7).
 *
 * A PROMPT IS ITS NUMBER AND ITS TIME. Its text is not stored, and its record
 * id is not served.
 *
 * THE PARTS ADD UP. Every usage record of the session is in one place: in a
 * listed prompt, in `notListed` or in `notRecorded`. The tokens, the dollars,
 * the unpriced tokens and the messages of those parts add up to `total`, which
 * is the session's own total. Agents and models do not add up: two prompts can
 * reach the same ones.
 *
 * NOT ALWAYS A PERSON. Claude Code also submits prompts itself, for example
 * when a background task ends; `origin` says which, when it was recorded.
 */
import { Type, type Static } from '@sinclair/typebox';
import { nullable } from './common';
import { CredentialKindSchema, SessionPartialSchema } from './cost';

const FIGURES = {
  tokens: Type.Integer({ minimum: 0 }),
  /** The priced tokens only; the others are in `unpricedTokens`. */
  costUsd: Type.Number({ minimum: 0 }),
  unpricedTokens: Type.Integer({ minimum: 0 }),
  /** Answers of a model, each counted once. Tool calls are not in here. */
  messages: Type.Integer({ minimum: 0 }),
  /** Distinct agents with usage, the main agent included. */
  agents: Type.Integer({ minimum: 0 }),
  /** Most tokens first. */
  models: Type.Array(
    Type.Object(
      {
        model: Type.String(),
        tokens: Type.Integer({ minimum: 0 }),
        unpricedTokens: Type.Integer({ minimum: 0 }),
      },
      { additionalProperties: false },
    ),
  ),
};

/** What a set of usage records spent. */
export const PromptFiguresSchema = Type.Object(FIGURES, { additionalProperties: false });

export type PromptFiguresDto = Static<typeof PromptFiguresSchema>;

export const SessionPromptSchema = Type.Object(
  {
    /** Its place among the prompts of the session, by time; the first is 1. */
    number: Type.Integer({ minimum: 1 }),
    submittedAt: Type.String(),
    /** What submitted it; null when its records do not say. */
    origin: nullable(
      Type.Union([
        Type.Literal('human'),
        Type.Literal('peer'),
        Type.Literal('task-notification'),
        Type.Literal('coordinator'),
        Type.Literal('auto-continuation'),
        Type.Literal('unclassified'),
        Type.Literal('other'),
      ]),
    ),
    ...FIGURES,
  },
  { additionalProperties: false },
);

export type SessionPromptDto = Static<typeof SessionPromptSchema>;

/** `GET /api/sessions/:id/prompts` response. */
export const SessionPromptsResponseSchema = Type.Object(
  {
    sessionId: Type.String(),
    /** What the session's dollars are. */
    credentialKind: CredentialKindSchema,
    /** All usage of the session. */
    total: PromptFiguresSchema,
    /** Usage that no stored prompt of this session claims. */
    notRecorded: PromptFiguresSchema,
    /** The older prompts together, when `coverage.prompts` is more than are listed. */
    notListed: PromptFiguresSchema,
    /** Newest first. A prompt with no usage is listed with zeros. */
    prompts: Type.Array(SessionPromptSchema),
    coverage: Type.Object(
      {
        /** Why the session was read only in part; null when it was read whole. */
        partial: nullable(SessionPartialSchema),
        /** Usage records left out because they could not be deduplicated. */
        usageRecordsDropped: Type.Integer({ minimum: 0 }),
        /**
         * Whether the session was read by a version that records prompts. When
         * false, no prompt here means that none was looked for.
         */
        recorded: Type.Boolean(),
        /** Every stored prompt of the session, listed or not. */
        prompts: Type.Integer({ minimum: 0 }),
        /**
         * Whether ingest's latest read of this session failed, so the figures
         * are from an earlier good read. Omitted when the server cannot tell.
         */
        latestIngestFailed: Type.Optional(Type.Boolean()),
      },
      { additionalProperties: false },
    ),
  },
  { additionalProperties: false },
);

export type SessionPromptsDto = Static<typeof SessionPromptsResponseSchema>;
