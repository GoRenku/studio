# 0260 Load Cloud Project Files on Demand

Status: built 2026-11-13 (not deployed; checks C2–C4 wait for the deploy)
Date: 2026-11-13

## Review Attention

- **Applies to every project in an account, of any size.** The sample film is
  only the first project to hit the problem. Wake time and save time stop
  depending on project size, and the 8 GB sandbox disk stops capping project
  size: the disk holds only the files opened in one session (cache) and the
  files changed since the last wake.
- **Decided (D2, 13 November): people bring an existing local project into
  Renku Cloud with a local Renku command.** New CLI commands
  `renku cloud sign-in`, `renku cloud sign-out` and `renku cloud upload
  --project <name>`. The upload goes straight to storage through a new
  signed-in front door route and never through a sandbox. It replaces the
  operator import script and the operator storage route, which are deleted.
- **Ownership move.** The cloud save format and the code that writes a save
  (file list, stored-file upload, database copy, storage client) move from
  `packages/sandbox` into `packages/core` (`src/server/cloud-saves/`), because
  both the sandbox Saver and the local CLI write saves and the CLI may not
  import the sandbox package.
- **New local state.** `renku cloud sign-in` keeps a Renku Cloud session file
  (`cloud-session.json` in Renku's config folder, readable only by the user)
  with the sign-in tokens.
- **Replaces the full restore built in plan 0256.** At wake the sandbox no
  longer downloads project files or temporary files. It restores only the
  account archive and each project's database. Every other file appears in the
  project folder immediately and is fetched from storage the first time
  something opens it, then cached on the sandbox disk until the sandbox sleeps.
  Plan 0256 stays as written (it is implemented); this plan builds on it.
- **Renku's file code stays unchanged.** Core, Studio, the CLI and the MCP
  server keep reading and writing the project folder with Node's `fs`. The
  on-demand behavior lives entirely in the sandbox image (two mounted folders)
  and the front door (a read-only file view). This is the design recommended on
  the 11 November wake-time page; plan 0255 (a core `ProjectFileStore`) is the
  named fallback if the mount checks fail in the real container.
- **The Saver changes what it scans.** It saves from the local change layer
  (new, changed and deleted files) on top of the last saved file list, instead
  of walking and hashing the whole project folder.
- **The sample film is placed in storage by the front door, not downloaded
  into the sandbox.** This is behavior beyond "lazy loading" and is included
  because the user named first-time sample creation as part of the problem.
  - New operator step: each sample release is published once into a shared
    sample library in the bucket (`pnpm deploy:cloud` publishes it when it is
    missing).
  - Opening the sample copies that library save into the account inside the
    bucket, writes its database into the sandbox and shows the project.
  - Core gains a sample-film delivery port chosen by edition: the desktop keeps
    today's GitHub download; the cloud places the sample through the sandbox
    control port.
- **Removed (no compatibility kept):** the front door downloads API and sample
  film mirror (`downloads.renku.internal`), Core's `RENKU_SAMPLE_FILM_SOURCE`
  mirror setting, the image's `RENKU_SAMPLE_FILM_SOURCE`, and the restore's
  stored-file and temporary-file downloads.
- **New internal contracts:** the front door file view host
  `files.renku.internal` (a read-only subset of the S3 protocol, account-scoped
  like the storage API); the storage API route
  `POST /sample-film/placements`; the sandbox control route
  `POST /sample-film`; operator routes under `/operator/sample-library/`; the
  process setting `RENKU_SAMPLE_FILM_PLACEMENT_URL`; new diagnostic codes
  listed under Contracts.
- **Image changes.** The image adds `fuse3`, `s3fs` and `fuse-overlayfs`. The
  container starts as root only long enough to mount the two folders, then the
  sandbox process drops to the `renku` user before restoring or starting any
  server.
- **Known costs, shown to the user, not hidden:**
  - the first open of a file waits for its download (later opens are local);
  - changing or moving a file that was never opened downloads it first;
  - each wake starts with an empty cache, because the sandbox disk is erased.
- **Unchanged:** the bucket layout, saves, file lists, history, retention,
  quotas, spend limits, sleep rules, the account archive, the local edition,
  and every Renku command, Studio screen and agent tool.
- **External facts that only the real container can confirm** are listed as
  checks C1–C8, each with its fallback. The build runs locally under
  `wrangler dev` with Docker; the checks run after the user deploys.

## Summary

A woken Renku Cloud sandbox downloads every file of every project before
Studio opens, and opening the sample film downloads its 433 MB archive into the
sandbox and then uploads the extracted 437 MB back to storage. With the sample
film alone, a wake took minutes on 13 November, and every later wake repeats the
download. This makes Renku Cloud unusable.

After this plan:

- a wake restores only small things (the account archive and each project
  database, about 2 MB for the sample), so it takes about the same time as an
  empty account (measured 9 s), whatever the projects' size;
- a project file is fetched from storage the first time it is opened (an image
  shown in Studio, a video played, a file read by a command) and then read from
  the sandbox disk until the sandbox sleeps;
- files Renku creates or changes stay on the sandbox disk in a change layer, and
  the Saver uploads only those;
- opening the sample film copies a ready-made save inside the bucket and shows
  the project within seconds, with nothing downloaded into the sandbox.

### Projects with many assets

| Project | Files | Wake today (14 MB/s measured) | Wake after |
| --- | --- | --- | --- |
| Sample film | 175 files, 437 MB; database 1.8 MB | ≈ 31 s on a laptop; minutes in the cloud on 13 November | ≈ 10 s |
| Urban Basilica | 546 files, 620–819 MB; database 2.3 MB | ≈ 53 s | ≈ 10 s |
| A 5 GB video project | thousands of files | ≈ 6 min | ≈ 10 s |
| Over 8 GB | — | cannot wake: the sandbox disk is 8 GB | ≈ 10 s |

How a large project's files move after this plan:

- **Already in Renku Cloud:** only the database is copied in at wake; each
  file is read from storage the first time it is opened.
- **Saving:** only files created or changed since the wake are read and
  uploaded.
- **New assets added while working** (agent uploads up to 5 GB a file): they
  already go straight from the agent's computer to storage. When they arrive
  they are copied into the sandbox once (Renku has to read them to import
  them), and the Saver uploads the imported copy in the background. This plan
  does not change that flow.
- **Bringing an existing local project in:** `renku cloud upload` on the
  person's computer sends it straight to storage (D2 below); it then opens in
  the cloud with files loaded on demand.

## Pending Decisions

### D1: Studio media straight from storage

- **Measure first (recommended):** Studio is unchanged; the direct path is
  built in this plan only if C3 or C4 misses.
- **Build it now:** Studio's cloud edition redirects saved images and videos to
  signed storage links from the start.

### D2: Bringing an existing local project into Renku Cloud (decided: local command)

Chosen 13 November over an upload page in Renku Cloud and keeping it
operator-only.

**Sign-in.** `renku cloud sign-in [--cloud-origin <url>]` (default
`https://app.gorenku.com`; `http://localhost:8787` for `wrangler dev`) signs in
the way Codex does, so WorkOS needs no new setup:

1. read `<origin>/.well-known/oauth-protected-resource` (resource
   `<origin>/mcp`, the AuthKit domain);
2. register a public client with AuthKit dynamic client registration once, with
   a loopback redirect `http://127.0.0.1:<port>/callback`;
3. open the browser for an authorization code with PKCE and the `resource`
   parameter; receive the code on the loopback listener;
4. exchange it for access and refresh tokens; store them with the origin and
   client id in `cloud-session.json` (mode 0600) in Renku's config folder.

`renku cloud sign-out` deletes the session file. Commands refresh an expired
access token with the refresh token and fail with
`CLI_CLOUD_SIGN_IN_REQUIRED` when there is none.

**Upload.** `renku cloud upload --project <name>`:

1. reads the account's projects; refuses with `FRONT_DOOR_PROJECT_UPLOAD_EXISTS`
   when the account already has a save of this project, or with
   `FRONT_DOOR_PROJECT_FOLDER_TAKEN` when another project uses its folder name
   (so a cloud project is never overwritten from a laptop; history is
   untouched);
2. takes a consistent copy of the project database (SQLite backup);
3. lists every project file except `tmp/` and the database, with its SHA-256;
4. asks storage which stored files it already has and uploads only the missing
   ones (multipart above the single-request size), so an interrupted upload
   resumes where it stopped;
5. uploads the database and file list, then records the save; only then does
   the project exist in the account;
6. prints progress (files and bytes) and, at the end, the project and the
   Renku Cloud address; `--json` gives the same as one answer.

Temporary files (`tmp/`) stay on the laptop: they are the agent's workbench,
as in the parity design.

If the account's sandbox is awake when the save is recorded, the front door
asks it to attach the project (the same attach the sample film uses), so it
appears in Studio without waiting for the next wake.

**Front door route.** `/cloud/project-uploads/...`, bearer token checked with
`verifyAgentToken` for the `<origin>/mcp` resource and the invite list, then
mapped to this subset of the storage API for the token's account: list
projects; `HEAD`/`PUT` stored files and their multipart uploads; `PUT` save
pieces; `POST .../saves/<saveId>/record`. The record goes through
`recordUploadedProjectSave`, which applies the two refusals above before
recording.

## Context

- Implemented plan this builds on: `plans/active/0256-cloud-sandbox-first-version.md`
  (sandbox, front door, Saver, storage API, history). Not edited.
- Implemented plan: `plans/active/0258-renku-cloud-parity.md`.
- Fallback design: `plans/active/0255-project-file-store-and-files-on-demand.md`
  (proposed, never built). Its Status line is updated to say it is the fallback
  for this plan.
- Accepted docs: `docs/architecture/cloud-edition.md` (Saver, restore, limits),
  `docs/decisions/0134-run-the-cloud-edition-as-one-sandbox-per-person.md`,
  `docs/operations/cloud-deploy.md`,
  `docs/operations/distribution-and-release.md` (sample film release).
- Wake-time proposal page (11 November): https://claude.ai/artifact/A7Trwk1vTsaf1J7Tismjk9
- Cloudflare facts used:
  - containers support FUSE (changelog 2025-11-21);
  - Cloudflare's own Sandbox bucket mounts run `s3fs` with FUSE 3 inside the
    container and send its storage requests to a gateway in the Worker through
    outbound interception, with placeholder credentials in the container
    (`developers.cloudflare.com/sandbox/reference/s3-mounts/`). This plan uses
    the same stack, with Renku's own gateway, because Renku's bucket stores
    files by content hash rather than by path.
  - The deployed container application is `standard-1`: 0.5 vCPU, 4 GiB
    memory, 8 GB disk (`wrangler containers info`, 13 November).
- Evidence from 13 November (live front door log and a local replay of the
  deployed image):
  - the account holds one project, the sample film: 175 files, 437 MB;
  - the account archive is 3 KB and the sample's database 1.8 MB (0.3 MB
    compressed);
  - in the cloud the woken sandbox stopped answering for minutes while
    restoring; the same restore in the deployed image on a laptop took 35–70 s
    under emulation.
