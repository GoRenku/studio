# 0269 One Renku Plugin

Status: released to Renku Cloud users (2026-11-27); the local release waits.
Studio-skills v0.6.0 (`8c46664`, branch `one-renku-plugin`) is published to
`GoRenku/renku-plugin` (renamed from `renku-cloud-plugin`). Renku Cloud is
deployed with it as the latest and required release (Worker version
`47bdd3e3`), and the website shows the Renku Cloud steps for it (`9e5f9732`).
Local installs are unchanged on purpose: studio-skills `main` stays at v0.5.1,
and there is no Studio runtime release, so local users see no new release or
install notice. The local release merges `one-renku-plugin` into
studio-skills `main`, releases the Studio runtime with the new setup, and
restores the website page from `1e18b74c`.
Date: 2026-11-27

## Review Attention

- **What changes for people.** The `renku` and `renku-cloud` plugins become
  one plugin, `renku`, installed from one marketplace, `GoRenku/renku-plugin`.
  It works for Renku on the computer, for Renku Cloud, or for both in the same
  session. Nobody installs or removes a plugin to switch. Every case and what
  the person sees is in [The Person's Experience](#the-persons-experience).
- **Beyond the literal ask, and why:**
  - **Renku's setup switches Codex's two Renku connections.** The Codex
    plugin carries the local panel connection and the Renku Cloud connection.
    Codex warns at every new thread about a connection that cannot start or
    that nobody signed in to (Codex source, `codex-mcp` startup). Setup turns
    the local connection on, and turns Renku Cloud off on a computer whose
    Codex has never signed in to it. It writes these through Codex's own
    documented `config/value/write` request, never by editing
    `~/.codex/config.toml` itself, and never changes a value already there.
  - **`renku cloud sign-in` and `renku cloud sign-out` also connect and
    disconnect the AI apps.** Today they sign Renku's own commands in and out
    (`renku cloud upload`, `download`). With this plan, `sign-in` also turns
    Renku Cloud on in Codex and opens Codex's and Claude Code's Renku Cloud
    sign-in, and `sign-out` reverses all of it. This is the one step a person
    with Renku on the computer takes to add Renku Cloud, and the step the
    agent takes for them when they ask for Renku Cloud.
  - **Listing Renku in Anthropic's directory.** It is the only way to drop the
    "add marketplace" step and the manual Check for updates on claude.ai. It
    needs the maintainer's paid Claude account.
- **Renamed:** GitHub repository `GoRenku/renku-cloud-plugin` →
  `GoRenku/renku-plugin`; plugin `renku-cloud` → `renku`; the Renku Cloud
  connection `renku` → `renku-cloud` (Claude Code: `plugin:renku:renku-cloud`);
  marketplace `renku` everywhere; studio-skills deploy key setting
  `RENKU_CLOUD_PLUGIN_DEPLOY_KEY` → `RENKU_PLUGIN_DEPLOY_KEY`.
- **Changed contracts:** the published plugin's files; the installer's
  marketplace source in both apps; every skill's opening section ("Where Renku
  Runs" replaces "Renku Cloud"); Renku Cloud's update notice text;
  `renku cloud sign-in`/`sign-out` behavior; new diagnostic codes
  `INSTALL014`, `INSTALL015` and `CORE_CLOUD_AI_APP_CONNECTION_FAILED`.
- **One-time moves (difficult to reverse):**
  - Renaming the GitHub repository. GitHub forwards the old address, and the
    rulesets and the deploy key move with it.
  - Today's Renku Cloud invitees move once: add Renku, remove Renku Cloud,
    sign in again (the connection's name changes). The release is marked
    `--required`, so Renku Cloud's existing version notice tells them; the
    website gives the steps. No runtime code recognizes the old plugin name.
  - The maintainer's own computers: remove the old `renku` and `renku-local`
    marketplaces once, then run `renku update`. The installer keeps refusing a
    marketplace from another source (ADR 0110).
- **Kept unchanged:** every skill's steps and commands; Renku Cloud's server,
  tools and sign-in service; the version header (`headersHelper` for Claude
  Code, `http_headers` for Codex, ADR 0144); ADR 0110's Claude marketplace
  clone (only its source changes); `renku codex permissions`; the release's
  rulesets and deploy-key-only push.
- **Accepted cost:** a person who uses only Renku on the computer sees Claude
  Code's "renku-cloud needs authentication" notice once, at the first session.
  Claude Code names such a server once and stays quiet after that. Hiding it
  would also break Connect on claude.ai for people who use both, so setup
  leaves Claude's connection on.
- **Assumptions the first slice checks** (only the Codex CLI and Claude Code's
  docs back them today):
  - the ChatGPT app honors a plugin connection shipped with
    `"enabled": false` and the per-plugin switch, as `codex mcp list` does
    (tested 2026-11-27 with the app's own `codex` 0.171);
  - the ChatGPT app shows review panels from the plugin's local connection
    when the switch turns it on;
  - a new ChatGPT app chat picks up a changed switch; if it needs an app
    restart, `renku cloud sign-in` says so;
  - `claude mcp login plugin:renku:renku-cloud` signs in the desktop app's
    Code tab as well as a terminal `claude`;
  - Anthropic's directory scan accepts the `headersHelper` connection.

## Summary

Ship one Renku plugin that carries the skills, the Renku Cloud connection and,
for Codex, the local panel connection. Each skill decides at run time where
Renku runs: Renku Cloud when its tools are present, the computer when the
`renku` command runs, and the film the person picks when both are there.
Renku's setup and `renku cloud sign-in` keep each app's connections in the
state that never asks the person for anything they don't use.

## Slice 1 Results

Checked on 2026-11-27 in throwaway `CODEX_HOME` profiles. The checks used the
ChatGPT app's own Codex server binary (`codex-cli 0.172.0`, the version its
`app-server --managed-daemon` runs) and its bundled CLI (0.171.0-alpha.13.2).
The test plugin had a local connection running the real `renku studio mcp`,
shipped with `"enabled": false`, and a connection to
`https://app.gorenku.com/mcp` that nobody signed in to.

- **Shipped defaults.** A new thread started only the Renku Cloud connection.
  It failed with "The demo-cloud MCP server is not logged in. Run `codex mcp
  login demo-cloud`." The connection shipped off was never started.
- **Codex's settings request works.** `config/value/write` with keyPath
  `plugins.<plugin>@<marketplace>.mcp_servers.<server>.enabled` returned
  `status: ok`. Codex wrote the two tables itself, and `config/read` and
  `codex mcp list` read them back.
- **A running server picks up the change.** Another process wrote the
  switches while the first `codex app-server` kept running. That server's next
  `thread/start` started `renku studio mcp` ("ready") and did not start Renku
  Cloud. No restart was needed.
- **Trusted folders.** The same switch in a trusted folder's
  `.codex/config.toml` turned the connection on only in that folder (CLI).
- **Claude Code.** A terminal `claude mcp list` shows
  `plugin:renku-cloud:renku` connected with the sign-in made in the desktop
  app. The 2026-11-20 test showed the other direction (studio-skills
  `docs/renku-plugins.md`). The terminal and the desktop Code tab share one
  sign-in store, so `claude mcp login` from Renku reaches both.
- **Not checked:** how the ChatGPT app's window shows a failed startup. With
  the setup switches nothing fails, so the design doesn't depend on it.
  Final Verification repeats the cases in the app with the released plugin.

## Context

- studio-skills `docs/renku-plugins.md`: the four cases today, each app's
  files, and every test since 2026-11-15.
- ADRs 0106 (Codex plugin and review routing), 0109 and 0110 (Claude plugin and
  its marketplace clone), 0111 (plugin-only agent installation), 0137 (reach
  Renku Cloud only through the AI app's tools), 0144 (plugin version header).
- Plans 0262 (publish the Renku Cloud plugin), 0267 (update notice), 0268 (one
  connection file per app), 0245 (Codex permissions).
- Research on 2026-11-27, with links, on the review page
  (`https://claude.ai/artifact/FED7oovPC8jvuVkyXFfXno`):
  - **Claude.** Skills load whether or not a plugin's connector is connected.
    The same plugin name from two origins loads once. Claude Code names a
    server needing sign-in once. Anthropic's directory reads a public GitHub
    repository, and later versions can go live by themselves.
  - **Codex.** Connections switch per plugin with
    `[plugins."<plugin>@<marketplace>".mcp_servers.<server>] enabled`. Same-name
    skills from two plugins both show. OpenAI's directory takes one connected
    server per public plugin, and no local server without partner approval.
    Codex warns at every thread about a connection that fails to start or isn't
    signed in.

## The Person's Experience

| Case | What they do | What they see afterwards |
|---|---|---|
| Computer only | Install Renku. | Codex: nothing about Renku Cloud, ever. Claude Code: one "renku-cloud needs authentication" notice at the first session. The agent works locally and never brings up Renku Cloud. |
| Cloud only, Claude app | Plugins → Discover → Renku → Add, then Connect on its Connectors tab. Until the listing is live, add the marketplace `GoRenku/renku-plugin` first. | The agent works in Renku Cloud. Updates arrive by themselves once listed. |
| Cloud only, ChatGPT app | Add the marketplace `GoRenku/renku-plugin`, install Renku, sign in when the app asks, start a new chat. | The local panel connection is off, so Codex never tries to start it. |
| Cloud only, terminals | `claude plugin marketplace add GoRenku/renku-plugin`, `claude plugin install renku@renku`, `claude mcp login plugin:renku:renku-cloud`; `codex plugin marketplace add GoRenku/renku-plugin`, `codex plugin add renku@renku`, `codex mcp login renku-cloud`. | The same as the apps. |
| Computer first, then Cloud | Run `renku cloud sign-in`, or ask the agent to use Renku Cloud and it runs it. Sign in in the browser, then start a new chat. | Films from both places in every session. |
| Cloud first, then computer | Install Renku. | Setup sees Codex's existing Renku Cloud sign-in and leaves Renku Cloud on. Claude loads one copy. |
| Both, then stop using Cloud | Run `renku cloud sign-out`. | Renku Cloud is signed out in Renku and both apps, and switched off in Codex. Quiet again. |
| Both, during work | Name a film, or pick one from the list the agent shows ("Renku Cloud: Basilica. This computer: Urban Basilica, Sintel"). | The agent works where the film lives. Codex panels come from that place's connection. Each skill appears once. |
| Removing Renku from the computer | Follow the website's removal steps. | They include removing the plugin's local switch, so Codex stops starting the local connection. |

## Architecture Shape Gate

**studio-skills owns the plugin and the skills.**

- Source manifests stay at `.claude-plugin/plugin.json` and
  `.codex-plugin/plugin.json`, both named `renku`. The repository root stops
  being a marketplace: delete `.claude-plugin/marketplace.json`,
  `.agents/plugins/marketplace.json`, `.claude-plugin-cloud/` and
  `.codex-plugin-cloud/`.
- Connection sources: `cloud.mcp.json` (the Renku Cloud address, as today) and
  `local.mcp.json` (the local panel connection, `renku studio mcp`, renamed
  from today's root `codex.mcp.json`).
- `scripts/build-plugin.mjs` (renamed from `build-cloud-plugin.mjs`) builds
  `dist/renku-marketplace/` with both marketplace files and `renku/`:
  - `claude.mcp.json` holds `renku-cloud` only, with
    `headersHelper: cat renku-plugin-version.json`;
  - `codex.mcp.json` holds `renku-cloud` with `http_headers`, and `renku`
    (local) with `"enabled": false`;
  - plus the version file, the license and the committed skills.
- `scripts/plugin-connection.mjs` (renamed from `cloud-connection.mjs`) owns
  the built connection files. `scripts/release/plugin-mirror.mjs` and
  `plugin-mirror-files.mjs` (renamed from `cloud-plugin-mirror*`) publish to
  `GoRenku/renku-plugin`. The `beta` push goes away.
- `scripts/codex-plugin.mjs` keeps one development flow: `pnpm codex:dev` and
  `pnpm codex:watch` replace `codex:local` and `codex:cloud`.
- Forbidden: any skill text, script or manifest that names a model or provider
  for routing (ADR 0114); a second plugin; a plugin variant flag.

**studio `distribution/` owns setting up AI apps on a computer.**

- `distribution/install-codex-plugin.mjs`: the marketplace source becomes
  `GoRenku/renku-plugin`. After installing, it calls the new
  `distribution/codex-plugin-connections.mjs`.
- `distribution/codex-plugin-connections.mjs` (new) owns the two Codex
  switches. `readCodexPluginConnections()` and
  `setCodexPluginConnection(name, enabled)` talk to `codex app-server` over
  stdio (`initialize`, `config/read`, `config/value/write`), using the
  executable `codex-cli.mjs` already finds. Setup rules:
  - local `renku`: on, unless a value is already there;
  - `renku-cloud`: off, unless a value is already there or Codex reports a
    Renku Cloud sign-in.
- `distribution/renku-cloud-connection.mjs` (new) has two actions:
  - `connect`: Codex switches `renku-cloud` on and runs
    `codex mcp login renku-cloud`; Claude Code runs
    `claude mcp login plugin:renku:renku-cloud`;
  - `disconnect`: the matching logouts, and Codex's `renku-cloud` off.

  It reuses `codex-cli.mjs` and `claude/discovery.mjs`, and an app that isn't
  found is skipped with a line saying so.
- `distribution/claude/checkout.mjs`: the clone's source becomes
  `https://github.com/GoRenku/renku-plugin.git`.
- Failures are `INSTALL014` (Codex connections) and `INSTALL015` (Renku Cloud
  connection in an AI app).

**studio core owns the hand-off; the CLI stays thin.**

- `packages/core/src/server/installation/ai-app-cloud-connection.ts` (new)
  exports `connectAiAppsToRenkuCloud()` and `disconnectAiAppsFromRenkuCloud()`.
  Each runs `<productRoot>/distribution/renku-cloud-connection.mjs` the way
  `updateRenku` runs the installer, and reports
  `CORE_CLOUD_AI_APP_CONNECTION_FAILED` with the script's message.
- `packages/cli/src/commands/cloud/cloud-sign-in-command.ts` signs Renku in
  (unchanged), then calls `connectAiAppsToRenkuCloud()` unless
  `--cloud-origin` names another address. The AI apps connect only to the
  address the plugin carries. `cloud-sign-out-command.ts` mirrors it.
- `packages/cloud/src/agent-tools/mcp-server-info.ts`: the notice says "Renku
  plugin" and gives both update paths. `renku update skills` applies when Renku
  is on the computer, otherwise the app's steps.
- Forbidden: Renku code that parses or rewrites `~/.codex/config.toml` or
  Claude settings files; a per-app or per-place branch inside core beyond the
  hand-off; a skill that edits app settings itself.

## Contracts

- Plugin id `renku@renku`; marketplace repository `GoRenku/renku-plugin`.
- Connections: `renku-cloud` (HTTP, `https://app.gorenku.com/mcp`) in both
  apps; `renku` (stdio, `renku studio mcp`, shipped off) in Codex only.
- Codex switches: `plugins."renku@renku".mcp_servers.renku.enabled` and
  `plugins."renku@renku".mcp_servers.renku-cloud.enabled`.
- Skills' "Where Renku Runs" rules, in every skill:
  1. Renku Cloud is available when the `renku-cloud` tools are present
     (`renku_command`, `renku_upload`, `renku_download`, `renku_view`,
     `renku_guide`, with any app prefix).
  2. The computer is available when `renku` runs.
  3. With one, use it without comment. With both, use the place of the film
     the person names. Otherwise list films from both places and ask which one.
  4. The person asks for Renku Cloud, the tools are missing and `renku` runs:
     run `renku cloud sign-in`, then ask them to start a new chat.
  5. The tools are missing and `renku` does not run: give the app's Connect
     steps and stop.
  6. While working on the computer, don't mention Renku Cloud unless the
     person asks for it.
  7. In Codex, open panels from the connection of the film's place.
- CLI help: `cloud sign-in` reads "Sign this computer and its AI apps in to
  Renku Cloud"; `cloud sign-out` reads "Sign this computer and its AI apps out
  of Renku Cloud".

## Implementation Slices

1. **Check the assumptions in the ChatGPT app and the Claude desktop app.**
   Build the plugin into a throwaway marketplace. Then confirm:
   - the switches and a panel from the local connection work in the ChatGPT
     app;
   - a new chat picks up a changed switch;
   - `claude mcp login plugin:renku:renku-cloud` reaches the Code tab.

   Record the results in studio-skills `docs/renku-plugins.md` before any
   other slice.
2. **studio-skills plugin and build.** Manifests, connection sources, build,
   connection files, tests (`scripts/*.test.mjs`).
3. **studio-skills skills.** Rewrite each skill's opening section and the
   media-producer references that name `renku-cloud`. Run `pnpm test`.
4. **studio-skills release.** Mirror rename, the deploy-key setting, no `beta`
   push, release tests. Rewrite `docs/renku-plugins.md` and the README.
5. **studio distribution.** Codex and Claude installer sources,
   `codex-plugin-connections.mjs`, `renku-cloud-connection.mjs`, and their
   tests.
6. **studio core and CLI.** `ai-app-cloud-connection.ts`, the two cloud
   commands, the CLI help, and tests.
7. **studio cloud.** The notice text and its tests, then deploy after the
   release.
8. **Website and docs.** Rewrite `packages/website/src/pages/renku-plugins.astro`
   around one plugin, with steps for each case and removal steps. Add ADR 0145
   "One Renku Plugin". Update the ADRs and operations docs that name two
   plugins.
9. **Outside the repositories.** These need the maintainer's go-ahead at the
   time:
   - rename the GitHub repository;
   - release with `--required`;
   - deploy Renku Cloud;
   - submit to Anthropic's directory with "reviewer publishes only the first
     version";
   - move the maintainer's own computers.

## Tests And Guardrails

- Build tests: Claude's built connection file has only `renku-cloud`. Codex's
  has `renku-cloud` with the version header and `renku` with
  `"enabled": false`. Both marketplaces name one plugin, `renku`.
- Switch tests against a fake `codex app-server`:
  - setup writes nothing when a value exists;
  - it turns `renku-cloud` off only without a sign-in;
  - `connect` and `disconnect` write and log in or out in order;
  - a missing app is skipped.
- CLI tests: `cloud sign-in` calls the connection after a successful Renku
  sign-in, and skips it with another `--cloud-origin`.
- A static check in studio-skills that no skill still names a `renku-cloud:`
  skill prefix or tells the person to pick a plugin.
- `claude plugin validate --strict` on the built plugin.

## Documentation

- studio-skills: `docs/renku-plugins.md` (rewritten),
  `docs/plugin-installation-and-review-routing.md`, `README.md`.
- studio: ADR 0145; `docs/operations/distribution-and-release.md`,
  `cloud-release-checks.md`, `cloud-deploy.md`;
  `docs/architecture/cloud-edition.md`; the website's Renku plugins page.

## Final Verification

- `pnpm test` in studio-skills; `pnpm test`, `pnpm lint`, `pnpm check` in
  studio.
- Slice 1's checks repeated on the released plugin: Codex in the ChatGPT app
  and the CLI, and Claude in the desktop Code tab and a terminal. Run each of
  three setups: computer only, Cloud only, both.
- `git diff --stat` in both repositories; inspect the new distribution scripts
  and every rewritten skill section; confirm no `index.ts` grew, and that no
  file parses an app's settings.

## Completion Checklist

### Review Area

- [ ] Every case in The Person's Experience works as written, in both apps.
- [x] No app setting is changed except through the app's own command or API.
- [x] No second plugin, plugin variant or old-name recognition remains.

### Architecture And Contracts

- [x] studio-skills publishes one plugin, `renku@renku`, from
      `GoRenku/renku-plugin`.
- [x] The Claude connection file holds only `renku-cloud`. The Codex one holds
      `renku-cloud` and `renku` (off).
- [x] Setup's Codex switches follow the rules and never overwrite a value.
- [x] `renku cloud sign-in` and `sign-out` connect and disconnect the AI apps.
- [x] New diagnostic codes are structured and documented.

### Implementation Slices

- [x] Slice 1 results recorded before slice 2 starts.
- [x] Slices 2–4 (studio-skills) done, tests pass.
- [x] Slices 5–7 (studio) done, tests pass.
- [x] Slice 8 docs, website and ADR 0145 done.
- [ ] Slice 9 done with the maintainer's go-ahead for each outward step.

### Tests And Guardrails

- [x] Build, switch, CLI and static tests added.
- [x] `claude plugin validate --strict` passes on the built plugin.

### Documentation

- [x] Current docs describe one plugin; historical plans left as they are.

### Final Verification

- [x] Focused and root checks pass in both repositories.
- [x] `git diff --stat` reviewed; large or heavily changed files inspected;
      `index.ts` files remain thin.
- [x] No checklist item satisfied by accepting unreviewable code structure.
