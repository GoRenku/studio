# Renku Cloud Deploy

Date: 2026-11-11

Status: current (local only; the first deploy has not happened)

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

## Variables And Secrets

`vars` in `wrangler.jsonc` (not secret): `WORKOS_CLIENT_ID`, `AUTHKIT_DOMAIN`,
`R2_ACCOUNT_ID`, `R2_BUCKET_NAME`, `PUBLIC_ORIGIN`, `CLOUD_PAUSED`.

Secrets: locally in `packages/front-door/.dev.vars` (git-ignored); in
production with `wrangler secret put <NAME>`:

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

## Invite Someone

1. Add their email to `INVITED_EMAILS`.
2. They open `https://app.gorenku.com` and sign in; the account is created
   then.
3. Removing the email revokes access at their next request.

## Import A Local Project

The person signs in once first. Then, with the operator token:

```bash
OPERATOR_TOKEN=<token> node packages/sandbox/scripts/import-local-project.mjs --front-door https://app.gorenku.com --email <their email> --project <path to project folder>
```

It reads the folder and never writes to it. The project appears at their next
wake. Urban Basilica took 78 s to import and 44 s to restore locally.

## First Deploy (not done yet)

1. Set the secrets above with `wrangler secret put`.
2. `pnpm --filter @gorenku/studio-front-door exec wrangler deploy`.
3. Add `app.gorenku.com` as the Worker's custom domain.
4. Run the slice 10 milestone of plan 0256 on the deployed edition.
