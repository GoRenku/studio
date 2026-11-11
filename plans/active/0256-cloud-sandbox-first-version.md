# 0256 Cloud Sandbox First Version

Status: built and checked locally (2026-11-11); not deployed
Date: 2026-11-10

## Review Attention

- **Scope.** This is the first, invite-only cloud edition: one Cloudflare
  sandbox per person, running today's Renku, reached at one web address, with
  nothing installed on the person's computer. It does not include payments,
  trials, usage limits, directory listings or fetching project files on demand
  (plan 0255).
- **New packages.** `packages/sandbox` (`@gorenku/studio-sandbox`) runs inside
  the container. `packages/front-door` (`@gorenku/studio-front-door`) is the
  Cloudflare Worker and Durable Object in front of it. Nothing outside these two
  packages depends on Cloudflare.
- **New dependencies, approved and added on 2026-11-10** with `sfw pnpm add`,
  all pinned exact, in `packages/front-door` only:
  - `wrangler` 4.156.2 (dev);
  - `jose` 6.2.15, for checking WorkOS sign-in tokens, as WorkOS's own MCP guide
    recommends;
  - `aws4fetch` 1.0.20, for signed links.

  There is no Cloudflare Containers package: outbound control and container
  start are built into the Workers runtime (`ctx.container`). There is no WorkOS
  SDK: browser sign-in uses WorkOS's AuthKit web API with `fetch`. `ffmpeg` is
  added to the container image in slice 1. Core, Studio, CLI, Engines and Codex
  gain no new dependencies.
- **Storage goes through the front door.** The Saver in the sandbox talks to an
  internal storage API that the front door serves, using Cloudflare's outbound
  request handling. Two consequences:
  - The sandbox never holds storage keys and needs no storage library.
  - This replaces plan 0255's assumption of OpenDAL inside the sandbox. Plan
    0255 is updated in this same change.
- **New public contracts.**
  - Five MCP tools: `renku_guide`, `renku_command`, `renku_upload`,
    `renku_download` and `renku_view`, with the exact inputs listed under
    Contracts.
  - Front door routes: `/mcp` for agents, `/cloud/*` for the front door's own
    pages and links, and everything else forwarded to Studio.
  - Studio's bootstrap gains an `edition` field (`local` or `cloud`).
  - Studio marks its background requests with the response header
    `X-Renku-Activity: background`.
  - A `linux-x64` product build, used only for the container image and not
    published as a download.
- **Behavior change in the local edition.** Panel and generation review state
  moves from the MCP server's memory to files in the project's
  `tmp/operations/panel-sessions/` folder, and expires after 24 hours of no use
  instead of when Codex disconnects. Locally this means a panel survives a Codex
  restart. Nothing else changes for local users.
- **Refused in the cloud.** `renku_command` refuses machine setup commands
  (`studio start|stop|mcp|server`, `init`, `credentials`, `codex permissions`).
  It also refuses `generation execute` and `generation recover`: in the cloud,
  generation goes through the providers' own MCP servers in the person's AI
  app, and Renku holds no provider keys.
- **First-version simplifications.**
  - Every project in the account is restored in full when the sandbox starts.
  - History and "go back to a save" live on a front door page, not inside
    Studio.
  - The nightly second copy is not in this plan (decision 6).
  - Urban Basilica is brought in by an operator import script, not a public
    command.
- **Spend limits, added 2026-11-10 at the user's request.** Cloudflare has no
  hard dollar cap on usage-based billing; its budget alerts only send an email.
  So the front door enforces hard limits itself (approved by the user on
  2026-11-10):
  - at most 2 sandboxes running at once (`max_instances: 2` in the container
    configuration);
  - at most 10 awake hours per account per day, after which the sandbox sleeps
    and won't wake until the next day;
  - at most 50 GB of storage per account, enforced by the storage API;
  - sign-in required on every route, with a per-request CPU limit;
  - a pause switch (`CLOUD_PAUSED`) that stops new sandboxes starting.

  Worst case with these limits: about $25 a month for containers, plus about
  $1.50 for storage and the $5 plan fee.
- **Unchanged.** Renku's commands, core, project database, file layout, Studio
  screens and the providers package. Generation in the local edition is
  unchanged.
- **Decisions approved by the user on 2026-11-10:**
  1. Sign-in through WorkOS AuthKit.
  2. History on a front door page.
  3. Operator import script instead of a public upload command.
  4. Keep every save for 48 hours, then the last save of each hour for 30 days.
  5. Temporary files saved and expired after 7 days unchanged.
  6. Second copy deferred until before anyone else is invited.
- **Still waiting on the user before building:** approval of the new
  WorkOS settings, Cloudflare setup (Workers paid plan,
  Containers, the R2 bucket, `app.gorenku.com`), and the invite list.

