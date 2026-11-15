# 0261 Renku Cloud Without Containers

Status: approved (decisions D1–D4 approved by the user on 2026-11-14)
Date: 2026-11-14

## Review Attention

- **Direction change, decided by the user on 14 November.** Renku Cloud stops
  running a container per person. Core's code executes inside Cloudflare
  Durable Objects: one `ProjectObject` per project and one `AccountObject` per
  account. Each object owns an embedded SQLite database that Core queries
  in-process and synchronously, through Drizzle's `durable-sqlite` driver. File
  contents are immutable R2 blobs. The local edition keeps working on the
  person's own disk with the same Core.
- **Supersedes** ADR 0134 (one sandbox per person) and plan 0260 / ADR 0139
  (files on demand, commit 0b61d673). Implemented plans 0256 and 0258 stay as
  the record; their agent tools, batches, links, receipts, list forms and
  panel work are kept and re-homed (see Keep).
- **Two new Core contracts** that both editions implement:
  - `ProjectFileStore`: every project file access goes through it. Local:
    Node `fs` on the project folder, behaving exactly as today. Cloud: a file
    index table (`project_file`) in the project's SQLite plus immutable R2
    blobs whose SHA-256 is recorded in the index.
  - `ProjectDatabaseHost`: opening, migrating and backing up a project
    database. Local: `better-sqlite3`, Drizzle Kit, file backups (today).
    Cloud: Drizzle's Durable Object SQLite driver, bundled migrations,
    Durable Object point-in-time restore.
- **One new rule in both editions:** file *contents* are never read or
  written inside a database transaction. File *metadata* operations (exists,
  size, list, move, copy, remove, fingerprint of an existing file) may be.
  The commands that accept a path outside the project locally (Final Draft
  import, supporting materials, voice files, face masks, reference images)
  bring those bytes in through `importExternal` before their transaction.
  Media import takes Project paths only, so its copy and fingerprint stay
  inside its transaction as metadata operations. The store refuses content calls inside a transaction with
  `CORE_PROJECT_FILE_CONTENT_IN_TRANSACTION`. In the cloud, `importExternal`
  is refused with `CORE_PROJECT_FILE_EXTERNAL_SOURCE_UNAVAILABLE` (upload
  first), which is today's cloud behavior for laptop paths.
- **Studio file delivery changes shape in the cloud:** the project route
  answers with an internal `Renku-Stored-Object` header and the front-door
  Worker streams the blob from R2 (Range, ETag = SHA-256). One browser
  request; the object never streams bytes.
- **Package rename:** `packages/front-door` becomes `packages/cloud`
  (`@gorenku/studio-cloud`): the whole cloud runtime (front door, Durable
  Objects, R2 file store, MCP tools, Studio API host). No alias.
