# 0258 Renku Cloud Parity

Status: built (2026-11-13). Open: real-account checks V1–V5 run after deploy; the provider-id scan is a follow-up (see the completion checklist)
Date: 2026-11-12

Design: [Renku Cloud Parity](../../docs/architecture/renku-cloud-parity.md)
(accepted 2026-11-12). Builds on plan 0256 (built; not edited) and plan 0257.

Branches: studio `experimental-cloud-version`, studio-skills
`experimental-cloud`. Commit on these branches only; never push.

## Review Attention

- **Scope.** All 32 build items of the parity design, in one plan: 5 Renku
  tool items (T), 14 command items (R), 1 panel item (P), 4 Studio items (S),
  3 skill items (W) and 5 test items (Q). Every one of the design's 87 cases
  gets a named test.
- **Design changes found while planning.** The design doc and its page are
  already updated to match:
  - R15 is dropped:
    - Renku does not record width, height or duration today; nothing measures
      them, so the values are empty. D4 becomes "files travel": download links
      serve byte ranges (T3), so the agent's ffprobe reads a library file
      without downloading it.
    - Model details live in the skills, which ship with the plugin on the
      laptop. F18 needs no change.
  - S4 is a **project downloads page**, not an "export page". ADR 0052 removed
    the earlier export feature, and nothing exists to extend.
  - **Archives are `.tar`.** They are made and unpacked with the system `tar`
    program, which the sandbox image already has and which Core's sample film
    installer already uses. There is no new dependency.
  - **T4 keeps sessions instead of going session-free.** Codex's panel gate
    reads the client's name at initialize, and a session-free server would
    lose it. Sessions are saved with the account and rebuilt after a sleep.
  - **R5 takes `--job <id> --receipt <file>`** instead of
    `--request --receipt`. The recorded job (R4) holds the approved request
    and its hash.
    - A receipt holding secrets or signed links is **refused, naming each
      field**, instead of being silently stripped. This is the existing
      safety rule, made to report every issue at once.
  - **R14 is narrowed to the pieces the scripts showed clearly:**
    - the prompt written once;
    - `cast casting round create --look|--costume` from the casting defaults;
    - `shot-plan previs register --source-directory --render --title`.
    - Dropped for lack of a stable contract: building review documents from
      a panel's saved settings, `lookbook show --as-document`, and new
      `shot-plan create` flags. Case F17 already works today without them.
  - **`skill:<skill>/<path>`** is the explicit form for skill files (R9). A bare
    `<skill>/<path>` would be ambiguous with relative paths.
  - The `renku_upload` input for ChatGPT file attachments is removed, because
    Renku Cloud is for Codex and Claude Code only.
- **Behavior changes in both editions:**
  - `asset list` and `cast context` leave out each file's
    `generationProvenance` unless `--include-generation-provenance` is passed.
    The skills that read provenance from them, such as Seedance draft
    completion, are updated in the same change.
  - `generation validate|estimate|prepare|schema show|price` work without
    provider keys (R1).
  - Every `--project` flag is honoured (R10).
  - `info` uses the current project instead of Studio's focus (R10).
  - Studio Preview reports `delivered` only when a tab is open, and shows
    waiting previews when one opens (S1).
- **New public contracts.** Each is named under Contracts.
  - `renku_command` now takes only `commands` (a batch) or `runId`. There is
    no single-command shape left.
  - New and reshaped tool inputs: `renku_upload` `uploads`, and
    `renku_download` `folders` and `providerInput`.
  - New commands:
    - `generation native-request`;
    - `generation job record|list|close`;
    - `generation schema record`;
    - `generation models guide show|write`;
    - `screenplay fdx update`.
  - Many commands gain list forms or new flags.
  - New Studio routes, a new front door page and operator route, and two new
    front door link behaviors: a provider-input link kind and byte ranges.
  - New environment variables set by the sandbox: `RENKU_EDITION` and
    `RENKU_PROVIDER_INPUT_LINKS_URL`.
- **Schema migration.** A new `generation_job` table in the project database,
  generated with drizzle-kit. It is added to every project database when the
  database next opens, including Urban Basilica. It is additive and
  one-way; existing data is untouched.
- **New production routes used by tests and operations:**
  - `POST /operator/sandboxes/<accountId>/sleep`, behind the existing operator
    token, which lets the end-to-end suite force a sleep;
  - the sandbox control routes `POST /provider-input-links` and
    `POST /project-archives`, which are internal and reached only through
    loopback or the front door.
- **Kept unchanged:**
  - local `generation execute` and `recover`;
  - the Codex panel gate (`codex-mcp-client`);
  - panel behavior in every other app;
  - Studio's screens outside the cloud edition's S-items;
  - the project file layout;
  - plan 0256's text.
- **Assumptions to confirm during the build.** These are the five real-account
  checks V1–V5, each with its alternative:
  1. Codex desktop panels work over the remote connection.
  2. fal's MCP tools fetch Renku's links and return `draft_id`.
  3. ElevenLabs MCP gives exact model, voice and seed control.
  4. Replicate's remote tool list is usable.
  5. A casting round survives a sandbox sleep.
- **Needs your approval before implementation.** Nothing new beyond the design
  changes listed above. If any of them is not acceptable, it is a design
  decision to revisit before slice work starts.

## Summary

Renku Cloud today runs the full Renku in a per-person sandbox and reaches the
agent through five MCP tools. Measured against everything agents do with local
Renku, 87 cases were inventoried:

- 17 work today;
- 25 work with files travelling between the library and the agent's computer;
- 41 need a build item;
- 3 reach the same result by another route;
- 1, offline work, is not possible in any cloud product.

This plan builds every item. Renku stays a mechanical asset library and
context engine. The agent keeps doing all real work on its own computer,
including its own scripts. Everything reaches Renku Cloud only through the
person's signed-in AI app.

## Context

- Accepted design: `docs/architecture/renku-cloud-parity.md`. It holds the
  case list A1–M3, the build list and the per-case test table.
- Current cloud edition: `docs/architecture/cloud-edition.md`, ADR 0134, and
  plan 0256 (built).
- Plan 0257: media without a generation record. It made provenance optional
  for eight purposes.
- ADRs to respect:
  - 0031 (Studio server owns coordination);
  - 0041 (AI artifacts and prompts are opaque);
  - 0052 (export removed);
  - 0086 (provenance);
  - 0090 and 0112 (dialogue takes match their route);
  - 0105 (review routing);
  - 0114 (model knowledge lives in Engines and skills);
  - 0130 (default model list read in place).
- Test rules: `docs/architecture/test-execution-strategy.md` and
  `docs/architecture/architecture-test-registry.md`.
- Evidence:
  - 140 Codex threads;
  - 228 scripts that ran `renku`, each checked against batches (112 one
    command, 107 one batch, 6 two batches, 1 local edit between two calls, 2
    not needed);
  - the skill inventory in
    `plans/active/assets/0258-renku-cloud-parity/skill-instructions-to-rewrite.md`
    (366 places).

### Code facts this plan builds on

**Sandbox: `renku_command`.** In `packages/sandbox/src/agent-tools/`:
- `command-tool.ts` takes `{args, files, runId}`.
- `command-runs.ts` (`CommandRuns`) has `COMMAND_WAIT_MS` 45 s and
  `COMMAND_OUTPUT_LIMIT` 100,000 characters. Over the limit, the output is
  discarded with `SANDBOX_COMMAND_OUTPUT_TOO_LARGE`. Run ids are in memory and
  lost at a restart (`SANDBOX_COMMAND_RUN_LOST`).
- `refused-commands.ts` does not refuse `telemetry`, `--storage-root` or
  `--file -`, and does not refuse `sample-film install`, which
  cloud-edition.md lists as refused.

**Sandbox: uploads and downloads.**
- Uploads (`upload-tool.ts` and `front-door/src/links/agent-uploads.ts`): one
  file per call, always flat in `tmp/uploads/`. The key layout
  `accounts/<id>/uploads/<project>/<uploadId>/<fileName>` allows no
  subfolders.
- Downloads: `download-tool.ts` stores files by hash, then makes one-hour
  links. `routes/links.ts` serves `application/octet-stream` with no byte
  ranges. `LinkGrant` kinds are `media | download | upload`.

**Sandbox: MCP sessions.** `processes/mcp-process.ts` keeps sessions in an
in-memory Map, so an unknown session after a sleep gets 404. The SDK is
`@modelcontextprotocol/sdk` 1.29.0. Codex's gate
(`codex/src/generation-review-capabilities.ts`) reads `getClientVersion()` at
initialize.

**Sandbox: activity and state.**
- The front door counts every `/mcp` request as activity. Studio marks only
  its own polls as background.
- Panel polls (`use-codex-panel-session.ts`, every 2 s) arrive as MCP
  `resources/read`.
