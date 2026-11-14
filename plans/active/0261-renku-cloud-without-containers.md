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
- **Supersedes** ADR 0134 (one sandbox per person) and the never-committed plan
  0260 / ADR 0139 (files on demand). Implemented plans 0256 and 0258 stay as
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
  The five commands that accept a path outside the project locally (media
  import, job output import, reference import, Previs registration, face
  masks) bring those bytes in through `importExternal` before their
  transaction. The store refuses content calls inside a transaction with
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
  - D3: from the uncommitted plan 0260 code, keep Core's computer sign-in
    (`renku cloud sign-in`, token refresh) and the sample film's delivery
    split; discard the file view, mounts, layered Saver and `cloud-saves`.
  - D4: delete the existing cloud data only after the new edition works.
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
  drizzle-migrations.md`, `docs/architecture/layers-of-responsibility.md`.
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

## Design

### Project Object (one per project)

- A SQLite-backed Durable Object; its ID comes from
  `idFromName('<accountId>/<projectId>')`. Its SQLite holds Core's schema
  (Drizzle, `durable-sqlite` driver) and the cloud file tables.
- Thin class: the constructor composes Core with the cloud file store and
  database host and applies pending migrations inside
  `ctx.blockConcurrencyWhile`; `fetch()` hands HTTP requests to Studio's
  project routes; the `runCommands()` RPC method hands command batches to the
  CLI's command handlers (bundled without the local-machine commands and
  without `packages/engines`).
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
- Uploads keep the `renku_upload` contract. Up to 95 MB the bytes pass
  through the front door, which hashes them while streaming into the blob
  key; larger uploads go to a presigned R2 URL and are hashed by one
  streaming read when placed. Pending uploads become `project_file` rows
  before the next `renku_command`, as today.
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
- `renku_view`: images through Cloudflare Images resizing; video frames
  through Cloudflare Media Transformations' frame extraction (slice 0 check;
  fallback: the agent extracts frames locally, as for other media work).
- Panel reference thumbnails: Cloudflare Images instead of `sharp` in the
  cloud edition; local keeps `sharp`.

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
- D2 (recommended): blobs shared from `sample-film/<version>/files/`, so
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
  - Composition: the store, database host and account state are passed in by
    the runtime that composes Core (CLI runtime composition locally, the
    cloud package in the cloud), never read from globals.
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
  `{ kind, size, modifiedMs }`, `list(folder, { recursive })`, `makeFolder`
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
- `ProjectDatabaseHost`: `open(projectId)`, `migrate()`,
  `backupBeforeMigration()`, `currentGeneration()`.
- CLI: `renku cloud sign-in | sign-out | upload --project | download --project`.
- Routes: `/studio-api/*`, `/mcp`, `/cloud/files/<token>` (agent download
  links and the downloads page only; Studio uses `Renku-Stored-Object`),
  `/cloud/project-transfers/*`, `/cloud/history`, sign-in routes (kept).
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
   and Cloudflare Images and Media Transformations for `renku_view`. Pass:
   cold project open under 1 s, warm under 100 ms. Fallbacks: schema
   generation in a table if `user_version` is refused; foreign keys checked
   by Core if the pragma is refused; frames extracted on the person's
   computer if Media Transformations cannot read a stored object.
1. **`ProjectFileStore` in Core, local implementation.** Move the 62 modules
   onto it, behavior unchanged; the five commands that accept a path outside
   the project (media import, job output import, reference import, Previs
   registration, face masks) bring those bytes in with `importExternal`
   before their transaction.
2. **`ProjectDatabaseHost` in Core**, local host from today's lifecycle;
   remove the raw `better-sqlite3` use outside the host.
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
`docs/architecture/drizzle-migrations.md`; `docs/cli/commands.md`.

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

- [ ] Core executes inside each ProjectObject and AccountObject; no
      per-statement call across the network.
- [ ] No R2 call for file metadata on any request path.
- [ ] Local edition behavior unchanged.
- [ ] Module shape matches the Architecture Shape Gate; object classes thin.

### Architecture And Contracts

- [ ] `ProjectFileStore`, `ProjectDatabaseHost` and the account state store
      are Core contracts with local and cloud implementations.
- [ ] Content calls inside transactions fail in both editions.
- [ ] Restore reapplies newer migrations, releases blobs added after the
      rewind point, refreshes the library summary, and can be undone.
- [ ] `packages/front-door` renamed to `packages/cloud`; no alias.
- [ ] No Cloudflare knowledge in Core, Studio, CLI or Codex.

### Implementation Slices

- [ ] Slice 0 spike measured and recorded; fallbacks decided.
- [ ] Slices 1–3 (Core contracts, local implementations).
- [ ] Slices 4–7 (cloud runtime, Studio, agent tools, sample, transfers,
      history).
- [ ] Slice 8 source cleanup.
- [ ] Slice 9 Cloudflare cleanup, each step confirmed.

### Tests And Guardrails

- [ ] Store contract tests on both implementations.
- [ ] Static and architecture checks in place.
- [ ] Cloud request-count assertions.

### Documentation

- [ ] ADR 0140; cloud docs rewritten; container docs removed.

### Final Verification

- [ ] `pnpm check` and `pnpm test` pass.
- [ ] Cloud timings recorded on app.gorenku.com.
- [ ] Diff and large files reviewed; no formatting churn.