## Build Notes (2026-11-11)

Slices 1–9 are built on branch `experimental-cloud-version` (studio-skills:
branch `experimental-cloud`) and checked locally with `wrangler dev`, Docker
and test doubles for AuthKit. Nothing is deployed or pushed. Where the build
differs from the plan below, and why:

- **Image:** one production Linux deploy of `@gorenku/studio-sandbox` (it
  carries the CLI) plus the official Linux Node executable, not a separate
  product tree; `CONTAINER_IMAGE_TARGET` stays out of `RELEASE_TARGETS`.
- **`renku_command` runs in the project's folder** (the `--project` or current
  project), not the storage root, because skills pass `tmp/...` paths that the
  CLI reads relative to its working folder.
- **Panel state** lives in one folder chosen by the composition root (Renku's
  state folder, `panel-sessions/`), with synchronous file access so the 100
  existing store call sites stay unchanged. The Saver keeps it, with the
  settings folder and the current-project pointer, in one account archive
  (`settings/account-folders.json.gz`). Core exports its existing
  `resolveCurrentProjectPath` for this.
- **Links** use a second internal host, `links.renku.internal`: media links
  stream from the sandbox; download links serve stored files; upload links go
  through the Worker up to 95 MB and to R2 with a presigned PUT above that.
  `fromUrl` is fetched at the edge, since the container has no Internet. The
  sandbox's network clients are `saver/storage-client.ts` and
  `links/links-client.ts`.
- **Refusals** also cover `update` (machine setup). `sample-film install` is
  allowed: Core reads the sample through the front door's downloads API
  (`downloads.renku.internal`, set by `RENKU_SAMPLE_FILM_SOURCE` in the image),
  which fetches only the sample's GitHub releases. Refusals are matched with the CLI's own argument parser, exposed
  as `readRenkuInvocation` from the CLI's `./runtime-composition` entry.
- **`renku_upload`** takes ChatGPT file inputs as a `file` field declared in
  `openai/fileParams`; **`renku_guide`** also reads `"<skill>/<path>"`.
- **Import** is `packages/sandbox/scripts/import-local-project.mjs`, which
  reuses the Saver, through an operator route guarded by `OPERATOR_TOKEN`.
- **Tests** use Node with an in-memory R2 stand-in instead of the Workers test
  pool, which would have been a new dependency.
- **New settings:** secrets `SESSION_SIGNING_KEY`, `INVITED_EMAILS`,
  `OPERATOR_TOKEN`; vars `PUBLIC_ORIGIN`, `R2_ACCOUNT_ID`, `R2_BUCKET_NAME`.
- **Cloud plugin:** `scripts/build-cloud-plugin.mjs` in studio-skills assembles
  the installable `renku-cloud` plugin and marketplace files in `dist/`; it
  passes `claude plugin validate`.

Measured locally: image 963 MB; empty cold start 2 s; 275 MB idle, 470 MB with
a command, 620 MB with Urban Basilica restored; Urban Basilica import 78 s and
restore 44–51 s.

Local end-to-end (2026-11-11), with Studio in a browser and an MCP client
through `/mcp`: Urban Basilica restored and opened; `renku studio current`
followed clicks; the five tools worked (refusals, `;` and `$(...)` as text,
URL and `curl -T` uploads, previews and frames, download links); a panel's
state and the current project survived restarts; an open, idle Studio tab let
the sandbox sleep with a final save; the "Studio is asleep" banner appeared and
its button woke Studio; going back to an earlier save and forward again
restored the matching state. Two problems found and fixed on the way: a
cut-short restore transfer under load was reported as a damaged save (restore
now retries each file), and one slow status answer could stop the banner's
polling (both sides now time out).

Still needs the user: the first deploy, a real AuthKit sign-in, Codex with the
Renku Cloud plugin, and fal.ai's MCP server for the slice 10 milestone.

## Summary

Build the smallest cloud edition that you can use end to end with Codex or
Claude Code, with nothing installed:

1. Open `https://app.gorenku.com`, sign in, and Studio appears, running in your
   sandbox.
2. Add the Renku Cloud plugin to Codex or Claude Code. Its MCP setting is
   `https://app.gorenku.com/mcp`, and you sign in once.
3. Run the casting-director skill on Urban Basilica. Commands run inside the
   sandbox through `renku_command`, panels work in Codex, and Studio updates on
   its own.
4. Let the sandbox sleep, come back, and find everything saved.

The explainer pages, all private Artifacts, describe the design in plain
language:

- Renku Cloud Sandboxes (hosting and cost): https://claude.ai/artifact/KX6kpAQtrsc4wVSRB725dT
- Renku Project Storage (saves): https://claude.ai/artifact/2k3MF8YZ3XAJRpKJ3vgAMN
- Renku Cloud Wiring (Studio, browser, generation): https://claude.ai/artifact/CPacek33gaG5uH76rLchNV
- Renku Agent Access (tools and plugin): https://claude.ai/artifact/7Cg9ET8Yp4k7j46QHsctzJ

## Context

**Settled direction**, from the user on 2026-11-10:

- One sandbox per person on Cloudflare.
- Nothing Renku-specific installed locally for the cloud edition.
- No user provider keys stored in the cloud, and no reselling of credits.
- Cloud generation goes through the providers' own MCP servers.
- Agents run unchanged `renku` commands through `renku_command`. No
  agent-written code is ever run.
- A Renku Cloud plugin for Codex and Claude Code. Chat apps get the skills
  through `renku_guide`.

**Docs:**

- `docs/architecture/studio-coordination-events.md` and decisions 0006, 0007,
  0008, 0030, 0031: the event log, focus and refresh, which run unchanged inside
  the sandbox.
- `docs/decisions/0105-select-generation-review-by-preference-and-host-capability.md`:
  the `codex-mcp-client` gate.
- `docs/decisions/0078-use-independent-releases-and-codex-marketplace.md` and
  `docs/operations/distribution-and-release.md`: release targets and the plugin
  marketplace.
- `docs/architecture/layers-of-responsibility.md`.
- `docs/architecture/structured-diagnostics.md`.

**Code facts** (commit 6919de2a):

- Studio server: `startMovieStudioServer({ host, port, … })` in
  `packages/studio/server/runtime.ts`. Port 5173. API token header
  `X-Renku-Studio-Token`. The browser polls coordination events every 2
  seconds and sends a heartbeat every 60 seconds.
- Coordination files: `studio-runtime.json` and `studio-events.jsonl` in the
  Renku state folder. Settings live in `~/.config/renku`.
- MCP server (`packages/codex`): `createCodexServer(options)` and
  `startCodexServer`, which is stdio only.
  - 34 tools and 9 panel pages, built on MCP Apps and `@openai/mcp-extensions`.
  - State is held in memory in `GenerationReviewState`, `PanelSessionStore` and
    `PanelAnswerStore`, and expires when the connection closes.
  - Panel media is served as base64 blobs by `readPanelMedia`.
  - The panel CSP allows only `blob:`.
- Codex plugin: `studio-skills/.codex-plugin/plugin.json`, with skills
  `./skills/` and MCP settings in `./codex.mcp.json`, which runs the stdio
  command `renku studio mcp`.
- Release targets: `darwin-arm64`, `darwin-x64` and `win32-x64` only.

**WorkOS staging values** (not secret; set as front door `vars` in slice 1):

- `WORKOS_CLIENT_ID`: `client_01M73KM4C6N1SZ6YG7TNM50XB6`
- `AUTHKIT_DOMAIN`: `https://succinct-image-68-staging.authkit.app`
- Checked on 2026-11-10:
  - The domain's `/.well-known/oauth-authorization-server` lists a
    `registration_endpoint` (Dynamic Client Registration on),
    `client_id_metadata_document_supported: true` and `S256` PKCE.
  - JWKS is at `/oauth2/jwks`.
  - The redirect URI `http://localhost:8787/cloud/sign-in/callback` is
    accepted.

**Cloudflare values** (not secret):

- Account ID: `4a55d0dde9e497db01f1a934536c4eef`, set as `account_id` in
  `wrangler.jsonc`.
- `gorenku.com` is in this account, so `app.gorenku.com` is created as a Worker
  custom domain on the first deploy.

**Measured on Urban Basilica:**

- Project database: 2.3 MB.
- Project files: 546 files, 819 MB.
- Temporary files: 6,138 files, 3.75 GB.
- One CLI command peaks at about 340 MB of memory.

## Architecture Shape Gate

**Owners.**

- `packages/sandbox` owns everything that runs inside the container: process
  startup, the Saver, the cloud agent tools and the MCP web connection.
- `packages/front-door` owns everything at Cloudflare's edge: sign-in, routing,
  the per-person Durable Object, the storage API, links, retention and the front
  door pages.
- Existing packages change only at their composition roots and through narrow,
  explicit options:
  - Studio's `edition` option and background header;
  - Codex's panel state persistence and media delivery;
  - the release tooling's `linux-x64` target.

**Planned files.**