- **Deleted:** `packages/sandbox`, every container, sandbox, file-view,
  restore and Saver path in the front door, Core's `cloud-saves` module, the
  container application, its images, the sandbox Durable Object class and
  its storage on Cloudflare, and the old R2 project data (only the sample
  film's two copies, 865 MB). Each Cloudflare deletion is confirmed by the
  user before it runs.
- **Decisions, approved by the user on 2026-11-14:**
  - D1: history through Durable Object point-in-time restore (30 days,
    rewind and undo), not our own saves.
  - D2: the sample film's blobs shared from `sample-film/<version>/blobs/`,
    not copied per account.
  - D3: from the plan 0260 code (commit 0b61d673), keep Core's computer sign-in
    (`renku cloud sign-in`, token refresh) and the sample film's delivery
    split; discard the file view, mounts, layered Saver and `cloud-saves`.
  - D4: delete the existing cloud data only after the new edition works.
- **Slice 0 ran on Cloudflare on 2026-11-14** (see Slice 0 Results). It
  passed its timing criteria. It also found three refusals by the platform
  that change the plan:
  - Core's schema generation moves from `PRAGMA user_version` to a one-row
    table, in both editions.
  - The cloud never replays old migrations: projects arrive at the current
    schema, and new and sample projects start from a template made by the
    cloud build. Migrations newer than the template are tested in a Durable
    Object.
  - Core's JSON validators cannot compile at runtime.
- **Decisions after slice 0, approved by the user on 2026-11-14:**
  - D5: for files over 95 MB, `renku_upload` also takes `sha256`, which the
    agent computes on the person's computer. The presigned URL is signed
    with it, R2 refuses mismatched bytes, and nothing is read back. This
    changes the `renku_upload` contract.
  - D6: Core's validators are generated ahead of time with Ajv's standalone
    mode, as committed generated files outside `src/` (like Drizzle Kit
    migrations). A test fails when a schema changes without regenerating.
- **Decision during slice 6, by the user on 2026-11-14:**
  - D7: no Cloudflare Stream and no Media Transformations, because they need
    a plan upgrade the user will not buy. `renku_view` on a video answers
    with a one-hour download link and a note to take frames on the person's
    computer (ffmpeg). Renku stores and serves; the agent does media work on
    its own computer. Image previews and the panels' reference thumbnails
    use Cloudflare Images (binding `IMAGES`), which must be turned on in the
    account; whether its transformations page asks for a plan upgrade is
    still being checked by the user.
  - Also decided: the cloud package depends on `@gorenku/studio-codex`
    directly and imports Codex's contracts from it.
- **Checks only the real cloud can answer** (slice 0, before the refactor):
  Durable Object cold start with Core loaded, SQLite `PRAGMA` support
  (`user_version`, `foreign_keys`), and end-to-end Studio timings. Each has a
  named fallback.

## Summary

The container design made every visit cold-boot a computer whose disk was
empty, then bridge cloud storage to Renku's local-disk code. Measured on 14
November: 8 s to start, then a 301 s freeze when SQLite's first file lookup
waited on a network folder.

Renku is a database, files, Studio and agent tools; the agent does all real
work on the person's computer. So in the cloud:

- each project's database is the SQLite storage of that project's Durable
  Object, and Core's code executes inside that object, so every SQL
  statement is an in-process function call, not a network request;
- each file's metadata is a row in the same SQLite; its bytes are an
  immutable R2 blob whose key is recorded in that row;
- bytes reach the browser and the agent through the front-door Worker or
  presigned R2 URLs, never through the object;
- nothing is booted, restored or mounted; an evicted object costs nothing.

## Context

- Measurements on 14 November (this plan's evidence, details below): a timed
  cold wake of the deployed sandbox; Core's file and database calls per Studio
  request and per agent command on a copy of Urban Basilica (546 files,
  827 MB without `tmp/`); bundle sizes; R2 latency from our own Worker logs.
- Decisions: ADR 0134 (superseded here), ADR 0137 (agent tools; kept),
  `docs/decisions/0003-use-better-sqlite3-with-async-storage-boundary.md`.
- Earlier designs: plan 0255 (`ProjectFileStore` idea; this plan replaces it),
  plans 0256 and 0258 (implemented; kept as record).
- Architecture rules: `AGENTS.md` (Core owns domain rules; Drizzle Kit
  migrations; no shims; structured diagnostics), `docs/architecture/
  reference/drizzle-migrations.md`,
  `docs/architecture/layers-of-responsibility.md`.
- Cloudflare facts used: Durable Object SQLite is synchronous with
  `transactionSync`; `sql.exec()` cannot run `BEGIN`/`SAVEPOINT`; PRAGMA
  support is not documented; 30-day point-in-time restore; 10 GB per object;
  30 s CPU per request (raisable to 5 min); 1,000 requests/s per object soft
  limit; Drizzle 0.45.2 ships `drizzle-orm/durable-sqlite` with a migrator.

## Measurements

### Studio, one walk through Urban Basilica (193 requests)

Library, project, Cast, a cast member, Locations, a location, Visual
Language, Screenplay, a scene, its Generations tab.

| Request | SQL statements | Project file calls | Kinds |
| --- | ---: | ---: | --- |
| Project open (`GET /projects/:project`) | 47 | 6 | 5 metadata, 1 list |
| Beat gallery | 122 | 1 | metadata |
| Production path | 112 | 1 | metadata |
| Studio events, current | 26 | 1 | metadata |
| Cast continuity | 28 | 1 | metadata |
| One image (`asset-files/:id`) | 4 | 11 | 9 metadata, 2 content reads |
| Whole walk | 1,522 (49 ms total) | 147 | 0 inside a transaction |

### Agent commands (each a separate `renku` process today)

| Command | SQL | File calls | Inside a transaction |
| --- | ---: | ---: | --- |
| `info show` | 33 | 3 | 0 |
| `cast list` | 5 | 2 | 0 |
| `screenplay show` | 15 | 3 | 0 |
| `generation context` (storyboard) | 90 | 16 | 0 |
| `media import` (cast profile) | 23 | 8 | 6: stat, exists, mkdir, copy, stat, read (fingerprint) |
| `inspiration rename` | 72 (35 writes) | 13 | 9: lstat ×8, rename |

Each command also pays about 0.5–0.8 s of process start locally.

### Code inventory

- Core project-file code: 62 modules, 179 file calls, 103 synchronous.
  Metadata dominates (84), then folder (26), content read (26), write (18),
  delete (16), move (9).
- Content reads in project code: 8 modules (job output import, review and
  prompt files, fingerprinting, Previs sources and playback and registration,
  Final Draft source).
- Database: 47 transactions in 42 modules, all through Drizzle
  `session.db.transaction`; one raw `better-sqlite3` call outside the
  database lifecycle; 4 `behavior: 'immediate'` transactions.
- App-level state Core keeps in files: settings document, default models,
  Studio events and focus, star note, codex panel state, MCP sessions,
  current project (needed in the cloud); installation, update, telemetry,
  credentials, Codex permissions (local only).
- Node-only code: `child_process` in the migrator, update, sample film
  unpack, "open containing folder"; `node:module` in the migrator; home-folder
  config paths; `sharp` for panel reference thumbnails; `playwright-core` for
  staging recording (local only).
- Bundles (minified / gzip): Core 1.10 / 0.30 MB; Studio server 1.18 /
  0.32 MB; the full CLI 7.66 / 1.24 MB (provider SDKs included). Workers allow
  10 MB compressed.

### Cloud latency (our own logs)

- Worker to R2, small objects: 70–135 ms (file list 9 KB, settings 3 KB);
  stored files 62–220 ms, median about 160 ms.
- SQLite locally: 0.03 ms per statement (1,522 statements in 49 ms).

### What this means

- **Core must execute inside the object that owns the database.** The beat
  gallery's 122 statements as Worker → object calls (1–50 ms each,
  estimated) would take 0.1–6.1 s; in-process they take about 4 ms.
- **File metadata must be SQL, not R2.** `generation context`'s 16 checks as
  R2 calls (62–220 ms each, measured) would add 1.0–3.5 s; as index rows they
  cost microseconds.
- **R2 is only for bytes.** Studio images and videos are streamed from R2 by
  the front-door Worker after the project object resolves the path; Core
  never streams them.
- **Expected cloud times (estimated, replaced by slice 0 measurements):** a
  Studio request or agent command about 15–105 ms while the object is in
  memory (client round trip 10–40 ms, Worker 1–10 ms, object call 1–50 ms,
  SQL a few ms); a cold start adds 50–300 ms; an image's first view
  75–320 ms. Today every local agent command pays 0.5–0.8 s of process start.

## Slice 0 Results

Run on 2026-11-14 with the `renku-spike` Worker
(`renku-spike.kkaratal.workers.dev`), from Madrid; the Worker and the object
were both in Madrid. One ProjectObject held Urban Basilica's 55 tables and
823 rows (2.3 MB). It ran Core's real readers from source, with three things
swapped in for the spike:

- the database store, replaced by Drizzle `durable-sqlite`;
- `node:fs`, answered from the real file list;
- Ajv, replaced by validators that accept everything, so the timings leave
  out validation.

| Check | Pass | Result |
| --- | --- | --- |
| Cold project open | < 1 s | 155, 339, 160 ms (object rebuilt; the isolate stayed loaded) |
| Warm project open / beat gallery / `generation context` | < 100 ms | 49 / 86 / 76 ms per request; Core's own work 9 / 39 / 30 ms |
| Statements per request | — | 27 / 120 / 88 |
| Worker → object call | record | ≈ 7 ms (fastest samples) |
| R2 get, 2.6 MB, from the object | record | 93 ms |
| SHA-256 while streaming from R2 | record | 33.5 MB/s (256 MB in 7.7 s) |
| `PRAGMA user_version` | readable, writable | refused (`SQLITE_AUTH`) |
| `PRAGMA foreign_keys` | on, enforced | on by default, enforced; `defer_foreign_keys`, `pragma_foreign_key_check`, `pragma_quick_check` work |
| Core's 102 migrations on an empty object | — | 83 refused: `PRAGMA user_version` (81), `CREATE TEMP TABLE` (23), and 2 over the compound-SELECT limit |
| Ajv | — | refused: Workers forbids runtime code generation |
| `renku_view` (Images) | works | not run in the spike; Media Transformations dropped by D7; Images checked on Cloudflare after deploy |

Consequences, built into the slices below:

- **Schema generation table.** A new migration creates a one-row
  `project_store_schema` table holding the schema generation. Core's
  compatibility check reads it in both editions. Later migrations update that
  row instead of setting `PRAGMA user_version`.
- **No replay of old migrations.**
  - A moved-in project is at the current schema already
    (`renku cloud upload` migrates it first) and carries its
    `__drizzle_migrations` rows.
  - New projects and the sample film start from
    `project-template.json`, which the cloud build makes by migrating an
    empty database locally and exporting its rows.
  - A migration test applies every migration newer than the template inside
    a Durable Object under `wrangler dev`, so a migration the cloud refuses
    fails before release.
- **Validators** are produced ahead of time (D6).
- **Large uploads** avoid reading bytes back (D5).

## Slice 1 Results

Built 2026-11-14 (uncommitted at the time of writing). Every Core module that
touches Project files goes through `ProjectFileStore`; 144 files changed,
about 900 lines fewer. Checks: Core 1,054 unit and 41 integration tests, CLI
263, Studio server 185, lint and architecture checks pass; a smoke read of
Urban Basilica through Core's built output gives the project shell, beat
gallery, `generation context`, library and an image file.

Deliberate local behavior changes:

- No Project path may pass through a symbolic link, on any operation; a
  folder listing that meets one is refused (only tmp cleanup skips links and
  removes them without following). Before, about half the call sites checked.
  Link refusals now report `CORE_PROJECT_FILE_PATH_INVALID`.
- Files from outside the Project (Final Draft import, `fdx update --source`,
  supporting materials) are copied into `tmp/imports/` before any
  transaction and read from there; a missing, non-regular or
  changed-while-copying outside file reports
  `CORE_PROJECT_FILE_EXTERNAL_SOURCE_INVALID`. Supporting-material uploads no
  longer use the operating system's temporary folder.
- Temporary file names carry a random token, so concurrent operations never
  share a temporary path.
- Replacing a file keeps its permissions.
- Small changes: a permission error on an untracked reference stops the
  command; a trash move onto an existing path fails instead of overwriting;
  the Final Draft hard-link refusal is gone (writes replace files whole).

Left for later slices: `generation execute`/`recover` still write downloads
into a Project folder with `node:fs` (local only; the cloud refuses those
commands); the static check that only the local implementations import
`node:fs` lands with slice 3, when account state has moved too.

## Slices 2 and 3 Results

Built 2026-11-14.

- Slice 2: `CoreHost` with `ProjectDatabaseHost` (`openProject`,
  `createProject`, `migrateProject`); validators generated ahead of time
  (D6); schema generation in `project_store_schema` (migration 0102,
  generation 82); `DatabaseSession.db` driver-neutral. `packages/sandbox`,
  Core `cloud-saves` and the plan 0260 `renku cloud upload` removed (D3).
- Slice 3: `CoreHost.account(options)` returns an `AccountStateStore`
  (documents `renkuConfig`, `currentProject`, `defaultModelListSource`,
  `starNote`, `personalMediaModelLibrary`, `personalModelGuide/<key>`, plus
  `studioEvents`). `ProjectDatabaseHost` gained `listProjects` and
  `deleteProject`. An import-boundary test keeps `node:fs` in the local
  implementations and the local-only modules.
- Carried into slice 4: files that ship with Renku (the visual-language
  catalog and bundled Skills) are read from disk today and must come from the
  Worker bundle in the cloud; the cloud library listing takes each Project's
  summary from the AccountObject registry instead of opening every Project.
- Carried into slice 6: Codex panel state (`codex/src/panel-sessions/`) stays
  in local files; the cloud's agent tools do not use Codex panels.

## Slice 4a Results

Built 2026-11-14, after the package rename (`packages/front-door` became
`packages/cloud`, `@gorenku/studio-cloud`, no alias): the pieces a Durable
Object needs to run Core, tested in Node with a `better-sqlite3` stand-in for
Durable Object storage and an in-memory R2 bucket.

- `CloudProjectFileStore`: `project_file` (folders as rows), `released_blob`
  and `pending_upload`. Metadata operations are SQL only (a test asserts no
  bucket call); contents are immutable blobs written with their SHA-256. It
  passes Core's unchanged `ProjectFileStore` contract suite.
- `DurableProjectDatabaseHost`: one Project per object; Drizzle
  `durable-sqlite` sessions whose `transactionSync` counts open transactions
  for `inTransaction()`; `prepare()` applies the bundled migrations newer than
  the database and refuses a newer database; `createProject` loads the
  template.
- `scripts/generate-project-database.mjs` writes, git-ignored, before dev,
  test and deploy: Core's migrations as one bundle with their schema
  generation, and an empty Project template made with Core's local lifecycle.
- Account state: AccountObject tables for documents and the Studio event log,
  and the client a ProjectObject uses by RPC; both pass Core's new
  `AccountStateStore` contract suite.
- `core-host/cloud-core-hosts.ts` composes each object kind's `CoreHost`. An
  import-boundary test keeps Core's local implementations out of the cloud
  package.
- Core: `listProjects` returns library summaries; the contract suites are
  exported for the cloud; one shared path check;
  `CORE_PROJECT_FILE_FOLDER_NOT_EMPTY` in both stores; an architecture test
  forbids Cloudflare imports in Core.
- Engines (D6 cannot cover it): provider requests are validated with an
  interpreting validator, `@cfworker/json-schema`, in both editions, as the
  user chose. Workers forbid Ajv's runtime compilation, and these schemas
  arrive as data (Skill route descriptions, recorded provider metadata), so
  they cannot be compiled ahead of time. Codes, dialect selection and error
  shapes are kept; messages are the new validator's wording.

Deviations from the plan:

- The file store is `files/cloud-project-file-store.ts`, named after its
  edition as `LocalProjectFileStore` is, not `r2-project-file-store.ts`.
- The migration bundle is generated from Core's Drizzle Kit folder for every
  build (`database/bundled-project-migrations.ts` reads it), so it cannot
  drift from Core.
- The migration tests run in the Node stand-in
  (`src/testing/sqlite-durable-storage.ts`), which enforces foreign keys and
  refuses `PRAGMA user_version`, temporary tables and transaction statements
  as Durable Object SQLite does, not inside a Durable Object under
  `wrangler dev`.

Open: the stand-in does not apply Durable Object SQLite's lower
compound-SELECT limit.

## Slices 4b and 5 Results

Built 2026-11-14. Renku Cloud runs Core inside Durable Objects instead of a
container.

- Worker: sign-in kept; a route table (`routes/studio-api-routes.ts`) sends
  each Studio API request to its object: a Project's routes to its
  ProjectObject; creation, deletion and the account routes to the
  AccountObject. Studio's web app is served from Workers static assets with
  the account's Studio API token written into the page.
- AccountObject: the Project registry (the library answers from it), the
  account state, and Project creation and deletion, forwarding Studio's own
  create request to the new ProjectObject.
- ProjectObject: its identity, `prepare()` inside `blockConcurrencyWhile`,
  Studio's Project routes in-process under `runWithCoreHost`, and its library
  summary pushed to the AccountObject after each change.
- RPC results carry structured errors across objects.
- Slice 5: Core's resolved files carry a `ProjectFileDelivery`; Studio
  answers a stored object with the internal `Renku-Stored-Object` header, and
  the Worker streams the R2 object with the SHA-256 as ETag, `304` and
  single-range `206`. `contentTypeForProjectFile` gives text types too.
  Studio's server app has its own entry (`@gorenku/studio/server-app`),
  without the Vite middleware.
- The container front door is gone: the sandbox object, file view, saves,
  retention, proxies and the hourly cron. `wrangler.jsonc` exports the two
  SQLite classes and marks `RenkuSandbox` deleted, which deletes its storage
  at the first deploy.
- Codex panel and review records go through `PanelStateStorage` (records of
  one kind, by id) instead of a folder path; locally `PanelStateFolder`,
  today's files.
- `scripts/local-end-to-end-check.mjs` runs the Worker under Wrangler's local
  runtime: sign-in, library, create, shell, an information change, a stored
  file with `304` and a range, delete.

Measured in Wrangler's local runtime: the Worker's first request after a
start about 1.5–1.9 s; warm Studio reads 2–13 ms; Project creation about
43 ms.

Deviations from the plan:

- The Project id is a random UUID the AccountObject's registry allocates
  before the Project exists, not Core's own id; the object is reached with
  `getByName('<accountId>/<projectId>')`.
- The Worker keeps, per isolate, which ProjectObject holds each Project name,
  so most Studio requests cost one object call; an object that holds no
  Project answers `421` and the Worker looks the name up again.
- Folders: `routes/` (no `front-door/` folder), `account-object/` and
  `project-object/` with focused modules (`project-registry.ts`,
  `project-creation.ts`, `project-identity.ts`, `library-summary.ts`,
  `project-routes.ts`); no `account-state.ts` in `account-object/`, because
  account state is its own folder, `account-state/`.
- The bundle includes Engines, because the CLI's provider composition needs
  its provider descriptors. The local-only packages that Core, the CLI and
  Codex import (`better-sqlite3`, Drizzle Kit, `playwright-core`, `sharp`)
  are aliased to modules that refuse to run.

Open: the per-request call budgets of the Studio walk (one Worker → object
call, no R2 call for metadata, at most one R2 call per delivered file) are not
asserted by a test yet.

## Slice 5b Results

Built 2026-11-14.

- Core: a `ProductFileSource` through `CoreHost.productFiles` (the
  visual-language catalog and Renku's Skills). The local edition reads them
  from disk; the cloud from a bundle that `scripts/generate-product-files.mjs`
  makes from Core's catalog and the committed Skill files of studio-skills,
  with `SKILLS_RELEASE.json`. Shared contract test.
- The AccountObject records the account's Renku config and links the bundled
  Default Model List on first use.
- Studio's cloud edition leaves out the routes for this computer: folder
  setup, update, shutdown, provider keys, usage statistics and the local
  program's notifications. The web app offers no Settings and checks no
  update in the cloud.
- `GET studio/events/current` runs in the focused Project's object; the
  AccountObject reads the focus from the Studio events without opening a
  Project.

This closes slice 3's carry-over: the files that ship with Renku come from
the Worker bundle, and the library comes from the registry.

Measured: the bundled product files (the catalog and 301 committed Skill
files) are about 1.9 MB raw, 490 KB gzipped.

## Slice 6a Results

Built 2026-11-14.

- `/mcp` in the Worker: Streamable HTTP, the agent's AuthKit bearer token,
  MCP sessions saved in the AccountObject; `renku_guide`, `renku_command`,
  `renku_upload`, `renku_download` and `renku_view` with the contracts of
  ADR 0137.
- The CLI says where each command runs (`readRenkuCommandTarget`, from a
  typed table of command families). The AccountObject runs each batch and
  sends each group of commands to its Project's object, where the CLI runs
  in-process under `runWithCoreHost` with its output captured. Shared answer
  budgets, saved answers as links, a run id after 45 s; a run lost in a
  restart answers `CLOUD_COMMAND_RUN_LOST`.
- The CLI reads and writes `--file`, `--receipt` and `--output` paths through
  a `CommandFiles` context: the file system locally, the Project's files in
  the cloud.
- Uploads through the Worker up to 95 MB, hashed while streaming; larger ones
  to a presigned R2 URL signed with the agent's `sha256` (D5); `{ url }`
  fetched by the Worker; tar unpacking inside the ProjectObject; pending
  uploads become Project files before the next command and expire after 7
  days. Downloads: one-hour file links and folder archives.
- The edition comes from the host (`CoreHost.edition`) instead of the
  `RENKU_EDITION` variable; the AI app is an explicit input instead of
  `RENKU_AI_APP`. Loose ends from 5b: no onboarding cloud branch, no
  open-folder routes in the cloud, and the focus race answers `409` instead
  of `500`.

Measured in Wrangler's local runtime: an agent command 15–40 ms; an upload or
a download about 10 ms.

Deviations from the plan:

- Signed links share one prefix, `/cloud/links/<kind>/<token>` (`download`,
  `provider-input`, `media`, `folder`, `upload`), each kind with its own
  lifetime, instead of `/cloud/files/<token>`.
- The command code is in `commands/` beside `agent-tools/`; there is no
  `transfers/` folder yet (slice 7).
- Tar archives are read by the cloud package's own reader inside the
  ProjectObject, not by the system `tar` that ADR 0137 named, because a
  Worker has no system programs.
- `renku_view` first used the Images and Media bindings; D7 replaced the
  video path in slice 6b. `{ url }` uploads were capped at 95 MB until 6b.

## Slice 6b Results

Built 2026-11-14.

- `/mcp` lists the Codex panel tools and resources after the five `renku_*`
  tools. Panel calls and resource reads go to a Project's object (the one a
  message names, else the one the MCP session last used, else the current
  Project), where the Codex panel server runs in-process through the MCP
  SDK's in-memory transport with the client's own initialize.
- Panel state lives in the ProjectObject's key-value storage with the
  one-day lifetime Codex passes, swept by the object's alarm; panel media are
  one-hour signed links served from R2; reference thumbnails come from
  Cloudflare Images. Codex takes panel pages, thumbnails and media delivery
  as composition inputs, so the local edition is unchanged.
- `renku_view` on a video answers with a download link and a note to take
  frames locally (D7); the parity design's D3 row says so.
- `{ url }` uploads go up to 5 GiB: streamed into R2 with hashing, in one put
  when the length is known and in 16 MiB parts otherwise.
- Follow-ups: the panel pages are static assets, assembled with Studio's
  build and read through the `ASSETS` binding inside each ProjectObject,
  instead of bundled code, which took the Worker from 5.6 MB to 1.9 MB
  gzipped; the Worker answers `/codex-panels/*` with 404 for visitors. The
  Worker applies the MCP transport's protocol version check to the messages
  it answers or forwards itself. The cloud package depends on
  `@gorenku/studio-codex` directly; the CLI's export keeps only what the CLI
  composes.

Measured in Wrangler's local runtime: a panel open 6–12 ms, a panel page read
27–31 ms. `wrangler deploy --dry-run`: 11,678 KiB, 1,904 KiB gzipped (the
Workers Paid limit is 10 MB gzipped). SHA-256 in the Worker runs at
1.4–2.3 GB/s for 64 KiB–1 MiB chunks, so a 5 GiB `{ url }` upload fits
`cpu_ms` 30,000; the practical limit is the fetch's wall time, about 160 s
for 5 GiB at 33.5 MB/s from R2, which must fit each AI app's tool timeout.

Deviations from the plan:

- Slice 3's carry-over said the cloud's agent tools would not use Codex
  panels. They now run in the cloud (`panels/`), because Core runs beside
  each Project's database and the panels are kept for the Codex desktop app
  (ADR 0137).

Open, for slices 4–6:

- The checks only Cloudflare can answer are release checks: timings on
  `app.gorenku.com`, R2 enforcing the presigned SHA-256, Cloudflare Images on
  the account and whether it asks for a plan upgrade, a large `{ url }`
  upload, and Codex desktop panels against the cloud `/mcp`.
- The CLI and Codex have no test that forbids Cloudflare imports yet; Core
  and Studio's server have one.
- `/cloud/status` still answers the container design's fields (`phase`,
  `lastSavedAt`, `saveFailing`).
