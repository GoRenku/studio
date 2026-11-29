# 0140 Run Renku Cloud On Durable Objects

Date: 2026-11-14

Status: accepted (built by plan 0261 through slice 8 and checked in Wrangler's
local runtime; the checks on Cloudflare run after each deploy)

Supersedes [ADR 0134](0134-run-the-cloud-edition-as-one-sandbox-per-person.md)
and [ADR 0139](0139-load-cloud-project-files-on-demand.md). Keeps the agent
tool contracts of
[ADR 0137](0137-reach-renku-cloud-only-through-the-ai-apps-tools.md).
Implemented by plan 0261. Details:
[cloud edition](../architecture/cloud-edition.md),
[cloud deploy](../operations/cloud-deploy.md),
[cloud release checks](../operations/cloud-release-checks.md) and
[Drizzle migrations](../architecture/reference/drizzle-migrations.md#migrations-in-renku-cloud).

## Context

ADR 0134 ran today's Renku, unchanged, in one container per person, and ADR
0139 mounted each project folder from storage so a wake did not copy every
file. Measured on 14 November, the deployed container took 8 s to start and
then froze for 301 s while SQLite's first file lookup waited on the mounted
network folder. Every wake still started a computer whose disk was empty and
bridged cloud storage to code written for a local disk.

Renku is a database, files, Studio and agent tools; the agent does all real
work on the person's computer. Core's own calls show what the cloud must make
cheap: a Studio walk through Urban Basilica ran 1,522 SQL statements (beat
gallery: 122 for one request) and 147 file calls, almost all metadata. As
calls across the network, the statements would cost 1–50 ms each and an R2
metadata call 62–220 ms (measured); in-process SQLite costs about 0.03 ms per
statement.

## Decision

- **One Worker, two kinds of Durable Object.** The Worker
  (`packages/cloud`, `@gorenku/studio-cloud`) is the front door at
  `app.gorenku.com`: sign-in, routing, Studio's web app from static assets,
  stored-file delivery, signed links and `/mcp`. Each account has one
  `AccountObject`, named by the account id: the Project registry, account
  state, MCP sessions and `renku_command` runs. Each Project has one
  `ProjectObject`, named `<accountId>/<projectId>`: the Project's database
  and file index. Both are SQLite-backed Durable Objects.
- **Core runs inside the objects.** Each object composes Core with its own
  `CoreHost` and runs every request under `runWithCoreHost`. The Project
  database is the object's SQLite, queried in-process and synchronously
  through Drizzle's `durable-sqlite` driver. No statement crosses the
  network.
- **Files are an index plus immutable blobs.** Each Project file and folder
  is a row of the `project_file` table in the Project's SQLite; a file names
  an R2 blob by a random key and records its SHA-256. Blobs are never
  overwritten: a write puts a new blob, then points the row at it. Metadata
  operations (exists, stat, list, make folder, move, copy, remove,
  fingerprint) are SQL only. Bytes reach browsers and agents through the
  Worker or presigned R2 URLs, never through an object.
- **Core reaches its edition only through host interfaces.**
  `CoreHost` holds `projects` (`ProjectDatabaseHost`), `account(options)`
  (`AccountStateStore`), `productFiles` (`ProductFileSource`) and `edition`.
  Every Project file access goes through `ProjectFileStore`. Each interface
  has a local implementation (the person's disk, as before) and a cloud one,
  and both pass the same contract suites that Core exports. File contents are
  never read or written inside a database transaction, in either edition.
  Core, Studio, the CLI and Codex import nothing from Cloudflare.
- **Commands run in-process.** `renku_command` parses each command with the
  CLI's own parser, and the CLI's command-target function says where it runs.
  The AccountObject runs the batch and sends each group of commands to its
  Project's object, where the CLI runs under that object's host with its
  output captured.
- **Studio is the same code.** Studio's Hono routes run in the objects; a
  route table in the Worker decides which object answers each request.
  Stored files leave Studio as an empty response with the internal
  `Renku-Stored-Object` header, and the Worker streams the blob from R2.
- **Codex panels run in the Project's object**, through the MCP SDK's
  in-memory transport, with panel state in the object's key-value storage.
- **No containers.** Nothing is booted, restored or mounted, and an object
  that is not in memory costs nothing. The container application, its
  images, the sandbox Durable Object class and its storage are deleted, each
  step confirmed by the person first.

### Decisions D1 to D7

All approved by the user on 2026-11-14.

- **D1: history through Durable Object point-in-time restore**, for 30 days,
  with rewind and undo, instead of Renku's own saves. A restore covers the
  database and the file index together; the last rewind of a Project can be
  undone once. Blobs are immutable, and a released blob is kept 30 days, so
  any restorable point finds its bytes. Renku keeps no Saver and no save
  pieces.
- **D2: the sample film's blobs are shared** from
  `sample-film/<version>/blobs/` in R2, not copied into each account.
  Opening the sample writes index rows only; files the person adds or
  changes go to the account's own prefix.
- **D3: from the plan 0260 code, keep Core's computer sign-in**
  (`renku cloud sign-in`, token refresh) and the sample film's delivery
  split, and discard the file view, the mounts, the layered Saver and Core's
  `cloud-saves`. The sign-in does not depend on a container; the rest served
  only the container.
- **D4: delete the existing cloud data only after the new edition works**,
  so the old copy stays until the new one is proven.
- **D5: a file over 95 MB is uploaded with its SHA-256.** `renku_upload`
  takes `sha256`, which the agent computes on the person's computer. The
  presigned R2 URL is signed with it, R2 refuses bytes that do not match, and
  nothing is read back. Smaller files pass through the Worker, which hashes
  them while it streams them into R2. Reading a large file back to hash it
  would cost about 31 s per GB (measured streaming rate from R2).
- **D6: Core's JSON validators are generated ahead of time** with Ajv's
  standalone mode, as committed files outside `src/`; a test fails when a
  schema changes without regenerating them. Workers forbid generating code
  at run time, so Ajv cannot compile there. Engines' provider schemas arrive
  as data and cannot be compiled ahead of time, so Engines validates them
  with an interpreting validator (`@cfworker/json-schema`) in both editions,
  as the user chose.
- **D7: no Cloudflare Stream and no Media Transformations**, because they
  need a plan upgrade the user will not buy. `renku_view` on a video answers
  with a one-hour download link and a note to take frames on the person's
  computer, for example with ffmpeg. Renku stores and serves; the agent does
  media work on its own computer. Image previews and the Codex panels'
  reference thumbnails use Cloudflare Images (binding `IMAGES`), which must
  be turned on in the account.

## Consequences

- Measured in Wrangler's local runtime: the Worker's first request after a
  start takes about 1.5–1.9 s; warm Studio reads 2–13 ms; Project creation
  about 43 ms; an agent command 15–40 ms; an upload or download about 10 ms;
  a panel open 6–12 ms and a panel page read 27–31 ms. Timings on
  `app.gorenku.com` are a release check.
- The Worker bundle is 11,736 KiB, 1,921 KiB gzipped (2026-11-15), within
  the 10 MB gzipped limit of Workers Paid. Studio's web app and the Codex
  panel pages are static assets, not code.
- New migrations must run on Durable Object SQLite: no `PRAGMA user_version`,
  no temporary tables, views or triggers, no transaction statements and no
  compound `SELECT` of more than 5 terms. The schema generation lives in the
  `project_store_schema` table in both editions. The cloud never replays old
  migrations: new Projects start from a template the cloud build makes, and
  bundled migrations newer than a database apply when its object starts. The
  cloud build refuses a migration with a statement Durable Object SQLite
  refuses, and the local end-to-end check runs the bundled migrations in a
  Durable Object from the oldest cloud database (migration 0102).
- A `renku_command` batch is kept in the AccountObject's memory. A batch
  that is still running when the object restarts, as on a deploy, is lost,
  and passing its run id back answers `CLOUD_COMMAND_RUN_LOST`.
- A `{ url }` upload is fetched by the Worker during the call, up to 5 GiB.
  Hashing runs at 1.4–2.3 GB/s of CPU, so 5 GiB fits the 30 s CPU limit; the
  fetch's wall time (about 160 s for 5 GiB at R2's measured 33.5 MB/s) must
  fit the AI app's tool timeout.
- Video frames, media measurements and every other media task stay on the
  agent's computer.
- The first deploy of this design deletes the `RenkuSandbox` Durable Object
  class and all of its storage; the person deploying confirms that first.
- The local edition keeps working on the person's own disk with the same
  Core.
- Open: whether turning on Cloudflare Images' transformations asks for a plan
  upgrade is being checked by the user.
