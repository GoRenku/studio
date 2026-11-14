# 0255 Project File Store and Files on Demand

Status: fallback for plan 0260 (files on demand through a layered folder in the sandbox); built only if plan 0260's real-container checks fail
Date: 2026-11-10

## Review Attention

- **Deferred.** Nothing here is implemented until the basic cloud sandbox runs
  with storage stage 1 (the Saver, saves, restore on start). This plan is
  storage stage 2: start a sandbox without downloading every project file.
- **Storage access is settled by plan 0256.** The sandbox reaches storage only
  through the front door's internal storage API, and holds no storage keys.
  There is no bucket library in the sandbox. The library research below is kept
  as background.
- **Assumes stage 1 names.** This plan assumes stage 1 creates the sandbox
  runtime package `packages/sandbox` (`@gorenku/studio-sandbox`) that owns the
  Saver. It also assumes the bucket layout and file list format described below
  (stored files named by content hash, saves, `latest`). If stage 1 lands with
  different names or formats, update this plan before starting.
- **New public contracts in core:**
  - the `ProjectFileStore` interface and its process-level configuration;
  - a `files` member on the `withProject` handle;
  - `deliverProjectAssetFileById` in place of the `absolutePath` field on
    `ResolvedProjectAssetFile`, which is removed;
  - new `CORE_PROJECT_FILE_*` diagnostic codes.
- **Removed:** every synchronous project-file helper (`projectPathExistsSync`,
  `statProjectFileSync`, `hashFileSync`) and every caller-side
  `resolveProjectRelativePath` use outside the store. Callers are updated
  directly. No aliases are kept.
- **No new storage dependency.** The bucket store calls plan 0256's storage API
  with `fetch`. Core, Studio, CLI and Codex gain no storage library, and the
  desktop installers don't grow.
- **New sandbox-owned state.** A small SQLite file index outside the project
  folder. It records which project files are on the sandbox disk and which are
  only in the bucket.
- **Cloud behavior change.** Studio plays a project file that is not on the
  sandbox disk through a time-limited link straight to the bucket (an HTTP 302
  redirect). It no longer streams through the sandbox.
- **Unchanged.**
  - The local edition's behavior, folder layout and file naming rules.
  - The project database stays a local SQLite file opened by `better-sqlite3`;
    in the cloud the Saver protects it.
  - App and machine files (settings, installation, model library, telemetry,
    Studio coordination) keep using Node's `fs`.
  - Asset path allocation rules.
- **Blast radius.** About 45 modules that read or write project files move to
  the store: core, the Studio server, the Codex panel server and a few CLI
  commands (snapshot inventory below). The local edition must behave exactly as
  before.

## Summary

Today Renku reads and writes project files directly with Node's `fs` in about
45 modules. That works because the whole project folder is always on the local
disk.

In the cloud sandbox, storage stage 1 keeps that assumption true by downloading
every project file when the sandbox starts. Stage 1 has two hard limits:

- start time grows with project size: about 25 seconds to 2 minutes for 5 GB,
  assuming 50–200 MB/s from R2 into the sandbox (stage 1 measures the real
  speed);
- a Cloudflare sandbox disk holds at most 20 GB.

Video projects pass both limits quickly, so stage 2 is needed before the cloud
edition is a viable product.

This plan does two things:

1. **One owner for project file access.** Every read, write, move, delete, hash
   and delivery of a project file goes through one core-owned `ProjectFileStore`.
   Today's behavior becomes `LocalProjectFileStore` (Node `fs`).
2. **Files on demand in the sandbox.** A `BucketProjectFileStore` in
   `packages/sandbox` implements the same interface.
   - It reads a project file from the sandbox disk when present. Otherwise it
     fetches the stored file from the bucket by content hash on first use.
   - Studio plays files that aren't on the disk through time-limited links to
     the bucket.
   - The sandbox starts without downloading project files.

## Context

- Cloud proposal pages (private Artifacts, 10 November 2026):
  - Renku in a cloud sandbox: https://claude.ai/artifact/KX6kpAQtrsc4wVSRB725dT
  - Renku Project Storage (defines the terms used here, stage 1, and the stage 2
    outline): https://claude.ai/artifact/2k3MF8YZ3XAJRpKJ3vgAMN
- Direction: hosted Renku is a context engine (database, assets, Studio, MCP).
  The agent's harness does execution (Blender, provider MCP servers).
- `docs/architecture/data-model-and-storage.md`
- `docs/architecture/project-asset-storage-conventions.md`
- `docs/architecture/reference/project-files-and-assets.md`
- `docs/architecture/reference/project-relative-paths.md`
- `docs/architecture/layers-of-responsibility.md`
- `docs/architecture/architecture-test-registry.md`
- `docs/decisions/0003-use-better-sqlite3-with-async-storage-boundary.md`: the
  database got an async boundary; files never did.