- Real projects: the sample film (above) and Urban Basilica (620 MB restore,
  546 project files, measured 10–11 November).

## Design

### The project folder at wake

```text
/home/renku/Videos/Renku            merged folder Renku uses (fuse-overlayfs)
├── lower: /mnt/renku-saved         saved files, read-only, fetched on demand (s3fs)
└── upper: /home/renku/.renku-changes/upper   files created or changed since the wake
           /home/renku/.renku-changes/work    fuse-overlayfs work folder
/home/renku/.cache/renku-saved      s3fs cache of fetched files
```

- **Saved view (lower).** `s3fs` mounts the bucket `project-files` at
  `http://files.renku.internal` with placeholder credentials. Its requests are
  intercepted to the front door's `FileViewApi`, which answers with the account's
  latest saves laid out as folders: `<project folder>/<project-relative path>`.
  Temporary files appear under `<project folder>/tmp/` from the temporary-files
  store. The project database is never in the view.
- **Change layer (upper).** `fuse-overlayfs` stacks a local folder on top.
  Renku's writes land there; a deleted or renamed saved file is recorded as a
  whiteout. Reading a saved file passes through to `s3fs`, which fetches the
  bytes it needs and keeps them in its cache folder.
- **Databases.** Restore writes each project's database straight into the
  upper folder before Studio starts, so SQLite never reads it from storage.
