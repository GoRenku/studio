# 0137 Reach Renku Cloud Only Through The AI App's Tools

Date: 2026-11-13

Status: accepted (built by plan 0258; the real-account checks V1–V5 run after
each deploy). Its tool contracts stay;
[ADR 0140](0140-run-renku-cloud-on-durable-objects.md) changes how they run:
commands run in-process in the Project's and the account's Durable Objects,
archives are unpacked by the cloud package's own tar reader, and MCP sessions
are kept in the AccountObject.

Updates [ADR 0134](0134-run-the-cloud-edition-as-one-sandbox-per-person.md)
and, for media generated in Renku Cloud,
[ADR 0136](0136-accept-media-without-a-generation-record.md). Implemented by
plan 0258. Design and case list:
[Renku Cloud Parity](../architecture/renku-cloud-parity.md). Details:
[cloud edition](../architecture/cloud-edition.md),
[media generation reference](../architecture/reference/media-generation.md)
and [cloud release checks](../operations/cloud-release-checks.md).

## Context

ADR 0134 put today's Renku in one sandbox per person and gave AI apps five MCP
tools. Measured against everything agents do with local Renku (140 Codex
threads, every skill, every command, every panel and every provider), 87 cases
came out. Many could not be done in the cloud as first built:

- a script that ran `renku` could not reach the sandbox, and one tool call ran
  one command;
- files moved one at a time, and folders not at all;
- generation checks failed without provider keys, which Renku Cloud never
  holds;
- media made through a provider's own MCP server came in with no record of how
  it was made;
- MCP sessions and Studio events were lost when the sandbox slept.

The question was how far Renku Cloud should go to close these gaps, and
through which door.

## Decision

- **Renku is a mechanical asset library and context engine.** It stores,
  tracks and serves the project's context and files, checks request
  envelopes, builds native requests, and records jobs and provenance. It runs
  no AI, judges no content, and does no image, PDF or media processing. The
  agent does all real work on its own computer: reading and writing, choosing,
  prompt wording, crops, masks, frames, trims, transcription, Blender, its own
  scripts, and calls to provider MCP servers. The files it works on come down
  once and its results go up once.
- **One way in: the AI app's Renku tools.** Everything reaches Renku Cloud
  through the person's signed-in AI app and the tools `renku_command`,
  `renku_upload`, `renku_download`, `renku_view` and `renku_guide`. The person
  uses Studio and the front door's pages in their browser. There is no other
  way in.
- **Batches, and no script side door.** `renku_command` takes 1 to 50
  commands, runs them in order and returns each answer. It stops at the first
  failure unless asked to keep going, and hands back big answers as download
  links. A batch has no variables, conditions, loops or answer passing; when
  later commands need ids from an answer, the agent sends a second batch. A
  script that ran `renku` becomes a local script, a batch and a local script.
  Read again one by one, the 228 scripts that ran `renku` all fit: 112 need
  one command, 107 one batch and 6 two batches.
  - Rejected: a "script pass", a token a local script would use to call Renku
    with `curl`. It would put a long-lived credential on the person's disk,
    outside the AI app's sign-in and approvals, and open a second door to
    defend. It is also clunky: agents would hand-build HTTP calls that the AI
    app could no longer show or approve.
- **Receipts reported by the agent become provenance, through recorded
  jobs.** The AI app sends the request through the provider's own MCP server.
  Renku keeps its mechanical part before and after:
  - `generation native-request` builds the exact provider request from the
    approved review, with reference files as links the provider can fetch;
  - `generation job record` keeps each provider job with the approved review
    and its hash, so any later session can list and finish it;
  - every import path takes `--job <id> --receipt <file>` (or `job` and
    `receipt` in its list). Renku checks the review is unchanged since the job
    was recorded, refuses a receipt holding secrets or signed links (naming
    every field), and writes provenance in today's shape.
  - Renku stores the receipt as the agent reports it; it cannot see the
    provider's side. This updates ADR 0136 for cloud generations: agents still
    never write a provenance document themselves, but media from a recorded
    job now has a record. Codex built-in images keep importing with the
    request as their provenance, as locally.
- **Codex and Claude Code only.** Renku Cloud is for Codex and Claude Code, in
  their desktop apps or CLIs. Chat apps such as Claude and ChatGPT are out of
  scope: they have no computer of their own for the agent's work and scripts.
  The `renku_upload` input for ChatGPT file attachments is removed.
- **Full skills ship in the plugins, as today.** The `renku-cloud` plugin
  carries every committed skill file, read on the agent's computer, where
  relative links work. Skills are not read through `renku_guide`, which stays
  only as a reader of the sandbox's bundled copy. Every skill has its own
  cloud section. A command or panel that needs a skill file names it as
  `skill:<skill>/<path>`, read from the sandbox's bundled skills.
- **Pika, Comfy Router and World Labs are out of the cloud version.** Renku
  Cloud holds no provider keys, so it offers only providers that the AI app
  reaches through the provider's own MCP server: fal, WaveSpeed, Replicate and
  ElevenLabs, plus Codex built-in images in Codex. The other three show as
  "not available in Renku Cloud", and their skills say so. Location World
  generation stays in the local edition.
- **`.tar` archives, with the system `tar`.** A folder goes up as a `.tar`,
  `.tar.gz` or `.tgz` that unpacks on arrival with its folders kept, and comes
  down as one `.tar` with its file list. The sandbox runs the system `tar`
  program, which its image already has and Core's sample film installer
  already uses, without a shell. An archive member that is a link, or whose
  path is absolute or leaves the archive, refuses the whole archive and
  nothing is written. No new dependency.
- **MCP sessions are saved across sleep.** Each session's initialize request
  is saved with the account and kept for 7 days. A call with a saved session
  id after a sleep rebuilds the session by replaying that initialize, so the
  client keeps its identity and Codex keeps its panels. Rejected: a
  session-free server. Codex's panel gate reads the client's name at
  initialize, and a session-free server would lose it.
- **Panels stay where they are today: the Codex desktop app.** In the cloud,
  panel media and review references arrive as links that are fetched again
  before they expire. Claude Code and the Codex CLI keep the same chat steps
  as locally. No other app gets panel work.

## Consequences

- A casting round takes about 6 Renku calls whatever its size, plus about 2
  provider calls per candidate.
- Scripts that ran `renku` take more steps in Claude Code (about 515 instead of
  234 over the 228 scripts). Codex's JavaScript can run the local script, the
  batch and the next local script in one step, so Codex stays close to today.
- Approval and the concurrency limit are kept by the AI app and the skills
  before each provider call. Renku checks at import that the media's request
  is the approved one.
- Provider generation in the cloud is billed to the person's own provider
  accounts. Renku Cloud still holds no keys and resells nothing.
- Several changes reach both editions: generation checks without provider
  keys, `--project` honoured by every command, context in slices, list forms,
  and Studio Preview reporting `delivered` only when a tab is open.
- Five facts about outside apps cannot be proved by Renku's own tests. They
  are checked with real accounts after each deploy (V1–V5 in
  [cloud release checks](../operations/cloud-release-checks.md)), each with the
  alternative to use if it fails.
- Working offline remains the local edition's.