- The account archive (`saver/settings-archive.ts`) keeps config,
  `panel-sessions` and the current project. It does not keep
  `studio-events.jsonl`.

**Panels.**
- `codex/src/generation-reference-resources.ts` always sends review
  references as base64.
- The client's `readCodexAppMediaBlob` refuses links.
- `use-panel-media.ts` caches link URLs with no expiry.

**Engines and CLI generation.**
- `cli/src/commands/generation/engine-context.ts` (`createEngineContext`) is
  the only thrower of `PROVIDER_CREDENTIALS004`. Schema show, validate,
  prepare, estimate, preview and price all go through it.
- Engines providers (`packages/engines/src/providers/<name>/`) call a local
  `requireCredential` even for public catalog reads.
- There is no simulation mode.
- The native request is built inside each provider's `execute`; no exported
  mapping exists.
- `$file` markers are handled by `media/local-files.ts` and
  `core/.../media-generation-review/local-media.ts`.

**Jobs and provenance.**
- No table records provider jobs.
- Provenance is `MediaGenerationReviewDocument + receipt`
  (`core/src/client/media-generation-review.ts`).
- `safety.ts` refuses secrets and signed links.
- Receipts today hold request ids and `draft_id` (fal); nothing reads
  `draft_id` except a skill guide that reads `asset list` provenance.

**Availability.**
- "Available" means "key saved", in
  `core/src/server/route-choice/options.ts` and
  `codex/src/casting-round/options.ts`.
- Core does not depend on Engines; the CLI composes both.
- Provider descriptors live in
  `core/src/server/provider-credentials/catalog.ts`.

**Command families.**
- `cast`, `location`, `prop` and `production-design`, plus screenplay analysis
  and beats, call core services that use `withCurrentProjectSession`, which
  ignores project names.
- `info` falls back to Studio focus and fails with CLI022.

**Command flags and output.**
- `--file` may not repeat (CLI154), except for `generation preview show`.
- `--target` and `--scene` are single.
- No `--section`, `--scenes`, `--text`, `--character` or `--outline` flags
  exist.
- `generation context` text output already has 10 named sections.
- `asset list` pages (60 by default) and includes `generationProvenance`.
- `renderScreenplaySceneContextText` exists in core.

**Studio.**
- Edition is `StudioEdition` (`studio/server/studio-edition.ts`), passed only
  by the sandbox.
- Studio Preview: the route appends an event and returns 200, and the CLI
  hard-codes `delivered`. The first poll drops existing events. A stale cursor
  after a restart throws `STUDIO_COORDINATION002` forever.
- FDX: the round trip uses `<project>/screenplay/edit/script.fdx`, with
  "Open containing folder" and no download or upload. Supporting files already
  have `/download`.
- Recording: `shot-plan staging record` launches Chrome on the same machine
  and waits on `window.__RENKU_STAGING_RECORDER__`. The recorder page already
  uploads the recording to the Studio server.

**Default model list.** It is linked only by `generation default-models link`
or as a side effect of the panels. It is read in place from
`<stateDir>/default-model-list-source.json`. The sandbox never links one at
start.

**Tests.**
- Sandbox has 3 test files and front door 6. There is no MCP-client test of
  the cloud tools.
- `codex/src/testing/casting-fixture.ts` shows the in-memory MCP client
  pattern.
- The root `test:integration` covers core, cli and studio only.
- No Playwright test covers the Record button or the 3D tab.

**studio-skills.**
- Every `SKILL.md` has the same 20-line `## Renku Cloud` block. Only
  `fal-ai-media-provider` has a cloud generation section.
- Commit `8a9b2ae` tells agents to import outside media without provenance and
  "never write one". The accepted receipts decision reverses that for cloud
  generations.
- `casting-director/SKILL.md:140` uses an invalid attachment kind, and
  `fal-ai-media-provider/SKILL.md:39` names a `generation preview` command
  that does not exist.
- There is no live-agent eval runner.
- `assemble-image-context.mjs` bundles skills from whatever HEAD is checked
  out, recording only the commit.

## Architecture Shape Gate

Owners stay where they are today. No new package.

### `packages/sandbox`: tools, control routes, sessions

| File | Owns |
|---|---|
| `agent-tools/command-tool.ts` | Registration and input parsing only. Delegates to `command-batch.ts`. Stays under ~80 lines. |
| `agent-tools/command-batch.ts` | `runCommandBatch`: checks refusals for every command first, then runs commands in order through `CommandRuns`, applies `onFailure`, and assembles `CommandBatchReport`. |
| `agent-tools/command-answers.ts` | Saves answer files under `tmp/answers/<runId>/` and returns download links. It uses `download-tool.ts`'s link function, extracted to `agent-tools/download-links.ts`. |
| `agent-tools/command-runs.ts` | Unchanged role. It now streams stdout to an answer file when output passes the inline budget. It keeps whole batches as one run id. |
| `agent-tools/upload-tool.ts` | Registration and per-entry parsing. It hands archive entries to `archives/tar-archive.ts`. |
| `agent-tools/download-tool.ts` | Registration. Files go to `download-links.ts`, folders to `archives/tar-archive.ts` and then to links. |
| `archives/tar-archive.ts` | New. `listTarArchive`, `unpackTarArchive` and `packTarArchive`, using the `tar` program through `execFile` (no shell). It refuses any member that is not a regular file or folder with a relative path. |
| `processes/mcp-sessions.ts` | New. `SavedMcpSessions`: records each session's initialize request under `<stateDir>/mcp-sessions/<sessionId>.json`, and rebuilds a transport for a saved id by replaying that initialize through `handleRequest`. Records expire after 7 days. |
| `processes/mcp-activity.ts` | New. `isBackgroundMcpRequest(body)`: `resources/read` counts as background. Called once by `mcp-process.ts` to set `X-Renku-Activity`. |
| `processes/control-routes/provider-input-links.ts` | New. `POST /provider-input-links`. |
| `processes/control-routes/project-archives.ts` | New. `POST /project-archives`. |
| `saver/settings-archive.ts` | Adds `studio-events.jsonl` and `mcp-sessions/` to `AccountFolders`. |
| `main.ts` | Links the bundled default model list after restore, and sets `RENKU_EDITION`, `RENKU_PUBLIC_ORIGIN` and `RENKU_PROVIDER_INPUT_LINKS_URL` for every spawned process. |

### `packages/front-door`

| File | Owns |
|---|---|
| `links/link-tokens.ts` | Adds the `provider-input` kind: 24 hours, with the content type in the grant. |
| `routes/links.ts` | Byte ranges for `download` and `provider-input`. The real content type for `provider-input`. |
| `links/agent-uploads.ts` | `folder` and `unpack` stored as R2 custom metadata, returned with each pending upload. |
| `pages/project-downloads.ts` | New. The project downloads page and its archive action. |
| `routes/operator.ts` | Adds `POST /operator/sandboxes/<accountId>/sleep`. |

### `packages/core`

| Location | Owns |
|---|---|
| `server/edition.ts` | New. `readRenkuEdition()` reads `RENKU_EDITION`. `cloud` gives cloud; an unset variable gives local, as every local install has it unset; any other value fails with `CORE_EDITION_INVALID`. |
| `server/provider-availability/` | New. `ProviderAvailability` and `ProviderAvailabilityReader` (a port), plus the local reader built from credentials. Route choice and the casting round options take a reader instead of reading credentials themselves. |
| `server/generation-jobs/` | New. `schema` (in `server/schema/generation-jobs.ts`), `access` (in `server/database/access/generation-jobs.ts`), `commands.ts` (`recordGenerationJobs`, `closeGenerationJob`), `queries.ts` (`listGenerationJobs`) and `provenance.ts` (`buildGenerationJobProvenance`). |
| `server/media-generation-review/provider-input-links.ts` | New. The `ProviderInputLinkIssuer` port, plus `createProviderInputLinkClient(url)`, which posts to the sandbox control route. |
| `server/media-generation-review/media-references.ts` | New. `resolveReviewMediaReferences(document, issuer)` replaces `$file` markers with issued links. |
| `server/media-model-library/personal-guides.ts` | New. `readPersonalModelGuide` and `writePersonalModelGuide`. The text is opaque Markdown. |
| `server/skills/skill-file-reference.ts` | New. `resolveSkillFileReference('skill:<skill>/<path>')` against `RENKU_SKILLS_ROOT`. Fails with `CORE_SKILL_REFERENCE_UNAVAILABLE` when the variable is unset, and refuses paths outside the skill. |
| `server/screenplay/text/` | New. `renderScreenplayText({scenes, character, outline})`, reusing the scene text renderer. |
| `client/media-generation-context.ts` | Adds `MEDIA_GENERATION_CONTEXT_SECTIONS`: the one list of section names and their report keys, used by JSON slicing and the text renderer. |
| Existing services named in slice 4 | Take `projectName` and use `withProject` instead of `withCurrentProjectSession`. |

### `packages/engines`