- Real project: `~/renku-movies/urban-basilica` (measured 2026-11-10):
  - 1 project database (2.3 MB, 0.5 MB compressed);
  - 546 project files (819 MB): 37 videos (362 MB), 228 images (265 MB),
    4 3D worlds (110 MB), 24 audio files (8 MB), about 250 other files (74 MB);
  - 6,138 temporary files (3.75 GB) in folders named `tmp`.

### Terms (same meanings as the storage page)

- **Sandbox:** the per-person cloud computer running Renku. Its disk is erased
  every time it stops.
- **Project folder:** the folder Renku works in, laid out as on a laptop.
- **Project database:** `.renku/project.sqlite`.
- **Project file:** any file in the project folder except the project database
  and temporary files.
- **Temporary file:** any file inside a folder named `tmp`.
- **Content hash:** SHA-256 of a file's bytes, stored as `sha256:<hex>`. Renku
  already records it in `asset_file.content_hash`.
- **Bucket:** Renku's Cloudflare R2 storage. Layout per project:
  `accounts/<account id>/projects/<project id>/` containing `stored-files/`,
  `saves/` and `temporary-files/`.
- **Stored file:** a project file in the bucket, named by its content hash and
  never changed.
- **File list:** per save, one entry per project file: path, size and content
  hash.
- **Save:** a compressed project database copy plus a file list. `latest` names
  the newest complete save.
- **Saver:** the stage 1 program in the sandbox that makes saves and restores
  them.
- **File index (new in this plan):** the sandbox-owned record of every project
  file's path, size and content hash, and whether its bytes are on the sandbox
  disk.

### Current file access (snapshot at commit 6919de2a; refresh in Slice 1)

About 85 non-test modules import Node `fs`: 64 in core, about 11 in CLI, 5 in
the Codex panel server and 5 in the Studio server. They split into four kinds.

**1. Project files: move to the store (about 45 modules).**

- core:
  - `asset-files/resources.ts`
  - `cast-voices/validation.ts`
  - `commands/create-movie-project.ts`
  - `commands/inspiration-commands.ts`
  - `face-masked-references/{import,resolution,target}.ts`
  - `files/path-existence.ts` (project users only)
  - `location-worlds/{input,persistence}.ts`
  - `media-generation-review/{prompt,reference-files,review-file}.ts`
  - `project-asset-files/{file-operations,path-guards,persistence,previs-sources,temporary-files}.ts`
  - `project-temporary-files/cleanup.ts`
  - `reference-files/sources.ts`
  - `resources/project-library.ts`
  - `sample-film/install-sample-film.ts`
  - `screenplay/fdx/{external-file,source}.ts`
  - `screenplay/supporting-files/resources.ts`
  - `screenplay/supporting-material/{source,uploads}.ts`
  - `shot-plan-assets/reference-import.ts`
  - `shot-plan-previs/{playback,registration,revision-writer}.ts`
  - `shot-plan-staging/recording.ts`
  - `trash/{asset-file-lifecycle,trash-file-staging,trash-manifest}.ts`
  - `visual-language-paths.ts`
  - `database/lifecycle/asset-file-backfill/{candidates,persistence}.ts`
- Studio server: `http/asset-file-response.ts`,
  `http/supporting-file-response.ts`, and the project-file parts of
  `routes/generation-requests.ts`.
- Codex panel server: `generation-reference-resources.ts`,
  `panel-sessions/media-registry.ts`, `panel-sessions/panel-resources.ts`, and
  `reference-thumbnails.ts` (runs `sharp` on a disk path).

**2. Project database lifecycle: stays on local disk (about 5 modules).**

`database/lifecycle/{store,migrator,project-database-backups,project-store-schema-generation-reader,current-project}.ts`.
The database file is opened by `better-sqlite3` and must be a real local file.
In the cloud, the Saver protects it.

**3. Project folder lifecycle: separate from file access (1 module).**

`commands/delete-project.ts`. Deleting a cloud project means deleting its
bucket prefix, which is a sandbox and account operation, not a file operation.

**4. App and machine files: stay on Node `fs` (about 22 modules).**

- core:
  - `config/*`
  - `installation/*`
  - `telemetry/*`
  - `star-note/*`
  - `provider-credentials/*`
  - `media-model-library/*`
  - `default-models/*`
  - `catalog/visual-language/*`
  - `studio-coordination/*`
  - `sample-film/archive-download.ts`
- Studio server: `runtime.ts` and `studio-dev-server.ts`, which serve the built
  Studio app.

**Outside files (CLI input readers).** These read files the user names on the
command line:

`commands/command-io.ts`, `structured-command.ts`, `generation/*`,
`asset-file/reference-import.ts`, `lookbook-command.ts`,
`inspiration-command.ts`, `location-world-command.ts`,
`screenplay/authoring.ts`.

