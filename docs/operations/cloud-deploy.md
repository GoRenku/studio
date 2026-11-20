# Renku Cloud Deploy

Date: 2026-11-15

Status: current (plan 0261)

Architecture: [Renku Cloud edition](../architecture/cloud-edition.md).
Decision: [ADR 0140](../decisions/0140-run-renku-cloud-on-durable-objects.md).
Checks after each deploy: [cloud release checks](cloud-release-checks.md).

Renku Cloud is one Cloudflare Worker (`renku-front-door`, in
`packages/cloud`) with two SQLite-backed Durable Object classes,
`AccountObject` and `ProjectObject`, the R2 bucket `renku-cloud`, Studio's web
app and the Codex panel pages as static assets, and the Cloudflare Images
binding. There is no container and nothing to build with Docker.

## Prerequisites

- **Cloudflare account** on the Workers Paid plan, with the `gorenku.com`
  zone. Its `account_id` is in `packages/cloud/wrangler.jsonc`.
  `app.gorenku.com` becomes the Worker's custom domain on the first deploy.
- **R2 bucket `renku-cloud`** (binding `RENKU_BUCKET`), and an R2 API token
  with write access to it, whose access key id and secret sign the presigned
  uploads over 95 MB.
- **Cloudflare Images turned on** for the account (Images, then
  Transformations; the binding needs no zone). `wrangler.jsonc` binds it as
  `IMAGES`. Without it, `renku_view` image previews and the Codex panels'
  reference thumbnails fail with `CLOUD_VIEW_IMAGES_UNAVAILABLE` or
  `CLOUD_VIEW_PREVIEW_FAILED`. Whether turning on transformations asks for a
  plan upgrade is still being checked.
- **No Cloudflare Stream and no Media Transformations.** Renku Cloud does not
  use them ([ADR 0140](../decisions/0140-run-renku-cloud-on-durable-objects.md),
  D7).