```text
packages/sandbox/
  container/Dockerfile                 linux-x64 product + studio-skills release + ffmpeg
  src/main.ts                          thin entry: run restore, then start the three processes
  src/processes/
    studio-process.ts                  startMovieStudioServer({ host: '0.0.0.0', port: 5173, edition: 'cloud' })
    mcp-process.ts                     createCodexServer(...) + registerCloudAgentTools(...) on a Streamable HTTP server, port 5180
    control-process.ts                 internal control endpoints for the Durable Object, port 5190
  src/saver/
    storage-client.ts                  fetch() client for the front door's internal storage API; the only network code in the Saver
    database-copy.ts                   SQLite backup command via better-sqlite3, then gzip
    file-scan.ts                       project files and temporary files, with path/size/mtime/hash
    save-cycle.ts                      one cycle: scan, upload missing stored files, copy database, upload file list, record save, mirror temp files
    restore.ts                         start steps: latest save, then database, project files, temporary files and settings, with hash checks
    settings-archive.ts                the Renku settings folder as one small archive per account
  src/agent-tools/
    register-cloud-agent-tools.ts      thin: registers the five tools
    guide-tool.ts                      renku_guide: reads the bundled studio-skills release
    command-tool.ts                    renku_command: validates input, writes tmp files, starts or resumes a run
    command-runs.ts                    child-process runs of the `renku` binary (argv, no shell), 45 s wait, run ids
    refused-commands.ts                the cloud-refused command families, with reasons
    upload-tool.ts                     renku_upload: signed upload link, or fetch from a URL into tmp/uploads/
    download-tool.ts                   renku_download: signed download links for saved stored files
    view-tool.ts                       renku_view: image previews (sharp), video frames (ffmpeg)
  src/activity/
    busy-state.ts                      whether a command run or save is in progress, for the control endpoint

packages/front-door/
  wrangler.jsonc                       R2 bucket, Durable Object with container, secrets, cron
  src/index.ts                         thin Worker entry: route table only
  src/routes/
    studio-proxy.ts                    signed-in browser traffic to the sandbox, port 5173
    mcp-proxy.ts                       bearer-token agent traffic to the sandbox, port 5180
    sign-in.ts                         WorkOS AuthKit browser sign-in and session cookie
    oauth-metadata.ts                  protected-resource metadata pointing MCP clients at AuthKit
    cloud-pages.ts                     /cloud/waking, /cloud/history, /cloud/status
    links.ts                           /cloud/links/*: signed upload, download and panel-video links
  src/sandbox-object/
    renku-sandbox.ts                   the Durable Object: one per account; start, ready, idle alarm, final save, stop
    activity.ts                        activity accounting, ignoring responses marked background
  src/storage/
    storage-api.ts                     internal API the sandbox reaches through outbound handling; scoped to accounts/<id>/
    saves.ts                           record a save with compare-and-swap on `latest`
    stored-files.ts                    put-if-absent, multipart for large files, ranged reads
    retention.ts                       cron: prune saves, delete unreferenced stored files, expire temporary files
  src/accounts/
    invites.ts                         the invite list
    accounts.ts                        WorkOS user id to Renku account id
  scripts/import-local-project.ts      operator script: upload a local project folder as a first save
```

**Rules.**

- `index.ts` and `main.ts` contain routing and startup only.
- No route handler holds storage, lifecycle or account logic. Each calls one
  module in `storage/`, `sandbox-object/` or `accounts/`.
- Each agent tool lives in its own file. `register-cloud-agent-tools.ts` only
  registers them.
- The command-refusal list lives only in `refused-commands.ts`.
- No module in `packages/sandbox` holds a storage, provider or sign-in secret.
- Only `packages/front-door` uses Cloudflare runtime APIs, `jose` or `aws4fetch`.
- Core, Studio, CLI, Codex and Engines never import either new package.

**Forbidden:**

- a shell invocation in `command-runs.ts`;
- any `renku_command` input field beyond the contract;
- running agent-supplied code of any kind;
- storage keys or provider keys in the container's environment;
- a generic "cloud utils" module;
- Studio or Codex code that branches on Cloudflare details. They see only their
  explicit options (`edition`, a `PanelMediaDelivery`, a panel state folder).

**Stop and revise if:**

- the Durable Object class starts handling routes, storage or accounts directly;
- `storage-api.ts` gains per-route business branches;
- the Saver needs a storage key;
- a Studio or Codex change needs to know it runs on Cloudflare.

## Contracts

### MCP tools (registered only by `packages/sandbox`)

- `renku_guide({ name?: string })`
  - Returns the named skill's `SKILL.md` text plus its cloud note. With no
    name, returns the list of skills with one line each.
  - Read-only.
  - Error: `SANDBOX_GUIDE_NOT_FOUND`.