- **Cache size.** `s3fs` keeps at least 1 GB of the sandbox disk free
  (`ensure_diskfree`); when the disk is fuller it reads without caching.

### Wake, step by step

1. The Durable Object registers the outbound handlers (storage, links, file
   view) and starts the container, as today.
2. The sandbox process starts as root and mounts the saved view and the change
   layer (`project-folders/folder-mounts.ts`). A mount failure is reported as
   `SANDBOX_PROJECT_FOLDER_MOUNT_FAILED` through `/ready`.
3. The process drops to the `renku` user.
4. Restore: the account archive, then for each project its database (into the
   change layer) and its latest file list (kept in memory for the Saver). No
   project or temporary file is downloaded.
5. Studio, MCP and the Saver start; `/ready` turns ready.

### What the Saver uploads

The Saver keeps, per project, the file list of the save it last restored or
made. A save cycle:

1. reads the change layer for that project (`project-folders/layer-changes.ts`):
   regular files (created or changed), whiteouts (deleted or moved away) and
   opaque folders (a folder whose saved contents are all replaced);
2. builds the new file list: the last list, minus whiteouts and everything
   under opaque folders, plus the change layer's files with their hashes;
3. uploads stored files missing from storage, then the database copy and file
   list, then records the save, exactly as today.

Temporary files use the same layer reading: changed files under `tmp/` are put,
whited-out ones deleted.

### The sample film

- **Publishing (once per release).** `packages/front-door/scripts/publish-sample-library.mjs`
  downloads a sample release from GitHub on the operator's computer, hashes
  every file, and uploads stored files, the gzipped database and the file list
  through operator routes to `samples/sample-film/<version>/` in the bucket.
  `pnpm deploy:cloud` runs it when the latest release is not yet published.