- The cloud end-to-end suite (`packages/studio/playwright.cloud.config.ts`,
  `packages/studio/e2e/cloud/`) still starts the old front door and sandbox,
  and `docs/architecture/layers-of-responsibility.md` and
  `docs/architecture/test-execution-strategy.md` still describe
  `packages/sandbox` (slice 8).

## Slice 7 Results

Built 2026-11-15 (commit 66cd3a26).

- Sample film: `scripts/publish-sample-film.mjs` installs a release with
  Core's local install, exports its rows and file index into
  `sample-film/<version>/template.json`, puts its blobs under
  `sample-film/<version>/blobs/` (resumable through a work folder) and last
  points `sample-film/latest.json` at it. In the cloud, Core's sample film
  source is placement: the AccountObject allocates the Project and a new
  ProjectObject loads the release in one transaction, its files naming the
  shared, never-released blobs, then the bundled migrations newer than the
  release.
- `renku cloud upload` and `download`: Core's cloud-account transfer code,
  thin CLI handlers, `src/transfers/` in the cloud. The schema is checked on
  both sides; each missing blob gets one link (the Worker's up to 95 MB, a
  presigned R2 `PUT` signed with the SHA-256 above); files come back
  byte-identical and rows equal.
- History: `restoreTo` and undo through point-in-time restore, the undo
  bookmark in the AccountObject's `project_restore` table, the blobs no row
  names released after a restore and listed again an hour later, and the
  `/cloud/history` page.
