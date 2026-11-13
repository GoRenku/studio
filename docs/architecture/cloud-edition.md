# Renku Cloud Edition

Date: 2026-11-11

Status: current (first deployed 2026-11-11; parity build of plan 0258,
2026-11-13)

Role: topic overview

Decisions: [ADR 0134](../decisions/0134-run-the-cloud-edition-as-one-sandbox-per-person.md)
and [ADR 0137](../decisions/0137-reach-renku-cloud-only-through-the-ai-apps-tools.md).
Operations: [cloud deploy](../operations/cloud-deploy.md) and
[cloud release checks](../operations/cloud-release-checks.md).
Parity design: [Renku Cloud Parity](renku-cloud-parity.md).
Generation contracts: [media generation reference](reference/media-generation.md).

Renku Cloud is for Codex and Claude Code, in their desktop apps or CLIs. Renku
is the asset library and context engine; the agent does all real work on the
person's computer and reaches Renku only through the Renku tools of its
signed-in AI app.

## Shape

```text
browser ──┐                       ┌── RenkuSandbox Durable Object (one per account)
AI app ───┼─ app.gorenku.com ─────┤      starts, waits, forwards, sleeps
          │  (packages/front-door)│      └── container (packages/sandbox)
          │                       │            Studio :5173  MCP :5180  control :5190
          │                       │            outbound: storage.renku.internal
          │                       │                      links.renku.internal
          │                       │                      downloads.renku.internal
          └───────────────────────┴── R2 bucket renku-cloud (per-account prefix)
```

- `packages/front-door` is the Cloudflare Worker: sign-in, routing, the
  Durable Object, the storage, links and downloads APIs, retention and the
  front door's own pages. It is the only package that uses Cloudflare runtime APIs, `jose`
  or `aws4fetch`.
- `packages/sandbox` runs inside the container: restore, the three servers, the
  Saver and the five cloud agent tools. It holds no keys and has no storage
  library; its only network clients are `saver/storage-client.ts` and
  `links/links-client.ts`. Core's sample film installer reaches the downloads
  API through the image's `RENKU_SAMPLE_FILM_SOURCE` setting; the downloads
  API fetches only the sample's GitHub releases.