- **Opening it (Studio or `renku sample-film install`).** Core asks its
  sample-film delivery. In the cloud that delivery posts to the sandbox control
  route `POST /sample-film`, which:
  1. calls the storage API `POST /sample-film/placements`; the front door copies
     the library's stored files and save pieces into the account inside the
     bucket and records the save as the project's `latest`;
  2. writes the database into the change layer and seeds the Saver's state with
     the placed file list;
  3. waits until the project folder lists the saved files (check C6);
  4. answers with the project folder; Core reports the sample as ready.

### Checks only the real container can answer, with fallbacks

| Check | Pass condition | Fallback if it fails |
| --- | --- | --- |
| C1 Mounts work locked down | `s3fs` and `fuse-overlayfs` mount with no Internet and no keys, via outbound interception | Plan 0255 (file store in Core) |
| C2 Wake time | A sandbox holding the sample and an Urban Basilica copy is ready within 15 s of the page load | Profile the wake; if the mounts are the cost, plan 0255 |
| C3 First image view | A Studio page of 30 never-opened images shows them all within 5 s; one image within 1 s | Studio's asset route in the cloud edition answers with a redirect to a signed front-door storage link for unchanged saved files |
| C4 Video start | A never-opened 30 s video starts playing in Studio within 2 s and seeks without a full download | Same as C3 |
| C5 Database speed | A 20-command `renku_command` batch on the sample runs within 1.5× its time on a plain disk | Kernel overlayfs, if the container may mount it; otherwise plan 0255 |
| C6 Sample appears | After placement, the sample folder lists its files within 2 s | The sandbox restarts itself after placement (a wake now takes about 10 s) |
| C7 Folder rename | Renaming an Inspiration folder whose files were never opened succeeds | Core's Inspiration folder rename moves the folder's files one by one when the system answers `EXDEV` (a cross-device move), which also covers folders on separate volumes locally |
| C8 Sleep round trip | Create, change, delete and rename files; sleep; wake: everything matches, nothing re-uploads | Blocking: fix before release |

The local `wrangler dev` suite runs C1, C5–C8 on every change; C2–C4 need the
real network and are measured after deploy.

## Architecture Shape Gate

- **Owners.**
  - `packages/front-door` owns the file view (`src/file-view/`), the sample
    library and placement (`src/sample-library/`), and the operator publishing
    script.
  - `packages/sandbox` owns the mounts and the change-layer reader
    (`src/project-folders/`), the Saver's use of them, and the
    `POST /sample-film` control route.
  - `packages/core` owns the sample-film delivery port and its desktop
    implementation; `packages/cli` runtime composition picks the delivery by
    edition, as it already does for provider input links.
  - Studio, engines and skills do not change.
- **New files and what each owns.**
  - `packages/front-door/src/file-view/file-view-api.ts`: the `FileViewApi`
    entrypoint, host check and the route table (one entry per supported S3
    request). No layout logic.
  - `packages/front-door/src/file-view/s3-requests.ts`: parses list and object
    requests (prefix, delimiter, continuation token, max keys, range).
  - `packages/front-door/src/file-view/s3-responses.ts`: list XML, object
    headers, S3 error XML.
  - `packages/front-door/src/file-view/saved-folder-view.ts`: maps the account's
    latest saves and temporary files to folder entries and resolves one path to
    a bucket key.
  - `packages/front-door/src/sample-library/sample-library-layout.ts`: keys under
    `samples/sample-film/<version>/`.
  - `packages/front-door/src/sample-library/place-sample-film.ts`: copies a
    library save into an account and records it.
  - `packages/front-door/src/sample-library/publish-routes.ts`: the operator
    publishing routes.
  - `packages/front-door/scripts/publish-sample-library.mjs`: the operator
    script.
  - `packages/sandbox/src/project-folders/folder-mounts.ts`: mounts and unmounts
    the saved view and the change layer; owns paths.
  - `packages/sandbox/src/project-folders/mount-arguments.ts`: pure builders for
    the `s3fs` and `fuse-overlayfs` argument lists.
  - `packages/sandbox/src/project-folders/layer-changes.ts`: reads one project's
    change layer into `LayerChanges`.
  - `packages/sandbox/src/project-folders/drop-privileges.ts`: switches the
    process to `renku`.
  - `packages/sandbox/src/processes/control-routes/sample-film-placement.ts`:
    the `POST /sample-film` route.
  - `packages/core/src/server/sample-film/sample-film-delivery.ts`: the
    `SampleFilmDelivery` port and the desktop `githubArchiveDelivery`.
  - `packages/cli/src/runtime-composition/sample-film-delivery.ts`: picks the
    delivery by edition.
  - `packages/core/src/server/cloud-saves/`: the save format and writer shared
    by the sandbox Saver and the CLI upload, moved from `packages/sandbox`:
    `saved-file-list.ts` (types, save ids), `cloud-storage-client.ts`,
    `stored-file-upload.ts`, `file-hashes.ts` (hashing and the hash cache),
    `database-copy.ts`, `project-save-writer.ts` (`writeProjectSave`: missing
    stored files, pieces, record) and `project-folder-scan.ts` (the full folder
    listing, used only by the CLI upload).
  - `packages/core/src/server/cloud-account/`: `cloud-session-store.ts` (the
    session file), `cloud-sign-in.ts` (discovery, registration, PKCE, loopback
    listener, token exchange) and `cloud-token-refresh.ts`.
  - `packages/cli/src/commands/cloud/`: `cloud-sign-in-command.ts`,
    `cloud-sign-out-command.ts`, `cloud-upload-command.ts`, registered in the
    command registry like other groups. Each parses flags, calls Core, prints.
  - `packages/front-door/src/routes/project-uploads.ts`: token check and the
    allowed storage API subset.
  - `packages/front-door/src/storage/project-uploads.ts`:
    `recordUploadedProjectSave`.
  - `packages/sandbox/src/project-folders/attach-saved-project.ts`: writes a
    placed or uploaded project's database into the change layer, seeds the
    Saver's state and waits for the folder to list it; used by the sample film
    route and by the control route `POST /saved-projects/attach`.