They stay as local reads of the user's own files. The core import they call
writes into the project through the store.

Today's partial centralization:

- `files/project-relative-paths.ts`: the one validator and disk resolver for
  project paths. `resolveProjectRelativePath` is a synchronous `path.resolve`,
  called 59 times in 38 files.
- `project-asset-files/`: owns import (copy, hash, insert as one step), hashing
  and path guards.
- Studio's server never resolves paths itself; core hands it
  `ResolvedProjectAssetFile.absolutePath`.

Several call sites are synchronous (`projectPathExistsSync`,
`statProjectFileSync`, `hashFileSync`, plus `*Sync` calls in screenplay and
backfill). A bucket fetch is asynchronous, so these become async.

## Research: storage libraries (checked 2026-11-10)

The store's local implementation needs no library: it is today's Node `fs`
code. The bucket implementation needs an S3-compatible client. Four
TypeScript-facing libraries were checked, plus R2's own support for the
operations the design depends on.

### Popularity and maintenance

| | Apache OpenDAL (`opendal`) | FlyDrive (`flydrive`) | Flystorage (`@flystorage/file-storage`) | unstorage |
|---|---|---|---|---|
| Latest version | 0.49.13 (2026-10-18) | 2.2.0 (2026-10-07) | 1.2.2 (2026-01-24); `@flystorage/aws-s3` 1.2.0 (2025-09-13) | 2.0.0-beta.0 (2026-10-20) |
| License | Apache-2.0 | MIT | MIT | MIT |
| GitHub | apache/opendal: 5,463 stars, 854 forks, very active (pushed 2026-11-10) | flydrive-js/core: 183 stars | deltic-oss/flystorage: 313 stars, last push 2026-07-20 | unjs |
| npm downloads, last week | 44,057 | 133,954 (mostly through AdonisJS) | 22,111 | n/a (key-value store) |
| Release rhythm | Node package: 12 releases in 12 months, about monthly since April 2026 after a 5-month gap. Versioned separately from the Rust core (0.58). Still pre-1.0. | About 3 a year | Slowing | Beta |
| Native code | Yes, napi-rs. Unpacked: darwin-arm64 66.5 MB, darwin-x64 70.6 MB, win32-x64 20.3 MB, linux-x64-gnu 81.9 MB, linux-arm64-gnu 53.1 MB, linux-x64-musl 59.2 MB | No. 0.1 MB, plus `@aws-sdk/client-s3` (3.2 MB plus its dependency tree) | No | No |

The OpenDAL project is far larger and better supported overall, mostly through
its Rust and Python users. Its Node package has about a third of FlyDrive's
downloads.

### Features this design needs

| Need | OpenDAL Node | FlyDrive | Flystorage |
|---|---|---|---|
| Local disk and S3/R2 | Yes (`fs`, `s3` with the R2 endpoint), 50+ services | Yes; R2 named in its docs | Local and S3; R2 not stated |
| Read part of a file (video seeking) | Yes: `read(path, { offset, size })`, plus `reader()` with concurrent chunked reads | Yes: `getStream` and `getBytes` take `range` | Not documented |
| Streams | `Reader.createReadStream()`, `Writer.createWriteStream()` | `getStream`, `putStream` | Yes |
| Large uploads in parallel parts | `writer(path, { chunk, concurrent })` | Through the AWS SDK | Through the AWS SDK |
| Write only if missing (upload a stored file once) | `write(path, data, { ifNotExists: true })` | Not exposed | Not exposed |
| Write only if unchanged (update `latest` safely) | `write(path, data, { ifMatch: etag })` | Not exposed | Not exposed |
| Time-limited read link | `presignRead(path, seconds)` | `getSignedUrl` | `temporaryUrl` |
| Time-limited upload link | `presignWrite` | `getSignedUploadUrl` | Direct-upload support |
| Retry, timeout, parallel limits | Layers: `RetryLayer`, `TimeoutLayer`, `ConcurrentLimitLayer`, `ThrottleLayer`, `LoggingLayer` | Partial (AWS SDK retries) | No |
| Capability check per service | `operator.capability()` | No | No |
| Errors | **Plain text only.** The Node binding converts every error with `Error::from_reason(format!("{err}"))` under a `FIXME: handle error correctly` comment, and its type definitions declare no error classes or codes | One unified set of typed exceptions | Detailed error classes (`UnableToReadFile` and others) |
| Content hashes | No | No (ETag only) | `checksum()`, algorithms not documented |

R2 supports conditional `PutObject` with `If-None-Match: *` and `If-Match`. The
check is atomic against committed state: when writes race, at most one
succeeds and the rest get 412 PreconditionFailed, billed as a Class A
operation. So the two conditional writes in the table are reliable on R2, not
just client-side checks.