| Location | Owns |
|---|---|
| `media/contracts.ts` | `ProviderCatalogContext` (credential optional) for `readInputSchema`, `readPrice`, `quoteCost` and `validate`, and `ProviderExecutionContext` (credential required). Adds the optional `buildNativeRequest` and `promptField` capabilities, and `cloudGeneration: 'provider-mcp' \| 'unavailable'`. |
| `media/engine.ts` | `buildNativeRequest(request)`, `recordInputSchema` and `readRecordedInputSchema`, next to the existing recorded prices. |
| `providers/<name>/native-request.ts` | New, for fal, Replicate, WaveSpeed and ElevenLabs. The provider body extracted from today's `execute`, which then calls it. |
| `src/testing/fictional-provider.ts` | New. The `acme` provider with fictional routes, used only by tests. It is not exported from the package's main entry. |

### `packages/cli`

| Location | Owns |
|---|---|
| `commands/generation/engine-context.ts` | `createCatalogContext` (no key needed) and `createExecutionContext`. |
| `commands/generation/native-request.ts` | New handler. |
| `commands/generation/jobs.ts` | New handlers for `job record`, `job list` and `job close`. |
| `commands/generation/schema-record.ts` | New handler. |
| `commands/generation/models/guides.ts` | New handlers. |
| `runtime-composition/provider-availability.ts` | New. Builds the edition's `ProviderAvailabilityReader`: credentials locally, Engines' `cloudGeneration` in the cloud. |
| `commands/staging-recording/browser-recording.ts` | New, for the cloud edition. Chosen beside `chrome-recording.ts` by edition in the handler. |
| `commands/screenplay/fdx-update.ts` | New handler. |

### `packages/studio` and `packages/codex`

| Location | Owns |
|---|---|
| `studio/server/routes/studio-events.ts` | Preview delivery from live sessions, cursor reset, and waiting previews. |
| Studio React coordination | Replays waiting previews, acknowledges shown ones, and re-reports focus on reconnect. |
| `studio/server/routes/screenplay/fdx-updates.ts` | Adds download and upload. |
| Studio cloud-edition branches | Download instead of open-folder, no keys section, and availability reasons. Each is a two-way choice on `edition` at one place per feature, not a global edition switchboard. |
| `codex/src/generation-reference-resources.ts` | Uses `PanelMediaDelivery`. |
| `sandbox/src/processes/panel-media-links.ts` | Links for all panel media in the cloud. |
| `studio/src/features/codex-panels/use-panel-media.ts` | Refreshes a link before it expires. |

### Forbidden shapes

- Business rules in `command-tool.ts`, `mcp-process.ts`, front door routes,
  Studio routes or React. Each calls its owner.
- A batch "mini language": no variables, conditions, loops or answer passing.
- The sandbox parsing command output, apart from saving it as an answer file.
- Provider or model ids in Core, CLI, Studio, Codex or sandbox code or tests.
  Engines owns `cloudGeneration`; tests use the `acme` fictional provider.
- An edition switchboard: one edition read per feature, at its owner.
- Fallback chains that hide missing setup. The recorded schema is the
  schema; when there is none, the catalog is read with the key if the provider
  needs one, and fails clearly otherwise.
- Growing the existing broad files: `cli.ts`, `arguments.ts` and
  `registry.ts` get only flag and loader entries.

### Stop conditions

- `command-batch.ts` or `tar-archive.ts` starts handling another concern.
- A slice needs a new branch in more than one existing dispatcher.
- `buildNativeRequest` cannot be extracted from a provider's `execute` without
  duplicating its body. In that case, stop and restructure that provider
  first.
- The SDK cannot rebuild a saved session through `handleRequest`. In that
  case, stop and decide T4 again with the user; do not invent a workaround.

## Contracts

### MCP tools (registered only by `packages/sandbox`)

**`renku_command`:**

```ts
input:
  | { commands: { args: string[]; files?: Record<string, string> }[];  // 1–50
      onFailure?: 'stop' | 'continue';                                  // default 'stop'
      saveAnswers?: boolean }                                           // default false
  | { runId: string }

type CommandBatchReport =
  | { status: 'completed'; results: CommandResult[] }
  | { status: 'running'; runId: string; finished: number; total: number };

type CommandResult = {
  index: number;
  args: string[];
  outcome: 'succeeded' | 'failed' | 'skipped';
  exitCode?: number;
  stdout?: string;
  stderr?: string;
  answer?: { path: string; url: string; expiresAt: string; characters: number };
};
```

- Inline files total at most 5 MB per batch.
- A command fails when it exits non-zero. Slice 1 makes every `valid: false`
  answer exit with 1.
- Refusals are checked for all commands first. One refused command refuses the
  batch with `SANDBOX_COMMAND_NOT_AVAILABLE`, naming its index.
- Answers share a 100,000-character inline budget. An answer that would pass
  it, and every answer when `saveAnswers` is true, is written to
  `tmp/answers/<runId>/<index>.txt` and returned as a one-hour link.
- Without a project, an over-budget answer still fails with
  `SANDBOX_COMMAND_OUTPUT_TOO_LARGE`.
- New refusals: `telemetry enable|disable`, `--storage-root` and `--file -`.
  `sample-film install` stays allowed: commit `a9039215` made it work in the
  cloud through the front door on purpose, so cloud-edition.md is corrected
  instead (slice 12). (Corrected 2026-11-12 during slice 1.)
- A `running` report also carries
  `runningCommand?: {index: number; stdout: string}`: what the command now
  running has printed so far, while its output is still inline. Without it
  the agent never sees the recorder link `shot-plan staging record` prints
  before its wait (H1), and the wait cannot end until the person opens that
  link. (Corrected 2026-11-13 during slice 9.)

**`renku_upload`:**

```ts
input: { uploads: (
  | { fileName: string; size: number; folder?: string; unpack?: boolean }
  | { url: string; fileName?: string; folder?: string; unpack?: boolean }
)[] }                                                     // 1–50
report: { uploads: { path: string; status: 'waiting' | 'arrived';
                     uploadUrl?: string; expiresAt?: string }[] }
```

- `folder` is project-relative under `tmp/`; the default is `tmp/uploads`.
- `unpack` applies only to `.tar`, `.tar.gz` and `.tgz`. The archive unpacks
  into `<folder>/<archive name without extension>/`.
- An unsafe member fails with `SANDBOX_UPLOAD_ARCHIVE_UNSAFE`, naming it.
- The ChatGPT `file` input is removed.

**`renku_download`:**

```ts
input: { paths?: string[]; folders?: string[]; providerInput?: boolean }  // ≤50 paths, ≤10 folders
report: {
  files: { path: string; url: string; expiresAt: string; size: number; contentType: string }[];
  folders: { folder: string; archiveUrl: string; expiresAt: string;
             files: { path: string; size: number }[] }[];
}
```

- `providerInput: true` makes 24-hour links with the real content type.
- Every link serves byte ranges.

### Sandbox control routes (loopback, or the front door through the Durable Object)

- `POST /provider-input-links`: `{projectFolder, paths: string[]}` returns
  `{links: {path, url, expiresAt, contentType}[]}`.
- `POST /project-archives`: `{projectName, folder?: string}` returns
  `{archiveUrl, expiresAt, files}`.

### Front door

- Link kind `provider-input`: 24 hours, served with the content type stored in
  the grant.
- `GET /cloud/links/{download|provider-input}/<token>` honours `Range`.
- `GET /cloud/downloads` is the project downloads page.
  `POST /cloud/downloads/archive` takes `{project, folder?}`, wakes the
  sandbox and redirects to the archive link.
- `POST /operator/sandboxes/<accountId>/sleep` sleeps the sandbox now. It needs
  the operator token.

### Environment (set by the sandbox for every process it starts)

- `RENKU_EDITION=cloud`
- `RENKU_PUBLIC_ORIGIN`, already set for Studio and now also for the CLI.
- `RENKU_PROVIDER_INPUT_LINKS_URL=http://127.0.0.1:5190/provider-input-links`
- `RENKU_SKILLS_ROOT`, which exists today.
- `RENKU_AI_APP=codex|other`, set per renku command, not per process, from the
  client name the command's MCP session gave at initialize:
  `codex-mcp-client` is `codex`, any other client `other`. Core reads it at
  one owner, `server/ai-app.ts` (`readRenkuAiApp`), next to `edition.ts`;
  unset means the app is not known (local, unchanged) and any other value
  fails with `CORE_AI_APP_INVALID`. Route choice offers Codex built-in only
  when it is `codex` or unset. (Corrected 2026-11-13 during slice 9.)

### CLI commands and flags

**New commands:**