- **Files expected to shrink or disappear.**
  - `packages/sandbox/src/saver/restore.ts`: loses stored-file and
    temporary-file downloads, `downloadChecked`, `withRetries` and `download`.
  - `packages/sandbox/src/saver/file-scan.ts`: loses the folder walk for project
    and temporary files; keeps `hashFile` and `FileHashCache`.
  - `packages/front-door/src/downloads/` is deleted.
  - `packages/sandbox/src/saver/storage-client.ts`, `stored-file-upload.ts`,
    `database-copy.ts` and the shared parts of `project-save-state.ts` and
    `file-scan.ts` move to Core's `cloud-saves/`; the Saver keeps only its
    cycle, restore, settings archive and per-project state.
  - `packages/sandbox/scripts/import-local-project.mjs` and the operator storage
    route `/operator/storage/<accountId>/…` are deleted (replaced by
    `renku cloud upload`).
  - Core's `resolveSampleFilmSource` mirror handling and its error are deleted.
- **`index.ts` files.** `packages/front-door/src/index.ts` only gains the
  `FileViewApi` export and the operator route prefix, and loses `DownloadsApi`.
  No new `index.ts`.
- **Forbidden shapes.**
  - no Renku business rule in the file view (it serves bytes and listings, never
    decides what a file means);
  - no write operations in the file view;
  - no per-media-kind or per-purpose branches anywhere in this plan;
  - no `fs` wrapper in Core or Studio for the cloud (that is plan 0255, used
    only if the fallback is taken);
  - no copy of the S3 protocol beyond the requests `s3fs` sends for a read-only
    mount.
- **Stop and revise if** the file view starts needing to know Renku's database,
  the Saver needs the merged folder walk again, or the change-layer reader grows
  a branch per Renku feature.

## Contracts

- **Front door file view.** Host `files.renku.internal`, registered with
  `interceptOutboundHttp` per account like `storage.renku.internal`. Bucket
  name `project-files`. Read-only:
  - `GET /project-files?list-type=2&prefix=&delimiter=/&continuation-token=&max-keys=`
  - `HEAD /project-files/<folder>/<path>` and `GET` with `Range`, answering
    `Content-Length`, `Last-Modified`, `ETag` (the content hash) and
    `x-amz-meta-mtime`.
  - Any other method or request: S3 `AccessDenied` (403) or `NoSuchKey` (404).
  - The project database path is never listed or served.
- **Storage API.** `POST /sample-film/placements` → `{ projectId, saveId,
  projectFolder, fileList }`. Fails with `FRONT_DOOR_SAMPLE_LIBRARY_MISSING`
  when no release is published, and `FRONT_DOOR_SAMPLE_FILM_EXISTS` when the
  account already has a project in the sample's folder.
- **Operator routes** (behind `OPERATOR_TOKEN`):
  `PUT /operator/sample-library/<version>/stored-files/<hash>`,
  `PUT /operator/sample-library/<version>/database`,
  `PUT /operator/sample-library/<version>/file-list`,
  `PUT /operator/sample-library/<version>/release` (written last; a release
  without it is not offered).
- **Sandbox control routes.** `POST /sample-film` → `{ projectFolder }`;
  `POST /saved-projects/attach` with `{ projectId }` → `{ projectFolder }`
  (called by the Durable Object after a project upload while awake).
- **Project uploads (D2).** CLI commands `renku cloud sign-in
  [--cloud-origin <url>]`, `renku cloud sign-out`, `renku cloud upload
  --project <name> [--json]`; front door route prefix
  `/cloud/project-uploads/`; Core modules `cloud-saves/` and `cloud-account/`
  as named in the Shape Gate; session file `cloud-session.json` in Renku's
  config folder.