### Outcome

Plan 0256 routes every storage request from the sandbox through the front
door's internal storage API, which uses Cloudflare's R2 binding. That API
provides the operations this plan needs:

- put-if-absent for stored files;
- compare-and-swap on `latest`;
- ranged reads;
- multipart uploads;
- signed links.

So the sandbox needs no storage library and holds no keys. The comparison above
stays as background in case storage access ever moves into the sandbox.

## Design

### The store contract (core)

`ProjectFileStore` is the only way Renku code touches project files. All
methods are async and take `ProjectRelativePath` values that are already
validated. Paths are validated by the existing rules in
`files/project-relative-paths.ts`; disk resolution moves into the local store.

```ts
interface ProjectFileStore {
  stat(path: ProjectRelativePath): Promise<ProjectFileStat | null>;
  exists(path: ProjectRelativePath): Promise<boolean>;
  list(directory: ProjectRelativePath, options: { recursive: boolean }): Promise<ProjectFileEntry[]>;
  read(path: ProjectRelativePath, range?: ProjectFileByteRange): Promise<Uint8Array>;
  openRead(path: ProjectRelativePath, range?: ProjectFileByteRange): Promise<Readable>;
  create(path: ProjectRelativePath, source: ProjectFileSource): Promise<ProjectFileStat>;   // fails if the path exists
  replace(path: ProjectRelativePath, source: ProjectFileSource): Promise<ProjectFileStat>;  // for the few editable files
  importExternal(localPath: string, path: ProjectRelativePath): Promise<ProjectFileStat>;   // copy a file from outside the project
  copy(from: ProjectRelativePath, to: ProjectRelativePath): Promise<void>;
  move(from: ProjectRelativePath, to: ProjectRelativePath): Promise<void>;
  delete(path: ProjectRelativePath): Promise<void>;
  deleteDirectory(path: ProjectRelativePath): Promise<void>;
  hash(path: ProjectRelativePath): Promise<ContentHash>;                                   // 'sha256:<hex>'
  deliver(path: ProjectRelativePath, range?: ProjectFileByteRange): Promise<ProjectFileDelivery>;
  localPath(path: ProjectRelativePath): Promise<string>;                                  // a real disk path for tools that need one
}

type ProjectFileDelivery =
  | { kind: 'stream'; size: number; range: ProjectFileByteRange | null; stream: Readable; mimeType: string }
  | { kind: 'link'; url: string; expiresAt: string };

type ProjectFileSource = Uint8Array | string | Readable;
```

- `create` keeps today's rule that media is never overwritten.
- `replace` is explicit, for the editable files: previs sources, review
  documents and screenplay working files.
- `localPath` exists for tools that need a real path, such as `sharp` for
  thumbnails and archive unpacking. In the local store it returns the file's
  own path. In the bucket store it fetches the file first.

### Runtime selection (core)

- Each process chooses its store once, at its composition root:
  - the CLI, the Studio server and the Codex panel server call
    `configureProjectFileStore(createLocalProjectFileStoreFactory())` at
    startup;
  - the sandbox entrypoints call it with `createBucketProjectFileStoreFactory(…)`.
- `withProject` adds `files: ProjectFileStore` to its handle, built from the
  configured factory for the opened project folder.
- There is no silent default:
  - an unconfigured process fails before any file operation with
    `CORE_PROJECT_FILE_STORE_NOT_CONFIGURED`;
  - configuring twice fails with `CORE_PROJECT_FILE_STORE_ALREADY_CONFIGURED`.
- Test setup configures the local store explicitly.

### Studio delivery

- `ResolvedProjectAssetFile` loses `absolutePath`.
- New core service `deliverProjectAssetFileById({ projectName, assetFileId, range })`
  returns `ProjectFileDelivery`.
- The supporting-file route gets the same treatment.
- `packages/studio/server/http/asset-file-response.ts` maps:
  - `stream` to 200/206/416 with today's range logic;
  - `link` to a 302 redirect.
- The browser then range-reads straight from R2. The link carries the content
  type stored on the stored file (see Saver changes).

### Bucket store (`packages/sandbox`)

**File index.** A SQLite database owned by the sandbox package at
`<sandbox state dir>/file-index.sqlite`, outside the project folder so it is
never saved as a project file. One row per project file:

- path
- size
- content hash, if known
- whether the bytes are on the sandbox disk
- modified time

The bucket store (in the Studio and MCP server processes) and the Saver both use
it. WAL mode and short transactions let both processes use it at once.

**Reads.** If the path is on disk, read it there. Otherwise look the path up in
the file index, download `stored-files/<hash>` into the project folder (checking
the hash), mark it local, and read it. Missing from both:
`CORE_PROJECT_FILE_NOT_FOUND`. Bucket failure: `CORE_PROJECT_FILE_UNAVAILABLE`,
which carries the sandbox bucket code as its cause.