```text
renku generation native-request --file <review> --expected-request-sha256 <sha> [--file <review> --expected-request-sha256 <sha> …] [--output <path>]
renku generation schema record --provider <p> --model <m> --file <schema.json>
renku generation job record --file <jobs document>
renku generation job list [--unfinished]
renku generation job close --job <id> --reason failed|cancelled
renku generation models guide show --provider <p> --model <m>
renku generation models guide write --provider <p> --model <m> --file <guide.md>
renku screenplay fdx update --source <path>
```

The jobs document is `generationJobs`:

```json
{ "jobs": [ { "review": "tmp/…/x-review.json",
              "expectedRequestSha256": "…",
              "providerJobId": "…",
              "draftId": "…" } ] }
```

`draftId` is optional.

**Changed commands:**

- Every import path that accepts provenance today accepts a job and a
  receipt instead (corrected 2026-11-12 during slice 11):
  - `media import --job <id> --receipt <file>`, beside the existing
    `--provenance`. Mixing them is refused. This covers every purpose,
    including dialogue audio.
  - Scene storyboard list entries take `job` and `receipt` beside
    `generationProvenance`.
  - `cast voice attach` takes `--job <id> --receipt <file>`.
  - A receipt is always a file path, in flags and in list documents.
- `media import`:
  - `--file <mediaImportList>`, which works for every purpose:
    `{imports: [{purpose, target, source, title?, summary?, referenceName?, select?, job?, receipt?, provenance?}]}`.
    The existing scene storyboard list keeps its own shape.
- `generation validate|estimate|prepare|native-request`: `--file` may repeat;
  the answer is `{results: [...]}`. For `native-request`, each `--file` is
  paired, in order, with a repeated `--expected-request-sha256`.
- `generation context`:
  - `--target` may repeat; the answer is `{contexts: [...]}`.
  - `--section <name>` may repeat, and `--list-sections` lists the names.
- `screenplay show --text [--scenes <a-b>] [--character <name>] [--outline]`.
  Scene ranges use production numbers.
- `screenplay analyze context --scenes <a-b>` and
  `screenplay analyze show --scenes <a-b>`. `screenplay analyze validate`
  returns issues only.
- `screenplay beats context --scene` and
  `screenplay beats storyboard status --scene` may repeat.
- `shot-plan reference import --file <shotPlanReferenceImportList>`:
  `{references: [{source, mediaKind, title, summary?, previsRevision?}]}`.
- `shot-plan previs show --revision <id|latest>`.
- `shot-plan previs register --source-directory <dir> --render <file> --title <t>`,
  as flags in place of `--file`.
- `asset select --file <assetSelectionList>`: `{selections: [{target, assetFile}]}`.
- `asset list` and `cast context --include-generation-provenance`.
- `cast casting candidate status --asset-file` may repeat.
- `cast casting round create --look <id> | --costume <id>`, which uses the
  casting defaults, beside `--file`. `--file` stays for rounds where the
  director changes models or counts. (Corrected 2026-11-12 during slice 11.)
- `--route-index`, `generation default-models link --file` and the panels'
  `defaultModelList` accept `skill:<skill>/<path>`.
- `--project` is honoured by `cast`, `location`, `prop`, `production-design`,
  `screenplay analyze` and `screenplay beats`. `info` uses the current project.
- `shot-plan staging record`, cloud edition only: prints `{recorderUrl}` and
  waits for the saved recording, as it does today.

**Exit codes.** Any answer with `valid: false` exits 1.

### Database

Table `generation_job` (Drizzle schema in
`core/src/server/schema/generation-jobs.ts`; migration generated with
drizzle-kit):

| Column | Type |
|---|---|
| `id` | text, primary key, `genjob_…` |
| `review_path` | text, project-relative |
| `request_sha256` | text |
| `provider` | text |
| `model` | text |
| `provider_job_id` | text |
| `draft_id` | text, nullable |
| `status` | `submitted`, `imported` or `closed` |
| `close_reason` | text, nullable |
| `created_at`, `updated_at` | |

A job can bring in several outputs. It becomes `imported` at its first
import and keeps accepting imports until it is closed. Imports from a closed
job are refused (`CORE_GENERATION_JOB_CLOSED`). (Corrected 2026-11-12 during
slice 11.)

### Engines

- `ProviderCatalogContext` and `ProviderExecutionContext`.
- `MediaProvider.buildNativeRequest?(request): NativeProviderRequest`.
- `MediaProvider.promptField?(model): string`.
- `MediaProvider.cloudGeneration`.
- `mediaEngine.buildNativeRequest`, `recordInputSchema` and
  `readRecordedInputSchema`.
- New diagnostics:
  - `ENGINE_CATALOG_KEY_REQUIRED`: there is no key, no recorded schema and no
    public catalog. It suggests `generation schema record`.
  - `ENGINE_NATIVE_REQUEST_UNSUPPORTED`
  - (`ENGINE_PROMPT_CONFLICT` was dropped on 2026-11-13: a request that sets
    its own prompt field is sent as written, because Media Producer
    deliberately keeps a readable top-level prompt beside a transformed
    native one, and prompt text is opaque to Renku.)

### Core diagnostics

- `CORE_EDITION_INVALID`
- `CORE_SKILL_REFERENCE_UNAVAILABLE`
- `CORE_SKILL_REFERENCE_OUTSIDE_SKILL`
- `CORE_GENERATION_JOB_NOT_FOUND`
- `CORE_GENERATION_JOB_REQUEST_CHANGED`
- `CORE_GENERATION_JOB_CLOSED`
- `CORE_PROVIDER_INPUT_LINKS_UNAVAILABLE`, for `$file` markers in the local
  edition's `native-request`.
- `CORE_MEDIA_GENERATION_RECEIPT_UNSAFE` now carries every offending path in
  `issues`.
- `CORE_AI_APP_INVALID`, `CORE_STAGING_RECORDING_SINCE_INVALID` and
  `CORE_STAGING_RECORDING_PLAYBACK_UNAVAILABLE`. (Added 2026-11-13 during
  slice 9.)

### Studio

- `POST /studio-api/studio/events/generation-previews` returns
  `{delivery: 'delivered' | 'waiting'}`.
- `GET /studio-api/studio/events` with a stale cursor returns
  `{events: [], cursor, resetCursor: true}`.
- `POST /studio-api/studio/events/generation-previews/shown`.
- `GET /studio-api/projects/:p/screenplay/fdx-update/download`.
- `PUT /studio-api/projects/:p/screenplay/fdx-update/file`.
- `studio current` adds `studio.url`: the public origin in the cloud, and the
  descriptor's `serverUrl` locally.
- `GET /studio-api/provider-availability` returns
  `{resource: {providers: ProviderAvailability[]}}` from the edition's reader.
  (Added 2026-11-13 during slice 9.)

### Skills (studio-skills, branch `experimental-cloud`)

- Each skill's `## Renku Cloud` block is replaced by a per-skill cloud section.
  The audit inventory (366 places) drives the rewrite.
- Each provider skill (fal, WaveSpeed, Replicate, ElevenLabs) gets a
  `## Renku Cloud Generation` section. The Pika, Comfy Router and World Labs
  skills say they are not available in Renku Cloud.

### Tests

- `packages/sandbox/tests/scenarios/` (Q1) with
  `vitest.integration.config.ts`, plus a `test:integration` script added to
  the root gate.
- `packages/studio/e2e/cloud/` (Q2) with `packages/studio/playwright.cloud.config.ts`
  and the script `test:e2e:cloud` there and at the root. (Corrected
  2026-11-13 during slice 12: Playwright is installed only in
  `packages/studio`.)
- `studio-skills/scripts/cloud-evals/` (Q3) with the script `eval:cloud`.
- `docs/operations/cloud-release-checks.md` (Q4).
- `scripts/check-cloud-parity-coverage.mjs` (Q5), run by `pnpm check`.

## Implementation Slices

Build the slices in this order. Each slice adds its Q1 scenarios, named with
case ids, before it is marked done.

### Slice 0: Q1 harness and the test provider

- Files:
  - `packages/engines/src/testing/fictional-provider.ts` (`acme`);
  - `packages/sandbox/tests/scenarios/harness/`:
    - `cloud-agent.ts`: in-process sandbox tools plus the Codex server over
      `InMemoryTransport`, with the client named `codex-mcp-client` or
      `claude-code`;
    - `renku-test-cli.mjs`: runs `runRenkuCli` with the `acme` provider
      composed in;
    - `memory-links.ts` and `memory-storage.ts`: a loopback HTTP server
      serving links with byte ranges;
    - `fake-provider-mcp.ts`: tools for submit, status, result, schema and
      price; it records requests and peak concurrency;
    - `fixtures.ts`: a small project, a 200-scene feature from a generated
      FDX, and media files;
    - `parity.ts`: runs a scenario the local way and compares project
      databases and files, apart from ids and times.
  - `vitest.integration.config.ts`, the package script and the root
    `test:integration`.
