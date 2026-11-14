# 0134 Run The Cloud Edition As One Sandbox Per Person

Date: 2026-11-11

Status: superseded by [ADR 0140](0140-run-renku-cloud-on-durable-objects.md)

Implemented by plan 0256. Details: `docs/architecture/cloud-edition.md` and
`docs/operations/cloud-deploy.md`.

Updated by [ADR 0137](0137-reach-renku-cloud-only-through-the-ai-apps-tools.md):
Renku Cloud is for Codex and Claude Code only (chat apps no longer read skills
through `renku_guide`), commands run in batches, and media from recorded
provider jobs imports with provenance.

## Context

People should be able to use Renku with an AI app and nothing Renku-specific
installed on their computer. Today's Renku is a local product: the `renku` CLI,
the Studio web server, the project database and project files all live on the
person's computer, and Codex reaches Renku through the stdio MCP server
`renku studio mcp`.

Rewriting Renku for shared cloud storage would touch every command. Running
today's Renku, unchanged, in a small computer of its own for each person avoids
that rewrite.

## Decision

- **One sandbox per person.** Each account gets one Cloudflare container that
  runs the unchanged `renku` CLI, Studio server and MCP server. A per-account
  Durable Object (`RenkuSandbox`) starts it on demand, waits for it to restore,
  forwards requests to it, and puts it to sleep.
- **One web address.** `app.gorenku.com` serves Studio for signed-in browsers,
  `/mcp` for AI apps, and `/cloud/*` for the front door's own pages and links.
  The front door is a Cloudflare Worker in `packages/front-door`; everything
  inside the container is `packages/sandbox`.
- **Sign-in through WorkOS AuthKit.** Browsers get a signed session cookie;
  MCP clients use AuthKit access tokens whose audience is this front door's
  `/mcp` resource. An invite list gates both. There is no WorkOS SDK; the front
  door uses AuthKit's web API and `jose`.
- **Storage goes through the front door.** The container has no Internet and
  holds no keys. It reaches its own account's storage at
  `storage.renku.internal`, which the Durable Object routes to the front door's
  storage API with the account fixed. R2 is the main copy; the container disk is
  a working copy restored at every start.
- **Saves, not live sync.** The Saver uploads new project files by SHA-256,
  copies the SQLite database with its backup command, records a save with a
  compare-and-swap on `latest` every 2 minutes while anything changed and again
  before sleep. Restore checks every fingerprint. History keeps every save for
  48 hours and the last save of each hour for 30 days; going back to a save is
  on the `/cloud/history` page and can be undone.
- **Agents run unchanged commands.** Five MCP tools sit beside the existing 34:
  `renku_guide`, `renku_command`, `renku_upload`, `renku_download`,
  `renku_view`. `renku_command` runs the bundled CLI with an argument list, no
  shell, in the project's folder, and refuses machine setup commands and
  `generation execute`/`recover`. No agent-written code is ever run.
- **Generation goes through the providers' own MCP servers.** Renku Cloud holds
  no provider keys and resells nothing. The skills' cloud notes describe the
  route: approve in Renku, generate with the provider's MCP server, bring the
  file in with `renku_upload`, attach with `renku media import`.
- **A Renku Cloud plugin.** Codex and Claude Code get a `renku-cloud` plugin
  with the same skills and `https://app.gorenku.com/mcp` as its MCP setting.
  Chat apps read the skills through `renku_guide`.
- **Hard spend limits in Renku.** Cloudflare has no dollar cap, so the front
  door enforces: at most 2 sandboxes at once, 10 awake hours per account per
  UTC day, 50 GB of storage per account, a per-request CPU limit, and a
  `CLOUD_PAUSED` switch.
- **Existing packages change only through explicit options.** Studio gains an
  `edition` option and marks its polling and heartbeat responses as
  background. Codex gains `panelStateFolder` and `panelMediaDelivery`; its panel
  and review state now lives in files that expire after 24 hours unused, in
  both editions. The CLI exposes its runtime composition. Core exports the
  current-project path. None of them knows about Cloudflare.

## Measurements (local, Docker on an arm64 Mac with amd64 emulation)

- Image 963 MB. Cold start of an empty sandbox through the front door: 2 s.
- Memory: about 275 MB idle, 470 MB with a CLI command running, 620 MB after
  restoring Urban Basilica. `standard-1` (4 GiB, 8 GB disk) is kept for the
  disk Urban Basilica needs.
- Urban Basilica operator import: 78 s for 1,747 project files (1.4 GB), the
  database and 4,919 temporary files.
- Urban Basilica restore at wake: 44 s; Studio ready at 49 s.

## Consequences

- Waking takes seconds for small accounts and close to a minute for Urban
  Basilica, behind a waking page.
- Work is saved at most 2 minutes behind; a container lost without warning can
  lose up to that much.
- Temporary files over 64 MB are not kept across sleep; the Saver reports them.
- Imports of provider-generated media have no Renku provenance file, so
  purposes that accept only Renku-generated media cannot be completed in the
  cloud yet.
- Files on demand, instead of restoring every project at start, is plan 0255.

## Open Before Inviting Anyone

- First deploy to `app.gorenku.com`, then the slice 10 milestone there with a
  real AuthKit sign-in, Codex with the Renku Cloud plugin, and fal.ai's MCP
  server.
- WorkOS: confirm sign-up is off, the `/mcp` resource indicator, and the
  sign-out redirect.
- The nightly second copy of storage (decision 6 of plan 0256).