**Writes** (`create`, `replace`, `importExternal`). Write to the sandbox disk,
then record a local row with no hash yet. The Saver hashes and uploads it in its
next save cycle.

**`move` and `delete`.**

- Files on disk: as on a laptop, plus an index update.
- Files only in the bucket: change or remove the index row without downloading
  anything. Emptying Trash of 40 GB of unfetched takes costs no downloads.

**`stat`, `exists`, `list`.** Answered from the index plus the disk. `list`
returns the union under a prefix.

**`hash`.** From the index when known, otherwise computed locally.

**`deliver`.**

- On disk and never uploaded: stream it, as locally.
- Otherwise: `presignRead` on `stored-files/<hash>`, valid for one hour.

**`localPath`.** Fetch if needed, then return the disk path.

### Saver changes (amends stage 1)

1. **Start without project files.**
   - Restore the project database and temporary files.
   - Build the file index from the latest save's file list, with every row
     marked not local.
   - Do not download project files. Prefetching small images can be added
     later.
2. **File list from the file index.** Save cycle step 1 builds the file list
   from the index (local rows hashed as needed, plus unfetched rows unchanged).
   It no longer lists the project folder alone, because unfetched files are not
   on disk.
3. **Stored file content types.** Stored files are uploaded through plan
   0256's storage API with their MIME type, so signed links play correctly in
   the browser. Put-if-absent and the compare-and-swap on `latest` are already
   provided by that API (`FRONT_DOOR_SAVE_LATEST_CHANGED` on a lost race).

### What stays as it is

- The project database is local only. The Saver copies it with SQLite's
  backup command.
- App and machine files stay on Node `fs`.
- Folder layout, filename allocation and path validation rules are unchanged.
- Temporary files stay local in the sandbox. The Saver restores them at start
  and mirrors them by path.

## Architecture Shape Gate

**Owners.**

- Core owns the contract, the local implementation and the runtime selection,
  in `packages/core/src/server/project-file-store/`.
- `packages/sandbox` owns everything about the bucket: client, errors, file
  index, bucket store, entrypoints.
- The Studio server owns only the HTTP mapping of `ProjectFileDelivery`.

**Planned files.**

```text
packages/core/src/server/project-file-store/
  index.ts                         thin public entrypoint: types, configureProjectFileStore, createLocalProjectFileStoreFactory
  contract.ts                      ProjectFileStore, ProjectFileStat, ProjectFileEntry, ProjectFileByteRange,
                                   ProjectFileSource, ProjectFileDelivery, ContentHash
  runtime.ts                       configureProjectFileStore, projectFileStoreFor(projectFolder); fail-fast codes
  hashing.ts                       streaming SHA-256 for a Readable (moved from project-asset-files/file-operations.ts)
  local/
    local-project-file-store.ts    the Node fs implementation, one method per operation, no domain knowledge
    local-paths.ts                 the only ProjectRelativePath-to-disk resolution in core (moved here)
    local-delivery.ts              range streams for deliver()

packages/sandbox/src/
  saver/storage-client.ts          (from plan 0256) fetch client for the front door's storage API; reused for ranged reads and links
  file-index/
    file-index-database.ts         opens the sandbox-owned SQLite index
    file-index.ts                  record, move, delete, list-prefix, mark-local
  bucket-project-file-store/
    bucket-project-file-store.ts   implements ProjectFileStore by composing file-index and stored-files
    bucket-delivery.ts             stream vs link decision
  entrypoints/
    sandbox-studio-server.ts       configures the bucket store, then starts the regular Studio server
    sandbox-mcp-server.ts          configures the bucket store, then starts the regular MCP server
  saver/                           (stage 1; amended by Slice 10)
```

**Public entrypoints.**

- Core: `@gorenku/studio-core/server` exports the `project-file-store` index
  contents and `deliverProjectAssetFileById`.
- Sandbox: package entrypoints for the two servers and the Saver.

**Rules.**

- Domain branches stay in their domain modules. The store has no knowledge of
  cast, trash, previs or any other domain. Domain modules call store operations
  with paths they allocate exactly as today.
- No dispatcher or registry. Exactly two implementations of one interface,
  chosen once per process.
- **Expected to shrink or disappear:**
  - `project-asset-files/file-operations.ts`: its path, stat and hash helpers
    move or are deleted;
  - `files/path-existence.ts`: project uses go away;
  - every `resolveProjectRelativePath` call outside `local/`;
  - the `absolutePath` field.
- **Forbidden:**
  - a generic "file utils" module;
  - a store method that takes an absolute path for project files;
  - sync variants of store methods;
  - domain modules importing Node `fs` for project files;
  - any package other than `packages/sandbox` importing the bucket library;
  - the bucket store reaching into core internals instead of the public
    contract;
  - a wrapper that keeps the old helpers' names.