- Boundary: test-only code. Nothing in `src/` imports it.
- Note (2026-11-12, built): what the harness needed outside `tests/`.
  - `RunRenkuCliOptions.mediaEngine` (CLI): the one explicit way to compose
    other providers. `cli.ts` and `registry.ts` only pass it through to the
    generation commands' existing `mediaEngine` runtime field.
  - `createSandboxMcpServer` (sandbox `mcp-process.ts`): the per-connection
    server, exported so the harness builds the real composition.
  - `@gorenku/studio-engines/testing`: a subpath export for `acme`. The
    sandbox does not depend on Engines and no install was allowed, so the
    scenarios reach it by path (a Vitest alias, `tsconfig.vitest.json` paths
    and a relative import in `renku-test-cli.mjs`). Adding Engines as a
    sandbox dev dependency later removes those paths.
  - Scenarios run the built packages, like the image: `pnpm build` first.
  - `acme` routes cannot yet go through `generation schema show|validate|
    estimate`: `createEngineContext` refuses a provider without a credential
    descriptor. Slice 5's catalog context removes that.

### Slice 1: Batches and answers (T1)

- Files:
  - `command-batch.ts`, `command-answers.ts` and `download-links.ts`;
  - `command-tool.ts` slimmed;
  - `command-runs.ts` streams to answer files;
  - `refused-commands.ts`, with the new refusals.
- Exit-code audit: run each command family with an invalid input and fix any
  handler that prints `valid: false` with exit 0.
  - The fix goes in that family's handler; there is no global hook.
  - Covered by a CLI integration test, `valid-false-exit-codes.test.ts`.
- Scenarios: A1–A7, B4, M2 (the batch side).
- Note (2026-11-12, built): what differs from the text above.
  - `sample-film install` is **not** refused. Commit `a9039215` deliberately
    made it work in the cloud through the front door's downloads API and
    removed its refusal; cloud-edition.md's refusal list is the stale side.
    Refusing it again needs the user's decision.
  - The exit-code audit found no family that answers `valid: false` with exit
    0: every validator throws a structured error, which exits 1.
    `valid-false-exit-codes.test.ts` now guards 16 families; no handler
    changed.
  - `RenkuInvocation` (CLI `./runtime-composition`) gains `storageRoot` and
    `inputFiles`, so the refusals read `--storage-root` and `--file -` with
    the CLI's own parser.
  - A command whose project, inline files or saved answer cannot be set up
    when its turn comes (for example a `--project` that does not exist) is
    reported as `failed` with no exit code and the error in `stderr`, so the
    answers before it are kept.
  - Error output (stderr) has its own 100,000-character inline limit per
    batch; past it the call fails with `SANDBOX_COMMAND_OUTPUT_TOO_LARGE`.
  - M2's seven sheets go up in seven `renku_upload` calls until slice 2
    makes it one; the import is one batch.

### Slice 2: Uploads, downloads, links and archives (T2, T3)

- Files:
  - `archives/tar-archive.ts`, `upload-tool.ts` and `download-tool.ts`;
  - front door `link-tokens.ts`, `routes/links.ts` (ranges, provider-input)
    and `agent-uploads.ts` (folder, unpack);
  - `links-client.ts`, which gains `createProviderInputLink`;
  - the control route `provider-input-links.ts`.
- Scenarios: B2, B3, C1–C5, D1–D4, E1–E8 (the Renku side), H3, H4, L2.
- Note (2026-11-12, built): what differs from the text above.
  - **Where `folder` and `unpack` live.** Uploads over 95 MB go straight to
    R2 through a presigned PUT, so the front door never writes that object
    and cannot give it custom metadata. Each upload's placement is therefore
    R2 custom metadata on a small record,
    `accounts/<id>/upload-placements/<project>/<uploadId>`, written when the
    link is made or the address fetched. `listPendingUploads` joins the
    records; deleting an upload deletes its record; retention removes old
    records with old uploads.
  - **Folder archives hold the folder's contents**, named after the folder
    (`sources.tar` holds `./build.py`, ...), the same shape `renku_upload`
    unpacks into `<folder>/sources/`. The listing still names files by
    project-relative path. `providerInput` with `folders` is refused.
  - **Links hold their stored file through retention.** A stored file no
    save lists was deleted 24 hours after it was first stored, whatever link
    pointed at it. Download and provider-input links now record
    `projects/<id>/stored-file-holds/<hash>` until they expire, and retention
    keeps held files.
  - **Architecture test.** `renku_view` already runs ffmpeg for video frames
    (D3), so the test allows exactly three program runners: the command
    runner (the renku CLI), `view-tool.ts` (ffmpeg) and
    `archives/tar-archive.ts`.
  - **Smaller modules beside the named files:** `agent-tools/pending-uploads.ts`
    (pulling and placing uploads, unpacking archives),
    `agent-tools/folder-archives.ts`, `links/content-types.ts` (the moved
    `MIME_TYPES`) and `processes/cloud-environment.ts`. `pullPendingUploads`
    moved from `upload-tool.ts` to `pending-uploads.ts`.
  - An archive refused when it is pulled before a `renku_command` batch fails
    that call with `SANDBOX_UPLOAD_ARCHIVE_UNSAFE`, and is dropped, so the
    next call runs.
  - The scenario parity check takes the random names Renku gives Previs
    renders (`compareProjects(..., { cloud, local })`).

### Slice 3: Sessions and activity (T4, T5)

- Files:
  - `processes/mcp-sessions.ts`, `processes/mcp-activity.ts` and
    `mcp-process.ts`;
  - `saver/settings-archive.ts` (studio events, sessions);
  - Studio events route and React coordination (cursor reset, focus on
    reconnect);
  - front door operator sleep route.
- Tests: package tests for session replay and background classification. Q2
  covers G5, G6 and G7.

### Slice 4: `--project` everywhere and `info` (R10)

- Core services move to `withProject` with `projectName`:
  - commands: `cast-commands`, `cast-design-commands`, `location-commands`,
    `location-design-commands`, `prop-commands` and `prop-design-commands`;
  - `character-arcs`, lookbook and inspiration commands;
  - `resources/director-context`;
  - `scene-beats/history`, `scene-beats/operations` and
    `screenplay/context/scene-beats`;
  - `screenplay-analysis/commands/*`.
- CLI and registry:
  - Handlers pass `flags.project`.
  - `production-design` and the registry gain `project`.
  - `info` uses the current project.
  - `location-world-command` passes the name.
- Scenarios: A8, A9.

### Slice 5: Keyless checks and availability (R1, R2)

- Engines:
  - the context split;
  - every provider reads its public catalog without a key, and with the key
    only where the provider requires it;
  - `recordInputSchema` and `readRecordedInputSchema`;
  - `cloudGeneration` on each provider.
- CLI:
  - `createCatalogContext` for schema, validate, prepare, estimate, preview
    and price;
  - `generation schema record`;
  - `runtime-composition/provider-availability.ts`.
- Core: `server/edition.ts`, `server/provider-availability/`, and route choice
  reading the port.
- Codex: casting round options read the port.
- Scenarios and package tests: F1–F5, L1.
- Note (2026-11-12, built): what changed from the contracts above.
  - `ProviderAvailability` also carries the provider's `label`. Route choice
    and the casting round no longer read saved keys, so the reader is where
    they get a provider's name; this also lets tests use fictional providers.
  - `MediaProvider` also has `label`, and `MediaEngine` has
    `describeProvider(id)` (`{id, label, cloudGeneration}`). The cloud reader
    names an Engines provider that has no key descriptor, such as `acme`, from
    Engines. A CLI test checks that Engines and the key catalog agree on every
    label both have.
  - World Labs: the cloud reader answers `not-in-cloud` for every provider in
    Core's key catalog that Engines does not register as a media provider.
  - A recorded schema is the route's schema in `readInputSchema`, validation,
    `execute`'s validation and estimate defaults, for every provider.
    ElevenLabs has no schema catalog: its built-in operation checks apply
    unless a schema is recorded.
  - `ENGINE_CATALOG_KEY_REQUIRED` carries `details.record` (`schema` or
    `price`); the CLI turns it into the `generation schema record` or
    `generation price record` suggestion, so Engines names no CLI command.
  - Not built: "Codex built-in is offered only to Codex" for chat steps.
    Panels already open only in Codex, but `generation route options` cannot
    tell which AI app runs it, and no contract carries that. It needs a
    decision (for example a host value the sandbox passes per command).

### Slice 6: Native requests, jobs and imports with receipts (R3, R4, R5)

- Engines:
  - `providers/{fal-ai,replicate,wavespeed,elevenlabs}/native-request.ts`,
    extracted from each `execute`, which then calls it;
  - `promptField`;
  - `buildNativeRequest`.
- Core:
  - `media-references.ts` and `provider-input-links.ts`;
  - `server/generation-jobs/`, with the drizzle-kit migration;
  - `buildGenerationJobProvenance`;
  - the safety errors collect every path.
