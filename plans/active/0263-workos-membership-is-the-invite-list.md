# 0263 WorkOS Membership Is The Invite List

Status: implemented and deployed 2026-11-16 (version 1746c28c); INVITED_EMAILS removed from Cloudflare and .production.vars
Date: 2026-11-16

## Review Attention

- **Removed:** the `INVITED_EMAILS` secret, its check in `invites.ts`, its
  entry in the deploy script's required secrets, every test harness env file,
  and the `FRONT_DOOR_INVITES_MISSING` error. No fallback to the old list.
- **Added config:** two plain vars in `wrangler.jsonc`:
  `WORKOS_ORGANIZATION_ID` (the "Renku Cloud" organization) and
  `WORKOS_API_ORIGIN` (`https://api.workos.com` in production; the test
  harnesses point it at a loopback fake WorkOS API). `WORKOS_API_ORIGIN` exists
  so the harnesses run the real membership code path instead of a bypass.
- **New error:** `FRONT_DOOR_MEMBERSHIP_CHECK_FAILED` (HTTP 503) when WorkOS
  cannot answer. Access fails closed; there is no "allow while WorkOS is down".
- **Behaviour change:** access is decided by WorkOS user id and active
  membership, not by email. Revocation = deactivate or delete the membership in
  WorkOS; takes effect within 5 minutes (the existing per-isolate account
  cache).
- **Kept unchanged:** AuthKit sign-in, session cookies, agent tokens, account
  records in R2 (`directory/users/<workosUserId>.json`), operator routes and
  their contract, `FRONT_DOOR_NOT_INVITED` code and its 403 mapping.
- **User-only steps (before the deploy):** create the "Renku Cloud"
  organization in the WorkOS staging environment, add every currently invited
  person as a member, send me the organization id. After the deploy: delete
  `INVITED_EMAILS` from `.production.vars` and run
  `wrangler secret delete INVITED_EMAILS`.
- **Assumption:** WorkOS "Sign up" is already off in this environment
  (`docs/operations/cloud-deploy.md` says so). Membership is the gate either
  way; sign-up off only stops strangers from creating WorkOS users.

## Summary

Inviting someone to Renku Cloud today takes two steps: invite them in WorkOS,
then add their email to the `INVITED_EMAILS` Worker secret and redeploy. The
redeploy rebuilds Core, Studio and the bundle for a one-line list change.

After this plan, WorkOS is the only invite list. A person may use Renku Cloud
when they are an active member of the WorkOS organization named by
`WORKOS_ORGANIZATION_ID`. The operator invites them to that organization from
the WorkOS dashboard and does nothing else.

## Context

- `docs/architecture/cloud-edition.md` (Sign-in section).
- `docs/operations/cloud-deploy.md` (Secrets table, Invite Someone).
- Plan 0261 (Renku Cloud on Durable Objects): the front door Worker owns
  sign-in and accounts in `packages/cloud/src/accounts/`.
- WorkOS: invite-only sign-up, organization invitations, and
  `GET /user_management/organization_memberships?user_id=…&organization_id=…`
  (returns active memberships only by default; each entry has `status`).

## Architecture Shape Gate

- **Owner:** `packages/cloud/src/accounts/`. Membership is a front-door access
  rule, not a Core rule; Core never learns about WorkOS.
- **Files:**
  - `accounts/workos-api.ts` — keeps all WorkOS HTTP calls. Gains
    `fetchActiveMembership(env, workosUserId)`; every call builds its URL from
    `env.WORKOS_API_ORIGIN` (the `WORKOS_API` constant goes away).
  - `accounts/memberships.ts` (replaces `invites.ts`, which is deleted) —
    `assertMember(env, workosUserId): Promise<void>`. Turns the WorkOS answer
    into `FRONT_DOOR_NOT_INVITED` or `FRONT_DOOR_MEMBERSHIP_CHECK_FAILED`.
  - `accounts/accounts.ts` — `resolveAccount` calls `assertMember` on a cache
    miss before reading or creating the account record; a cache hit skips it.
    The cache keeps its 5-minute lifetime.
- **Callers unchanged:** `sign-in.ts`, `agent-mcp.ts`, `operator.ts`,
  `transfer-routes.ts`, `test-cloud.ts` keep calling `resolveAccount` as today.
