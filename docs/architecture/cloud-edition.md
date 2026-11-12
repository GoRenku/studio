# Renku Cloud Edition

Date: 2026-11-11

Status: current (first version; first deployed 2026-11-11)

Role: topic overview

Decision: [ADR 0134](../decisions/0134-run-the-cloud-edition-as-one-sandbox-per-person.md).
Operations: [cloud deploy](../operations/cloud-deploy.md).
Parity design: [Renku Cloud Parity](renku-cloud-parity.md).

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
- No other package imports either one. Studio, Codex, CLI and Core change only
  through explicit options: Studio's `edition`, Codex's `panelStateFolder` and
  `panelMediaDelivery`, the CLI's `./runtime-composition` entry, Core's
  `resolveCurrentProjectPath`, and Core's `RENKU_SAMPLE_FILM_SOURCE` setting.

## Routes

| Route | Purpose |
|---|---|
| `/mcp` | AuthKit bearer token for this `/mcp` resource; forwarded to MCP on 5180. Wakes the sandbox. |
| `/.well-known/oauth-protected-resource` | Points MCP clients at AuthKit. |
| `/cloud/sign-in`, `/cloud/sign-in/callback`, `/cloud/sign-out` | Browser sign-in with AuthKit and a signed session cookie. |
| `/cloud/waking` | Waking page; `?retry=1` clears a failed start. |
| `/cloud/status` | Sandbox phase, last save, saving problems, awake hours. Never wakes the sandbox. |
| `/cloud/history`, `/cloud/history/restore` | Kept saves, and going back to one. |
| `/cloud/links/media/<token>` | One-hour panel video link, streamed from the sandbox with byte ranges. |
| `/cloud/links/download/<token>` | One-hour download of a stored file. |
| `/cloud/links/upload/<token>` | One-hour upload link (PUT, up to 95 MB through the Worker). |
| `/operator/*` | Operator import only; needs the `OPERATOR_TOKEN` secret and does not exist without it. |
| everything else | Signed-in browser traffic to Studio on 5173. Page loads wake the sandbox; Studio's own requests reach it only while awake. |

The Studio proxy checks `Origin` against the front door's own origin, then
drops `Origin` and `Cookie` before forwarding: inside the container Studio sees
an internal address, and the session cookie is the front door's.

## Lifecycle

- A page load or an agent request starts the container (`enableInternet:
  false`, `RENKU_PUBLIC_ORIGIN` in its environment), registers the three
  outbound intercepts, and waits until the control port reports `ready`
  (`restoring` while the Saver restores; `failed` with the reason).
- Every forwarded response counts as activity unless Studio marked it
  `X-Renku-Activity: background` (the 2-second event poll and the heartbeat).
- A one-minute alarm adds up awake time. After 15 idle minutes with no command
  run or save in progress, the Durable Object asks for a final save, then
  stops the container. A failing final save keeps it awake, unless a spend
  limit forces the stop.
- When a new version of the Durable Object finds its container still running,
  it registers the intercepts again; re-registering replaces the old handlers.

## Storage

Bucket keys, all built in `storage/bucket-layout.ts`:

```text
directory/users/<workosUserId>.json                  account record
accounts/<accountId>/settings/account-folders.json.gz settings, panel state, current project
accounts/<accountId>/uploads/<project>/<uploadId>/<file>  pending agent uploads
accounts/<accountId>/projects/<projectId>/
  stored-files/<sha256>                              written once, R2 checks the hash
  saves/<saveId>/database.sqlite.gz                  SQLite backup copy
  saves/<saveId>/file-list.json.gz                   path, hash, size, mtime per file
  saves/<saveId>/save.json                           the save record
  saves/latest.json                                  compare-and-swap pointer
  temporary-files/<path under tmp/>                  plain mirror of tmp/
```

Save ids are UTC times (`20261110T221503123Z`). `projectId` is the project's
durable id from Core, so a renamed folder keeps its saves.

The storage API (`storage.renku.internal`) is reached only through the account's
Durable Object, which fixes the account. Recording a save checks that both
pieces are uploaded and that `latest` is still what the Saver last saw
(`FRONT_DOOR_SAVE_LATEST_CHANGED` otherwise). Every write reserves room against
the 50 GB account quota kept in the Durable Object.

## Saver

- **Restore** (at start, before Studio): account archive (settings folder, panel
  state folder, current-project pointer), or Core's own first-run setup; then
  each project's latest save, every stored file checked against its SHA-256
  (`SANDBOX_RESTORE_HASH_MISMATCH` stops the start and points at history); then
  temporary files.
- **Save cycle** (every 2 minutes, and on `POST /save` before sleep): account
  archive if changed; per project, new stored files up (multipart over 64 MB),
  database copy, file list, then the record. Unchanged projects make no save.
  `tmp/` is mirrored as plain files; files over 64 MB are reported, not kept.
- **Retention** (hourly cron in the front door): every save for 48 hours, then
  each hour's last save for 30 days, `latest` always; stored files deleted only
  when no kept save lists them (24-hour grace); temporary files and unclaimed
  uploads after 7 days unchanged.

## Agent Tools

| Tool | What it does |
|---|---|
| `renku_guide({ name? })` | Skills list, a skill's `SKILL.md`, or `"<skill>/<file>"` from the bundled studio-skills release. |
| `renku_command({ args?, files?, runId? })` | The bundled CLI, argument list, no shell, in the project's folder; inline files under `tmp/` only (5 MB); 45-second wait, then a run id; 100,000-character output limit. |
| `renku_upload({ fileName, size } \| { fromUrl } \| file)` | A `curl -T` link, or an edge fetch of a public https file (also ChatGPT file inputs), into `tmp/uploads/`. |
| `renku_download({ paths })` | Stores the files by fingerprint, then one-hour download links. |
| `renku_view({ paths, videoTimes? })` | Image previews (1,024 px) and video frames, at most 8. |

The refusal list lives only in `agent-tools/refused-commands.ts` and is
matched with the CLI's own argument parser: `studio start|stop|mcp|server`,
`init`, `credentials`, `codex permissions`, `update`, `sample-film install`
and `generation execute|recover` (`SANDBOX_COMMAND_NOT_AVAILABLE`, with the
reason).

## Codex Panels Over The Web

- Each MCP session gets its own server, so the client identity read at
  initialize (the `codex-mcp-client` gate) stays per connection.
- Panel and review records are files in Renku's state folder
  (`panel-sessions/`), kept with the account archive, so a panel opened before
  a sleep still answers after waking.
- All panel media and review references reach panels as one-hour
  `/cloud/links/media/<token>` links that carry their expiry; a panel reads a
  link again five minutes before it expires, or once when it fails to load.
  Review thumbnails stay small inline images. Panel CSP `resourceDomains`
  include the front door's origin.

## Known Limits Of The First Version

- Every project is restored in full at each start (files on demand: plan 0255).
- Temporary files over 64 MB are not kept across sleep.
- Studio still shows local-only offers in the cloud, such as the sample film
  download, which the sandbox cannot fetch.
- Deleting a project in the sandbox does not delete its saves; it comes back at
  the next start.