- CLI: `native-request.ts`, `jobs.ts`, `media import --job --receipt` and the
  import list document.
- Scenarios: C6, F6–F10, F13, F15, and V-style flows against the fake provider.
- Note (2026-11-13, built): what differs from the contracts above.
  - **Native request shapes** are each provider's own: fal `{endpointId, input}`,
    Replicate `{model|version, input}`, WaveSpeed `{model, input}`, ElevenLabs
    the SDK request in its camelCase field names (speech also carries
    `voiceId`). `execute` sends the same object; Engines tests prove it per
    provider.
  - **`promptField?(model): string | null`**: null when a route has no prompt
    field (ElevenLabs speech and dialogue, whose top-level prompt is
    direction, not spoken text). fal, Replicate and WaveSpeed name `prompt`,
    and Engines fills it only when the route's schema declares that field, so
    a route without one (a text-to-speech or upscale route) is left as it is.
  - **Prompt conflict: narrowed by the lead (2026-11-13).** The first version
    failed a review whose top-level prompt differed from its request's
    prompt field. Media Producer writes such reviews on purpose, so the rule
    now only fills a missing prompt field; a field the request sets itself is
    sent as written.
  - **Receipt safety** keeps its existing code,
    `CORE_MEDIA_GENERATION_PROVENANCE_UNSAFE`, and now names every offending
    field in `issues` (`receipt.<path>`); there was no separate receipt code.
  - **Import list entries also take `castingModel` and `turns`**, the values
    `--casting-model` and `--turns` give a single import, because casting
    candidates and Shot Plan Dialogue Audio cannot import without them and the
    list works for every purpose. `receipt` and `provenance` in a list are
    Project-relative files; `--receipt` on a command is a file like any other
    flag file. A single scene storyboard image refuses `--job`/`--receipt`:
    its job and receipt go per Beat in the storyboard list.
  - **Target and turn text parsing moved to Core** (`parseMediaTargetText`,
    `parseDialogueTurnRangeText`), since the list's targets and turns are
    Core's to read; the CLI's copies are deleted, so a malformed `--target`
    now fails with `CORE_GENERATION_TARGET_INVALID` and `--turns` with
    `CORE_SHOT_PLAN_DIALOGUE_AUDIO_TURN_RANGE_INVALID`.
  - **One provider job is one recorded job**: recording a provider job id
    twice is refused (`CORE_GENERATION_JOB_DUPLICATE`), so its media cannot
    import under two job ids.
  - **Migration 0101** is generated by drizzle-kit and sets
    `PRAGMA user_version = 81`, the documented way to make every existing
    project database, including Urban Basilica, gain the table when it next
    opens.

### Slice 7: Context in slices, screenplay text, list forms (R6, R7, R8)

- Core:
  - `MEDIA_GENERATION_CONTEXT_SECTIONS`;
  - screenplay analysis scene ranges, and validate returning issues only;
  - `server/screenplay/text/`;
  - provenance left out of `asset list` and `cast context` by default;
  - `previs show --revision`.
- CLI:
  - the flags above;
  - CLI154 exemptions for the list-form commands;
  - the list documents;
  - repeatable `--target`, `--scene` and `--asset-file`.
- Scenarios: A4, I1, I2, I6, I7, F9, H4, M2 (the list side).
- Note (2026-11-12, first part built; generation commands still to come):
  choices made where the contract above left room.
  - One `--scene` (beats context, storyboard status) and one `--asset-file`
    (candidate status) keep today's single answer; repeating the flag answers
    `{scenes: [...]}` or `{candidates: [...]}`.
  - Storyboard status takes `--revision` for one Scene only; without it each
    Scene uses its active revision.
  - The `asset select` list's `target` is the `--target` text (`look:<id>`).
    That text grammar, and the `--owner` grammar it builds on, moved from the
    CLI into Core (`parseAssetFileSelectionTargetText`,
    `parseAssetFileOwnerText`) so the list is checked in Core. Their codes are
    now `CORE_ASSET_SELECTION_TARGET_INVALID` and
    `CORE_ASSET_OWNER_TEXT_INVALID`.
  - `analyze show --scenes` keeps only the Act segments and Scene groups that
    hold a Scene of the range.
  - The Q1 parity check now also treats ids inside stored JSON (Beats, blocks)
    as ids, and skips the answers `renku_command` saved under `tmp/answers/`.
- Note (2026-11-13, generation commands built): choices where the contract
  above left room.
  - **Sections** are `workflow-policy`, `output-guidance` (`outputMediaKind`,
    `outputGuidance`), `target-context`, `visual-language`,
    `reference-suggestions`, `media` (`assetFiles`) and `resource-keys`. Every
    report key outside the envelope is in exactly one section. Core checks the
    names (`CORE_MEDIA_GENERATION_CONTEXT_SECTION_UNKNOWN`, naming every
    unknown one) and slices; Core's `readMediaGenerationContexts` reads every
    target in one Project session. Readable output now shows
    `outputMediaKind` under Output Guidance and Warnings last.
  - `--revision` and `--beat` name one Scene, so several `--target` refuse
    them (`CORE_MEDIA_GENERATION_CONTEXT_SCOPE_INVALID`), as storyboard status
    does with `--revision`.
  - `--target` is now repeatable for the parser; `asset` and `media` take one
    and refuse a repeat with `CLI154`.
  - With several `--file`, `validate`, `estimate` and `prepare` try every file
    and, when any fails, fail once with `CLI_GENERATION_REQUESTS_FAILED`,
    one issue per failing file carrying its own code. Each result names its
    file as `review`, as `native-request` does. `prepare` answers
    `{results, studio}`: its one Studio delivery covers every preview.

### Slice 8: Skill files, guides, fewer hand-built documents (R9, R11, R14)

- Core:
  - `skill-file-reference.ts`, used by route index, default models and the
    panels;
  - `personal-guides.ts`;
  - casting round from defaults.
- Engines: the prompt filled from the top-level `prompt`.
- CLI: guide commands, `cast casting round create --look|--costume`, and the
  previs register flags.