- Retention: one ProjectObject alarm, set only when something is due, for
  expired uploads, panel records, blobs released 30 days ago and a restore's
  second listing.
- `/cloud/downloads`: a whole Project or one of its folders as one archive.
- All 87 parity cases had a test (J5: history).

Deviations from the plan:

- Rows are staged and written together at the finish, in one transaction
  with foreign keys checked at its end, not committed batch by batch: Core's
  tables name each other both ways (a foreign-key cycle), so no table order
  inserts them one batch at a time.
- `.renku/` and `tmp/` never move. The whole-Project archive of the downloads
  page therefore has no database; `renku cloud download` is how a Project's
  database reaches a computer.
- A Project's history starts at its first library summary, which arrives once
  its database is complete, not at the creation request.
- Local workerd has no point-in-time restore, so the restore steps are tested
  with storage snapshots standing in for bookmarks; the calls themselves are
  release check V11.

## Slice 8 Results

Built 2026-11-15.

- **The cloud browser suite** (`pnpm test:e2e:cloud`) runs the Worker of
  `packages/cloud` with `wrangler dev` on `127.0.0.1:8797`, fictional secrets
  and an empty state folder per run, after building the bundle inputs. The
  browser and the AI app sign in through the operator routes, as the local
  end-to-end check does; nothing reaches WorkOS or Cloudflare. Without the
  studio-skills repository every case is skipped, saying why. Kept: Studio
  smoke and preview, the Final Draft round trip, staging recording in the
  person's browser, the downloads page (through its folder tree), and MCP
  sessions and Studio events across requests (`mcp-sessions.cloud.spec.ts`).
  Removed: the forced sleep and wake cases and the `sandbox-sleep` fixture;
  G7's proof moved to the cloud tests. All 14 cases pass in 3.5 minutes,
  building the bundle inputs included; the slowest are H1 (50.5 s, the
  command's 45-second answer and the recording) and G5 (1.0 min, the tab's
  focus report after a reload); the rest take 0.1–7 s each.