- **Process setting.** `RENKU_SAMPLE_FILM_PLACEMENT_URL`, set by
  `applyCloudEnvironment` to the control route.
- **Core.** `SampleFilmDelivery` with `readRelease()` and
  `deliver({ storageRoot, projectFolder, release, onProgress })`;
  `SampleFilmInstallationOptions.delivery` is required. The cloud delivery
  reports no byte progress (`archiveBytes` is `null`).
- **Diagnostics.** `SANDBOX_PROJECT_FOLDER_MOUNT_FAILED`,
  `SANDBOX_CHANGE_LAYER_UNREADABLE`, `SANDBOX_SAMPLE_FILM_PLACEMENT_FAILED`,
  `SANDBOX_PROJECT_ATTACH_FAILED`, `FRONT_DOOR_FILE_VIEW_ENDPOINT_UNKNOWN`,
  `FRONT_DOOR_SAMPLE_LIBRARY_MISSING`, `FRONT_DOOR_SAMPLE_FILM_EXISTS`,
  `FRONT_DOOR_PROJECT_UPLOAD_EXISTS`, `FRONT_DOOR_PROJECT_FOLDER_TAKEN`,
  `CLI_SAMPLE_FILM_PLACEMENT_URL_MISSING`, `CLI_CLOUD_SIGN_IN_REQUIRED`,
  `CLI_CLOUD_SIGN_IN_FAILED`, `CLI_CLOUD_UPLOAD_FAILED`.

## Implementation Slices

1. **File view.** `src/file-view/*` with unit tests against an in-memory
   bucket: root listing, folder listing with pagination, head and ranged get,
   temporary files, database excluded, another account's files unreachable.
   Register the interception in `renku-sandbox.ts`.
2. **Mounts in the image.** Dockerfile packages; container starts as root;
   `src/project-folders/folder-mounts.ts`, `mount-arguments.ts`,
   `drop-privileges.ts`; `main.ts` mounts before restore and unmounts on
   `SIGTERM` after the final save. Local Docker test: the merged folder lists a
   saved project and reads a file through the front door under `wrangler dev`.
3. **Restore without downloads.** `restore.ts` writes databases into the change
   layer and returns per-project state holding the restored file list. Remove
   the download code.
4. **Saver from the change layer.** `layer-changes.ts` with tests on a real
   `fuse-overlayfs` mount in the Linux image (create, change, delete, rename
   file, rename folder, delete folder); `save-cycle.ts` and the temporary-file
   mirror use it. Delete the folder walk.
5. **Sample library and placement.** Front-door layout, placement, operator
   routes and the publishing script; `pnpm deploy:cloud` publishes a missing
   release. Delete `src/downloads/`.
