# Renku Cloud Deploy

Date: 2026-11-11

Status: current (deploy command ready; the first deploy has not happened)

Architecture: [Renku Cloud edition](../architecture/cloud-edition.md).

## Accounts And Settings

- Cloudflare account `4a55d0dde9e497db01f1a934536c4eef` (`account_id` in
  `packages/front-door/wrangler.jsonc`), Workers paid plan with Containers,
  R2 bucket `renku-cloud`. `gorenku.com` is in this account; `app.gorenku.com`
  becomes the Worker's custom domain on the first deploy.
- WorkOS AuthKit staging: client `client_01M73KM4C6N1SZ6YG7TNM50XB6`, domain
  `https://succinct-image-68-staging.authkit.app` (both are `vars`). Before
  inviting anyone, confirm in the WorkOS dashboard:
  - redirect URIs `http://localhost:8787/cloud/sign-in/callback` and
    `https://app.gorenku.com/cloud/sign-in/callback`;
  - sign-out redirect `https://app.gorenku.com/`;
  - sign-up off;
  - Dynamic Client Registration and Client ID Metadata Documents on, with
    `https://app.gorenku.com/mcp` as the resource indicator. The front door
    accepts only tokens whose audience is that resource.
  - with sign-up off, each invited person also needs a WorkOS user: Users →
    Invite user.

## Variables And Secrets

`vars` in `wrangler.jsonc` (not secret): `WORKOS_CLIENT_ID`, `AUTHKIT_DOMAIN`,
`R2_ACCOUNT_ID`, `R2_BUCKET_NAME`, `PUBLIC_ORIGIN`, `CLOUD_PAUSED`.

Secrets live in two git-ignored files in `packages/front-door/`, one
`NAME=value` per line: `.dev.vars` for `wrangler dev`, and `.production.vars`
for the deployed front door, with its own `SESSION_SIGNING_KEY` and
`OPERATOR_TOKEN`. `pnpm deploy:cloud` uploads `.production.vars` with every
deploy. An upload only adds or replaces secrets; remove one with
`wrangler secret delete <NAME>`. Values must not contain `$` (wrangler expands
it).

| Secret | Purpose |
|---|---|
| `WORKOS_API_KEY` | Code exchange and user lookup. |
| `SESSION_SIGNING_KEY` | Browser session cookies; signed links use a key derived from it. |
| `INVITED_EMAILS` | Comma-separated invite list, checked on every request. |
| `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | Presigned uploads over 95 MB only. |
| `OPERATOR_TOKEN` | The operator import route; leave unset to turn it off. |

Nothing secret reaches the container: its environment is
`RENKU_PUBLIC_ORIGIN` plus what the Dockerfile sets.

## Build The Image Folder

```bash
pnpm build
```

```bash
pnpm --filter @gorenku/studio-sandbox image:context
```

This writes `release/sandbox-image/`: the official Linux Node executable
(`CONTAINER_IMAGE_TARGET`, checksum-verified), a production `linux-x64` deploy
of `@gorenku/studio-sandbox`, and the committed skills from
`../studio-skills` (`--skills-repository <path>` to change it). Wrangler builds
`packages/sandbox/container/Dockerfile` with that folder as its context.

## Run Locally

```bash
pnpm --filter @gorenku/studio-front-door dev
```

`wrangler dev` builds the image with Docker, runs the container locally,
simulates R2 and the Durable Object on disk in `packages/front-door/.wrangler/`,
and supports the outbound interception. Nothing is written to the Cloudflare
account. Sign in at `http://localhost:8787`.

## Spend Limits

- `max_instances: 2` (enforced in production only).
- 10 awake hours per account per UTC day (`DAILY_AWAKE_HOURS_PER_ACCOUNT`).
- 50 GB per account (`STORAGE_QUOTA_BYTES_PER_ACCOUNT`).
- `limits.cpu_ms` 30,000 per request.
- `CLOUD_PAUSED` set to `"true"` stops new sandboxes starting; redeploy to
  change it.

Set a Cloudflare budget alert as well; it only sends email.

## Deploy

```bash
pnpm deploy:cloud
```

`packages/front-door/scripts/deploy-to-cloudflare.mjs` stops first if
`.production.vars` lacks a required secret, then runs `pnpm build` and
`image:context`, then `wrangler deploy --secrets-file .production.vars
--domain app.gorenku.com` (the host of `PUBLIC_ORIGIN`). Docker must be
running: wrangler builds the image for `linux/amd64` and pushes it to
Cloudflare's registry. The first deploy creates the `app.gorenku.com` custom
domain and its DNS record.

- The domain is a deploy flag, not a route in `wrangler.jsonc`: `wrangler dev`
  takes its request address from configured routes, which would send local
  sign-in to the deployed address.
- `pnpm deploy:cloud -- --dry-run` does everything except the upload. Other
  wrangler deploy flags pass through the same way.
- A sandbox that is awake when a new image rolls out gets `SIGTERM`, makes a
  final save and stops; the next request starts the new image.

## Invite Someone

1. Add their email to `INVITED_EMAILS` in `.production.vars` and run
   `pnpm deploy:cloud` (or `wrangler secret put INVITED_EMAILS` for just that
   change).
2. Invite them in WorkOS (Users → Invite user), since sign-up is off.
3. They open `https://app.gorenku.com` and sign in; the account is created
   then.
4. Removing the email revokes access at their next request.

## Import A Local Project

The person signs in once first. Then, with the production operator token:

```bash
OPERATOR_TOKEN="$(grep '^OPERATOR_TOKEN=' packages/front-door/.production.vars | cut -d= -f2-)" node packages/sandbox/scripts/import-local-project.mjs --front-door https://app.gorenku.com --email <their email> --project <path to project folder>
```

It reads the folder and never writes to it. The project appears at their next
wake. Urban Basilica took 78 s to import and 44 s to restore locally.

## After The First Deploy

Run the slice 10 milestone of plan 0256 on the deployed edition.