- **Test fake:** `packages/cloud/tests/fake-workos-api.mjs` — one loopback HTTP
  server that answers only the membership endpoint from a given member list,
  refuses everything else with 404, and checks the bearer key. Usable as a
  module (`startFakeWorkosApi({ apiKey, members })`) and from the command line
  (for Playwright's `webServer`).
- **Forbidden:** a "skip membership" flag on sessions, tokens or operator
  routes; an email allowlist kept anywhere; a fallback that allows access when
  WorkOS fails; WorkOS calls outside `workos-api.ts`.

## Contracts

| Item | Change |
|---|---|
| `Env.INVITED_EMAILS` | Removed. |
| `Env.WORKOS_ORGANIZATION_ID` | New var in `wrangler.jsonc`. |
| `Env.WORKOS_API_ORIGIN` | New var in `wrangler.jsonc`, `https://api.workos.com`. |
| `FRONT_DOOR_NOT_INVITED` (403) | Same code. Message: "This account is not a member of Renku Cloud yet." Suggestion unchanged. |
| `FRONT_DOOR_MEMBERSHIP_CHECK_FAILED` (503) | New. "Renku Cloud could not check your membership with WorkOS (HTTP n)." Suggestion: "Try again in a minute." |
| `FRONT_DOOR_INVITES_MISSING` | Removed. |
| `fetchActiveMembership(env, workosUserId)` | Returns `true` when WorkOS lists a membership with `status: "active"` for the user in `WORKOS_ORGANIZATION_ID`, `false` when it lists none; throws `FRONT_DOOR_MEMBERSHIP_CHECK_FAILED` on any non-2xx or fetch failure. |
| `assertMember(env, workosUserId)` | Throws `FRONT_DOOR_NOT_INVITED` when not a member. |

Status mapping: every place that maps `FRONT_DOOR_NOT_INVITED` to 403 also maps
`FRONT_DOOR_MEMBERSHIP_CHECK_FAILED` to 503 (`sign-in.ts` problem page,
`agent-mcp.ts`, `operator.ts`, `transfers/transfer-routes.ts` table). The
agent `/mcp` route must not answer 503 with a sign-in challenge.

## Worked Example

Operator invites `ada@example.com` to the "Renku Cloud" organization in the
WorkOS dashboard. Ada accepts, AuthKit creates WorkOS user `user_01ADA` with an
active membership in `org_01RENKU`.

1. Ada opens `https://app.gorenku.com`, signs in with AuthKit.
2. Callback → `resolveAccount` (cache miss) → `GET
   /user_management/organization_memberships?user_id=user_01ADA&organization_id=org_01RENKU`
   → one entry, `status: "active"` → account created in R2 → session cookie.
3. Later the operator deactivates Ada's membership. Within 5 minutes, the next
   cache miss gets `status: "inactive"` (or an empty list) → 403 page "This
   account is not a member of Renku Cloud yet."

## Implementation Slices

1. **Membership check.** Add `fetchActiveMembership` in `workos-api.ts` and
   switch every WorkOS URL to `env.WORKOS_API_ORIGIN`. Add `memberships.ts`,
   delete `invites.ts`, wire `resolveAccount`. Add the two vars to
   `wrangler.jsonc`, remove `INVITED_EMAILS` from `.dev.vars` (that one line
   only, values never printed), run `pnpm --filter @gorenku/studio-cloud types`.
2. **Status mapping.** Map `FRONT_DOOR_MEMBERSHIP_CHECK_FAILED` to 503 in the
   four places listed under Contracts.
3. **Fake WorkOS API and harnesses.** Add `tests/fake-workos-api.mjs`. Use it
   in `src/testing/test-cloud.ts`, `src/routes/operator.test.ts`,
   `scripts/local-end-to-end-check.mjs`, `tests/evals/eval-worker.mjs` and
   `packages/studio/playwright.cloud.config.ts` (as a second `webServer`).
   Each harness writes `WORKOS_API_ORIGIN`, a fictional
   `WORKOS_ORGANIZATION_ID`, and its person's id as the only member, and drops
   `INVITED_EMAILS`.
4. **Deploy script and docs.** Remove `INVITED_EMAILS` from
   `REQUIRED_SECRETS`. Update `docs/architecture/cloud-edition.md` (Sign-in
   paragraph), `docs/operations/cloud-deploy.md` (secrets table, vars, Invite
   Someone → "invite them to the Renku Cloud organization in WorkOS", Remove
   Someone, the one-time cut-over), and the website troubleshooting line
   ("your account isn't a member of Renku Cloud yet").
5. **Cut-over (with the user).** User creates the organization, adds current
   members, sends the id → I set `WORKOS_ORGANIZATION_ID` → `pnpm
   deploy:cloud` → sign in at app.gorenku.com as a member → user deletes the
   secret line and runs `wrangler secret delete INVITED_EMAILS`.

## Tests And Guardrails

- `memberships` unit tests against the fake: active member passes; no
  membership → `FRONT_DOOR_NOT_INVITED`; inactive membership →
  `FRONT_DOOR_NOT_INVITED`; membership in another organization →
  `FRONT_DOOR_NOT_INVITED`; WorkOS 500 → `FRONT_DOOR_MEMBERSHIP_CHECK_FAILED`;
  wrong API key → `FRONT_DOOR_MEMBERSHIP_CHECK_FAILED`.
- `resolveAccount`: a non-member never gets an R2 account record; a cached
  account is not re-checked inside 5 minutes and is re-checked after.
- `operator.test.ts`: the existing "refuses a person who is not invited" case
  now refuses a non-member; a WorkOS failure answers 503.
- Existing in-process cloud tests, the local end-to-end check, the eval
  launcher tests and the Playwright cloud run all pass through the real
  membership path.
- Architecture: a static check that no file in `packages/cloud/src` outside
  `accounts/workos-api.ts` contains the WorkOS API host (capability check, not
  a helper-name needle).

## Documentation

- `docs/architecture/cloud-edition.md` — Sign-in paragraph.
- `docs/operations/cloud-deploy.md` — secrets table, vars, Invite Someone,
  removing someone, cut-over steps.
- `packages/website/src/pages/renku-plugins.astro` — troubleshooting line.

## Final Verification

- `pnpm --filter @gorenku/studio-cloud type-check`
- `pnpm --filter @gorenku/studio-cloud test`
- `pnpm --filter @gorenku/studio-cloud test:end-to-end`
- `pnpm --filter @gorenku/studio-cloud test:eval-launcher`
- Playwright cloud run from `packages/studio`.
- `pnpm lint`
- `git grep INVITED_EMAILS` returns nothing outside historical plans.
- `git diff --stat`; read the full diff for formatting churn.
- After the cut-over deploy: sign in as a member (works) and confirm a
  non-member WorkOS user gets the 403 page.

## Completion Checklist

### Review Area

- [x] Membership rule lives only in `packages/cloud/src/accounts/`.
- [x] All WorkOS HTTP calls live in `accounts/workos-api.ts`.
- [x] No bypass flag, email allowlist or fail-open path exists.
- [x] No new broad dispatcher or god file.

### Architecture And Contracts

- [x] `INVITED_EMAILS`, `invites.ts`, `FRONT_DOOR_INVITES_MISSING` deleted.
- [x] `WORKOS_ORGANIZATION_ID` and `WORKOS_API_ORIGIN` in `wrangler.jsonc`;
      `worker-configuration.d.ts` regenerated.
- [x] `FRONT_DOOR_MEMBERSHIP_CHECK_FAILED` maps to 503 in sign-in, `/mcp`,
      operator and transfer routes; `/mcp` gives no sign-in challenge for it.

### Implementation Slices

- [x] Slice 1: membership check and config.
- [x] Slice 2: status mapping.
- [x] Slice 3: fake WorkOS API used by all five harnesses.
- [x] Slice 4: deploy script and docs.
- [x] Slice 5: cut-over done with the user.

### Tests And Guardrails

- [x] Membership unit tests (six cases above).
- [x] `resolveAccount` cache and no-record-for-non-member tests.
- [x] Operator route tests updated.
- [x] WorkOS-host static check.

### Documentation

- [x] Architecture, operations and website pages updated.
- [x] No historical plan edited.

### Final Verification

- [x] All commands under Final Verification pass.
- [x] `git grep INVITED_EMAILS` clean.
- [x] `git diff --stat` and full diff reviewed; no formatting churn.
- [x] Live sign-in checked as member and non-member.