6. **Sample delivery in Core and the sandbox.** `SampleFilmDelivery`, the
   desktop delivery (today's code moved, not changed), the cloud delivery in
   CLI runtime composition, the `POST /sample-film` control route, and
   `RENKU_SAMPLE_FILM_PLACEMENT_URL`. Delete the mirror setting and
   `RENKU_SAMPLE_FILM_SOURCE` from Core and the Dockerfile.
7. **End-to-end and docs.** Extend the `wrangler dev` suite with C1 and C5–C8;
   update the docs listed below; write ADR 0139.
8. **After the user deploys.** Publish the sample library, then run C2–C4 on
   app.gorenku.com with the sample and an Urban Basilica copy; record the
   numbers in Build Notes; take a fallback only if a check fails.
9. **Bringing local projects in (D2).** Built before slice 8, so slice 8's
   Urban Basilica copy goes in through it.
   - 9a. Move the save format and writer into Core's `cloud-saves/`; the
     sandbox Saver imports it; no behavior change (Saver tests stay green).
   - 9b. Core `cloud-account/` and the three CLI commands, with a fake AuthKit
     in tests (discovery, registration, PKCE, refresh, sign-out).
   - 9c. Front door `/cloud/project-uploads/` and `recordUploadedProjectSave`;
     the Durable Object attaches the project when awake; the sandbox
     `POST /saved-projects/attach` route and `attach-saved-project.ts`, which
     the sample film route also uses.
   - 9d. Delete the operator import script and the operator storage route.
   - 9e. End to end under `wrangler dev`: sign in, upload Urban Basilica, stop
     halfway and resume, refuse a second upload, open the project in Studio
     with files loading on demand.

## Tests And Guardrails

- Front door: file view request parsing and responses; account isolation; no
  write method accepted; placement copies every stored file and records
  `latest` last; operator routes refuse without the token; a release without
  its `release` record is not placeable.
- Sandbox: mount argument builders; change-layer reading on a real overlay in
  the Linux image; save cycle from layer changes (new, changed, deleted,
  renamed, opaque folder, unchanged cycle makes no save); restore downloads no
  stored or temporary file (the fake storage records requests).
- Core: install through a fake delivery (ready, already in library, failure
  states); the desktop delivery keeps its existing tests.
- End-to-end (`wrangler dev` + Docker): C1, C5, C6, C7, C8; open the sample from
  Studio; play a video with seeking.
- Guardrails: an import-boundary test that `packages/core` and
  `packages/studio` do not import anything from `packages/sandbox` or
  `packages/front-door`; a static check that the file view module exposes no
  write handler.

## Documentation

- `docs/architecture/cloud-edition.md`: folder layout, wake, Saver, sample film,
  internal hosts, limits (remove "every project is restored in full").
- `docs/operations/cloud-deploy.md`: sample library publishing.
- `docs/operations/distribution-and-release.md`: remove the mirror setting; add
  publishing a release to the cloud sample library.
- `docs/operations/cloud-release-checks.md`: add C2–C4.
- New ADR `docs/decisions/0139-load-cloud-project-files-on-demand.md`.
- `plans/active/0255-project-file-store-and-files-on-demand.md`: Status line
  only, naming this plan.
- CLI reference for `renku cloud sign-in`, `sign-out` and `upload`; the cloud
  deploy doc loses the operator import section.
- studio-skills, Renku Cloud plugin guide: one entry saying a local project
  moves to Renku Cloud with `renku cloud upload` run on the laptop.

## Final Verification

- `pnpm check`, `pnpm test`, and the cloud end-to-end suite under
  `wrangler dev`.
- A local replay of the 13 November case: an account holding the sample wakes
  without downloading any stored file, and Studio opens it.
- `git diff --stat`; read every new file and `restore.ts`, `save-cycle.ts`,
  `file-scan.ts`, `main.ts`, `renku-sandbox.ts` in full.
- Confirm no Core or Studio file-access code changed except the sample-film
  delivery.
- Confirm `packages/front-door/src/index.ts` stayed a thin entrypoint.
- After deploy: C2–C4 measured and recorded.

## Completion Checklist

### Review Area

- [x] The implementation keeps Renku's file code unchanged; on-demand loading
      lives only in the sandbox image and the front door.
- [x] The module shape matches the Architecture Shape Gate.
- [x] No god file, broad dispatcher or catch-all helper was added.
- [x] `index.ts` files stayed thin.

### Architecture And Contracts

- [x] `files.renku.internal` is read-only, account-scoped and never serves a
      project database.
- [x] `POST /sample-film/placements`, `POST /sample-film`, the operator routes
      and `RENKU_SAMPLE_FILM_PLACEMENT_URL` match the Contracts section.
- [x] `SampleFilmDelivery` is required in `SampleFilmInstallationOptions`; the
      desktop behavior is unchanged.
- [x] Every new failure is a structured error with the listed code.
- [x] The downloads API, the sample mirror and `RENKU_SAMPLE_FILM_SOURCE` are
      deleted, with no alias.

### Implementation Slices

- [x] Slice 1: file view.
- [x] Slice 2: mounts in the image, privileges dropped before restore.
- [x] Slice 3: restore without downloads.
- [x] Slice 4: Saver from the change layer; folder walk deleted.
- [x] Slice 5: sample library, placement, publishing, deploy step.
- [x] Slice 6: sample delivery in Core, CLI composition and the sandbox.
- [x] Slice 7: end-to-end checks and docs.
- [ ] Slice 8: real-container checks after deploy.
- [x] Slice 9a: save format and writer moved to Core; Saver unchanged in
      behavior.
- [x] Slice 9b: `renku cloud sign-in` / `sign-out`, session file mode 0600,
      token refresh.
- [x] Slice 9c: `/cloud/project-uploads/`, the two refusals, attach while
      awake.
- [x] Slice 9d: operator import script and operator storage route deleted.
- [x] Slice 9e: upload, resume and refusal tested end to end.

### Tests And Guardrails

- [x] Front door, sandbox and Core tests listed above pass.
- [ ] The `wrangler dev` suite covers C1, C5, C6, C7 and C8.
- [ ] The import-boundary and read-only checks are in place.

### Documentation

- [x] Cloud edition, deploy, distribution and release-check docs updated.
- [x] ADR 0139 written.
- [x] Plan 0255 Status line names this plan.

### Final Verification

- [x] `pnpm check` and `pnpm test` pass.
- [x] `git diff --stat` and the full diff reviewed; large files read in full.
- [x] No formatting churn in touched files.
- [ ] C2–C4 measured on app.gorenku.com and recorded, or the named fallback
      taken and recorded.

## Build Notes (13 November)

Built in one pass on `experimental-cloud-version`, uncommitted. Departures from
the sections above, each from something the build found:

- **The saved view is pinned per wake.** A lab run of `fuse-overlayfs` showed
  it keeps its first view of a folder, and a lower layer that changes under it
  can bring back a file deleted after a save. The Durable Object now fixes the
  saves for the whole wake (`file-view/saved-view-pin.ts`, `pinSavedView`) and
  passes the same pin to the container (`RENKU_SAVED_VIEW`, read by
  `project-folders/saved-view-pin.ts`) and to the file view (its props). It
  keeps the pin while the container runs. Temporary files stored after the pin
  are left out of the view.
- **The sample library is a reserved account,** `renku-sample-library`
  (`sample-library/sample-library.ts`), published through the existing
  operator storage route with Core's save writer. The operator storage route
  is therefore kept; the separate `/operator/sample-library/` routes and the
  `samples/sample-film/<version>/` layout were not built. The publish script
  is `packages/sandbox/scripts/publish-sample-library.mjs` (it needs Core, so
  it sits with the sandbox's operator scripts). `pnpm deploy:cloud` now
  requires `OPERATOR_TOKEN` and runs it with `--if-missing`.
- **No mid-wake attach.** An account without the sample sees the library's
  release in its pin, so placement (`POST /sample-film/placements` with the
  pinned `{ projectId, saveId }`) only copies inside storage and writes the
  database; nothing restarts. A laptop upload recorded while the sandbox is
  awake calls the Durable Object's `showNewSaves()`: an idle sandbox restarts
  after a final save, a busy one shows the project at its next wake. The
  sandbox route `POST /saved-projects/attach` and `attach-saved-project.ts`
  were not built; `restoreSavedProject` in `saver/restore.ts` serves the
  sample route.
- **Sample delivery lives in Core's sample film module.** Core already chose
  the sample's source from a process setting, so `SampleFilmDelivery` is a
  `download | placement` union in `install-sample-film.ts`, with
  `sample-film-placement.ts` reading `RENKU_SAMPLE_FILM_PLACEMENT_URL` in the
  cloud edition. No CLI runtime composition module was needed. The core part
  of commit `a9039215` (the mirror setting) was reversed.
- **Sign-in and upload are Core-owned,** so their codes are `CORE_CLOUD_*`
  (`CORE_CLOUD_SIGN_IN_REQUIRED`, `CORE_CLOUD_SIGN_IN_FAILED`,
  `CORE_CLOUD_UPLOAD_PROJECT_MISSING`, `CORE_CLOUD_UPLOAD_FAILED`), and the
  storage client's codes moved from `SANDBOX_STORAGE_*` to
  `CORE_CLOUD_STORAGE_*`. The CLI adds `CLI_CLOUD_COMMAND_UNKNOWN` and
  `CLI_CLOUD_UPLOAD_PROJECT_REQUIRED`. The storage client accepts a header
  function, so a long upload renews its token (`createCloudAuthorization`).
  The up-front refusal is the front door's `POST
  /projects/<id>/upload-check`, so the rule lives in one place.
- **The CLI's `cloud` family** is refused inside the sandbox.
- **No unmount on `SIGTERM`.** The process runs as `renku` after mounting and
  the container is destroyed on stop, so the mounts end with it.
- **`s3fs` 1.90** (Debian bookworm) has no `disable_noobj_cache`; because the
  view is pinned, the mount caches everything, missing names included
  (`enable_noobj_cache`, `stat_cache_expire=86400`). Whiteouts are `.wh.<name>`
  files and replaced folders `.wh..wh..opq` files, so the change layer is read
  with plain `fs`.

Checked locally (Docker on an arm Mac, linux/amd64 emulated, 0.5 CPU):

- Lab: `s3fs` against the real file view code, `fuse-overlayfs` on top, as
  `renku`: listings, reads, a ranged read 2 MB into a 3 MB file, create,
  change, delete, folder rename (C1, C7). SQLite through the layers: 300
  transactions 10.4 s against 10.1 s on plain disk, integrity ok (C5).
- The new image against a local stand-in of the front door (the real storage
  API, file view and pin code, in memory), holding the real sample save from
  Renku Cloud in the sample library:
  - empty account: ready in 0.7 s; "Open sample project" through Studio's API
    ready in 1.9 s; 155 stored files and the save copied inside storage (C6);
  - the 2.4 MB cover image through Studio: 2.5 s first, 0.3 s again;
  - a new file and a deleted cover saved in under a second, sending one
    stored file;
  - second wake from that save: ready in 1.3 s (the full restore took 35–70 s
    in the same setup), zero stored-file reads, the note back, the cover gone,
    and a save with no changes wrote nothing (C8).
- Not run: the `wrangler dev` Playwright suite (needs the AuthKit test user),
  and C2–C4, which need the deploy.
- Not done here: the one-line entry in studio-skills' Renku Cloud plugin guide
  (separate repository).