**Stop and revise if:**

- the store contract starts gaining domain-shaped methods (for example
  `importCastSheet`);
- `local-project-file-store.ts` or `bucket-project-file-store.ts` grows
  branches per caller;
- a migration slice needs to keep an old helper "for now";
- a caller needs an absolute path for anything other than a tool that requires
  one, which is what `localPath` is for.

## Contracts

**Core types** (exported from `@gorenku/studio-core/server`):

- `ProjectFileStore`
- `ProjectFileStoreFactory` (`(projectFolder: string) => ProjectFileStore`)
- `ProjectFileStat` (`{ size, modifiedAt, kind: 'file' | 'directory' }`)
- `ProjectFileEntry` (`{ path, kind, size }`)
- `ProjectFileByteRange` (`{ start, end }`, inclusive)
- `ProjectFileSource`
- `ProjectFileDelivery`
- `ContentHash` (`` `sha256:${string}` ``)

**Core functions:**

- `configureProjectFileStore(factory)`
- `createLocalProjectFileStoreFactory()`
- `deliverProjectAssetFileById(input)`
- the matching supporting-file delivery service for the screenplay supporting
  files route

**Changed:**

- `withProject` handle: `{ session, projectFolder, files }`.
- `ResolvedProjectAssetFile`: `{ assetFile }` (`absolutePath` removed). Callers
  that only needed the record keep using it; byte access goes through `files`.

**Removed:**

- `projectPathExistsSync`
- `statProjectFileSync`
- `hashFileSync`
- `projectPathExists` and `statProjectFile`, replaced by `files.exists` and
  `files.stat`
- caller-visible `resolveProjectRelativePath`, now private to `local/`

**Core diagnostic codes:**

- `CORE_PROJECT_FILE_STORE_NOT_CONFIGURED`
- `CORE_PROJECT_FILE_STORE_ALREADY_CONFIGURED`
- `CORE_PROJECT_FILE_NOT_FOUND`
- `CORE_PROJECT_FILE_EXISTS` (from `create`)
- `CORE_PROJECT_FILE_UNAVAILABLE` (bucket fetch failed; the cause carries the
  sandbox code)
- `CORE_PROJECT_FILE_NOT_A_FILE`

**Sandbox diagnostic codes:**

- `SANDBOX_STORED_FILE_UNAVAILABLE` (the storage API failed after retries)
- `SANDBOX_FILE_INDEX_INVALID`

Storage-side codes such as `FRONT_DOOR_SAVE_LATEST_CHANGED` come from plan 0256.

**Package boundary.** `packages/sandbox` depends on `@gorenku/studio-core`,
`@gorenku/studio` (server start) and `@gorenku/studio-codex` (MCP server
start). Nothing depends on `packages/sandbox`.

## Implementation Slices

Every slice keeps the local edition working and its tests green. The plan
completes only when no old helper remains.

**1. Refresh the inventory.** Re-run the `fs` import scan and classify every
module into the four kinds above. Put the final list in the ADR's appendix. Any
module whose kind is unclear is decided here, not during migration.

**2. Core contract and local store.**

- Add `project-file-store/` per the shape gate. Move disk resolution into
  `local/local-paths.ts` and hashing into `hashing.ts`.
- Add `configureProjectFileStore` and `files` on the `withProject` handle.
- Configure the local store in the CLI, Studio server and Codex panel server
  entrypoints, and in the shared test setup.
- Add the conformance test suite (see Tests). No callers move yet.

**3. Import, persistence and Studio delivery.**

- Move `project-asset-files/*` to the store.
- Add `deliverProjectAssetFileById` and the supporting-file delivery.
- Change `asset-file-response.ts` and `supporting-file-response.ts` to map
  `ProjectFileDelivery`.
- Remove `absolutePath` from `ResolvedProjectAssetFile` and update its callers.

**4. Trash and temporary files.** Move
`trash/{asset-file-lifecycle,trash-file-staging,trash-manifest}.ts` and
`project-temporary-files/cleanup.ts` to `files.move`, `files.delete` and
`files.list`.

**5. Previs, shot plans and references.** Move:

- `face-masked-references/*`
- `shot-plan-previs/*`
- `shot-plan-assets/reference-import.ts`
- `shot-plan-staging/recording.ts`
- `reference-files/sources.ts`
- `media-generation-review/*`

**6. Screenplay, worlds, voices, visual language, library.** Move:

- `screenplay/*` (project-file parts)
- `location-worlds/*`
- `cast-voices/validation.ts`
- `visual-language-paths.ts`
- `commands/inspiration-commands.ts`
- `commands/create-movie-project.ts`
- `resources/project-library.ts`
- `sample-film/install-sample-film.ts`
- `database/lifecycle/asset-file-backfill/*`