- **Two cloud bugs the browser suite found, fixed:**
  - commands that bring a file in (`screenplay import-fdx --file`,
    `screenplay fdx update --source`, `screenplay supporting-material import
    --file`) resolved an uploaded path against the Worker's working folder and
    were refused (`CORE_PROJECT_FILE_EXTERNAL_SOURCE_UNAVAILABLE`), so an
    uploaded FDX could not be imported. Core takes a `ProjectFileSource` (a
    path outside the Project, or a Project file), the CLI's `CommandFiles`
    names it, and the cloud's command files name Project files; Core copies a
    Project file as a second index row.
  - `generation prepare` and `generation preview show` failed in the cloud
    with `CLI144`, and changes made by commands and Codex panels never
    reached open Studio tabs, because Core's Studio notifications only knew
    how to reach a Studio program on the person's computer. In the cloud they
    now write to the account's Studio events through Studio coordination, as
    Studio's own routes do.
- `/cloud/status` and Studio's cloud status banner are gone: nothing in this
  design sleeps or saves in the background, so there was nothing to show.
  So is Studio's `X-Renku-Activity` header, which only an idle timer read.
- Container leftovers removed: comments in the cloud package and the CLI,
  the page shell's self-refresh option (the waking page's), the provider
  name scan's `sandbox` and `front-door` entries, and the release tooling's
  `linux-x64` container build target.
- Import boundaries: the CLI and Codex have tests forbidding `cloudflare:*`,
  `@cloudflare/*` and `wrangler` imports; Core's and Studio's server tests
  forbid `wrangler` as well.
- Migrations: `scripts/durable-sqlite-rules.ts` holds what Durable Object
  SQLite refuses; the generator refuses a migration after 0102 with such a
  statement, naming its file (`CLOUD_PROJECT_MIGRATION_REFUSED`), and the
  Node stand-in refuses the same statements. The local end-to-end check runs
  the bundled migrations in a Durable Object in Wrangler's local runtime from
  a database made with Drizzle Kit at migration 0102, and proves a newer
  migration applies and a six-term compound `SELECT` fails. Measured there:
  Durable Object SQLite allows 5 compound-SELECT terms, and refuses `TEMP`
  views and triggers and `ATTACH` too. `PROJECT_DATA042` names the failed
  migration.
- Request counts, asserted with the test cloud counting every object and R2
  call (`src/routes/call-budgets.test.ts`); see Deviations for where the
  budgets of Tests And Guardrails do not hold as written.
- An unfinished `renku cloud upload` holds its name 7 days after its last
  request; then the ProjectObject's alarm frees the name in the AccountObject
  and deletes its staging tables, staged blobs and storage.
- Suites run side by side: each Vitest run gets its own `TMPDIR`
  (`scripts/vitest-renku-tmpdir-cleanup.mjs`), so one run's cleanup no longer
  removes another's folders.
- The downloads page shows a Project's top-level folders first; a folder
  that holds folders opens to show them.
- Checks: Core 1,108 tests and 41 integration, the CLI 288 and 64
  integration, Studio 992 and 36 integration, Codex 162, Engines 226, the
  cloud package 212 (37 files); the local end-to-end check (11.5 s of steps,
  57 s with its build); the browser suite's 14 cases; `pnpm check`.
  `wrangler deploy --dry-run`: 11,736 KiB, 1,921 KiB gzipped.

Deviations from the plan:

- **Call budgets.** A Studio request for a Project costs one Worker → object
  call and no R2 call, as planned, once the isolate knows the Project's
  object; the first request for a Project in an isolate costs two (the
  AccountObject's lookup), and Studio's current focus always two (the
  focus, then the answer). A stored file costs one object call and one R2
  read, none for a `304`. An agent command is not one Worker → object call:
  it is two (the MCP session's saved initialize, then the batch), then the
  AccountObject's two calls to the Project's object (placing uploads, running
  the group) and that object's one or two reads of account state, with no R2
  call. An open panel's poll costs two (the AccountObject's route, the
  Project's answer). Tests And Guardrails should name these budgets.
- **Module layout against the Architecture Shape Gate.** Built:
  `routes/`, `pages/`, `accounts/`, `http/`, `links/` (not `front-door/`);
  `project-object/` with `project-runtime.ts`, `project-identity.ts`,
  `library-summary.ts`, `project-file-links.ts`, `project-uploads.ts`,
  `project-storage-deletion.ts` and `account-object-client.ts` beside the
  planned modules; `account-object/` with `project-history.ts`,
  `project-creation.ts`, `account-projects.ts`, `account-command-batch.ts`,
  `command-runs.ts`, `mcp-sessions.ts`, `panel-projects.ts`,
  `studio-focus.ts`, `account-setup.ts` and `account-runtime.ts`, with
  account state in its own `account-state/`; `files/` with
  `cloud-project-file-store.ts` (not `r2-project-file-store.ts`) and the tar
  reader, archives, uploads and range modules; `database/` with
  `bundled-project-migrations.ts`, `bundled-project-database.ts`,
  `project-database-template.ts`, `project-schema-stamp.ts`,
  `durable-database-session.ts` and the AccountObject's host; and
  `commands/`, `panels/`, `sample-film/`, `product-files/`, `core-host/`,
  `studio/`, `objects/`, `rpc/` and `bundling/`, which the Gate did not
  name. The object classes stay thin: each RPC method calls one module.
- The migration check runs from the oldest cloud database (migration 0102),
  not from the template, since a deployed template only gets newer.
- The provider name scan covers `packages/cloud` (622acbd9): the cloud's tests
  compose Engines' fictional providers through
  `src/testing/fictional-providers.ts`, a Vitest setup file.
- Q3 agent evals: the Durable Object design's launcher is
  `packages/cloud/tests/evals/serve-cloud-for-evals.mjs` (built 2026-11-15,
  with the same arguments, addresses line and eval control as the deleted
  sandbox one; see [test execution strategy](../../docs/architecture/test-execution-strategy.md#renku-cloud)),
  tested by `pnpm --filter @gorenku/studio-cloud test:eval-launcher`.
  studio-skills' runner starts it (studio-skills 0d41d63).

Open:

- The checks only Cloudflare can answer (release checks V1–V15, timings on
  `app.gorenku.com`).

## Slice 9 Results

Done on 2026-11-15, each deletion confirmed by the user:

- The first deploy of this design (version `86e28524`, 2026-11-15 14:11 UTC)
  deleted the `RenkuSandbox` class and its storage, and cleared the hourly
  cron: `wrangler.jsonc` lists `"triggers": { "crons": [] }`, because Wrangler
  leaves a Worker's crons alone when `triggers` is missing. The class's
  `"state": "deleted"` entry was then removed, as Cloudflare treats it as
  stale once applied.
- Deleted the container application `renku-front-door-renkusandbox` and its
  four images; `wrangler containers list` and `wrangler containers images
  list` are empty.
- Deleted the container design's 317 files in `renku-cloud` (865 MB): the old
  sample library and the sample film copy in the user's account. The bucket
  holds only `directory/users/`.
- Also deleted the slice 0 spike (the `renku-spike` Worker with its Durable
  Objects and the `renku-spike` bucket) and the 19 local sandbox Docker image
  tags.
- The deploy doc's one-time cleanup steps were removed with them.
- Sample film 1.0.0 published with `pnpm publish:sample-film` (release check
  V14, steps 1 and 2): 173 files, 153 distinct blobs put, 117 s including the
  433 MB download from GitHub; run again, it put 0 blobs in 6 s. Step 3:
  opened in the user's account on `app.gorenku.com`, it appeared almost
  instantly.
- Sample film 1.1.0 (tag `v1.1.0`: the three.js previses of Scene 02 shot plan
  03 and Scene 04 shot plan 01, with their stand-ins and set layouts) published
  from the tag's archive with `pnpm publish:sample-film --archive ... --version
  1.1.0`: 192 files, 167 distinct blobs put in 80 s; `latest.json` names
  1.1.0. Its GitHub Release waits for the first Renku release after v0.1.37,
  which stops before the previs migrations (0099–0102). Accounts that already
  have the sample keep 1.0.0.

## Design

### Project Object (one per project)

- A SQLite-backed Durable Object, reached with
  `getByName('<accountId>/<projectId>')`, where the project id is a random
  UUID the AccountObject's registry hands out before the Project exists. Its SQLite holds Core's schema
  (Drizzle, `durable-sqlite` driver) and the cloud file tables.
- Thin class: the constructor composes Core with the cloud file store and
  database host and applies pending migrations inside
  `ctx.blockConcurrencyWhile`; `fetch()` hands HTTP requests to Studio's
  project routes; the `runCommands()` RPC method hands command batches to the
  CLI's command handlers. The Worker bundles Engines, because the CLI's
  provider composition needs its provider descriptors; the local-machine
  tools are aliased to modules that refuse to run.
- Writes are serialized by the object (one request at a time), so the
  `immediate` transaction behavior is unnecessary there.

### Account Object (one per person)

- Project registry (name → project id, with the summary the library shows:
  title, logline, cover, counts), updated by project objects when they change.
- Account state Core needs in the cloud: settings document, default models,
  Studio events and focus, star note, panel sessions, MCP sessions, current
  project.
- Account-level commands: create, delete, list projects; open the sample
  film; receive a project from `renku cloud upload`.

### Files in the cloud

```text
project SQLite (tables owned by packages/cloud):
  project_file(path PRIMARY KEY, kind 'file'|'folder', blob_key, sha256,
               size, modified_ms, content_type)      folders are rows
  released_blob(blob_key PRIMARY KEY, released_ms)   no row points to it
  pending_upload(upload_id PRIMARY KEY, blob_key, folder, file_name, size,
                 unpack, sha256, created_ms)         link issued, not placed
R2:
  accounts/<accountId>/projects/<projectId>/blobs/<blobId>   random UUID
  sample-film/<version>/blobs/<blobId>                       if D2 = shared
  sample-film/<version>/template.json                        rows and index
```

- exists, stat, list, makeFolder, move, copy, remove, fingerprint: SQL on
  `project_file`, synchronous, inside transactions too. Every row's parent
  folder has a row; a folder listing is a primary-key range query. A copy is
  a second row with the same `blob_key`.
- `writeBytes`/`writeText`: SHA-256 in memory, R2 `put` to a new blob key
  with the `sha256` option, then one upsert of the path's row, outside any
  transaction.
- Uploads: up to 95 MB the bytes pass through the front door, which hashes
  them while streaming into the blob key. Larger uploads carry the agent's
  `sha256` (D5) and go to a presigned R2 URL signed with it, so R2 checks the
  bytes on arrival and nothing is read back. Pending uploads become
  `project_file` rows before the next `renku_command`, as today. A tar upload
  with `unpack` is read once in the object to split it into blobs, at about
  31 s per GB (measured hashing rate).
- When an overwrite or remove leaves a `blob_key` no row points to, it goes
  into `released_blob`; the blob is deleted 30 days later, so any
  point-in-time restore finds its bytes. Pending uploads older than 7 days
  are deleted. The object's alarm is set only when a deletion is due.

### History

- D1 (recommended): Durable Object point-in-time restore covers the database
  and the file index together for 30 days; blobs are immutable and kept while
  any restorable point references them. `/cloud/history` rewinds one project
  to a chosen time and can undo the rewind. No Saver, no save pieces.
- Restore steps:
  1. `ProjectObject.restoreTo(time)`: `getBookmarkForTime`, then
     `onNextSessionRestoreBookmark`. The returned undo bookmark is stored in
     the AccountObject's `project_restore` table (the project's own SQLite
     is rewound). Then `ctx.abort()`.
  2. On restart the constructor runs Drizzle's migrator as on any start. The
     restored `__drizzle_migrations` table names the upgrades the rewound
     database had, and the newer ones apply in one transaction before any
     request. Core's asset file backfill runs again.
  3. `ProjectObject.finishRestore()` (idempotent; the history page repeats
     it for unfinished restores):
     - lists the project's R2 prefix and records every blob that no
       `project_file`, `released_blob` or `pending_upload` row names in
       `released_blob`, so files added after the rewind point are deleted
       30 days later;
     - repeats the listing once upload links issued before the restore have
       expired (one hour);
     - sends the library summary to the AccountObject.
  4. Undo runs the same steps with the undo bookmark. Its restored
     `released_blob` no longer lists the newer blobs, so they stay.
- A restore leaves account settings, Studio events and other projects
  unchanged. Uploads in progress are dropped: a front-door upload whose
  pending row is gone answers `410 Gone` and its bytes are deleted.
- A database newer than the running code is refused by Core's existing
  schema-generation check. Deploys never roll the Worker back past a version
  whose migrations have run.

### Studio

- Studio's web app is served from Workers static assets.
- `/studio-api/projects/:name/*` goes to that project's object; the rest to
  the account object. Studio's Hono routes are the same code in both
  editions; only their composition differs.
- Asset delivery: `ProjectFileStore.deliver(path)` returns
  `{ kind: 'localFile', absolutePath }` locally (Studio's server streams it,
  as today) or `{ kind: 'storedObject', key, sha256, size, contentType }` in
  the cloud. Studio's file response turns `storedObject` into an empty
  response with the internal `Renku-Stored-Object` header; the front-door
  Worker honors that header only on its own objects' responses, strips it,
  answers `304` when `If-None-Match` equals the SHA-256, and otherwise
  streams the blob with Range support.

### Agent tools (kept from plans 0256/0258)

- `/mcp` on the Worker; tools `renku_guide`, `renku_command`, `renku_upload`,
  `renku_download`, `renku_view` with today's contracts (batches, inline
  files, saved answers, links, receipts).
- `renku_command` parses with the CLI's own parser and runs the command
  in-process in the project or account object; the refusal list stays.
- `renku_view`: images through Cloudflare Images resizing; a video answers
  with a one-hour download link and a note to take frames on the person's
  computer, as for other media work (D7).
- Panel reference thumbnails: Cloudflare Images instead of `sharp` in the
  cloud edition; local keeps `sharp`.
- Codex panels run in the cloud: every ProjectObject runs the Codex panel
  server in-process through the MCP SDK's in-memory transport, with panel
  state in the object's key-value storage; the AccountObject routes each
  panel message to its Project's object.

### Moving projects in and out

- `renku cloud upload --project <name>` (local): checks, sends blobs to R2 by
  fingerprint (resumable), then the database as table rows in batches to the
  new project object, then the file index; the project appears when the last
  batch commits. The local database must be at the current schema
  (the command migrates it first, after the usual backup).
- `renku cloud download --project <name>` (local): the reverse; builds a
  local project folder and database.
- The downloads page keeps project and folder archives, streamed by the
  Worker from the index and R2.

### Sample film

- Published once per release as a template: rows and blobs.
- D2 (recommended): blobs shared from `sample-film/<version>/blobs/`, so
  opening the sample creates a project object from the rows and writes index
  rows only: about a second, nothing copied. New or changed files in that
  project go to the account's own prefix.

## Architecture Shape Gate

- **Core** (`packages/core/src/server/`):
  - `project-files/project-file-store.ts`: the `ProjectFileStore` interface,
    its result types and `CORE_PROJECT_FILE_*` errors.
  - `project-files/local-project-file-store.ts`: Node `fs` implementation.
  - `project-files/transaction-guard.ts`: refuses content calls inside a
    transaction.
  - `database/host/project-database-host.ts`: `ProjectDatabaseHost` interface.
  - `database/host/local-project-database-host.ts`: today's lifecycle
    (`better-sqlite3`, Drizzle Kit, file backups), moved, not rewritten.
  - `account-state/account-state-store.ts` and
    `account-state/local-account-state-store.ts`: app-level state that the
    cloud also needs.
  - `packages/core/json-validators/`: generated Ajv standalone validators,
    committed, written as Vitest file snapshots by
    `src/server/json-validation/json-validators.test.ts` (`vitest -u`
    regenerates; a normal run fails when they are stale), imported through
    the package `imports` entry `#json-validators/*` (D6).
  - Composition: `core-host/core-host.ts` defines `CoreHost` (`projects:
    ProjectDatabaseHost`, `account(options): AccountStateStore`). The code
    that composes Core installs it: local processes (the CLI entry, the Studio
    dev server, each package's test setup) call `installProcessCoreHost` once
    at startup; the cloud package calls `runWithCoreHost` per request, because
    one Durable Object isolate serves several Projects at once.
    `currentCoreHost()` fails with `CORE_HOST_MISSING` when nothing was
    installed. Core reads the host only where it opens a Project or account
    state, so the many functions in between carry no host parameter.
  - An import-boundary test keeps the local database implementation
    (`database/lifecycle/store.js`, `migrator.js`, `better-sqlite3`) out of
    every module outside `database/`.
- **Cloud** (`packages/cloud/src/`, renamed from `packages/front-door`):
  - `front-door/`: routes, sign-in, pages (kept, trimmed).
  - `project-object/`: `ProjectObject` class (thin), `project-routes.ts`
    (Studio project routes), `project-commands.ts` (in-process `renku`),
    `project-restore.ts` (`restoreTo`, `finishRestore`).
  - `account-object/`: `AccountObject` class (thin), `project-registry.ts`,
    `account-state.ts`, `project-restores.ts` (undo bookmarks and finished
    state).
  - `files/`: `r2-project-file-store.ts` (index + R2), `file-index-schema.ts`,
    `pending-uploads.ts`, `blob-retention.ts` (released blobs, old uploads,
    alarm), `stored-object-delivery.ts` (the front door's handling of
    `Renku-Stored-Object`).
  - `database/`: `durable-project-database-host.ts`, `bundled-migrations.ts`
    (generated from Core's Drizzle Kit migrations).
  - `agent-tools/`: the five tools moved from `packages/sandbox`, one file
    each, as today.
  - `transfers/`: project upload and download endpoints.
- **Forbidden:** Cloudflare imports in Core, Studio, CLI or Codex; a Worker
  that queries a project's SQLite over RPC per statement; R2 calls for file
  metadata; content reads inside transactions; a generic "patch state" RPC
  into project objects; per-route business rules in the cloud package.
- **Stop and revise if** a project request needs more than a handful of R2
  calls, the project object grows a switch over commands, or a Core module
  needs to know which edition it runs in to touch a file.

## Contracts

- `ProjectFileStore` (sync, allowed inside a transaction): `exists`, `stat` →
  `{ kind, size, modifiedMs }`, `list(folder, { recursive, symbolicLinks? })`
  (a symbolic link in the folder is refused unless `'skip'`; only tmp cleanup
  skips), `makeFolder`
  (creates missing ancestors), `move`, `copy`, `remove(path, { recursive })`,
  `fingerprint` (SHA-256 of an existing file), `deliver(path)` →
  `{ kind: 'localFile', absolutePath } | { kind: 'storedObject', key, sha256,
  size, contentType }`.
- `ProjectFileStore` (async, never inside a transaction): `readBytes`,
  `readText`, `writeBytes`, `writeText`, `importExternal(source, to)`.
- Diagnostics: `CORE_PROJECT_FILE_NOT_FOUND`, `CORE_PROJECT_FILE_EXISTS`,
  `CORE_PROJECT_FILE_CONTENT_IN_TRANSACTION`, `CORE_PROJECT_FILE_PATH_INVALID`,
  `CORE_PROJECT_FILE_EXTERNAL_SOURCE_UNAVAILABLE`, `CLOUD_FILE_BLOB_MISSING`,
  `CLOUD_PROJECT_TRANSFER_*`.
- `ProjectDatabaseHost`: `openProject({ projectName, lifetime })` →
  `OpenedProject { projectName, projectFolder, session, files }`,
  `createProject`, `migrateProject`, and (slice 3) `listProjects`,
  `deleteProject`. `DatabaseSession.db` is Drizzle's driver-neutral
  synchronous SQLite type; Core reads no driver-specific run results.
- `AccountStateStore` (slice 3): named documents (`readDocument`,
  `writeDocument`, `removeDocument`, `updateDocument` for read-modify-write)
  and the Studio event log (append, read after a cursor, compact).
- CLI: `renku cloud sign-in | sign-out | upload --project | download --project`.
- `renku_upload`: an entry over 95 MB also takes `sha256` (64 hex
  characters); the presigned URL is signed with it and R2 refuses bytes that
  do not match (D5). A large entry without it is refused with a structured
  error that says how to compute it.
- `renku_view` (D7): up to 8 paths. An image answers a JPEG preview at most
  1,024 px on the long edge, resized by Cloudflare Images from its blob
  (`CLOUD_VIEW_IMAGES_UNAVAILABLE` without the binding,
  `CLOUD_VIEW_PREVIEW_FAILED` when Images refuses). A video answers a
  one-hour download link and a note to take frames on the person's computer,
  for example with ffmpeg. Any other file answers `CLOUD_VIEW_UNSUPPORTED`.
- Routes: `/studio-api/*`, `/mcp`, `/cloud/links/<kind>/<token>` (signed
  links: `download`, `provider-input`, `media`, `folder`, `upload`,
  `transfer-blob`; Studio uses `Renku-Stored-Object`),
  `/cloud/project-transfers/*`, `/cloud/history`, `/cloud/downloads`, the
  operator routes and the sign-in routes (kept). There is no `/cloud/status`.
- Internal response header: `Renku-Stored-Object` (object → front door only;
  never sent to a client).
- Object RPC for history: `ProjectObject.restoreTo(time)`,
  `ProjectObject.finishRestore()`; AccountObject table `project_restore`
  (project id, restored-to time, undo bookmark, restored at, finished).

## Implementation Slices

0. **Spike in the real cloud** (a throwaway Worker the user deploys, or
   `wrangler dev --remote`): a Durable Object with Core bundled, Urban
   Basilica's rows loaded through the Durable Object Drizzle driver.
   Core's project read functions bundled with `nodejs_compat` and
   `better-sqlite3` aliased out. Measure cold start, project open, beat
   gallery and `generation context`, the Worker → object call, an R2 get from
   the object and SHA-256 throughput while streaming from R2 (sets the
   largest single upload); test `PRAGMA user_version`, `PRAGMA foreign_keys`,
   and Cloudflare Images for `renku_view` (video frames stay on the person's
   computer, D7). Pass: cold project open under 1 s, warm under 100 ms.
   Fallbacks: schema generation in a table if `user_version` is refused;
   foreign keys checked by Core if the pragma is refused.
1. **`ProjectFileStore` in Core, local implementation.** Move the 62 modules
   onto it, behavior unchanged; the commands that accept a path outside the
   project (Final Draft import, supporting materials, voice files, face
   masks, reference images) bring those bytes in with `importExternal`
   before their transaction.
2. **`ProjectDatabaseHost` in Core**, local host from today's lifecycle;
   remove the raw `better-sqlite3` use outside the host. The schema
   generation moves to the `project_store_schema` table (a new Drizzle Kit
   migration). Core's validators are generated ahead of time into
   `packages/core/json-validators/` (D6). `packages/sandbox`, Core's
   `cloud-saves` and the plan 0260 `renku cloud upload` are removed here
   (D3), ahead of slice 8, because nothing else depended on them.
3. **Account state store in Core**, local implementation from today's files.
4. **Rename `packages/front-door` to `packages/cloud`**; delete the sandbox
   paths; add the account object, project object, R2 file store and Durable
   Object database host.
5. **Studio in the cloud**: static assets, routing to objects,
   `Renku-Stored-Object` delivery with Range and ETag.
6. **Agent tools moved** from `packages/sandbox` into `packages/cloud`;
   `renku_command` in-process.
7. **Sample film, upload and download, history.**
8. **Source cleanup**: delete `packages/sandbox`, Core `cloud-saves`, the
   container image scripts, docs of the container design.
9. **Cloudflare cleanup** (each step confirmed by the user first): deploy
   without the container and sandbox class (the class deletion removes its
   storage); delete container application `renku-front-door-renkusandbox`;
   delete its 4 images; delete old R2 project data and the old sample
   library; remove the hourly retention cron; delete local Docker images.
10. **Docs**: ADR 0140 (this direction; supersedes 0134), rewrite the cloud
    edition doc, deploy doc, release checks and parity doc; Drizzle
    migrations doc gains the Durable Object migrator.

## Keep

- Core and CLI features from plan 0258: batches, list forms, generation job
  record, media import with receipts, context sections, native requests with
  links, provider links.
- Agent tool contracts (ADR 0137), the Renku Cloud plugin, MCP sessions,
  panel state and panel media links (re-homed).
- Sign-in (AuthKit), accounts and invites, upload links, downloads page.

## Tests And Guardrails

- Local edition: the whole existing suite unchanged; a static check that no
  project module imports `node:fs` outside `LocalProjectFileStore` and the
  database host.
- Store contract tests run against both implementations (local on a temp
  folder; cloud on an in-memory index and bucket).
- A runtime test that content calls inside a transaction fail.
- Migration test: every migration newer than the cloud project template runs
  inside a Durable Object under `wrangler dev`.
- Restore tests under `wrangler dev`: rewind to a point before a migration
  and before a file was added; the project opens on today's schema, the
  added file's blob is in `released_blob`, the library summary matches;
  undo brings the file back and clears its release.
- Cloud: project and account objects under `wrangler dev`; the Studio walk
  and the agent commands above replayed with call budgets asserted per
  request: one Worker → object call, zero R2 calls for metadata, at most one
  R2 call per delivered file.
- Architecture test: Core, Studio, CLI and Codex import nothing from
  Cloudflare.

## Documentation

ADR 0140; `docs/architecture/cloud-edition.md` rewritten;
`docs/operations/cloud-deploy.md`; `docs/operations/cloud-release-checks.md`;
`docs/architecture/renku-cloud-parity.md` (container cases removed);
`docs/architecture/reference/drizzle-migrations.md`; `docs/cli/commands.md`.

## Final Verification

- `pnpm check` and `pnpm test`; the local Studio walk and commands on Urban
  Basilica give the same answers as before the refactor.
- The cloud walk timed on app.gorenku.com: cold project open and warm
  requests recorded.
- `git diff --stat`; read every new module; confirm thin object classes and
  `index.ts` files.
- `wrangler containers list` and image list empty; the bucket holds only the
  new layout.

## Completion Checklist

### Review Area

- [x] Core executes inside each ProjectObject and AccountObject; no
      per-statement call across the network.
- [x] No R2 call for file metadata on any request path.
- [ ] Local edition behavior unchanged.
- [x] Module shape matches the Architecture Shape Gate, with the built layout
      recorded as a deviation (Slice 8 Results); object classes thin.

### Architecture And Contracts

- [x] `ProjectFileStore`, `ProjectDatabaseHost` and the account state store
      are Core contracts with local and cloud implementations.
- [x] Content calls inside transactions fail in both editions.
- [x] Restore reapplies newer migrations, releases blobs added after the
      rewind point, refreshes the library summary, and can be undone (tested
      with storage snapshots; on real storage, release check V11).
- [x] `packages/front-door` renamed to `packages/cloud`; no alias.
- [x] No Cloudflare knowledge in Core, Studio, CLI or Codex.

### Implementation Slices

- [x] Slice 0 spike measured and recorded (2026-11-14).
- [x] D5 and D6 decided (2026-11-14).
- [x] D7 decided (2026-11-14): no Stream or Media Transformations; video
      frames on the person's computer.
- [ ] `renku_view` image previews checked on Cloudflare (release check V9).
- [x] Slice 1 (2026-11-14): `ProjectFileStore`, `LocalProjectFileStore` and
      its contract tests; every Core Project-file module on the store.
- [x] Slices 2–3 (2026-11-14): database host, schema generation table,
      validators, account state store, library behind the host.
- [x] Slices 4–6 (2026-11-14): cloud runtime, Studio, agent tools, Codex
      panels.
- [x] Slice 7 (2026-11-15): sample film, transfers, history, retention.
- [x] Slice 8 (2026-11-15): source cleanup, the cloud browser suite, the
      migration checks, call budgets.
- [x] Slice 9 (2026-11-15): Cloudflare cleanup, each step confirmed.

### Tests And Guardrails

- [x] Store contract tests on both implementations.
- [x] Static and architecture checks in place.
- [x] Cloud request-count assertions.

### Documentation

- [x] ADR 0140; cloud docs rewritten; container docs removed.

### Final Verification

- [x] `pnpm check` and `pnpm test` pass (2026-11-15; each package suite run
      on its own).
- [ ] Cloud timings recorded on app.gorenku.com.
- [x] Diff and large files reviewed; no formatting churn.