- No other package imports either one. Studio, Codex, CLI, Core and Engines
  change only through explicit options:
  - Studio's `edition` and its required `providerAvailability` reader;
  - Codex's `panelStateFolder` and `panelMediaDelivery`;
  - the CLI's `./runtime-composition` entry, which also gives the sandbox the
    refusals' argument reader (`readRenkuInvocation`) and the edition's
    provider availability reader;
  - Core's `resolveCurrentProjectPath`;
  - Engines' `cloudGeneration` on each provider;
  - the environment variables under [Environment](#environment), each read
    by one owner.

## Routes

| Route | Purpose |
|---|---|
| `/mcp` | AuthKit bearer token for this `/mcp` resource; forwarded to MCP on 5180. Wakes the sandbox, except a request whose messages are all `resources/read` (an open panel's poll), which reaches it only while awake and otherwise gets 503 `FRONT_DOOR_SANDBOX_ASLEEP`. |
| `/.well-known/oauth-protected-resource` | Points MCP clients at AuthKit. |
| `/cloud/sign-in`, `/cloud/sign-in/callback`, `/cloud/sign-out` | Browser sign-in with AuthKit and a signed session cookie. |
| `/cloud/waking` | Waking page; `?retry=1` clears a failed start. |
| `/cloud/status` | Sandbox phase, last save, saving problems, awake hours. Never wakes the sandbox. |
| `/cloud/history`, `/cloud/history/restore` | Kept saves, and going back to one. Links to the downloads page. |
| `GET /cloud/downloads` | Project downloads page: each saved project, and the folders of its latest save (hidden folders left out). |
| `POST /cloud/downloads/archive` | Form post from the downloads page (`project`, optional `folder`; same origin only). Wakes the sandbox, has it pack the project or folder as one `.tar`, and redirects to the archive's download link. |
| `/cloud/links/media/<token>` | One-hour panel media link, streamed from the sandbox with byte ranges. Reaches the sandbox only while awake. |
| `/cloud/links/download/<token>` | One-hour download of a stored file, with byte ranges (`Range: bytes=…`, answered 206, or 416 outside the file). |
| `/cloud/links/provider-input/<token>` | 24-hour link a provider fetches a reference input from: a stored file served with its real content type, with byte ranges. |
| `/cloud/links/upload/<token>` | One-hour upload link (PUT, up to 95 MB through the Worker). Larger files, up to 5 GB, get a one-hour presigned PUT straight to R2 instead. |
| `/operator/*` | Operator routes; need the `OPERATOR_TOKEN` secret and do not exist without it: `/operator/storage/<accountId>/…` for the import script, `/operator/accounts?email=` to find an account, and `POST /operator/sandboxes/<accountId>/sleep`, which gives a sandbox its final save and stops it now (409 `FRONT_DOOR_SANDBOX_SLEEP_REFUSED` when the save fails). |
| everything else | Signed-in browser traffic to Studio on 5173. Page loads wake the sandbox; Studio's own requests reach it only while awake. |

The Studio proxy checks `Origin` against the front door's own origin, then
drops `Origin` and `Cookie` before forwarding: inside the container Studio sees
an internal address, and the session cookie is the front door's.

Download and provider-input links record a hold on their stored file
(`stored-file-holds/<sha256>`) until they expire, so retention keeps the file
while a link to it is valid.

## Sandbox Control Routes

The control port (5190) is internal. The Durable Object reaches it for the
front door; processes inside the container reach it on loopback. Each route is
one entry in `main.ts`'s route table.

| Route | Caller | Purpose |
|---|---|---|
| `GET /ready` | Durable Object | 200 once restored and serving, 503 while restoring, 500 with the reason when the start failed. |
| `GET /status` | Durable Object | Whether the sandbox is busy (a command, a save or an archive), and how saving is going. |
| `POST /save` | Durable Object | A full save now; called before every sleep. |
| `GET /media-file` | `/cloud/links/media/<token>` | One project file for a panel, with byte ranges. |
| `POST /provider-input-links` | CLI, loopback only | `{projectFolder, paths}` gives `{links: [{path, url, expiresAt, contentType}]}`: 24-hour provider-input links for `generation native-request`. Any other caller gets 403 `SANDBOX_CONTROL_LOOPBACK_ONLY`. |
| `POST /project-archives` | `/cloud/downloads/archive` | `{projectName, folder?}` gives `{archiveUrl, expiresAt, files}`: the whole project, or one folder, as one `.tar` with a one-hour download link. The sandbox counts it as busy work, so it does not sleep while packing. |

A whole-project archive holds what a save holds: every project file except
`tmp/`, with the database as a copy made by SQLite's own backup. A folder
archive that holds the database packs that copy too, and leaves out the
`-wal`, `-shm` and `-journal` files.

## Environment

The sandbox sets these for every process it starts (Studio, the MCP server,
each `renku` command, `ffmpeg` and `tar`), once, before anything starts
(`processes/cloud-environment.ts`):

| Variable | Value | Read by |
|---|---|---|
| `RENKU_EDITION` | `cloud` | Core's `readRenkuEdition()`. Unset is the local edition; any other value fails with `CORE_EDITION_INVALID`. |
| `RENKU_PUBLIC_ORIGIN` | The front door's address | Core's `readRenkuPublicOrigin()`, for `studio current`'s `studio.url` and the staging recorder link; the sandbox, for panel media links. |
| `RENKU_PROVIDER_INPUT_LINKS_URL` | `http://127.0.0.1:5190/provider-input-links` | The CLI's provider-input link issuer, in the cloud edition only. |

`renku_command` adds one more for each command it runs:

| Variable | Value | Read by |
|---|---|---|
| `RENKU_AI_APP` | `codex` when the command's MCP session said `codex-mcp-client` at initialize, otherwise `other` | Core's `readRenkuAiApp()`. Route choice offers Codex built-in only when it is `codex` or unset. Unset is local and unchanged; any other value fails with `CORE_AI_APP_INVALID`. |

The image's Dockerfile sets the rest: `RENKU_SKILLS_ROOT=/opt/renku/skills`
(the bundled studio-skills, read by `renku_guide` and by Core's
`skill:<skill>/<path>` references), `RENKU_SAMPLE_FILM_SOURCE` (the downloads
API's sample film mirror) and `RENKU_TELEMETRY_DISABLED=1`.

## Lifecycle

- A page load or an agent request starts the container (`enableInternet:
  false`, `RENKU_PUBLIC_ORIGIN` in its environment), registers the three
  outbound intercepts, and waits until the control port reports `ready`
  (`restoring` while the Saver restores; `failed` with the reason).
- Every forwarded response counts as activity unless it is marked
  `X-Renku-Activity: background`. Studio marks its 2-second event poll and its
  heartbeat; the sandbox's MCP server marks a request whose messages are all
  `resources/read` (`processes/mcp-activity.ts`), which is how an open panel
  polls every 2 seconds. An open panel or an idle Studio tab therefore does
  not keep the sandbox awake.
- Background traffic never wakes a sleeping sandbox: the front door forwards
  panel polls, Studio's own requests and media links only while it is awake
  (`only-if-awake`), and otherwise answers 503 `FRONT_DOOR_SANDBOX_ASLEEP`
  with `Retry-After: 5`. Page loads, agent tool calls, downloads-page archives
  and everything else wake it.
- A one-minute alarm adds up awake time. After 15 idle minutes with no command
  run, save or project archive in progress, the Durable Object asks for a
  final save, then stops the container. A failing final save keeps it awake,
  unless a spend limit forces the stop. The operator sleep route does the same
  final save and stop at once; the end-to-end suite uses it.
- When a new version of the Durable Object finds its container still running,
  it registers the intercepts again; re-registering replaces the old handlers.

## Storage

Bucket keys, all built in `storage/bucket-layout.ts`:

```text
directory/users/<workosUserId>.json                  account record
accounts/<accountId>/settings/account-folders.json.gz the account archive (see Saver)
accounts/<accountId>/uploads/<project>/<uploadId>/<file>  pending agent uploads
accounts/<accountId>/upload-placements/<project>/<uploadId>  an upload's folder and unpack choice
accounts/<accountId>/projects/<projectId>/
  stored-files/<sha256>                              written once, R2 checks the hash
  stored-file-holds/<sha256>                         a link's hold, until the link expires
  saves/<saveId>/database.sqlite.gz                  SQLite backup copy
  saves/<saveId>/file-list.json.gz                   path, hash, size, mtime per file
  saves/<saveId>/save.json                           the save record
  saves/latest.json                                  compare-and-swap pointer
  temporary-files/<path under tmp/>                  plain mirror of tmp/
```

Save ids are UTC times (`20261110T221503123Z`). `projectId` is the project's
durable id from Core, so a renamed folder keeps its saves.

An upload's placement (its `tmp/` folder and whether to unpack it) is R2
custom metadata on a small record of its own, written when the upload link is
made or the address is fetched. Uploads over 95 MB go straight to R2, so the
front door never writes those objects and cannot add metadata to them.
Pending uploads are listed with their placements; deleting an upload deletes
its record.

The storage API (`storage.renku.internal`) is reached only through the account's
Durable Object, which fixes the account. Recording a save checks that both
pieces are uploaded and that `latest` is still what the Saver last saw
(`FRONT_DOOR_SAVE_LATEST_CHANGED` otherwise). Every write reserves room against
the 50 GB account quota kept in the Durable Object.

## Saver

- **The account archive** (`saver/settings-archive.ts`) keeps what each
  account has besides its projects: Renku's settings folder, the Codex panel
  state folder (`panel-sessions/`), the saved MCP sessions (`mcp-sessions/`),
  the current-project pointer and Studio's event log
  (`studio-events.jsonl`).
- **Restore** (at start, before Studio): the account archive, or Core's own
  first-run setup; then each project's latest save, every stored file checked
  against its SHA-256 (`SANDBOX_RESTORE_HASH_MISMATCH` stops the start and
  points at history); then temporary files. After the restore the sandbox
  links the bundled default model list
  (`skill:media-producer/references/default-models.json`), so Settings' model
  menus are filled from the first start.
- **Save cycle** (every 2 minutes, and on `POST /save` before sleep): the event
  log trim, then the account archive if changed; per project, new stored files
  up (multipart over 64 MB), database copy, file list, then the record.
  Unchanged projects make no save. `tmp/` is mirrored as plain files; files
  over 64 MB are reported, not kept.
- **Event log trim.** Once Studio's event log holds more than 2,500 events, it
  is cut to the newest 2,000. A trim resets every open tab's cursor; a tab
  whose cursor is past the end gets `resetCursor: true`, starts again from the
  end, and fetches waiting Studio Previews again.
- **Retention** (hourly cron in the front door): every save for 48 hours, then
  each hour's last save for 30 days, `latest` always; stored files deleted only
  when no kept save lists them and no link holds them (24-hour grace);
  temporary files and unclaimed uploads, with their placement records, after
  7 days unchanged.

## Agent Tools

These are the only way an AI app reaches Renku Cloud
([ADR 0137](../decisions/0137-reach-renku-cloud-only-through-the-ai-apps-tools.md)).
None of them looks inside a file.

| Tool | What it does |
|---|---|
| `renku_guide({ name? })` | Skills list, a skill's `SKILL.md`, or `"<skill>/<file>"` from the bundled studio-skills release. The `renku-cloud` plugin carries the full skills, so agents read them on their own computer; this tool is not how skills reach them. |
| `renku_command({ commands, onFailure?, saveAnswers? } \| { runId })` | A batch of 1 to 50 commands, `{ args, files? }`, run in order through the bundled CLI: argument lists, no shell, in the current project's folder or the one `--project` names. See below. |
| `renku_upload({ uploads })` | 1 to 50 entries, each `{ fileName, size }` for a file on the agent's computer (sent with `curl -T` to its `uploadUrl`) or `{ url, fileName? }` for a public https file the front door fetches during the call. Each takes an optional `folder` under `tmp/` (default `tmp/uploads`) and `unpack`. Answers `{ uploads: [{ path, status: 'waiting' \| 'arrived', uploadUrl?, expiresAt? }] }`. |
| `renku_download({ paths?, folders?, providerInput? })` | Up to 50 file paths and 10 folders. Files are stored by fingerprint and get one-hour download links; each folder comes as one `.tar` of its contents with its file list. `providerInput: true` gives 24-hour links with the real content type instead, for files only. Answers `{ files: [{ path, url, expiresAt, size, contentType }], folders: [{ folder, archiveUrl, expiresAt, files: [{ path, size }] }] }`. |
| `renku_view({ paths, videoTimes? })` | Image previews (1,024 px) and video frames, at most 8. |

**`renku_command` batches.**

- Every command is checked against the refusals, and the inline files are
  checked, before any command runs; one refused command refuses the whole
  batch, naming its index. Uploads that finished arriving are pulled in once
  before the batch.
- Inline `files` are text documents at paths under `tmp/`, 5 MB in total per
  batch.
- A command fails when it exits non-zero; every answer with `valid: false`
  exits 1. After a failure the rest are `skipped`, unless
  `onFailure: 'continue'`. A command that cannot be set up when its turn comes
  (for example a `--project` that does not exist) is `failed` with no exit
  code and the reason in `stderr`; the answers before it are kept.
- The answer is `{ status: 'completed', results }`, one result per command:
  `{ index, args, outcome: 'succeeded' | 'failed' | 'skipped', exitCode?, stdout?, stderr?, answer? }`.
- Answers share a 100,000-character inline budget. An answer that would pass
  it, and every answer when `saveAnswers: true`, is written to
  `tmp/answers/<runId>/<index>.txt` and returned as `answer:
  { path, url, expiresAt, characters }` with a one-hour link. Without a project
  there is nowhere to save it, and an over-budget answer fails with
  `SANDBOX_COMMAND_OUTPUT_TOO_LARGE`. Error output has its own 100,000-character
  limit per batch.
- A call waits 45 seconds. A batch still running returns
  `{ status: 'running', runId, finished, total, runningCommand? }`, where
  `runningCommand` is `{ index, stdout }` of the command now running, so a
  link a command prints before a long wait (the staging recorder link)
  reaches the agent. The agent passes `{ runId }` back to keep waiting. Run
  ids are kept in memory; after a restart they are lost
  (`SANDBOX_COMMAND_RUN_LOST`).
- There are no variables, conditions, loops or answer passing. Commands that
  need ids from an answer go in the next batch.
- Each command runs with `RENKU_AI_APP` from the session that sent it.

**`renku_upload` folders and archives.** `unpack: true` applies to `.tar`,
`.tar.gz` and `.tgz`: the archive unpacks into
`<folder>/<archive name without extension>/` with its folders kept, using the
system `tar` (`archives/tar-archive.ts`, run without a shell). A member that is
not a regular file or folder with a relative path inside the archive refuses
the archive with `SANDBOX_UPLOAD_ARCHIVE_UNSAFE`, naming it, and nothing from
it is written. An archive refused when it is pulled in before a batch fails
that call and is dropped, so the next call runs. A local upload arrives before
the next `renku_command`; a `url` upload arrives during the call.

The refusal list lives only in `agent-tools/refused-commands.ts` and is
matched with the CLI's own argument parser (`readRenkuInvocation`):
`studio start|stop|mcp|server`, `init`, `credentials`, `codex permissions`,
`update`, `generation execute|recover`, `telemetry enable|disable`, any
`--storage-root`, and `--file -` (standard input; `--file=-` too). Each is
refused with `SANDBOX_COMMAND_NOT_AVAILABLE` and its reason. `sample-film
install` is allowed: it reaches the sample film through the front door's
downloads API. `telemetry status` is allowed.

## MCP Sessions Across Sleep

- Each MCP session's initialize request is saved as
  `<stateDir>/mcp-sessions/<sessionId>.json` (`processes/mcp-sessions.ts`),
  kept with the account archive, for 7 days after the client first
  connected.
- After a sleep, a call with a saved session id rebuilds the session on a new
  transport by replaying that initialize through the transport's own request
  handling. The server knows the client again, Codex keeps its panels, and
  nothing reconnects.
- An id that was never saved here, or whose record expired, gets 404
  `SANDBOX_MCP_SESSION_NOT_FOUND`, and the client starts a new session.

## Codex Panels Over The Web

Panels stay where they are today: the Codex desktop app. Claude Code and the
Codex CLI get the same chat steps as locally.

- Each MCP session gets its own server, so the client identity read at
  initialize (the `codex-mcp-client` gate) stays per connection, and survives
  a sleep with the saved session.
- Panel and review records are files in Renku's state folder
  (`panel-sessions/`), kept with the account archive, so a panel opened before
  a sleep still answers after waking.
- All panel media and review references reach panels as one-hour
  `/cloud/links/media/<token>` links that carry their expiry; a panel reads a
  link again five minutes before it expires, or once when it fails to load.
  Review thumbnails stay small inline images. Panel CSP `resourceDomains`
  include the front door's origin.
- A panel's polls are background traffic: they neither keep the sandbox awake
  nor wake it.

## Generation In The Cloud

Renku Cloud holds no provider keys and resells nothing. The agent sends each
approved request through the provider's own MCP server, connected in Codex or
Claude Code and paid by the person's provider account. Renku keeps its
mechanical part before and after; the contracts are in the
[media generation reference](reference/media-generation.md).

- **Checks without keys.** `generation schema show`, `validate`, `estimate`,
  `prepare`, `preview show` and `price show|record` read public catalogs and
  recorded schemas and prices. `generation schema record` saves a
  schema the agent read with the provider MCP server's own schema tool.
- **Availability.** In the cloud a provider whose Engines entry says
  `cloudGeneration: 'provider-mcp'` (fal, WaveSpeed, Replicate, ElevenLabs) is
  available `through-ai-app`; every other provider, including Pika, Comfy
  Router and World Labs, is `not-in-cloud`. Codex built-in is offered only to
  Codex sessions (`RENKU_AI_APP`). Route choice, the casting round and Studio
  read this from one `ProviderAvailabilityReader`, which the CLI's runtime
  composition builds for the edition.
- **Native request.** `generation native-request` gives the exact provider
  request for each approved review, with each `$file` reference replaced by a
  24-hour provider-input link.
- **Jobs.** `generation job record` keeps each provider job with its approved
  review and hash in the project database; `generation job list --unfinished`
  shows jobs nothing was imported from yet, to any later session.
- **Imports.** Outputs come in with one `renku_upload` call of links and one
  `media import --file` list, each entry with the job and the provider's
  receipt. Renku writes provenance in today's shape.
- `generation execute` and `recover` are refused.

## Studio In The Cloud

Studio gets the edition from the sandbox. Each cloud difference is one two-way
choice at the feature that owns it.

- **Studio Preview** reports `delivered` only when a Studio tab is open on the
  project, and `waiting` otherwise; waiting previews show when a tab opens it
  (the same in both editions). A later preview of the same request document
  replaces a waiting one. `studio current` gives Studio's address as
  `studio.url`: the front door's origin in the cloud.
- **Focus after a sleep.** Studio's event log is kept with the account, and an
  open tab reports what the person is looking at again as it reconnects.
- **Download in place of "Open containing folder"** for supporting files and
  the FDX. The External screenplay dialog offers the FDX export as a download
  and takes the edited file back as an upload, without showing the sandbox
  path; `screenplay fdx update --source` does the same for the agent. The
  review that follows is unchanged.
- **No provider keys.** The Settings key section, the onboarding key step and
  the "Add API keys" banner are not shown. Generation lanes list every
  provider with its availability reason, and providers not offered in the
  cloud cannot be chosen.
- **Staging recording in the person's browser.** `shot-plan staging record`
  prints the recorder link (`{"recorderUrl": …}` first with `--json`) and waits
  for the saved recording. The agent opens the link in the person's browser;
  the page records and saves through Studio as locally. Studio's Record button
  works as locally.
- **Project downloads.** The front door's downloads page hands the person a
  whole project, or one of its folders, as one `.tar`.

## Limits

| What | Limit |
|---|---|
| `renku_command` | 1 to 50 commands per call; 5 MB of inline files; 45-second wait per call, then a run id; 100,000 characters of answers inline per batch, the rest as files; 100,000 characters of error output per batch |
| `renku_upload` | 1 to 50 entries per call; 5 GB per file; over 95 MB a file goes straight to R2; upload links last one hour |
| `renku_download` | 50 paths and 10 folders per call; download links last one hour, provider-input links 24 hours |
| `renku_view` | 8 previews per call, 1,024 px on the long edge |
| Saved answers and folder archives | One-hour links |
| Saved MCP sessions | 7 days after the client first connected |
| Studio event log | Cut to the newest 2,000 events once it passes 2,500 |
| Temporary files | Files over 64 MB in `tmp/` are not kept across sleep; temporary files and unclaimed uploads go after 7 days unchanged |
| Sleep | After 15 idle minutes with no command, save or archive running |
| Spend | 2 sandboxes at once, 10 awake hours per account per UTC day, 50 GB per account, a per-request CPU limit, and the `CLOUD_PAUSED` switch ([cloud deploy](../operations/cloud-deploy.md)) |

## Known Limits

- Every project is restored in full at each start (files on demand: plan 0255).
- Temporary files over 64 MB are not kept across sleep.
- Deleting a project in the sandbox does not delete its saves; it comes back at
  the next start.
- Working offline needs the local edition.
- Five facts are confirmed only with real accounts, after each deploy: Codex
  desktop panels over the remote connection, what the fal, ElevenLabs and
  Replicate MCP servers can do, and a casting round across a real sandbox
  sleep. See [cloud release checks](../operations/cloud-release-checks.md);
  each check names the alternative if it fails.