- `renku_command({ args?: string[], files?: Record<string, string>, runId?: string })`
  - Either `args` (with optional `files`) or `runId`, never both.
  - Each key in `files` is a project-relative path under `tmp/`, and its value
    is UTF-8 text. Total size is limited to 5 MB.
  - Runs the bundled `renku` binary with `args`, without a shell, in the person's
    storage root, with a 45-second wait.
  - Returns `{ status: 'completed', exitCode, stdout, stderr }` or
    `{ status: 'running', runId }`. Output is limited to 100,000 characters.
  - Labelled as changing the project.
  - Errors: `SANDBOX_COMMAND_INPUT_INVALID`, `SANDBOX_COMMAND_NOT_AVAILABLE`
    (refused family, with the reason), `SANDBOX_COMMAND_FILE_OUTSIDE_TMP`,
    `SANDBOX_COMMAND_OUTPUT_TOO_LARGE` (suggests a narrower command),
    `SANDBOX_COMMAND_RUN_NOT_FOUND` and `SANDBOX_COMMAND_RUN_LOST` (the sandbox
    restarted during the run).
- `renku_upload({ fileName: string, size: number } | { fromUrl: string })`
  - Returns `{ uploadUrl?: string, path: 'tmp/uploads/<name>' }`.
  - For a local file, the agent sends it with `curl -T`. Pending uploads are
    pulled into `tmp/uploads/` before the next `renku_command`. A `fromUrl` is
    fetched by the sandbox directly.
  - Accepts ChatGPT file inputs through `openai/fileParams`.
  - Labelled as changing the project.
  - Errors: `SANDBOX_UPLOAD_INVALID`, `SANDBOX_UPLOAD_FETCH_FAILED` and
    `SANDBOX_UPLOAD_TOO_LARGE` (over 5 GB).
- `renku_download({ paths: string[] })`
  - Returns `{ links: [{ path, url, expiresAt }] }`. Links are valid for one
    hour.
  - Files not yet in storage are uploaded first.
  - Read-only.
  - Error: `SANDBOX_DOWNLOAD_NOT_FOUND`.
- `renku_view({ paths: string[], videoTimes?: number[] })`
  - Returns image content: previews up to 1,024 pixels on the long edge, at
    most 8 per call.
  - Read-only.
  - Errors: `SANDBOX_VIEW_NOT_FOUND` and `SANDBOX_VIEW_UNSUPPORTED`.

### Front door routes (`app.gorenku.com`)

| Route | Purpose |
|---|---|
| `/mcp` | Agent traffic. Requires an AuthKit bearer token; forwarded to sandbox port 5180. |
| `/.well-known/oauth-protected-resource` | Points MCP clients at AuthKit for sign-in. |
| `/cloud/sign-in`, `/cloud/sign-in/callback`, `/cloud/sign-out` | Browser sign-in. |
| `/cloud/waking` | Page shown while the sandbox starts. |
| `/cloud/status` | Sandbox state, last save time and whether saving is failing. |
| `/cloud/history` (GET), `/cloud/history/restore` (POST) | List of kept saves, and going back to one. |
| `/cloud/links/upload/<token>` (PUT) | Signed upload links. |
| `/cloud/links/download/<token>` (GET) | Signed download links. |
| `/cloud/links/media/<token>` (GET) | Signed panel video links. |
| Everything else | Signed-in browser traffic, forwarded unchanged to Studio on port 5173. |

### Internal storage API

Reachable only from an account's own sandbox, through Cloudflare's outbound
request handling to the host `storage.renku.internal`. Every key is prefixed with
`accounts/<accountId>/`.

| Endpoint | What it does |
|---|---|
| `HEAD`, `GET`, `PUT /projects/<projectId>/stored-files/<hash>` | Put if absent. GET supports `Range`. |
| `POST …/stored-files/<hash>/uploads`, `PUT …/parts/<n>`, `POST …/complete` | Multipart upload for files over 64 MB. |
| `PUT /projects/<projectId>/saves/<saveId>/database`, `…/file-list` | Upload a save's database copy and file list. |
| `POST /projects/<projectId>/saves/<saveId>/record` | Body `{ expectedLatest }`. Compare-and-swap on `latest`. Conflict: `FRONT_DOOR_SAVE_LATEST_CHANGED`. |
| `GET /projects/<projectId>/saves/latest`, `GET /projects/<projectId>/saves` | Latest save, and the list of saves. |
| `PUT`, `DELETE`, `GET /projects/<projectId>/temporary-files/<path>` | Temporary file mirror. |
| `PUT`, `GET /settings` | The account's settings archive. |
| `GET /projects` | The account's projects. |

### Other contracts

- **Bucket layout:** as on the storage page, with `projects/<projectId>/`
  under each account and `saves/<saveId>/` named by UTC time.