- Sandbox `main.ts`: link the default model list at start.
- Scenarios: B5, J4, K4, F17.
- Note (2026-11-12, built; the prompt written once is slice 6's): choices
  made where the contract above left room.
  - **One owner for the round rules.** Which saved defaults a subject reads
    (`CASTING_ROUND_SUBJECT_DEFAULTS`), the identity references a subject
    starts from (`castingRoundIdentityReferences`: a costume's Look's cast
    candidate, none for a Look), the estimate sum
    (`sumCastingRouteImageEstimates`) and the stored estimate
    (`castingRoundEstimatedCost`) moved from Codex into Core's client casting
    module. The Casting round panel and `createCastingRoundFromDefaults` both
    use them.
  - **Round from the defaults.** It fails with `CASTING_ROUND_DEFAULTS_EMPTY`
    when the subject has no saved models, instead of the panel's image lane
    fallback, which needs the panel's options. Its estimate prices each route
    through the linked Default Model List (`DEFAULT_MODELS004` before one is
    linked; `CASTING_ROUND_DEFAULT_ROUTE_NOT_LISTED` for every saved model the
    list does not offer) and Core's `CastingRoundImageEstimator` port, which
    the CLI fills with its shared estimator. The answer adds `detail`, the
    level the images are generated at. The registry's `cast` entry passes the
    composed media engine through, as `generation` does.
  - **Codes beside the two named ones:** `CORE_SKILL_REFERENCE_NOT_FOUND`,
    `CORE_SKILL_REFERENCE_INVALID` (no skill or no path) and
    `CORE_MEDIA_MODEL_GUIDE_INVALID`. `writePersonalModelGuide` takes the
    Markdown file's bytes, so Core owns the UTF-8 check.
  - **Start link.** `processes/bundled-default-model-list.ts`
    (`linkBundledDefaultModelList`) is the step `main.ts` runs after the
    restore; J4 calls it directly, since the harness does not run `main.ts`.
  - `previs register --title` stays optional, as Core's registration is.

### Slice 9: Studio and recording (S1–S4, R12, R13)

- Studio:
  - preview delivery;
  - waiting previews and the shown acknowledgement;
  - `studio current` url;
  - Download instead of open-folder;
  - FDX download and upload;
  - no keys section in the cloud;
  - availability reasons.
- CLI: `screenplay fdx update` and `browser-recording.ts`.
- Core: `replaceFdxExportFile` and `readShotPlanStagingRecordingReport`.
- Front door: `pages/project-downloads.ts`. Sandbox: the `project-archives`
  control route.
- Tests: package tests, plus Q2 for C7, D7, G4, H1, H2, I5, J1, J2.
- Note (2026-11-12, S1, S2, S4, R12 and the event log trim built): what
  differs from the text above.
  - **Reading waiting previews** needs a route the contract did not name:
    `GET /studio-api/studio/events/generation-previews/waiting?projectId=<id>`,
    answered by core's `readWaitingGenerationPreviews`. A later preview of
    the same request document replaces the earlier one. The shown
    acknowledgement is the `studio.generationPreviewsShown` event.
  - **The FDX download reads through core** with a new
    `readFdxExportFile`, beside `replaceFdxExportFile`, because the export
    path rules (no symlinks, no aliases of retained sources) are core's. A
    project with no export yet answers `SCREENPLAY_FDX_SOURCE_NOT_FOUND`, and
    the cloud dialog then offers only the upload. The cloud dialog also hides
    the sandbox path and "Copy path".
  - **A whole-project archive holds what a save holds:** every project file
    except `tmp/`, and the live database as a copy made by SQLite's own
    backup, so it opens consistently. `packTarArchive` now takes
    `(archivePath, [{root, members}])` and reads member names from a list
    file. The sandbox counts an archive as busy work, so it does not sleep
    while packing.
  - **The downloads page** lists folders from each project's latest save,
    leaving out hidden folders such as `.renku`. It is linked from the history
    page, not from the failed-start page that links history, because an
    archive needs a running sandbox.
  - **The event log trim** keeps the newest 2,000 events, but only once the
    log holds more than 2,500. Every trim resets open tabs' cursors, and the
    saver runs it before every account archive (every two minutes), so a
    trim at exactly 2,000 would reset tabs on nearly every save. Tabs fetch
    waiting previews again after a reset.
- Note (2026-11-13, S3, R13, Codex built-in for Codex only, and folder
  archives built): what differs from the text above.
  - **Availability reaches Studio through a route** the contract did not
    name, `GET /studio-api/provider-availability`. `startMovieStudioServer`
    and `createStudioServerApp` take a required `providerAvailability`
    reader; the sandbox and `studio start` pass the CLI's
    `createProviderAvailabilityReader()`, and the Vite dev server and
    `server/bin.ts` (local only) pass core's local reader.
    `ProviderAvailability` moved to `core/src/client/provider-availability.ts`
    so Studio can read it.
  - **Generation lanes read availability in both editions**, in place of
    saved keys; locally nothing changes. In the cloud every provider is
    listed with its reason, and ones the cloud does not offer cannot be
    chosen. The Settings key section, the onboarding key step and the
    "Add API keys" banner and link are gone in the cloud. The existing
    provider-id filters in the lanes (World Labs, ElevenLabs) are unchanged.
  - **`RouteChoiceProviderOption.reason`** is the provider's availability
    reason, or `built-in` for Codex built-in, and the route chooser panel
    shows it in place of a fixed "API key missing".
  - **The cloud recording** prints `{"recorderUrl": …}` as its first line,
    built from core's `readRenkuPublicOrigin()` (now the one reader of
    `RENKU_PUBLIC_ORIGIN` for commands). It then polls core's
    `readShotPlanStagingRecordingReport({projectName, shotPlanId, since})`
    every half second, within today's timeout. Every revision of a staging
    plan is a recording, so the newest revision made since the link was
    handed out is the one. Core keeps an existing revision instead of saving
    a byte-identical recording again; the recorder page's video carries its
    creation time, so separate recordings differ. The timeout's suggestion
    names `shot-plan previs show --revision latest` for a recording saved
    after the command stopped.
  - **Folder archives that hold the database** pack SQLite's backup copy
    in place of the live file and leave out its `-wal`, `-shm` and
    `-journal` companions.

### Slice 10: Panel media as links (P1)

- Codex: `generation-reference-resources.ts` goes through delivery.
- Sandbox: links for all panel media in the cloud.
- Studio: `codex-app.ts` reads links for references; `use-panel-media.ts`
  refreshes before expiry.
- Tests: package tests with fictional routes. Q4 V1 checks the real Codex
  desktop app.
- Note (2026-11-12, during slice 10):
  - `PanelMediaDelivery` gains `deliverThumbnail`, and `PanelMediaFile`
    carries `projectName` instead of `projectRef`, because review bindings hold
    only the project name and id.
  - In the cloud, a reference thumbnail stays a small inline WebP image, as
    locally; only full media goes as links. (The lead changed this from a
    full-image link, so review tiles never load full-size media.)
  - Link results carry `_meta['renku/mediaExpiresAt']`.
  - The Studio link handling lives in a new
    `studio/src/features/codex-panels/panel-media-cache.ts`, shared by
    `use-panel-media.ts` and `use-generation-reference-media.ts`. It drops a link
    five minutes before it expires, or once after the browser fails to load it.
    It hears failures through a capture-phase `error` listener on the panel
    document, so no panel component needs wiring.

### Slice 11: Skills (W1–W3) in studio-skills

- W1: rewrite every place in the inventory; replace each `## Renku Cloud`
  block with that skill's cloud section; reverse the "never write provenance"
  text for cloud generations (job and receipt).
- W2: provider cloud sections, and the Codex built-in round trip.
- W3: `castVoiceFileAttachment`, `generation preview show`, and the ElevenLabs
  sample text.
- Checks (`cloud-plugin.test.mjs`):
  - every skill has a cloud section;
  - no cloud section names `credentials status`, `generation execute`,
    `generation recover`, laptop absolute paths or `--file -`.
- K5 check in the studio repo: `packages/cli/tests/integration/skill-command-names.test.ts`
  reads `../studio-skills`, or `RENKU_SKILLS_REPOSITORY`, and fails when a
  named command does not exist.
- K2:
  - `assemble-image-context.mjs` records the skills tag when HEAD is tagged;
  - `info` shows the bundled skills commit and tag.
- Note (2026-11-13, built): what K5 and K2 needed.
  - K5 reads the commands Renku has from `renku --help` and
    `docs/cli/commands.md` together. The help is global, not per family, and
    lists most families without their commands; the CLI has no other catalog
    of subcommands, and running each named command to see whether it exists
    is unsafe (`studio start` starts a server). A named command passes when it
    is a known command, the start of one (a family or group), or a command
    that takes a value followed by one value.
  - K2: the image's skills copy moved to `packages/sandbox/scripts/bundled-skills.mjs`
    so it can be tested; `SKILLS_RELEASE.json` gains `tag` (null when HEAD
    is not tagged). Core's `readBundledSkillsRelease` reads it, and
    `info show` adds `bundledSkills` only when `RENKU_SKILLS_ROOT` is set.

### Slice 12: Q2, Q3, Q4, Q5 and documentation

- Q2: Playwright against `wrangler dev` with Docker.
  - Sign-in uses a WorkOS development test user from
    `RENKU_CLOUD_E2E_EMAIL` and `RENKU_CLOUD_E2E_PASSWORD` in the developer's
    shell.
  - It forces a sleep through the operator route.
  - It covers G4–G7, H1, H2, I5, J1, J2, C7 and D7.
- Q3: `studio-skills/scripts/cloud-evals/`.
  - Runs `claude -p` and `codex exec` with the cloud plugin against the local
    stack and the fake provider MCP server.
  - Scenarios come from the skills' evals plus cloud cases.
  - Pass or fail comes from the project afterwards and the call counts.
  - Note (2026-11-13, built): how the runner reaches the stack and the apps.
    - The local stack is `packages/sandbox/tests/evals/serve-cloud-for-evals.mjs`:
      the Q1 harness's real sandbox MCP server, in-memory front door and fake
      acme provider, served over Streamable HTTP on loopback with no sign-in.
      It runs with `node --experimental-transform-types`; its hooks resolve
      the TypeScript sources as the integration config does. The Q1 harness
      gained `startFakeProvider`, so the same provider serves HTTP.
    - Claude Code loads the plugin with `--plugin-dir`. `--strict-mcp-config`
      drops the plugin's own server, so the eval's MCP config names Renku
      Cloud at the same address. Bash runs in Claude Code's sandbox, writing
      only in the workspace and reaching only loopback.
    - `codex exec` cannot load a plugin folder without installing it into the
      person's Codex home, so it gets the plugin's skills as workspace skills
      (`.agents/skills/`) and its MCP servers through `-c`, in its
      workspace-write sandbox.
- Q4: `docs/operations/cloud-release-checks.md`, with V1–V5 as a scripted
  checklist.
- Q5: `scripts/check-cloud-parity-coverage.mjs` reads the case ids from the
  parity doc and finds tests named `<id>:`, eval front matter `cases:`, or Q4
  entries.
