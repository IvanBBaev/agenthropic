# session-records — hierarchy ground truth (true by construction)

The records Claude Code writes about a session beside its conversation: hook
runs, usage-limit refusals, a `/usage` answer, compactions, request routes,
messages between agents and sessions, a resume, MCP servers that were not ready
and a refused call. None of them creates or moves an agent. The fixture was built with exactly one
spawn, from the main agent; the sidecar `toolUseId` resolves to its `Agent`
block in the main transcript.

## meta

session: d2d2d2d2-1111-4222-8333-444444444444
provenance: synthetic-by-construction
substrate: fixture:session-records
labeled-by: agenthropic synthetic fixture corpus
labeled-on: 2026-12-26
note: NOT admissible for the Phase-3 exit gate — this truth is machine-authored.

## edges

d2d2d201 <- ROOT # sidecar toolUseId -> the Agent block in the main transcript