- **Studio:**
  - `startMovieStudioServer` options gain `edition: StudioEdition`, with
    `type StudioEdition = 'local' | 'cloud'`. The bootstrap response includes
    it.
  - The coordination poll and heartbeat responses set
    `X-Renku-Activity: background`.
  - New Studio component `CloudStatusBanner`, shown only when `edition` is
    `cloud`. It reads `/cloud/status` and shows "Studio is asleep — click to
    wake" or "Not saved since <time>".
- **Codex package:**
  - `CodexServerOptions` gains `panelStateFolder` (resolved per project to
    `tmp/operations/panel-sessions/`) and `panelMediaDelivery: PanelMediaDelivery`.
  - `PanelMediaDelivery` is `{ deliver(file): Promise<ReadResourceResult | { url: string }>; resourceDomains: string[] }`.
  - The local edition uses `createResourceBlobMediaDelivery()`, which is
    today's behavior. The sandbox supplies a link delivery for videos over
    8 MB.
- **Durable Object:** class `RenkuSandbox`, one per account. Instance type
  `standard-1`; the slice 1 measurement confirms or changes this. Inactivity
  rule: 15 minutes without counted activity and no busy state, then a final
  save, then stop.
- **Spend limits** (front door, `src/sandbox-object/spend-limits.ts` and
  `src/storage/quota.ts`):
  - container `max_instances: 2`;
  - `DAILY_AWAKE_HOURS_PER_ACCOUNT = 10`: once reached, a final save and sleep,
    and waking is refused until 00:00 UTC with
    `FRONT_DOOR_DAILY_HOURS_REACHED`;
  - `STORAGE_QUOTA_BYTES_PER_ACCOUNT = 50 GB`: uploads beyond it fail with
    `FRONT_DOOR_STORAGE_QUOTA_REACHED`;
  - Worker `limits.cpu_ms` set in `wrangler.jsonc`;
  - `CLOUD_PAUSED` var: when `true`, sandboxes don't start and a "paused" page
    is shown.
- **Diagnostics:** `SANDBOX_*` in `packages/sandbox` and `FRONT_DOOR_*` in
  `packages/front-door`, through `@gorenku/studio-diagnostics`.
- **Release:** a new product target, `linux-x64`, built by the existing release
  tooling for the container image only.
- **studio-skills repository:**
  - `.codex-plugin-cloud/plugin.json` and `.claude-plugin-cloud/plugin.json`
    (plugin name `renku-cloud`), with MCP settings in `cloud.mcp.json`:
    `{ "type": "http", "url": "https://app.gorenku.com/mcp" }`.
  - A cloud note in every `SKILL.md`.
  - A cloud section in `fal-ai-media-provider`.

## Implementation Slices

**1. Linux build and a sandbox that boots.**

- Add `linux-x64` to the release tooling.
- Add the Dockerfile, `main.ts`, the Studio process and the MCP process, with
  today's 34 tools over Streamable HTTP.
- Add a minimal front door with a Durable Object that starts the container and
  forwards traffic. It runs locally with `wrangler dev` and Docker only. Nothing
  is public until slice 2 adds sign-in, so no Cloudflare Access is needed. There
  is no storage yet.
- Measure memory with Studio, MCP and one command running, plus cold start.
  Choose the instance type and record the numbers.
- **Exit:** Studio opens through the local Worker, and Codex connects to the
  local `/mcp`.
- **Built 2026-11-10.** The image holds the official Linux Node executable and
  one production Linux deploy of `@gorenku/studio-sandbox`, which already
  carries the `renku` CLI, Studio, Codex, Core and Engines, so the CLI is not
  copied twice. `CONTAINER_IMAGE_TARGET` (`linux-x64`) in
  `scripts/release/release-targets.mjs` stays out of `RELEASE_TARGETS`.
  `packages/sandbox/scripts/assemble-image-context.mjs` assembles the Docker
  build folder in `release/sandbox-image/`. The Codex server options and the
  Studio product layout moved to the CLI's `./runtime-composition` entrypoint
  so the local CLI and the sandbox compose them the same way.
- **Measured locally (Docker on an arm64 Mac, amd64 emulation):** image 963 MB;
  cold start through the front door 2.0 s; memory 275 MB idle and 470 MB with
  a CLI command running. `standard-1` (4 GiB memory, 8 GB disk) is kept:
  memory would fit `basic`, but Urban Basilica's 4.6 GB of files need the disk.

**2. Sign-in.**

- AuthKit browser sign-in with a session cookie.
- AuthKit tokens for `/mcp`, protected-resource metadata, the invite list and
  account mapping.
- First public deploy to `app.gorenku.com`, with sign-in required for every route.
- **Exit:** Codex and Claude Code connect with their normal sign-in flow, and
  an uninvited email is refused.