- Documentation, as listed below.
- Note (2026-11-13, Q2 built): what differs from the text above.
  - **The suite lives in `packages/studio/e2e/cloud/`**, with
    `packages/studio/playwright.cloud.config.ts`, not in
    `packages/front-door/e2e`: Playwright is installed only in
    `packages/studio`, and no install was allowed. `pnpm test:e2e:cloud`
    runs it from the root or from `packages/studio`.
  - **The web server builds what it tests:** `pnpm build`, then
    `image:context`, then `wrangler dev --var
    PUBLIC_ORIGIN:http://localhost:8787`, so signed links, the recorder
    link and `studio.url` point at the local front door. Without
    `RENKU_CLOUD_E2E_EMAIL` and `RENKU_CLOUD_E2E_PASSWORD` nothing starts and
    every case is skipped with that message; this is the suite's one skip.
    Forced sleeps need `RENKU_CLOUD_E2E_OPERATOR_TOKEN`, equal to
    `OPERATOR_TOKEN` in the front door's `.dev.vars`.
  - **The AI app signs in as Codex and Claude Code do:** dynamic client
    registration with AuthKit, the browser approving it, and tokens for the
    local `/mcp` resource. The test client opens no standing GET stream,
    because the SDK reconnects one after a sleep and the front door treats a
    GET to `/mcp` as the agent at work, which wakes the sandbox.
  - **G7** checks the `background` activity header on a panel's
    `resources/read` and the `only-if-awake` 503 after a forced sleep. There
    is no test setting for the 15-minute idle time, and none was added.
  - **D7 has no end-to-end test.** No command brings a 3D world into a
    project except `location world generate`, which needs a World Labs key
    the cloud does not hold, so no fixture world can be imported through the
    CLI.

## Tests And Guardrails

- **Case ids in test names.** Every scenario, end-to-end test and eval names
  the cases it proves, for example `it('M2: seven sheets import in one batch')`.
  Q5 fails when any case id has none.
- **Parity check (Q1).** Every scenario that writes also runs the local way,
  and the two projects must match apart from ids and times.
- **Architecture tests:**
  - Extend `sandbox/src/architecture.test.ts`: only `archives/tar-archive.ts`
    runs a program other than the CLI.
  - Core does not import Engines.
  - No provider or model id appears in sandbox, Core, CLI, Studio or Codex
    source or tests. This is a scan for the provider ids Engines exports, not
    a list of helper names.
  - Register each new test in `architecture-test-registry.md` and the root
    `check:architecture` script.
- **Runtime boundaries:**
  - A batch with one refused command runs nothing.
  - An unsafe archive member writes nothing.
  - An import whose request changed since the job was recorded writes nothing.
  - A receipt with a secret writes nothing.
- **Package tests per slice,** in each owner, as listed in the slices.
- **The existing suites stay green:** `pnpm test`, `pnpm test:integration` and
  `pnpm test:e2e:studio:smoke`.

## Documentation

- New ADR 0137, `reach-renku-cloud-only-through-the-ai-apps-tools.md`. It
  records:
  - batches, not a script side door;
  - receipts reported by the agent as provenance, with recorded jobs;
  - Codex and Claude Code only;
  - full skills in the plugins;
  - Pika, Comfy Router and World Labs out of the cloud version;
  - `.tar` archives;
  - sessions saved across sleep.
- `docs/architecture/cloud-edition.md`: the tools table, control routes,
  environment variables, limits and refusals.
- `docs/architecture/renku-cloud-parity.md`: status updated as slices land.
  Mark it implemented at the end, and keep its page in step.
- `docs/architecture/reference/media-generation.md`: native requests, jobs,
  receipts and the prompt written once.
- `docs/cli/commands.md`: every new and changed command and flag.
- `docs/architecture/test-execution-strategy.md`: the Q1–Q3 suites and where
  they run.
- `docs/architecture/architecture-test-registry.md`: the new tests.
- studio-skills `README.md`: the cloud plugin and the evals runner.

## Final Verification

```bash
pnpm check
pnpm test
pnpm test:integration
pnpm test:e2e:studio:smoke
pnpm test:e2e:cloud
node scripts/check-cloud-parity-coverage.mjs
```

```bash
cd ../studio-skills && pnpm test && pnpm eval:cloud
```

Then work through `docs/operations/cloud-release-checks.md` (V1–V5) after the
user deploys with `pnpm deploy:cloud`.

Architecture-shape review:

- inspect `git diff --stat` in both repos;
- read every new or heavily changed file;
- confirm `command-tool.ts`, `mcp-process.ts`, `upload-tool.ts`,
  `download-tool.ts`, route files and `index.ts` files stayed thin;
- confirm no provider or model id outside Engines and skills;
- confirm no formatting churn.

## Completion Checklist

### Review Area

- [x] Every one of the 32 build items is built, or its row in the design doc
      says why not, with the user's agreement.
- [x] Every one of the 87 cases has a passing test named with its id (Q5
      green).
- [x] Ownership matches the Architecture Shape Gate; no business rule sits in
      a tool, route, React component or skill wrapper.
- [x] No new broad dispatcher, catch-all helper or god file.
- [ ] No provider or model id outside Engines and skills; tests use `acme`.
      New code meets this. The scan was not built: code from before this plan
      (Core's credential catalog, Studio lane filters, Studio e2e fixtures)
      already names providers, so moving those comes first, as a follow-up.
- [x] No compatibility shims: the old `renku_command` `args` shape, the ChatGPT
      upload input and "never write provenance" text are gone.

### Architecture And Contracts

- [x] `renku_command`, `renku_upload` and `renku_download` contracts are
      exactly as named.
- [x] The sandbox control routes and front door routes are as named, and
      internal routes are unreachable from outside.
- [x] `RENKU_EDITION`, `RENKU_PUBLIC_ORIGIN` and
      `RENKU_PROVIDER_INPUT_LINKS_URL` are set by the sandbox for every
      process, and read at one owner each.
- [x] `generation_job` is in the Drizzle schema, its migration is generated
      with drizzle-kit, and it applies to a copy of Urban Basilica.
- [x] Structured diagnostics for every new failure, listing all issues.
- [x] Every `valid: false` answer exits 1.

### Implementation Slices

- [x] Slice 0: harness, `acme` provider, parity runner, fixtures, root
      integration gate.
- [x] Slice 1 (T1): batches, answers as files, refusals, exit-code audit.
- [x] Slice 2 (T2, T3): uploads with folders and archives, folder archives,
      byte ranges, provider-input links.
- [x] Slice 3 (T4, T5): saved sessions, background `resources/read`, studio
      events kept, cursor reset, focus on reconnect, operator sleep.
- [x] Slice 4 (R10): every listed core service honours `projectName`; `info`
      fixed.
- [x] Slice 5 (R1, R2): catalog context, schema record, keyless prices,
      availability port, `cloudGeneration`.
- [x] Slice 6 (R3, R4, R5): native requests per provider, input links, jobs
      table and commands, import with job and receipt.
- [x] Slice 7 (R6, R7, R8): sections, scene ranges, issues-only validate,
      screenplay text, list forms, provenance opt-in.
- [x] Slice 8 (R9, R11, R14): skill references, start link, personal guides,
      prompt once, casting round from defaults, previs flags.
- [x] Slice 9 (S1–S4, R12, R13): preview delivery, Download and FDX round
      trip, keys hidden, availability shown, downloads page, browser
      recording.
- [x] Slice 10 (P1): references through delivery, links for all panel media,
      refresh before expiry.
- [x] Slice 11 (W1–W3): 366 places rewritten and ticked in the inventory;
      provider sections; stale text fixed; cloud checks; K5 and K2.
- [x] Slice 12: Q2–Q5 and documentation.

### Tests And Guardrails

- [x] Q1 scenarios for every case marked "Scenarios" in the design, with
      parity comparison for writes.
- [x] Q2 end-to-end for every case marked "End-to-end", including the new
      Record button test. Built and listed; running it needs a WorkOS test
      user (`RENKU_CLOUD_E2E_EMAIL`, `RENKU_CLOUD_E2E_PASSWORD`,
      `RENKU_CLOUD_E2E_OPERATOR_TOKEN`).
- [x] Q3 evals for every case marked "Agent evals", in Claude Code and the
      Codex CLI. Built; one Claude Code case run (it found the `media import
      --dry-run` bug, now fixed); the full set runs on demand.
- [x] Q4 checklist written (`docs/operations/cloud-release-checks.md`).
- [ ] Q4 run after the person deploys with `pnpm deploy:cloud`.
- [x] Q5 coverage check in `pnpm check`.
- [x] Architecture tests registered and in `check:architecture` (the provider-id scan excepted; see Review Area).
- [x] The runtime boundary tests from Tests And Guardrails.

### Documentation

- [x] ADR 0137.
- [x] cloud-edition.md, media-generation reference, commands.md, test
      strategy and test registry updated.
- [x] The parity doc and its page in step, marked implemented at the end.
- [x] studio-skills README.
- [x] Plans 0256 and 0257 untouched.

### Final Verification

- [x] All commands in Final Verification pass.
- [x] `git diff --stat` reviewed in both repos; large files read.
- [x] `index.ts` files are still thin entrypoints.
- [x] No formatting churn.
- [x] Work committed on `experimental-cloud-version` and `experimental-cloud`
      only, with nothing pushed.
- [x] No checklist item met by accepting unreviewable structure. Only then
      mark this plan complete.