- **WorkOS AuthKit** (staging). Its client id and domain are `vars` in
  `wrangler.jsonc`. Before inviting anyone, confirm in the WorkOS dashboard:
  - redirect URIs `http://localhost:8787/cloud/sign-in/callback` and
    `https://app.gorenku.com/cloud/sign-in/callback`;
  - sign-out redirect `https://app.gorenku.com/`;
  - sign-up off;
  - Dynamic Client Registration and Client ID Metadata Documents on, with
    `https://app.gorenku.com/mcp` as the resource indicator. The Worker
    accepts only tokens whose audience is that resource.
  - an organization named Renku Cloud, whose id is `WORKOS_ORGANIZATION_ID`
    in `wrangler.jsonc`. Its active members are the invite list (see
    [Invite Someone](#invite-someone)).
- **The studio-skills repository** beside this one, or named by
  `RENKU_SKILLS_REPOSITORY`. Its committed Skill files are bundled into the
  Worker.
- **The workspace installed.** The deploy builds the packages; it installs
  nothing.

## Variables And Secrets

`vars` in `wrangler.jsonc` (not secret): `WORKOS_CLIENT_ID`,
`AUTHKIT_DOMAIN`, `WORKOS_API_ORIGIN` (`https://api.workos.com`; the test
harnesses point it at a stand-in), `WORKOS_ORGANIZATION_ID`, `R2_ACCOUNT_ID`,
`R2_BUCKET_NAME`, `PUBLIC_ORIGIN`.

Secrets live in two git-ignored files in `packages/cloud/`, one `NAME=value`
per line: `.dev.vars` for `wrangler dev`, and `.production.vars` for the
deployed Worker, with its own values. `pnpm deploy:cloud` uploads
`.production.vars` with every deploy. An upload only adds or replaces
secrets; remove one with `wrangler secret delete <NAME>`. Values must not
contain `$` (Wrangler expands it). Never print or paste the values.

| Secret | Required | Purpose |
|---|---|---|
| `WORKOS_API_KEY` | yes | Code exchange, user lookup and the membership check. |
| `SESSION_SIGNING_KEY` | yes | Browser session cookies. Link signatures and each account's Studio API token use keys derived from it, so changing it signs everyone out and ends every link. |
| `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | yes | Presigned uploads over 95 MB. |
| `OPERATOR_TOKEN` | no | The operator routes (`GET /operator/accounts?email=`, `POST /operator/browser-sessions`, `POST /operator/agent-tokens`). Without it they do not exist. |

## Build Inputs

The Worker bundles files that are generated, never committed, into
`packages/cloud/generated/`:

```bash
pnpm --filter @gorenku/studio-cloud run build:bundle-inputs
```

This builds the cloud package's workspace dependencies (Core, Studio, the
CLI, Codex, Engines and Diagnostics), then runs:

- `scripts/generate-project-database.mjs`: Core's Drizzle Kit migrations as
  one bundle (`project-migrations.js`) and an empty Project database
  template (`project-template.json`). It stops, naming the migration file,
  when a migration a ProjectObject would apply holds a statement Durable
  Object SQLite refuses (`CLOUD_PROJECT_MIGRATION_REFUSED`; see the
  [Drizzle migrations reference](../architecture/reference/drizzle-migrations.md#checks-before-deploy));
- `scripts/generate-product-files.mjs`: the visual-language catalog and the
  committed Skill files with their release record (`product-files.js`);
- `scripts/assemble-static-assets.mjs`: Studio's web app and the Codex panel
  pages (`static-assets/`).

The package's `predev` and `predeploy` scripts run it; `pretest` runs the
three generators.

## Run Locally

```bash
pnpm --filter @gorenku/studio-cloud dev
```

`wrangler dev` runs the Worker, both Durable Object classes, R2 and the
static assets locally, with their state on disk in
`packages/cloud/.wrangler/`. Nothing is written to the Cloudflare account.
Sign in at `http://localhost:8787`.

```bash
pnpm --filter @gorenku/studio-cloud test:end-to-end
```

The local end-to-end check first runs Core's bundled migrations in a Durable
Object from the oldest cloud database, then walks Studio, the agent tools,
the Codex panels, the sample film, `renku cloud upload` and `download`, the
downloads page and the history page through Wrangler's local runtime with
fictional values and a temporary state folder, and prints each step's time.
Local timings say nothing about Cloudflare's network.

```bash
pnpm test:e2e:cloud
```

The cloud browser suite (`packages/studio/e2e/cloud/`, Playwright) builds the
bundle inputs, starts the Worker with `wrangler dev` on
`http://127.0.0.1:8797` (`RENKU_CLOUD_E2E_PORT` to change it) with fictional
secrets and a temporary state folder, signs the browser and the AI app in
through the operator routes, and runs Studio, the Final Draft round trip,
staging recording in the person's browser (Google Chrome), the downloads page
and MCP sessions against it. Without the studio-skills repository every case
is skipped, saying why.

## Deploy

```bash
pnpm deploy:cloud
```

`packages/cloud/scripts/deploy-to-cloudflare.mjs`:

1. stops when `.production.vars` is missing
   (`CLOUD_DEPLOY_SECRETS_FILE_MISSING`) or lacks a required secret
   (`CLOUD_DEPLOY_SECRETS_MISSING`), and when `wrangler.jsonc` has no https
   `PUBLIC_ORIGIN` (`CLOUD_DEPLOY_ORIGIN_MISSING`) or no
   `WORKOS_ORGANIZATION_ID` starting with `org_`
   (`CLOUD_DEPLOY_ORGANIZATION_MISSING`);
2. runs `build:bundle-inputs`;
3. runs `wrangler deploy --secrets-file .production.vars --domain
   app.gorenku.com` (the host of `PUBLIC_ORIGIN`).

- The domain is a deploy flag, not a route in `wrangler.jsonc`: `wrangler dev`
  takes its request address from configured routes, which would send local
  sign-in to the deployed address.
- `pnpm deploy:cloud -- --dry-run` does everything except the upload. Other
  `wrangler deploy` flags pass through the same way. The dry run reports the
  bundle size: 11,736 KiB, 1,921 KiB gzipped, on 2026-11-15; Workers
  Paid allows 10 MB gzipped.
- Durable Objects take new code with Cloudflare's default deferred update
  (`max_delay` 300 s): an object that sleeps within 300 s of the deploy
  starts on the new code at its next event, and its Studio tabs' WebSocket
  connections stay open. An object still busy at 300 s restarts: a
  `renku_command` batch running then is lost, and its run id answers
  `CLOUD_COMMAND_RUN_LOST`; its Studio tabs reconnect on their spread-out
  schedule. MCP sessions continue either way, since each request replays the
  saved initialize. Never deploy with
  `--durable-objects-code-update-mode immediate`.
- When a deploy brings new Core migrations, each ProjectObject applies them
  the next time it starts, before it serves a request. Never roll the Worker
  back past a version whose migrations have run: the older code refuses the
  newer database (`PROJECT_DATA044`).

### After A Skills Release

Deploy after each studio-skills release. The Worker learns the latest and the
required Renku Cloud plugin release only from the skills it bundles, and tells
an AI app whose plugin is older (ADR 0144). The bundle summary the build
prints names both.

When a Renku Cloud change stops older skills from working, such as a renamed
command or a changed answer the skills read:

1. adapt the skills and cut that release with `--required`
   (`pnpm release:minor -- --required` in studio-skills);
2. deploy Renku Cloud with the change.

The bundle fails with `CLOUD_PRODUCT_FILES_REQUIRED_RELEASE_INVALID` when the
required release is not a release merged into the bundled commit, so the
required release must be cut first.

Each new MCP session writes one log line naming the plugin version its AI
app sent, the app and the notice, with no account or person:

```bash
pnpm --filter @gorenku/studio-cloud exec wrangler tail --format json --search renku-cloud-plugin-session
```

`{"event":"renku-cloud-plugin-session","pluginVersion":"0.5.0","aiApp":"other","notice":"none"}`
says a session's plugin sent its version; `pluginVersion: null` with
`notice: "unreported"` is a plugin before 0.5.0, an app without the plugin,
or an install whose `headersHelper` printed nothing. An unreadable header is
logged as `CLOUD_PLUGIN_VERSION_UNREADABLE`.

## Spend

- `limits.cpu_ms` 30,000: CPU time per Worker request.
- There is no other spend limit in this design. Set a Cloudflare budget alert
  as well; it only sends email.

## Invite Someone

The invite list is the WorkOS organization named by `WORKOS_ORGANIZATION_ID`.
Nothing in Renku changes and nothing is deployed.

1. In the WorkOS dashboard (staging), open Organizations → Renku Cloud →
   Users and invite their email. WorkOS emails them the invitation.
2. They accept it, which creates their WorkOS user with an active membership,
   then open `https://app.gorenku.com` and sign in. The account is created
   then, and set up on its first use.
3. To remove someone, deactivate or remove their membership in the
   organization. They lose access within five minutes: the Worker remembers
   a membership answer for five minutes per isolate.

The Worker asks WorkOS for the membership at sign-in and at most every five
minutes after. When WorkOS cannot answer, every request that needs a fresh
answer is refused with `FRONT_DOOR_MEMBERSHIP_CHECK_FAILED` (HTTP 503); a
person who is not an active member gets `FRONT_DOOR_NOT_INVITED` (HTTP 403).

## Moving A Local Project In And Out

A person with local Renku signs their computer in once, after signing in at
`https://app.gorenku.com`:

```bash
renku cloud sign-in
```

Then they move a Project in, or out:

```bash
renku cloud upload --project <project name>
renku cloud download --project <project name>
```

`renku cloud upload` migrates the local database to the current schema first
(after the usual backup), sends the file contents R2 does not have yet by
SHA-256 (run it again to resume), then the database rows and the file index,
which Renku Cloud stages; the finish writes them in one transaction and the
Project appears in the library. An upload left unfinished holds its name for
7 days after its last request, then the name is free again and what it staged
is deleted. `renku cloud download` builds a local Project folder and database
from the cloud Project, files byte-identical. `.renku/` and `tmp/` never move,
so the downloads page's whole-Project archive has no database; a Project's
database reaches a computer only with `renku cloud download`. See
[`renku cloud`](../cli/commands.md#renku-cloud).

## Publishing The Sample Film

Each sample film release is published once, as a template: its blobs under
`sample-film/<version>/blobs/` in R2 and its database rows and file index in
`sample-film/<version>/template.json`; `sample-film/latest.json` names the
version accounts place. Opening the sample in an account creates its
ProjectObject from the rows and writes index rows that name the shared blobs;
nothing is copied. Publish each new release after cutting it, from the
repository root, signed in to Wrangler:

```bash
pnpm publish:sample-film
```

It builds Core, looks up GitHub's latest release and installs it with Core's
local install in that version's work folder (under `--work-folder`, default
`renku-sample-film-publish` in the temporary folder), then puts each file
with one `wrangler r2 object put` under your Wrangler sign-in, the template,
and last `latest.json`. A run that stopped goes on where it left off when run
again; a new release gets a work folder of its own. An account whose library
already has the sample keeps that release; opening the sample in an account
without it places the newest one.

`pnpm publish:sample-film --archive <sample-project-x.y.z.tar.gz> --version <x.y.z>`
publishes an archive on this computer instead of GitHub's release (a path
relative to the repository root, or an absolute one). Run directly from
`packages/cloud`, `node scripts/publish-sample-film.mjs --local` writes
Wrangler's local R2 instead of the bucket, as the local end-to-end check
does.