Convert the remaining synchronous project-file calls to async.

**7. Codex panel server and CLI.**

- Move the Codex modules listed in the inventory. `reference-thumbnails.ts`
  uses `files.localPath` for `sharp`.
- Point CLI commands that touch project files at core operations or `files`.
  Outside-file readers stay as they are.

**8. Remove old paths and add guardrails.**

- Delete the removed helpers and any now-empty modules.
- Add the boundary tests below.
- Update docs.

**9. Sandbox file index and bucket store.**

- Add `file-index/` and `bucket-project-file-store/`, using plan 0256's
  `saver/storage-client.ts` for stored-file reads and links. Add the two
  entrypoints.
- Run the conformance suite against the bucket store with a fake bucket, plus
  an opt-in suite against real R2.

**10. Saver changes.**

- Start without project files.
- Build the file list from the index.
- Use conditional writes for stored files (with content type) and for `latest`.

**11. End-to-end check in a real sandbox.**

- Urban Basilica plus about 20 GB of synthetic takes.
- Measure start time.
- Check video seeking via links, the agent viewing an unfetched image, Empty
  Trash of unfetched takes (no downloads), and a crash between save cycles.
- Check two writers racing on `latest` (the second stops with "Not saved").

## Tests And Guardrails

**Behavior.**

- **Store conformance suite** in core: one set of behavior tests every
  `ProjectFileStore` must pass. It covers:
  - `create` refusing an existing path;
  - `replace`, `move` and `delete` on files and directories;
  - `list` recursion;
  - range reads at the edges;
  - `hash` matching `asset_file.content_hash`;
  - `deliver` for full and partial ranges;
  - `localPath` returning a readable file.

  Run it against `LocalProjectFileStore` in core, and against
  `BucketProjectFileStore` with a fake bucket in `packages/sandbox`. An opt-in
  run uses real R2.
- **Runtime fail-fast:**
  - a project operation in an unconfigured process fails with
    `CORE_PROJECT_FILE_STORE_NOT_CONFIGURED` before any write;
  - `create` on an existing path fails with `CORE_PROJECT_FILE_EXISTS` before
    writing bytes.
- **Bucket store:**
  - an unfetched file is fetched once and its hash is checked;
  - a hash mismatch fails with `CORE_PROJECT_FILE_UNAVAILABLE` and leaves no
    partial file;
  - `move` and `delete` of unfetched files make no bucket calls;
  - `deliver` returns a link for unfetched files and a stream for new local
    files.
- **Saver:**
  - the file list is built from the index, including unfetched rows;
  - a lost `latest` race does not overwrite and surfaces "Not saved".
- **Studio server:** a `link` delivery returns 302; a `stream` delivery keeps
  today's 200/206/416 behavior (existing tests).

**Architecture.** Import boundaries only, no name inventories:

- Project-path disk resolution (`project-file-store/local/`) is importable only
  from inside `project-file-store/`.
- Modules that use the project path validators must not import `node:fs` for
  those paths. Enforce this as an import boundary on the `files/` and
  `project-file-store/` modules.
- Inside `packages/sandbox`, storage network calls live only in
  `saver/storage-client.ts`.
- `packages/sandbox` imports core only through `@gorenku/studio-core/server`.

## Documentation

- New ADR `docs/decisions/0135-route-project-file-access-through-one-store.md`
  (0134 is planned by 0256; renumber if 0135 is taken by then). It records:
  - the store contract;
  - the two implementations;
  - runtime selection;
  - the inventory appendix.
- `docs/architecture/project-asset-storage-conventions.md`: file access goes
  through the store; `create` versus `replace`.
- `docs/architecture/reference/project-files-and-assets.md` and
  `reference/project-relative-paths.md`: disk resolution is private to the
  local store.
- `docs/architecture/layers-of-responsibility.md`: the sandbox package's role.
- `docs/architecture/architecture-test-registry.md`: the new import
  boundaries.
- Stage 1 sandbox and Saver documentation, wherever stage 1 puts it: the Saver
  changes.

## Final Verification

- `pnpm build`, `pnpm test`, `pnpm lint`, `pnpm check`, and the sandbox
  package's tests including the opt-in R2 suite.
- Local edition: open Urban Basilica in Studio and walk the main surfaces:
  - cast, locations, shot plans and previs playback with seeking;
  - Trash and Empty Trash;
  - a generation review, a reference import and a screenplay source update.
- Sandbox: Slice 11 results recorded, including start time for the 20 GB
  project.
- Architecture shape review:
  - inspect `git diff --stat`;
  - inspect both store implementations and every heavily changed file;
  - confirm `project-file-store/index.ts` stays a thin entrypoint;
  - confirm no generic file-utils module appeared;
  - confirm no domain branches in either store;
  - confirm no old helper names remain;
  - confirm no compatibility path.