**3. Storage API.**

- `storage-api.ts`, `stored-files.ts` and `saves.ts` on the R2 binding,
  including multipart and the compare-and-swap on `latest`.
- Per-account prefix enforcement.
- Tests with the Workers test pool.
- **Exit:** a racing `record` gets `FRONT_DOOR_SAVE_LATEST_CHANGED`, and
  another account's prefix is unreachable.

**4. Saver.**

- `database-copy.ts`, `file-scan.ts`, `save-cycle.ts` (every 2 minutes while
  anything changed), `restore.ts` and `settings-archive.ts`.
- Control endpoints: `ready`, `busy` and `save`.
- The Durable Object's idle alarm, with a final save before stopping.
- **Exit:**
  - Urban Basilica restores with all 546 hashes checked.
  - A sandbox killed in the middle of a cycle restores to the previous save.
  - Restore time is recorded.

**5. Activity and sleep.**

- Studio's `X-Renku-Activity: background` header, and activity accounting in
  `activity.ts`.
- The `/cloud/waking` page, `/cloud/status`, and `CloudStatusBanner` in Studio,
  using shadcn components.
- Spend limits: `max_instances`, the daily awake-hours limit, the storage
  quota, the CPU limit and the `CLOUD_PAUSED` switch.
- **Exit:**
  - An open idle tab lets the sandbox sleep after 15 minutes, and a click wakes
    it.
  - Each spend limit is tested: a third sandbox doesn't start, an account over
    its daily hours gets the refusal, and an upload over quota is refused.

**6. Codex server for the web.**

- Panel and review state persisted to files with a 24-hour expiry, in both
  editions.
- `PanelMediaDelivery`, with the link delivery and CSP `resourceDomains` in the
  cloud.
- Confirm the `codex-mcp-client` gate over the web connection.
- **Exit:**
  - A casting board opened before a sleep still answers after waking.
  - A previs video plays in a Codex panel.
  - Local panels behave as before.

**7. Cloud agent tools.**

- The five tools, the refusal list, runs with ids and the output cap.
- Pending-upload pull before each command, signed links, previews and frames.
- **Exit:**
  - Refused commands return `SANDBOX_COMMAND_NOT_AVAILABLE`.
  - `;` inside an argument is passed through as text.
  - A file outside `tmp/` is rejected.
  - A long import returns a run id, then a result.

**8. History, retention and the import script.**

- `/cloud/history` and its restore.
- The `retention.ts` cron: every save for 48 hours, then the last save of each
  hour for 30 days. Stored files are deleted only when no kept save lists them,
  and temporary files expire after 7 days.
- `import-local-project.ts`.
- **Exit:** Urban Basilica imported from this computer, and a restore from
  history works and can itself be undone.

**9. Skills and the Renku Cloud plugin** (studio-skills repository).

- Cloud plugin manifests and `cloud.mcp.json`.
- A cloud note in each skill.
- The fal.ai cloud generation section: approved request, then fal.ai's MCP
  server, then `renku_upload` with `fromUrl`, then `renku_command media import`.
- Bundle the studio-skills release into the image for `renku_guide`.
- **Exit:** the plugin installs in Codex and Claude Code, with no local program.

**10. End-to-end milestone.**

On this computer, with nothing Renku-specific installed for the cloud:

- open Studio at the cloud address;
- add the Renku Cloud plugin to Codex;
- run casting-director on Urban Basilica, including one fal.ai image imported
  by link;
- watch Studio refresh on its own;
- check that `renku studio current` follows your clicks;
- let the sandbox sleep and wake;
- go back to an earlier save.

Record the results in the ADR.

## Tests And Guardrails

**Behavior.**

- **Saver:** cycle atomicity (no `latest` change until every piece is
  uploaded), restore with a hash mismatch (stops, offers the previous save),
  settings round trip.
- **Storage API:** prefix isolation, put-if-absent, multipart, compare-and-swap
  conflict.
- **Agent tools:** argument passing without a shell, refusals, `tmp/`-only
  files, output cap, run id resume and lost run, upload pull, view limits.
- **Front door:** activity accounting ignores background responses. `/mcp`
  without a valid token returns 401, and so does a request for another
  account's sandbox.
- **Codex:** persisted panel state survives a server restart and expires after
  24 hours. Media delivery returns blobs locally and links in the cloud.
- **Studio:** `CloudStatusBanner` renders only for `edition: 'cloud'`, and the
  background header is set only on the poll and heartbeat routes.

**Architecture,** import boundaries only:

- Only `packages/front-door` uses Cloudflare runtime APIs, `jose` or `aws4fetch`.
- No package imports `packages/sandbox` or `packages/front-door`.
- `packages/sandbox` network code lives only in `saver/storage-client.ts`,
  `agent-tools/upload-tool.ts` and `agent-tools/download-tool.ts`.
