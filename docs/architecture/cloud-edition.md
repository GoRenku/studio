# Renku Cloud Edition

Date: 2026-11-14

Status: current (plan 0261, built through slice 6 and checked in Wrangler's
local runtime; the lines marked for slice 7 describe what plan 0261 builds
next)

Role: topic overview

Decisions: [ADR 0140](../decisions/0140-run-renku-cloud-on-durable-objects.md)
and [ADR 0137](../decisions/0137-reach-renku-cloud-only-through-the-ai-apps-tools.md).
Operations: [cloud deploy](../operations/cloud-deploy.md) and
[cloud release checks](../operations/cloud-release-checks.md).
Parity design: [Renku Cloud Parity](renku-cloud-parity.md).
Generation contracts: [media generation reference](reference/media-generation.md).
Migrations: [Drizzle migrations](reference/drizzle-migrations.md#migrations-in-renku-cloud).

Renku Cloud is for Codex and Claude Code, in their desktop apps or CLIs. Renku
is the asset library and context engine; the agent does all real work on the
person's computer and reaches Renku only through the Renku tools of its
signed-in AI app. Core's code runs inside Cloudflare Durable Objects, one per
account and one per Project, beside the SQLite database it queries.

## Shape

```text
browser ──┐                          ┌── AccountObject (one per account, SQLite)
AI app ───┼── app.gorenku.com ───────┤     Project registry, account state, MCP
          │   Worker (packages/cloud)│     sessions, renku_command runs, Studio's
          │   sign-in, routes,       │     account routes
          │   stored-file delivery,  ├── ProjectObject (one per Project, SQLite)
          │   links, /mcp            │     Core's tables and the file index, Studio's
          │                          │     Project routes, renku commands, Codex panels
          │                          ├── R2 bucket renku-cloud: immutable file blobs
          │                          ├── static assets: Studio's web app, panel pages
          │                          └── Cloudflare Images: previews, thumbnails
```

## Components

- **The Worker** (`packages/cloud`, `@gorenku/studio-cloud`; Worker name
  `renku-front-door`) is the front door. It signs people and AI apps in,
  serves Studio's web app, sends each Studio API request to the object that
  answers it, streams stored files and signed links from R2, fetches `{ url }`
  uploads, and serves `/mcp`. Studio's routes and renku commands never run in
  the Worker; they run in the objects.
- **AccountObject**, named by the account id. Its SQLite holds the Project
  registry (`project_registry`: each Project's name, id and library summary),
  the account state (`account_document`, `studio_event`) and the saved MCP
  sessions (`mcp_session`, `mcp_session_panel_project`). It answers Studio's
  account routes, creates and deletes Projects, runs `renku_command` batches,
  and says which Project's object answers each Codex panel message.
- **ProjectObject**, named `<accountId>/<projectId>` (the id is a random UUID
  the registry gives the Project). Its SQLite holds Core's schema, the file
  index tables and the Project's identity; its key-value storage holds the
  Codex panel records. It answers Studio's Project routes, runs renku commands,
  places uploads, signs links to its files, and hosts the Codex panels.
- **R2** (bucket `renku-cloud`, binding `RENKU_BUCKET`) holds file bytes as
  immutable blobs and the account records `directory/users/<workosUserId>.json`.
  It holds no metadata Core reads.
- **Static assets** (binding `ASSETS`, from `packages/cloud/generated/static-assets/`)
  hold Studio's web app and the Codex panel pages. The Worker runs first, so a
  visitor who is not signed in goes to sign-in, and it answers
  `/codex-panels/*` with 404; only the ProjectObjects read the panel pages.
- **Cloudflare Images** (binding `IMAGES`) resizes stored images for
  `renku_view` and for the Codex panels' reference thumbnails. Renku Cloud uses
  neither Cloudflare Stream nor Media Transformations (ADR 0140, D7).

Each object's class is thin: the constructor composes its runtime inside
`blockConcurrencyWhile`, `fetch()` hands Studio's requests to Studio's Hono
app under `runWithCoreHost`, and each RPC method calls one focused module.
RPC results carry structured errors across objects.

## Host Interfaces

Core reads where it runs only through `CoreHost`
(`packages/core/src/server/core-host/core-host.ts`):

- `projects`: a `ProjectDatabaseHost`, which opens, creates, migrates, lists
  and deletes Projects; an opened Project has a database session and a
  `ProjectFileStore`;
- `account(options)`: an `AccountStateStore`, the account's named documents
  and Studio event log;
- `productFiles`: a `ProductFileSource`, the files that ship with Renku;
- `edition`: `{ kind: 'local' }` or `{ kind: 'cloud', publicOrigin }`.

A local process (the CLI, the local Studio server, the Codex panel server)
installs its host once with `installProcessCoreHost`. Each cloud object runs
every request under `runWithCoreHost`, because one isolate serves several
Projects at once. `currentCoreHost()` fails with `CORE_HOST_MISSING` when no
host was installed. Core's contract suites
(`packages/core/src/server/testing/`: `describeProjectFileStoreContract`,
`describeAccountStateStoreContract`, `describeProductFileSourceContract`) run
against both editions' implementations.

| Interface | Local edition | ProjectObject | AccountObject |
|---|---|---|---|
| `ProjectFileStore` | `LocalProjectFileStore`: Node `fs` on the Project folder | `CloudProjectFileStore`: the file index and R2 blobs | none: it holds no Project |
| `ProjectDatabaseHost` | `LocalProjectDatabaseHost`: `better-sqlite3`, Drizzle Kit, backup files | `DurableProjectDatabaseHost`: the object's SQLite, the bundled template and migrations | `AccountObjectProjectDatabaseHost`: lists and deletes through the registry; refuses to open, create or migrate a Project |
| `AccountStateStore` | `LocalAccountStateStore`: Renku's config and state folders | `AccountStateClient`: RPC to the AccountObject | `AccountObjectStateStore`: its own tables |
| `ProductFileSource` | `LocalProductFileSource`: Core's catalog and the Skills under `RENKU_SKILLS_ROOT` | `BundledProductFileSource` | `BundledProductFileSource` |
| `CoreHost.edition` | `{ kind: 'local' }` | `{ kind: 'cloud', publicOrigin }` | `{ kind: 'cloud', publicOrigin }` |

Studio, Codex and the CLI take their cloud differences as composition inputs;
none of them knows about Cloudflare:

| Input | Local edition | Cloud edition |
|---|---|---|
| Studio's `edition` | `'local'` | `'cloud'` (see [Studio In The Cloud](#studio-in-the-cloud)) |
| The CLI's provider composition (`createProviderComposition`) | a provider is available when its key is saved | a provider is available through the AI app when Engines says the cloud reaches it there; the objects compose Studio with `edition: 'cloud'`, and commands take their host's edition |
| The CLI's `CommandFiles` (`--file`, `--receipt`, `--output` paths) | `LOCAL_COMMAND_FILES`: this computer, relative to the working folder | the Project files of the object's Project |
| Core's `ProviderInputLinkIssuer` | none | the ProjectObject's 24-hour provider-input links |
| The AI app a command runs for | not set | `codex` when the MCP client named itself `codex-mcp-client` at initialize, otherwise `other` |
| Codex `panelState` (`PanelStateStorage`) | `PanelStateFolder`: files on this computer | `DurablePanelState`: the ProjectObject's key-value storage |
| Codex `panelPages` | Studio's packaged pages | the static assets, read through `ASSETS` |
| Codex `panelMediaDelivery` | bytes, read from this computer | one-hour `/cloud/links/media/<token>` links |
| Codex `referenceThumbnails` | `sharp` | Cloudflare Images, as WebP |

An import-boundary test keeps Core's local implementations (the local file
store, database host, account state, product files and Core host, and the
database lifecycle) and the local database packages (`better-sqlite3`,
`drizzle-kit`) out of the cloud package's runtime modules. `wrangler.jsonc`
aliases `better-sqlite3`, `drizzle-orm/better-sqlite3`, `drizzle-kit`,
`playwright-core` and `sharp` to modules that refuse to be used
(`CLOUD_LOCAL_DATABASE_REFUSED`, `CLOUD_LOCAL_TOOL_REFUSED`): Core, the CLI
and Codex import them for this computer's work, which never runs in the
cloud.

## Routes

| Route | Who answers |
|---|---|
| `/.well-known/oauth-protected-resource`, `/.well-known/oauth-protected-resource/mcp` | The Worker: points MCP clients at AuthKit. |
| `/cloud/sign-in`, `/cloud/sign-in/callback`, `/cloud/sign-out` | The Worker: browser sign-in with AuthKit and a signed session cookie. |
| `/cloud/status` | The Worker: a signed-in check. |
| `/mcp` | The Worker, the AccountObject and the ProjectObjects (see [Agent Requests](#agent-requests)). |
| `/studio-api/*` | The AccountObject or a ProjectObject, by the route table (see [Studio Requests](#studio-requests)). |
| `/cloud/links/<kind>/<token>` | The Worker, from R2 (see [Links](#links)). |
| `/operator/*` | The Worker, only with the `OPERATOR_TOKEN` secret: `GET /operator/accounts?email=` finds an account; `POST /operator/browser-sessions` and `POST /operator/agent-tokens` sign an invited person in without WorkOS, for the local end-to-end check. |
| `/cloud/history`, `/cloud/downloads` | Slice 7: the history page and the downloads page. <!-- slice 7: confirm --> |
| everything else | Studio's web app, for signed-in browsers. |

Sign-in is WorkOS AuthKit, with no WorkOS SDK. Browsers get a session cookie
signed with `SESSION_SIGNING_KEY`. AI apps send AuthKit access tokens whose
audience is this Worker's `/mcp` resource. The invite list (`INVITED_EMAILS`)
is checked on every request, so removing an email revokes access. An account
is created at a person's first sign-in and recorded in R2 at
`directory/users/<workosUserId>.json`.

## Studio Requests

- **The web app.** The Worker serves Studio's built app from the static
  assets to signed-in visitors and writes the account's Studio API token and
  the cloud edition into the page (`Cache-Control: no-store`). The token is
  derived per account from `SESSION_SIGNING_KEY`, so every object of the
  account checks the same token.
- **Forwarding.** The Worker refuses a request whose `Origin` is not its own,
  drops the session cookie, and sends the request to the object the route
  table (`routes/studio-api-routes.ts`) names. The first matching route wins:

| Route | Object |
|---|---|
| `POST /studio-api/projects` | The AccountObject records the new Project in the registry, gives it a new ProjectObject, and forwards Studio's own create request there; Core creates the Project from the template. A failed creation forgets the Project and deletes the object's storage. |
| `DELETE /studio-api/projects/:projectName` | The AccountObject: removes the Project from the registry and deletes its blobs and its object's storage at once. |
| `/studio-api/projects/:projectName` and everything under it | That Project's ProjectObject. |
| `POST /studio-api/star-note`, `POST /studio-api/studio/events/focus-requests/validate` | The ProjectObject of the Project the JSON body names (the account's when it names none), because Core reads that Project. |
| `GET /studio-api/studio/events/current` | The ProjectObject of the Project Studio's focus shows, which the AccountObject reads from the Studio events without opening a Project; the AccountObject when no tab shows one. |
| every other `/studio-api/*` route | The AccountObject: the library, setup, default models, Studio events, providers, the sample film, bootstrap and health. |

- **Finding a Project's object.** The Worker keeps, per isolate, which
  ProjectObject holds each Project name, so most requests cost one object
  call. A ProjectObject that holds no Project answers 421; the Worker forgets
  the entry, asks the AccountObject again, and sends a repeatable request to
  the current object, otherwise answering 409 `CLOUD_PROJECT_CHANGED`. When
  Studio's focus moves to another Project while a focus request is on its way,
  the object answers `CLOUD_PROJECT_OBJECT_MISMATCH`; the Worker reads the
  focus again once, then answers 409 `CLOUD_STUDIO_FOCUS_CHANGED`.
- **The library.** After each change, a ProjectObject reads its library
  summary (title, logline, cover, counts) and sends it to the AccountObject
  when it differs from the last one sent; the library answers from the
  registry without opening any Project.
- **Stored files** come back from the object as `Renku-Stored-Object`
  responses (see [Stored-Object Delivery](#stored-object-delivery)).

## Agent Requests

- **Transport.** `/mcp` is MCP's Streamable HTTP transport with JSON answers
  and no standing `GET` stream (`405`). Every request gets a new server and
  transport in the Worker.
- **Sessions.** A session's initialize is saved in the AccountObject for 7
  days. Each later request of the session replays the saved initialize (and
  `notifications/initialized`) before it is handled, so the server knows the
  client on whichever isolate serves it. An unknown or expired session gets
  404 `CLOUD_MCP_SESSION_NOT_FOUND`, and the client starts a new one.
- **Where each message goes.** The Worker reads each request body:
  - a `tools/list` is answered by its own server, with the Codex panel tools
    added after the five `renku_*` tools;
  - `resources/list` and `resources/templates/list` are answered from the
    panel catalog, which the Worker lists once per isolate from the same panel
    server the ProjectObjects run, so an AI app sees the panels before any
    Project is open;
  - a panel tool call or a `resources/read` goes to a ProjectObject (see
    [Codex Panels In The Cloud](#codex-panels-in-the-cloud));
  - everything else is the `renku_*` tools of its own server.

  For the messages it answers or forwards itself, the Worker applies the
  transport's protocol version check.
- **Where each command runs.** `renku_command` checks the whole batch first
  (refusals, inline files). Then the CLI's command-target function
  `readRenkuCommandTarget` (`@gorenku/studio-cli/runtime-composition`) reads
  each command with the CLI's own parser and says what it needs:
  `namedProject` (`--project`, or `project open <name>`), `currentProject`,
  `focusedProject`, `account`, or `newProject` (`create <name>`). Consecutive
  commands with the same target form a group; each new Project is a group of
  its own.
- **Running a batch.** The AccountObject runs the batch. It first places the
  uploads that arrived for the current Project, then runs the groups in
  order. A group goes to its Project's object, as the account has it when the
  group starts (an earlier command may have opened or created another), where
  the CLI runs in-process under the object's host with its output captured
  (`ProjectObject.runCommands`). A group that needs the account alone, or
  names a Project the account does not have, runs in the AccountObject, so
  Core answers as it would on a person's computer. For `create <name>` the
  AccountObject allocates the Project and its object and runs the group
  there; a failed creation is forgotten. The answer budgets are shared across
  the groups.

## Files

### The File Index And Blobs

```text
ProjectObject SQLite (tables owned by packages/cloud):
  project_file(path PRIMARY KEY, kind 'file'|'folder', blob_key, sha256,
               size, modified_ms, content_type)      folders are rows
  released_blob(blob_key PRIMARY KEY, released_ms)   no row names the blob
  pending_upload(upload_id PRIMARY KEY, blob_key, folder, file_name, size,
                 unpack, sha256, created_ms)         link issued, not placed
R2:
  directory/users/<workosUserId>.json                account record
  accounts/<accountId>/projects/<projectId>/blobs/<random UUID>
  sample-film/<version>/...                          slice 7 (D2)
```
<!-- slice 7: confirm -->

- Every row's parent folder has a row; a folder listing is a primary-key
  range query. Exists, stat, list, make folder, move, copy, remove and
  fingerprint are SQL only, synchronous, and allowed inside a transaction. A
  copy is a second row naming the same blob; nothing is copied in R2.
- A write (`writeBytes`, `writeText`) hashes the bytes in memory, puts them
  to a new blob key with R2's `sha256` option, then upserts the path's row,
  outside any transaction. Blobs are never overwritten.
- When an overwrite or a removal leaves a blob that no row names, it goes
  into `released_blob`. Blobs under `sample-film/` are never released.
  Deleting released blobs 30 days after their release, so that any
  point-in-time restore finds its bytes, is slice 7. <!-- slice 7: confirm -->
- Content operations inside a database transaction fail with
  `CORE_PROJECT_FILE_CONTENT_IN_TRANSACTION`, in both editions.
  `importExternal` fails with `CORE_PROJECT_FILE_EXTERNAL_SOURCE_UNAVAILABLE`:
  in the cloud a file from the person's computer is uploaded first. A row
  whose blob is gone answers `CLOUD_FILE_BLOB_MISSING` (404).
- Deleting a Project deletes every blob under its prefix and its object's
  storage.

### Stored-Object Delivery

`ProjectFileStore.deliver(path)` answers `{ kind: 'localFile', absolutePath }`
locally, which the local Studio server streams, and
`{ kind: 'storedObject', key, sha256, size, contentType }` in the cloud.
Studio turns a stored object into an empty response with the internal
`Renku-Stored-Object` header. The Worker honors that header only on responses
from its own objects, removes it, and:

- sets `ETag` to the SHA-256, `Accept-Ranges: bytes`, and
  `Cache-Control: private, max-age=31536000, immutable`;
- answers `304` when `If-None-Match` names that tag;
- answers one byte range with `206` (honoring `If-Range`), `416` outside the
  file, and otherwise streams the whole blob from R2.

One browser request costs one object call and at most one R2 read; the
object never streams bytes. A header that does not describe a stored object fails with
`CLOUD_STORED_OBJECT_HEADER_INVALID`.

### Links

A ProjectObject signs links to its own files; the Worker serves them from R2.
Tokens are HMAC-signed with a key derived from `SESSION_SIGNING_KEY` and name
the account, what they grant and when they expire. They need no browser
session.

| Link | Lasts | Serves |
|---|---|---|
| `/cloud/links/download/<token>` | 1 hour | One file as a download, with byte ranges. Download links from `renku_download`, saved answers and `renku_view`'s video note. |
| `/cloud/links/provider-input/<token>` | 24 hours | One file with its real content type and byte ranges, for a provider to fetch a reference input. |
| `/cloud/links/media/<token>` | 1 hour | One file with its real content type and byte ranges, for a Codex panel. |
| `/cloud/links/folder/<token>` | 1 hour | A folder as one `.tar`, built by the Worker from the file index and the blobs, with its length known up front. |
| `/cloud/links/upload/<token>` | 1 hour | A `PUT` of one file up to 95 MB (see [Uploads](#uploads)). |

Blob links carry the SHA-256 as `ETag` and `Cache-Control: private, max-age=3600`.

### Uploads

`renku_upload` takes 1 to 50 entries, each into a folder under `tmp/`
(default `tmp/uploads`), optionally with `unpack`.

- **A file on the agent's computer, up to 95 MB**: `{ fileName, size }`. The
  link is the Worker's own upload link. The Worker checks the exact size,
  streams the bytes into a new blob while hashing them, and records the
  SHA-256 on the pending upload. A wrong size answers
  `CLOUD_UPLOAD_SIZE_MISMATCH`; a pending upload that is gone answers 410.
- **A file over 95 MB, up to 5 GiB**: `{ fileName, size, sha256 }` (D5). The
  link is a one-hour presigned R2 `PUT`, signed with the agent's SHA-256 as
  the payload hash, and the answer carries the `x-amz-content-sha256` header
  the agent must send. R2 refuses bytes that do not match. The upload has
  arrived once R2 holds the blob (one `head`, whose size is checked); nothing
  is read back. A large entry without `sha256` is refused with
  `CLOUD_UPLOAD_INVALID`, saying how to compute it.
- **A public https file, up to 5 GiB**: `{ url }`. The Worker fetches it
  during the call and streams it into a new blob while hashing it: in one put
  when the response states its length, otherwise as a multipart upload in
  16 MiB parts, aborted past 5 GiB. A failed address answers
  `CLOUD_UPLOAD_FETCH_FAILED`, the others arrive, and no upload links are
  made. Hashing runs at 1.4–2.3 GB/s of CPU, so 5 GiB fits the 30 s CPU limit;
  the fetch's wall time (about 160 s for 5 GiB at 33.5 MB/s) must fit the AI
  app's tool timeout.
- **Arrival.** Arrived uploads become `project_file` rows before the next
  `renku_command`, in the order their links were made. `unpack: true` reads a
  `.tar`, `.tar.gz` or `.tgz` once in the ProjectObject and replaces
  `<folder>/<archive name without extension>/` with its files and folders. An
  archive member that is a link or a device, or whose path is absolute or
  leaves the archive, refuses the whole archive with `CLOUD_UPLOAD_ARCHIVE_REFUSED`;
  nothing from it is written, and the upload is dropped with its blob.
- **Expiry.** A pending upload whose bytes never arrive is deleted with its
  blob 7 days after its link was made, by the ProjectObject's alarm.

## Database

- **Driver.** Each ProjectObject's SQLite holds Core's Drizzle schema, run by
  Drizzle's `durable-sqlite` driver. Every statement is an in-process call.
  Transactions are `transactionSync`; the session counts the open ones, so
  the file store can refuse content calls inside them.
- **Bundled migrations and template.** Before dev, test and deploy,
  `packages/cloud/scripts/generate-project-database.mjs` writes, into the
  git-ignored `packages/cloud/generated/`, Core's Drizzle Kit migrations as
  one bundle (`project-migrations.js`, with the schema generation they set)
  and an empty Project database made with Core's local lifecycle
  (`project-template.json`: each table's statement and rows, then its
  indexes, triggers and views).
- **New Projects** start from the template in one transaction, checked to be
  at the bundled schema generation. The cloud never replays old migrations.
- **Start.** Inside `blockConcurrencyWhile`, a ProjectObject creates the file
  index tables and brings an existing Project to the bundled schema: it
  refuses a database newer than the bundle (`PROJECT_DATA044`), applies the
  bundled migrations newer than the database's `__drizzle_migrations` rows in
  one transaction, and checks the generation in `project_store_schema`. A
  statement Durable Object SQLite refuses rolls the step back and fails with
  `PROJECT_DATA042`, naming SQLite's reason; the object then refuses requests
  with `CLOUD_PROJECT_DATABASE_UNPREPARED`.
- **No backup files.** `migrateProject` reports `preMigrationBackup: null`;
  the object's point-in-time restore covers its database.
- **Rules for new migrations** (no `PRAGMA user_version`, no temporary
  tables, no transaction statements, no very long compound `SELECT`s;
  foreign keys on) are in the
  [Drizzle migrations reference](reference/drizzle-migrations.md#migrations-in-renku-cloud).
- **Deploys** never roll the Worker back past a version whose migrations
  have run: the older code refuses the newer database.

## Account Setup

- When an AccountObject starts, inside `blockConcurrencyWhile`, it records
  the account's Renku config, whose storage root `/renku-cloud/<accountId>`
  only names the account's Project Library (each Project lives in its own
  object; no file lives at that path), and links the bundled Default Model
  List (`skill:media-producer/references/default-models.json`) unless one is
  linked. What is set up already stays, so a list the agent linked survives
  restarts.
- Account state is Core's named documents (`renkuConfig`, `currentProject`,
  `defaultModelListSource`, `starNote`, `personalMediaModelLibrary`,
  `personalModelGuide/<key>`, `providerMetadata/<key>`) and the Studio event
  log. A ProjectObject reaches them by RPC to its AccountObject.
- Once the event log holds 2,500 events, compaction keeps the newest 2,000.
  A tab whose cursor is past the end gets `resetCursor: true` and starts
  again from the end.

## Files That Ship With Renku

`CoreHost.productFiles` serves two areas: `visualLanguageCatalog` and
`skills`. Before dev, test and deploy,
`packages/cloud/scripts/generate-product-files.mjs` writes
`generated/product-files.js`: every file of Core's `catalog/visual-language`
folder, and the files committed under `skills/` in the studio-skills
repository at its HEAD commit, with `SKILLS_RELEASE.json` recording that
commit and its release tag. The studio-skills repository is
`RENKU_SKILLS_REPOSITORY`, or `../studio-skills` beside this repository; the
generator fails without it. The bundle is about 1.9 MB, 490 KB gzipped (the
catalog and 301 Skill files).

`renku_guide` and Core's `skill:<skill>/<path>` references read the bundled
Skills. A Skill file named by a path on a computer is refused with
`CORE_SKILL_FILE_PATH_UNAVAILABLE`.

## Editions

- **Core** reads the edition from its host: `CoreHost.edition` and
  `currentRenkuEdition()`. No environment variable names it. The cloud
  edition carries the Worker's public origin (`PUBLIC_ORIGIN`), which
  `studio current` gives as `studio.url` and the staging recorder link uses.
- **Studio** takes `edition` when its server app is created and when its page
  is bootstrapped.
- **The CLI**'s provider composition takes the edition from the host, or as
  an option where Studio is composed; the AI app is an explicit input to each
  command.
- **Codex** takes its panel pages, panel state, media delivery and reference
  thumbnails as composition inputs.

## Studio In The Cloud

Studio's routes are the same code in both editions; only their composition
differs.

- **Routes left out.** The cloud edition has no routes for the person's
  computer: first-run setup that picks a Project Library folder
  (`/studio-api/setup` initialization), `/studio-api/studio/update`,
  `/studio-api/studio/shutdown`, `/studio-api/provider-credentials`,
  `/studio-api/telemetry`, the open-folder routes, and the local program's
  notifications. The AccountObject answers them 404.
- **Web app.** The cloud edition offers no Settings, checks for no update, and
  has no onboarding branch of its own.
- **Studio Preview** reports `delivered` only when a Studio tab is open on the
  project, and `waiting` otherwise; waiting previews show when a tab opens it
  (the same in both editions). `studio current` gives Studio's address as
  `studio.url`: the Worker's public origin in the cloud.
- **Focus.** Studio's event log is kept with the account, and an open tab
  reports what the person is looking at again as it reconnects.
- **Download in place of "Open containing folder"** for supporting files and
  the FDX. The External screenplay dialog offers the FDX export as a download
  and takes the edited file back as an upload; `screenplay fdx update
  --source` does the same for the agent. The review that follows is
  unchanged.
- **No provider keys.** Generation types list every provider with its
  availability reason, and providers not offered in the cloud cannot be
  chosen.
- **Staging recording in the person's browser.** `shot-plan staging record`
  prints the recorder link (`{"recorderUrl": …}` first with `--json`) and waits
  for the saved recording. The agent opens the link in the person's browser;
  the page records and saves through Studio as locally. Studio's Record button
  works as locally.

## Codex Panels In The Cloud

Panels stay where they are today: the Codex desktop app. Claude Code and the
Codex CLI get the same chat steps as locally.

- **Where a panel runs.** Every ProjectObject runs the Codex panel server
  in-process, connected through the MCP SDK's in-memory transport and
  initialized with the client's own saved initialize, so the panels see the
  client (Codex behaviors follow its name and capabilities). Up to 8 distinct
  client initializes keep a connected server. The panel tools run Core beside
  the Project's database, under the object's host.
- **Which Project.** The AccountObject routes each panel message
  (`routePanelMessage`). A panel opening names its Project in its `project`
  argument; that Project answers, and the session remembers it, because a
  panel's later messages name only the panel and must reach the object that
  keeps its records. A message that names no Project goes to the Project the
  session remembers, while the account still has it, and otherwise to the
  current Project. With none, it fails with `CLOUD_PROJECT_REQUIRED`; a named
  Project the account does not have fails with
  `CLOUD_PANEL_PROJECT_NOT_FOUND`. Failures come back as the panel's own
  answer.
- **Panel records** live in the ProjectObject's key-value storage, as
  structured clones. Each lasts a day after its last use, as the panel code
  decides; the object's alarm sweeps expired ones.
- **Panel pages** are Studio's built pages among the static assets, read
  through `ASSETS` when a panel's page is read.
- **Panel media and review references** reach panels as one-hour
  `/cloud/links/media/<token>` links that carry their expiry; a panel reads a
  link again before it expires. Review thumbnails are made by Cloudflare
  Images as WebP. Panel CSP `resourceDomains` include the Worker's origin.

## Agent Tools

These are the only way an AI app reaches Renku Cloud
([ADR 0137](../decisions/0137-reach-renku-cloud-only-through-the-ai-apps-tools.md)).
None of them looks inside a file. `renku_upload`, `renku_download` and
`renku_view` work in the account's current Project.

| Tool | What it does |
|---|---|
| `renku_guide({ name? })` | Skills list, a skill's `SKILL.md`, or `"<skill>/<file>"` from the bundled Skills. The `renku-cloud` plugin carries the full skills, so agents read them on their own computer; this tool is for apps without the plugin. |
| `renku_command({ commands, onFailure?, saveAnswers? } \| { runId })` | A batch of 1 to 50 commands, `{ args, files? }`, run in order in-process: argument lists, no shell, in the current Project or the one `--project` names. See below. |
| `renku_upload({ uploads })` | 1 to 50 entries: `{ fileName, size, sha256? }` for a file on the agent's computer (sent with `curl -T` to its `uploadUrl`, with its `uploadHeaders` over 95 MB) or `{ url, fileName? }` for a public https file the Worker fetches during the call. Answers `{ uploads: [{ path, status: 'waiting' \| 'arrived', uploadUrl?, uploadHeaders?, expiresAt? }] }`. |
| `renku_download({ paths?, folders?, providerInput? })` | Up to 50 file paths and 10 folders. Files get one-hour download links; each folder comes as one `.tar` with its file list. `providerInput: true` gives 24-hour links with the real content type instead, for files only. |
| `renku_view({ paths })` | Up to 8 paths. See [`renku_view`](#renku_view). |

**`renku_command` batches.**

- Every command is checked against the refusals, and the inline files are
  checked, before any command runs; one refused command refuses the whole
  batch with `CLOUD_COMMAND_NOT_AVAILABLE`, naming its index.
- Inline `files` are UTF-8 text documents at paths under `tmp/`, 5 MB in total
  per batch, written through the Project's file store just before their
  command runs.
- A command fails when it exits non-zero; every answer with `valid: false`
  exits 1. After a failure the rest are `skipped`, unless
  `onFailure: 'continue'`. A command that cannot be set up when its turn
  comes is `failed` with no exit code and the reason in `stderr`.
- The answer is `{ status: 'completed', results }`, one result per command:
  `{ index, args, outcome: 'succeeded' | 'failed' | 'skipped', exitCode?, stdout?, stderr?, answer? }`.
- Answers share a 100,000-character inline budget across the batch, wherever
  each group runs. An answer that would pass it, and every answer when
  `saveAnswers: true`, is kept as `tmp/answers/<runId>/<index>.txt` in the
  Project and returned as `answer: { path, url, expiresAt, characters }` with a
  one-hour link. Without a Project there is nowhere to keep it, and an
  over-budget answer fails with `CLOUD_COMMAND_OUTPUT_TOO_LARGE`. Error output
  has its own 100,000-character limit per batch.
- A call waits 45 seconds. A batch still running returns
  `{ status: 'running', runId, finished, total, runningCommand? }`, where
  `runningCommand` is `{ index, stdout }` of the command now running, so a
  link a command prints before a long wait (the staging recorder link)
  reaches the agent. The agent passes `{ runId }` back to keep waiting.
- Runs live in the AccountObject's memory, and run ids carry the id of the
  object's start. A run the object lost when it restarted (on a deploy, for
  example) answers `CLOUD_COMMAND_RUN_LOST`; the agent checks the project
  state before running the commands again.
- There are no variables, conditions, loops or answer passing. Commands that
  need ids from an answer go in the next batch.

The refusal list lives only in `agent-tools/refused-commands.ts` and is
matched with the CLI's own argument parser (`readRenkuInvocation`):
`studio start|stop|mcp|server`, `init`, `credentials`, `codex permissions`,
`update`, `cloud`, `generation execute|recover`, `telemetry enable|disable`,
any `--storage-root`, and `--file -` (standard input; `--file=-` too). Each is
refused with its reason. `telemetry status` is allowed.

### `renku_view`

- **Images** (`.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`, `.avif`, `.tif`,
  `.tiff`): the ProjectObject names each image's blob, and the Worker reads it
  from R2 and has Cloudflare Images resize it to at most 1,024 px on the long
  edge, never larger than the original, as JPEG. A deploy without the `IMAGES`
  binding answers `CLOUD_VIEW_IMAGES_UNAVAILABLE`; a failure in Images answers
  `CLOUD_VIEW_PREVIEW_FAILED`. Both say what to turn on.
- **Videos** (`.mp4`, `.mov`, `.webm`, `.m4v`, `.mkv`): a one-hour download
  link and a note to take frames on the agent's computer, for example with
  ffmpeg (D7). Renku stores and serves files; it takes no frames.
- Any other file answers `CLOUD_VIEW_UNSUPPORTED`.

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
  Router and World Labs, is `not-in-cloud`. Codex built-in is offered only
  when the AI app is `codex`. Route choice, the casting round and Studio read
  this from one `ProviderAvailabilityReader`, which the CLI's provider
  composition builds for the edition.
- **Native request.** `generation native-request` gives the exact provider
  request for each approved review, with each `$file` reference replaced by a
  24-hour provider-input link the ProjectObject signs.
- **Jobs.** `generation job record` keeps each provider job with its approved
  review and hash in the project database; `generation job list --unfinished`
  shows jobs nothing was imported from yet, to any later session.
- **Imports.** Outputs come in with one `renku_upload` call of links and one
  `media import --file` list, each entry with the job and the provider's
  receipt. Renku writes provenance in today's shape.
- `generation execute` and `recover` are refused.

## Moving Projects, The Sample Film And History

These are slice 7 of plan 0261. <!-- slice 7: confirm -->

- **`renku cloud upload --project <name>`** (local, after <!-- slice 7: confirm -->
  `renku cloud sign-in`): migrates the local database to the current schema
  first (after the usual backup), sends the blobs to R2 by fingerprint
  (resumable), then the database as table rows in batches to a new
  ProjectObject, then the file index; the Project appears when the last batch
  commits.
- **`renku cloud download --project <name>`** (local): the reverse; builds a <!-- slice 7: confirm -->
  local Project folder and database.
- **The downloads page** hands the person a Project, or one of its folders, <!-- slice 7: confirm -->
  as one archive, streamed by the Worker from the index and R2.
- **The sample film** is published once per release as a template of rows and <!-- slice 7: confirm -->
  blobs under `sample-film/<version>/`. Opening it creates a ProjectObject from
  the rows and writes index rows that name the shared blobs (D2): about a
  second, nothing copied. New or changed files go to the account's own prefix.
- **History** (D1). `/cloud/history` rewinds one Project to a chosen time <!-- slice 7: confirm -->
  within 30 days through Durable Object point-in-time restore, which covers
  the database and the file index together, and can undo the rewind. On
  restart the object applies any newer bundled migrations, as on every start.
  Finishing the restore records every blob of the Project's prefix that no
  `project_file`, `released_blob` or `pending_upload` row names as released,
  repeats that once upload links issued before the restore have expired, and
  sends the library summary. Undo runs the same steps with the undo bookmark,
  which the AccountObject keeps in its `project_restore` table. A restore
  leaves account settings, Studio events and other Projects unchanged; an
  upload in progress answers 410 and its bytes are deleted.
- **Retention.** Released blobs are deleted 30 days after their release; the <!-- slice 7: confirm -->
  object's alarm is set only when a deletion is due.

## Limits

| What | Limit |
|---|---|
| `renku_command` | 1 to 50 commands per call; 5 MB of inline files; 45-second wait per call, then a run id; 100,000 characters of answers inline per batch, the rest as files; 100,000 characters of error output per batch |
| `renku_upload` | 1 to 50 entries per call; up to 95 MB through the Worker; over 95 MB, up to 5 GiB, straight to R2 with the agent's SHA-256; `{ url }` up to 5 GiB; upload links last one hour; unplaced uploads are deleted after 7 days |
| `renku_download` | 50 paths and 10 folders per call; download links last one hour, provider-input links 24 hours |
| `renku_view` | 8 paths per call; image previews 1,024 px on the long edge |
| Saved answers and folder archives | One-hour links |
| Saved MCP sessions | 7 days after they were saved |
| Codex panel records | One day after their last use |
| Studio event log | Cut to the newest 2,000 events once it reaches 2,500 |
| CPU | `limits.cpu_ms` 30,000 per request |

## Known Limits

- A `renku_command` batch still running when the AccountObject restarts is
  lost (`CLOUD_COMMAND_RUN_LOST`).
- A large `{ url }` upload is limited in practice by the AI app's tool
  timeout, not by Renku.
- Video frames, media measurements and every other media task stay on the
  agent's computer.
- Working offline needs the local edition.
- Facts that only the real cloud or outside apps can answer (timings on
  `app.gorenku.com`, R2's check of presigned uploads, Cloudflare Images,
  Codex desktop panels, the providers' MCP servers) are checked after each
  deploy; see [cloud release checks](../operations/cloud-release-checks.md).