## Completion Checklist

### Review Area

- [ ] Stage 1 (sandbox, Saver, bucket layout, file list) is working before
      Slice 2 starts.
- [ ] The implementation keeps core as the owner of project file access, and
      `packages/sandbox` as the only owner of bucket access.
- [ ] The final module shape matches the Architecture Shape Gate. No god file,
      generic file-utils module or dispatcher was added.

### Architecture And Contracts

- [ ] `ProjectFileStore` and its types are exported from
      `@gorenku/studio-core/server` with the names in Contracts.
- [ ] `configureProjectFileStore` fails fast when missing or repeated. Every
      entrypoint and the test setup configure a store explicitly.
- [ ] `withProject` exposes `files`.
- [ ] `ResolvedProjectAssetFile.absolutePath` is removed.
      `deliverProjectAssetFileById` and supporting-file delivery are added.
- [ ] `CORE_PROJECT_FILE_*` and `SANDBOX_*` codes are structured
      diagnostics with suggestions where useful.
- [ ] No aliases, shims or sync variants of removed helpers remain.

### Implementation Slices

- [ ] Slice 1: inventory refreshed and every module classified.
- [ ] Slice 2: contract, local store, runtime selection and conformance suite.
- [ ] Slice 3: import, persistence and Studio delivery migrated;
      `absolutePath` removed.
- [ ] Slice 4: Trash and temporary files migrated.
- [ ] Slice 5: previs, shot plans, references and generation reviews migrated.
- [ ] Slice 6: screenplay, worlds, voices, visual language, library, project
      creation, sample film and backfill migrated. Sync calls converted.
- [ ] Slice 7: Codex panel server and CLI project-file users migrated.
- [ ] Slice 8: old helpers deleted, guardrails added, docs updated.
- [ ] Slice 9: sandbox bucket module, file index, bucket store and entrypoints.
- [ ] Slice 10: Saver starts without project files, builds file lists from the
      index, and uses conditional writes.
- [ ] Slice 11: end-to-end sandbox check with a 20 GB project.

### Tests And Guardrails

- [ ] Conformance suite passes for both stores (bucket store with a fake bucket
      and opt-in real R2).
- [ ] Fail-fast runtime tests pass.
- [ ] Bucket store tests for fetch-once, hash mismatch, no-download
      move/delete, and link versus stream delivery pass.
- [ ] Saver tests for index-based file lists and the lost-`latest`-race path
      pass.
- [ ] Import-boundary tests for disk resolution, the bucket library and the
      sandbox-to-core boundary are added. No name inventories.

### Documentation

- [ ] ADR added, with the inventory appendix.
- [ ] Storage conventions, files-and-assets reference, project-relative-paths
      reference and layers-of-responsibility updated.
- [ ] Architecture test registry updated.
- [ ] Stage 1 sandbox and Saver docs updated for the Saver changes.
- [ ] Historical plans not edited for naming.

### Final Verification

- [ ] Root checks and sandbox tests pass.
- [ ] Local edition manual walk-through on Urban Basilica done.
- [ ] Sandbox end-to-end results recorded.
- [ ] `git diff --stat` reviewed. Large or heavily changed files inspected.
      `index.ts` files thin.
- [ ] No checklist item satisfied by accepting unreviewable code structure.

## Sources

- AWS and Cloudflare sandbox research, storage design and measurements: the two
  Artifacts linked in Context.
- Apache OpenDAL:
  - Node docs: https://opendal.apache.org/docs/nodejs/
  - error kinds: https://opendal.apache.org/docs/rust/opendal/enum.ErrorKind.html
  - Node error conversion: `bindings/nodejs/src/lib.rs` (`format_napi_error`,
    marked `FIXME: handle error correctly`) in https://github.com/apache/opendal
  - Node API from the published type definitions of `opendal@0.49.13`
- FlyDrive:
  - https://flydrive.dev/docs/disk_api
  - R2: https://flydrive-dev.pages.dev/docs/services/r2
- Flystorage:
  - https://github.com/deltic-oss/flystorage
  - https://flystorage.dev/api/
- Cloudflare R2:
  - S3 extensions (conditional PutObject):
    https://developers.cloudflare.com/r2/api/s3/extensions/
  - S3 compatibility: https://developers.cloudflare.com/r2/api/s3/api/
  - limits: https://developers.cloudflare.com/r2/platform/limits/
  - pricing: https://developers.cloudflare.com/r2/pricing/
- Cloudflare Sandbox:
  - lifetime and disk erasure:
    https://developers.cloudflare.com/sandbox/concepts/lifetime/
  - container limits (20 GB disk):
    https://developers.cloudflare.com/containers/platform-details/limits/
- npm registry and GitHub API figures, retrieved 2026-11-10.