- No production file in `packages/sandbox` starts a child process through a
  shell: `shell: true`, `exec` or `execSync`. This is a capability scan across the
  package, not tied to one file name.

## Documentation

- ADR `docs/decisions/0134-run-the-cloud-edition-as-one-sandbox-per-person.md`.
  It records the settled direction, storage through the front door, the agent
  tools, the cloud plugin, and the slice 1 and slice 10 measurements.
- `docs/architecture/cloud-edition.md`: the packages, routes, storage API, Saver,
  lifecycle and refusal list.
- `docs/operations/cloud-deploy.md`: wrangler environments, secrets, invites,
  and running the import script.
- `docs/operations/distribution-and-release.md`: the `linux-x64` target.
- `docs/architecture/layers-of-responsibility.md`: the two new packages.
- `docs/architecture/architecture-test-registry.md`: the new import boundaries.
- In the studio-skills repository: its README and release notes, for the cloud
  plugin.

## Final Verification

- `pnpm build`, `pnpm test`, `pnpm lint` and `pnpm check`, plus the
  front-door Workers tests and the sandbox tests.
- `wrangler deploy` to a staging environment, then the slice 10 milestone on
  staging.
- Local edition walk-through: Codex panels (casting board, generation review,
  previs video) behave as before, and panel state now survives a Codex
  restart.
- Architecture shape review:
  - inspect `git diff --stat` in both repositories;
  - inspect `index.ts`, `main.ts`, `renku-sandbox.ts`, `storage-api.ts` and
    `command-tool.ts` for size and branching;
  - confirm no secrets in the container environment;
  - confirm no shell use;
  - confirm no Cloudflare details in Studio or Codex.

## Completion Checklist

### Review Area

- [x] Decisions 1–6 approved by the user (2026-11-10).
- [x] New dependencies approved before installation, and installed with
      `sfw pnpm add` only in `packages/front-door`.
- [x] The final module shape matches the Architecture Shape Gate, with the
      additions listed in Build Notes. No god file, cloud utils module or broad
      dispatcher was added.
- [x] Plan 0255 updated for storage through the front door, in the same change.

### Architecture And Contracts

- [x] The five MCP tools match the contract, with the `file` and
      `"<skill>/<path>"` additions in Build Notes.
- [x] `renku_command` runs without a shell and refuses the listed families with
      structured errors.
- [x] No storage, provider or sign-in secret reaches the container.
- [x] Studio's `edition` option and background header added. No Cloudflare
      knowledge in Studio.
- [x] Codex's `panelStateFolder` and `PanelMediaDelivery` added. Local behavior
      is the same except for the documented panel state persistence.
- [x] `SANDBOX_*` and `FRONT_DOOR_*` diagnostics are structured, with
      suggestions.

### Implementation Slices

- [x] 1. Linux build and a booting sandbox. Measurements recorded and instance
      type chosen.
- [x] 2. AuthKit sign-in for browser and agents, plus the invite list
      (checked with a local AuthKit test double; real sign-in pending).
- [x] 3. Storage API with prefix isolation, multipart and compare-and-swap.
- [x] 4. Saver: cycle, restore, settings archive, idle final save.
- [x] 5. Activity accounting, waking page, status, `CloudStatusBanner`, and the
      spend limits (max instances, daily awake hours, storage quota, CPU limit,
      pause switch). `max_instances` is enforced only in production.
- [x] 6. Codex panel state persistence, media links, gate check over the web.
- [x] 7. The five agent tools with refusals, run ids and limits.
- [x] 8. History page and restore, retention cron, import script.
- [x] 9. Renku Cloud plugin, cloud notes, fal.ai cloud section, skills bundled
      into the image.
- [ ] 10. End-to-end milestone recorded. Local part done (see Build Notes);
      the deployed milestone needs the user.

### Tests And Guardrails

- [x] Behavior tests listed above pass.
- [x] Import-boundary tests and the package-wide no-shell scan added. No test
      lists internal function names.

### Documentation

- [x] ADR 0134, `cloud-edition.md` and `cloud-deploy.md` written.
- [x] Release, layers and test-registry docs updated.
- [x] studio-skills README updated (release notes come with its next release).

### Final Verification

- [x] Root checks and package tests pass (`pnpm check`, `pnpm test`).
- [ ] Staging milestone passes (needs the first deploy).
- [ ] Local edition walk-through done. Covered by the Codex, CLI and Studio
      test suites; a hands-on Codex walk-through is still the user's.
- [x] Diffs reviewed in both repositories. Large files inspected. No checklist
      item satisfied by accepting unreviewable code.
