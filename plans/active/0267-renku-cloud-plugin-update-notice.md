# 0267 Renku Cloud Plugin Update Notice

Status: complete (2026-11-20): released as studio-skills v0.5.0 and
deployed; one open finding, see [As Built](#as-built)
Date: 2026-11-19
Review page: https://claude.ai/artifact/81RjeHo8WZ1kPf8YYUZE2W (the picks
are written into [Decisions](#decisions))

## Review Attention

- **I run all of it on this Mac, without you.** Approving this plan
  approves the whole run in [Implementation Slices](#implementation-slices):
  build, test, release, deploy and the production check. There is no Windows
  step, no GitHub test marketplace, and nothing for you to click. The run
  stops and reports at the first failed check. Nothing outward-facing
  happens after a failure.
- **What your approval lets me do without asking again:**
  - commit in studio-skills on `main`. The release pushes these commits
    together with the two docs commits already waiting there
    (`7565e98`, `77fcb37`);
  - run `pnpm release:minor` in studio-skills. This publishes **v0.5.0**
    (not required) to GitHub and to the public `GoRenku/renku-cloud-plugin`
    mirror;
  - commit in studio on `experimental-cloud-version`. This branch has no
    remote branch, so nothing is pushed;
  - run `pnpm deploy:cloud`, which deploys `app.gorenku.com`, and run
    `wrangler tail` while I check it;
  - run `pnpm deploy:website` for the one new line on the plugins page;
  - if the production check fails, roll the Worker back with
    `wrangler rollback` and report;
  - update this Mac's own `renku-cloud` plugin (0.3.0 today) with
    `claude plugin marketplace update renku-cloud` and
    `claude plugin update renku-cloud@renku-cloud`. Your Code-tab sessions
    use this copy;
  - run a few short `claude -p` checks on your Claude account against
    Renku Cloud.
- **Windows needs no test.** The only Windows-specific question was which
  shell runs the header command.
  - Claude Code runs its shell commands in Git Bash, or in PowerShell when
    Git Bash is missing. Its built-in hook settings text says so; its MCP
    docs say only "a shell".
  - `echo '{"Renku-Plugin-Version":"0.5.0"}'` prints the same JSON in both.
  - Codex's `http_headers` is a fixed value, read the same way on every
    system.
  - If an install still sends no version, Claude Code connects without the
    header (tested). The agent then gets the conditional sentence (decision
    7 A), so nothing breaks. At worst, that install gets a needless update
    hint once per session, and the session log line shows it.
- **A plugin on your Claude account needs no separate test.** Claude Code
  itself downloads account plugins into `~/.claude/plugins/synced/` and
  loads them with its usual plugin loader. Claude Code's docs say folder
  trust applies only to servers in a project's `.mcp.json` or at local
  scope. So a plugin's `headersHelper` runs in any folder. Production
  sessions from any install show up in the new log line (below).
- **Header test result.** A static header or a changed URL forces a new
  sign-in after every release. One connection file with `http_headers`
  (only Codex reads it) and `headersHelper` (only Claude Code reads it),
  each carrying the version, works in both apps with no new sign-in. See
  [Header Test](#header-test). The run repeats this test against the built
  plugin.
- **A command runs on the person's computer.** `headersHelper` is a shell
  command Claude Code runs each time it connects. It only prints one line
  of text, and nothing is installed.
- **Two kinds of notice.** A plugin older than the latest release gets a
  short notice: a newer plugin is out, and how to update. A plugin older
  than the newest release marked **required** gets a strong one. It says
  Renku Cloud no longer works correctly with this plugin, and asks the agent
  to raise it before any Renku work. The person updates in their own app,
  with the steps from the website's `#update` section. Renku ships no update
  skill and changes no skill's text.
- **Required releases are not major or minor versions.** A release is
  marked as required when it is cut (`pnpm release:minor -- --required`,
  decision 4 A). Nothing reads this from the version number. The reasons
  are in [decision 4](#4-how-a-release-becomes-required).
- **A required update warns; it never blocks** (decision 5 A). The agent
  raises it before any Renku work and asks whether to go on. Commands keep
  running.
- **New public contract.** Every request to `https://app.gorenku.com/mcp`
  from a new plugin carries `Renku-Plugin-Version: X.Y.Z`. The MCP server's
  instructions start with the notice when there is one. While a required
  update is missing, `renku_command` results also carry a `pluginUpdate`
  field (decision 2 B).
- **New release flag and file** (decision 4 A). studio-skills `pnpm release`,
  `release:minor` and `release:major` accept `--required`. The release then
  writes the new tag into a new committed file,
  `cloud-plugin-required-release.json`. Only the release writes that file.
- **Changed build.** studio-skills `scripts/build-cloud-plugin.mjs` writes
  the built `cloud.mcp.json` with the version filled in, instead of copying
  it. The source `cloud.mcp.json` does not change.
- **Changed bundle record.** The `SKILLS_RELEASE.json` file that studio's
  `generate-product-files.mjs` writes gains `latestRelease` and
  `requiredRelease`. The deploy fails if the required release is not a
  release merged into the bundled commit. Core owns the record
  (`BundledSkillsRelease`), so core validates the two fields, and
  `renku info show --json` shows them under `bundledSkills` (see
  [As Built](#as-built)).
- **Update steps are written twice** (decision 6 A). Renku Cloud's notice
  carries the update steps for the session's app, and the website's
  `#update` section has them too. When the steps change, both must change.
  The app comes from core's existing `RenkuAiApp` (`codex` or `other`); no
  new app list is added.
- **Added beyond the request: one log line per new MCP session.** It is
  `{"event":"renku-cloud-plugin-session","pluginVersion":…,"aiApp":…,"notice":…}`,
  with no account or person in it. It is how the run checks
  deterministically, with `wrangler tail`, that the header reaches the real
  server. Later, it shows whether account and Windows installs send the
  version. There is no stored log and no new setting.
- **Added beyond the request: a cloud browser-suite spec.** It is
  `packages/studio/e2e/cloud/tests/plugin-update-notice.cloud.spec.ts`. It
  runs the real Worker under `wrangler dev` with the header. The test agent
  helper gains an optional plugin version.
- **Nothing else new.** No Settings, routes, CLI commands, database schema,
  migrations, file moves or deletions, and no new error sent to the agent.
- **Kept unchanged:** the sign-in; the update steps themselves; the local
  `renku` plugin, `renku update` and `renku update skills`; every skill's
  text; the release steps other than the build and the new flag.
- **Not reached by the version check:** plugins 0.2.0–0.4.x send no header.
  They get a conditional sentence instead (decision 7 A).
- **Not checked in production: Codex.** This Mac's Codex profile has no
  `renku-cloud` plugin, and adding one needs a real sign-in in a browser.
  Codex is covered without it:
  - The header test runs the ChatGPT app's own `codex` against the built
    plugin. It checks that the header is sent and that there is no new
    sign-in.
  - The browser-suite spec runs the real Worker with Codex's client name. It
    checks the Codex steps and the 512-character limit.
- **Assumptions:**
  - Both apps show the server instructions to the model. Claude Code loads
    them at session start and cuts them at 4,096 characters (Claude docs).
    Codex puts them on each tool's description, and its docs say to keep
    the first 512 characters self-contained (codex-rs source). So the notice
    goes first, and a Codex session's notice stays under 512 characters.
  - Renku Cloud is redeployed after each skills release. This is already
    needed, because the cloud reads `skill:` files from its own bundle. A
    required release is deployed together with the Renku Cloud change that
    makes it required.
- **Decided on 2026-11-20** (all seven as recommended, see
  [Decisions](#decisions)): 1 A connection file; 2 B instructions, plus
  command results while required; 3 A from the deployed skills; 4 A marked
  at release; 5 A warn, keep working; 6 A this app's steps plus the link;
  7 A conditional sentence.

## As Built

Where the build differs from the sections below (2026-11-20):

- **Core owns the two release fields.** `SKILLS_RELEASE.json` is core's
  record (`readBundledSkillsRelease`), so `BundledSkillsRelease` gained
  `latestRelease` and `requiredRelease`, each a `vX.Y.Z` tag or null, and
  core validates them (`CORE_SKILLS_RELEASE_INVALID`; a required release
  needs a latest one). Core also exports `parseBundledSkillsRelease` and
  `BUNDLED_SKILLS_RELEASE_FILE_NAME`, which `plugin-release.ts` uses to read
  the bundle in the front door, where no CoreHost runs. Reading the file
  again in `packages/cloud` would have duplicated core's validation.
  `renku info show --json` now shows the two fields under `bundledSkills`.
- **The bundle checks the required release by tags, not by comparing
  numbers.** `generate-product-files.mjs` fails with
  `CLOUD_PRODUCT_FILES_REQUIRED_RELEASE_INVALID` when the required release is
  not a release tag merged into the bundled commit (which keeps it no newer
  than `latestRelease`), or when the committed file is missing or invalid.
- **An unreadable header counts as no version**, so it gets the unreported
  sentence, and is logged.
- **The release dry runs move to slice 5**, because they need `main` to match
  `origin/main`.
- **Release docs** are in studio's `distribution-and-release.md`; the
  studio-skills README has no release table.
- **This Mac's Code-tab sessions use the account copy.** The approval list
  below says the run would update this Mac's `renku-cloud` with
  `claude plugin update`. That was wrong: `claude plugin list` lists no
  `renku-cloud`; the Code tab takes it from the Claude account, through the
  desktop app's copy (`local-agent-mode-sessions/…/rpm/`, 0.4.1 on the day).
  So the run changed nothing on this Mac. The production check ran
  `claude -p --plugin-dir` instead, with this Mac's existing sign-in: once on
  the account copy (0.4.1), once on the built 0.5.0 plugin.
- **Production results (2026-11-20).** Renku Cloud version `f352ce56` bundles
  studio-skills `2a55a53` (v0.5.0, nothing required).
  - Account copy 0.4.1: the instructions began "Renku Cloud did not get this
    person's Renku Cloud plugin version; older plugins don't send it. The
    latest is 0.5.0."; `renku_command` completed with no `pluginUpdate`; the
    log line was `pluginVersion: null`, `notice: "unreported"`.
  - Built 0.5.0: no notice; `renku_command` completed; no new sign-in; the
    log line was `pluginVersion: "0.5.0"`, `aiApp: "other"`,
    `notice: "none"`.
  - The header test against the fake server, with the built plugin, passed
    in Claude Code and in the ChatGPT app's `codex` 0.171.0-alpha.13.
- **The account copy (approved separately, 2026-11-20).** claude.ai's
  marketplace was still at v0.4.1 (`ff24d00`) with Sync automatically on;
  Check for updates moved it to v0.5.0 (`e92d565`). The desktop app's account
  copy reached 0.5.0 24 minutes later. `claude -p --plugin-dir` on that copy:
  `pluginVersion: "0.5.0"`, `notice: "none"`, `renku_command` answered, no
  new sign-in.
- **Open finding: claude.ai flags every release.** The sync recorded
  `exec_surface_changed`: "Executable files or settings in this version (such
  as scripts, hooks, MCP servers, …) differ from the version org members were
  using before this sync. This version was not held for approval." The
  `headersHelper` command holds the version, so it changes with each
  release. For this account it is a notice only; an organization that holds
  such changes for approval would hold every release. Keeping the command
  the same across releases (for example, printing a version file in the
  plugin's folder) is a design choice for you, not done here.
- **Another test that already fails, outside this plan:** the cloud browser
  suite's `final-draft-round-trip.cloud.spec.ts` (I5) fails twice in a row at
  the second review: "Update screenplay" stays disabled after the person's
  upload. That flow changed in `6089f6a0` (FDX export changes announced);
  this plan does not touch it. The other 16 cases pass, the three new ones
  included.
- **A test that already fails, outside this plan:**
  `packages/cloud/src/routes/call-budgets.test.ts` walks
  `/studio-api/studio/events`, which answers 404 since Studio events moved to
  one WebSocket per tab. This plan doesn't touch it.

## Summary

People with the `renku-cloud` plugin are not told when a new release is
out. Each app keeps its own copy of the plugin's marketplace, and a release
reaches a person only after they act in their app (website `#update`,
studio-skills `docs/renku-plugins.md` → "Versions And Updates"):

- **Claude app:** Check for updates on claude.ai. The desktop app then takes
  up to about 80 minutes to download it, and a new session loads it.
- **ChatGPT app:** quit it completely and reopen it, then start a new chat.
  The app keeps Codex's server running for days. On 2026-11-19 the Windows
  PC's copy had stayed at 0.3.2 for that reason.

Some releases also matter more than others. When a Renku Cloud change stops
older skills from working properly, people on those plugins need to update
before they go on, not whenever they get round to it.

This plan adds one piece, the notice:

1. Each release puts its version into the plugin's connection file, so every
   request to Renku Cloud carries it.
2. Renku Cloud compares that version with the latest release and with the
   newest required release.
3. It tells the agent, in the instructions it sends when a session opens.
   The notice is short when a newer plugin is out, and strong when the
   installed plugin is older than a required release. Either way it gives
   the person the update steps for their app.

It does not change sign-in, the update steps, the local `renku` plugin, or
any skill.

## Context

- studio-skills `docs/renku-plugins.md`: the two plugins, how each install
  gets a release ("Versions And Updates"), and "What Has Been Tried"
  (2026-11-15, 2026-11-18, 2026-11-19).
- studio-skills `scripts/build-cloud-plugin.mjs` (builds
  `dist/renku-cloud-marketplace/`), `scripts/release/ship.mjs` and
  `prepare.mjs` (the release commands), `scripts/release/release-contract.mjs`
  (`PLUGIN_VERSION_MANIFESTS`, `parseSemver`, `readPluginVersion`,
  `writePluginVersion`), `scripts/release/cloud-plugin-mirror.mjs` and
  `cloud-plugin-mirror-files.mjs` (publishes to `GoRenku/renku-cloud-plugin`
  and writes its README).
- studio `packages/cloud/src/routes/agent-mcp.ts`. On `/mcp` every request
  gets a new server. A new session's initialize is saved, and later requests
  replay it.
- studio `packages/cloud/src/agent-tools/agent-tool-server.ts`
  (`createAgentToolServer`, which sets the instructions when it builds the
  server), `mcp-server-info.ts` (`RENKU_CLOUD_MCP_INSTRUCTIONS`),
  `command-tool.ts`, `agent-tool-context.ts` (`aiApp()`).
- studio `packages/core/src/server/ai-app.ts`: `RenkuAiApp` (`codex` or
  `other`) and `renkuAiAppOfMcpClient(clientName)`, from the name the client
  gives when it opens a session.
- studio `packages/cloud/scripts/generate-product-files.mjs`. It bundles
  studio-skills' committed `skills/` files and `SKILLS_RELEASE.json`, which
  records `commit` and `tag` (null when HEAD is not tagged).
- studio `packages/website/src/pages/renku-plugins.astro`, section `#update`.
- Plan 0262 (publishing the plugin) and plan 0261 / ADR 0140 (Renku Cloud on
  Durable Objects).
- Memory rules that apply here: cloud edition needs no install; Renku Cloud
  plugins are for Codex and Claude Code only.

## Header Test

The question: if `cloud.mcp.json` carries the version, does each new release
make Claude Code or Codex treat the connection as a new server and ask for a
new sign-in?

**Setup.** This ran on 2026-11-19 on macOS. It used Claude Code 2.1.326 (the
desktop app's copy, through `CLAUDE_CODE_EXECPATH`) and `codex-cli
0.169.0-alpha.11.1` (the ChatGPT app's copy). Each case got its own empty
profile under the scratchpad (`CLAUDE_CONFIG_DIR`, and `CODEX_HOME` with
`mcp_oauth_credentials_store = "file"`). A local fake server played Renku
Cloud: an MCP endpoint behind OAuth, with automatic approval, dynamic client
registration, and a log of every request and its headers. Each case did the
same steps:

1. Install a folder marketplace with `renku-cloud` 0.4.0.
2. Sign in with `mcp login … --no-browser`, run in a terminal emulator,
   pasting the redirect address.
3. Confirm the connection works.
4. "Release" 0.4.1, changing only the version and the version-bearing field.
   Update with `plugin marketplace update` + `plugin update` (Claude) or
   `plugin add` (Codex; a folder marketplace cannot be upgraded).
5. Check whether the old sign-in still works.

| What changes each release | Claude Code | Codex |
|---|---|---|
| Nothing (control, version only) | Still signed in | Still signed in |
| Static `headers` | **Asks for a new sign-in** ("Needs authentication"; no token sent) | Ignores `headers`. The header is never sent (`http_headers: -`). Still signed in |
| URL query (`/mcp?plugin=0.4.1`) | **Asks for a new sign-in** | **Asks for a new sign-in** ("Not logged in"; the saved key changed from `renku\|3105…` to `renku\|a8af…`) |
| `http_headers` (Codex's name) | Ignores it. `plugin list --json` drops it and it is never sent. Still signed in | Sends the header on every request, with the old token. Still signed in (same key `renku\|3105…`) |
| `headersHelper: echo '{"…":"0.4.1"}'` (Claude's name) | Sends the header on every request, with the old token. Still signed in | (Codex has its own `http_headers_helper`; this key is ignored) |
| Both `http_headers` and `headersHelper` in one file | Sends 0.4.1 with the old token. Still signed in | Sends 0.4.1 with the old token. Still signed in (checked with `codex app-server` → `mcpServerStatus/list`) |
| `headersHelper` printing bad output (`echo nope`) | Still connects, without the header | — |

**Conclusion.** A static header or a changed URL forces a new sign-in after
every release, so this plan does not use either. One connection file with
both `http_headers` and `headersHelper` gets the version to Renku Cloud from
both apps with no new sign-in. Decision 1 A uses it.

**What the test left open, and how the run settles it on this Mac:**

- **Windows: which shell runs `headersHelper`.** Settled without a test.
  Claude Code's shell is Git Bash, else PowerShell, and the command prints
  the same JSON in both. A failure only drops the header (see
  [Review Attention](#review-attention)).
- **A plugin on the Claude account.** Claude Code downloads it into
  `~/.claude/plugins/synced/` and loads it with its usual plugin loader.
  Plugin servers need no folder trust for `headersHelper` (Claude Code MCP
  docs, "Trust a folder before its headersHelper runs"). The session log
  line shows real account sessions after the deploy.
- **The desktop apps rather than their CLIs.** This Mac's Code-tab sessions
  run the desktop app's own Claude Code with the plugin installed in
  `~/.claude/plugins`. The production check (slice 5) updates that copy and
  checks it, with `claude -p`, against the real server.
- **A real sign-in to `https://app.gorenku.com`.** Slice 5 checks this with
  this Mac's existing sign-in: after the plugin update, Renku still answers
  and no new sign-in is asked for.
- **`${CLAUDE_PLUGIN_ROOT}` inside a header**, whose expanded path ends in
  the version folder. Rejected without testing: it sends the computer's
  folder path, which contains the person's user name.

The test scripts (fake OAuth server, `expect` sign-in driver, marketplace
maker) are in this session's scratchpad, `header-test/`. If the scratchpad
has been cleared, the run writes them again from this section; they are not
committed.

## Codex Facts

Seen in the test: Codex sends `http_headers` on discovery, sign-in and every
MCP request, and its saved key ignores headers. A research pass then read
openai/codex at commit `1826d80e` (2026-11-19). Paths below are under
`codex-rs/`.

- **Server instructions reach the model.** `codex-mcp/src/rmcp_client.rs`
  takes the `instructions` from the initialize answer. Each of the server's
  tools carries them as its namespace description, which the model sees
  (`core/src/tools/handlers/mcp.rs`). The cap is 512 KiB. Codex's docs say
  to keep the first 512 characters self-contained, so the notice goes
  **first** in the instructions and fits in 512 characters.
- **Plugin connection keys.** `codex-mcp/src/plugin_config.rs` reads `url`,
  `http_headers`, `env_http_headers`, `http_headers_helper`, `oauth` and a
  few others. It silently drops `headers`. Only the newer Agent Plugins
  format maps `headers` to `http_headers`, and Renku's `.codex-plugin`
  manifest does not use that format.
- **Saved sign-in key.** `compute_store_key` (`rmcp-client/src/oauth.rs`) is
  the server name plus a SHA-256 over `{"type":"http","url":…,"headers":{}}`.
  The headers are always empty, so only the name and URL count, which
  matches the test.

## Decisions

Decided on 2026-11-20 on the review page. Each decision names what was
chosen, then the options that were not, and why.

### 1. How the plugin tells Renku Cloud its version

**Decided: A, in the connection file.** The build writes `http_headers` and
`headersHelper` into the built `cloud.mcp.json`. Tested in both apps with no
new sign-in. Windows and account plugins need no separate test (see
[Review Attention](#review-attention)).

Not chosen:

- **B. The skills pass it** as a new `renku_command` input. It changes every
  skill, and it works only when the agent remembers to pass it.
- **C. The agent compares** the version in its skills with releases the
  server names. The server never knows what is installed, every session pays
  a sentence, and it depends entirely on the agent.

### 2. Where the notice appears

**Decided: B, the instructions, plus command results while required.** Both
kinds of notice go at the start of the instructions Renku Cloud sends when a
session opens. While the plugin is older than a required release, every
`renku_command` result also carries `pluginUpdate`, holding the same notice
text. The agent then meets it in the middle of the work too, even in a long
session. It costs about 100 tokens per call, only for people who must
update. No skill changes, because the field carries its own text.

Not chosen:

- **A. Instructions only.** A long session may lose sight of a required
  update.
- **C. Command results for both kinds.** Everyone one release behind would
  pay the tokens on every call.
- **D. `renku_guide`.** Only apps without the plugin call it.

### 3. How Renku Cloud learns the latest and required releases

**Decided: A, from the skills it was deployed with.** The Worker already
bundles studio-skills and `SKILLS_RELEASE.json`. `generate-product-files.mjs`
adds `latestRelease`, the newest `vX.Y.Z` tag at or before the bundled
commit, and `requiredRelease`. No new network call or secret is needed. It
is only as new as the last `pnpm deploy:cloud`, and the cloud must be
redeployed after a skills release anyway.

Not chosen:

- **B. From GitHub at run time.** An outside call, a quiet path when it
  fails, and the mirror would have to publish the required-release file.
- **C. The release tells the server** through a new operator route. A new
  route, and the studio-skills release would need the cloud's operator
  token.

### 4. How a release becomes required

A release is **required** when Renku Cloud no longer works correctly with
plugins older than it. That happens when a Renku Cloud change stops older
skills from working: a renamed command or flag, a changed answer they read,
a removed tool.

**Decided: A, mark the release as required when it is cut.**

- `pnpm release -- --required` (or `release:minor`, `release:major`) writes
  the new tag into `cloud-plugin-required-release.json` in the release
  commit: `{ "requiredRelease": "v0.6.0" }`.
- A release without the flag leaves the file as it is.
- The bundle carries the value, so a plugin older than it gets the strong
  notice, and any other older plugin gets the short one.
- This says exactly what the strong message needs: the oldest release that
  still works. The maintainer decides it when making the Renku Cloud change,
  because that change is what breaks the old skills.
- To require an older release that already works, cut a new release with
  the flag.

Not chosen:

- **B. A major version.** Renku is at 0.4.2, so the first required release
  would have to be 1.0.0, and every later break would cost a major.
- **C. SemVer's breaking part** (the minor before 1.0). Most Renku releases
  are minors, so most would read as required, and people would learn to
  ignore the strong message.
- **D. A minimum in Renku Cloud's code.** Same answers as A, but studio code
  would hold studio-skills version numbers.

**Why not major or minor (B, C).** "Must update" asks whether the installed
skills still work with the Renku Cloud running now. A version number's size
doesn't answer that. A big skills release can work fine with old skills, and
a small Renku Cloud change can break them. The number also compares the
installed plugin with the latest one, but the strong message depends on the
oldest release that works. Take a person on 0.6.0 when 0.6.0 was required
and 0.7.0 is the latest. They should get the short notice, not the strong
one.

### 5. What a required update does to Renku commands

**Decided: A, warn strongly; commands keep working.** The agent tells the
person before any Renku work and asks whether to go on. Commands still run.

- A Claude account update can take up to about 80 minutes to arrive, so the
  person is not locked out of their projects meanwhile.
- A wrongly set required release costs a warning, not an outage.

Not chosen:

- **B. Refuse `renku_command`** until the plugin is updated. The person
  couldn't work until the update arrived, and a wrongly set required release
  would stop every older plugin until the next deploy.

### 6. What the notice tells the person to do

**Decided: A, the steps for the session's app, plus the link.**

- Renku Cloud already knows the app from the name the client gives when it
  opens a session (core's `RenkuAiApp`: `codex`, or `other` for Claude
  Code). So a Codex session gets "quit the ChatGPT app completely and
  reopen it", and a Claude Code session gets the claude.ai steps.
- Both also get `https://gorenku.com/renku-plugins/#update`.
- The steps live in `mcp-server-info.ts` and must change when the website's
  change.

Not chosen:

- **B. The link only.** The agent couldn't say what to do, so the person
  would have to open the page.
- **C. Both apps' steps.** The required notice would grow to about 630
  characters, past the 512 Codex keeps self-contained.

### 7. What the server says when no version arrives

No header comes from plugins 0.2.0–0.4.x, from AI apps that use Renku Cloud
without the plugin, and from any install where `headersHelper` failed.

**Decided: A, a conditional sentence.** For example: "Renku Cloud did not
get this plugin's version; plugins before 0.5.0 don't send it. The latest
Renku Cloud plugin is 0.5.1. If the person's Renku skills come from the
renku-cloud plugin, tell them once how to update: …" When a required
release exists, the sentence adds "Renku Cloud works correctly only with
0.6.0 or later". This reaches the people stuck on old plugins today. An
agent without the plugin ignores it.

Not chosen:

- **B. Say nothing.** People on 0.2.0–0.4.x would hear nothing from Renku
  Cloud.

## Design

### What The Release Writes

**The connection file.** The build (`build-cloud-plugin.mjs`) reads the
version from the manifests with `readPluginVersion()`. It then writes
`dist/renku-cloud-marketplace/renku-cloud/cloud.mcp.json` from the source
`cloud.mcp.json`, adding the two version fields:

```json
{
  "mcpServers": {
    "renku": {
      "type": "http",
      "url": "https://app.gorenku.com/mcp",
      "http_headers": { "Renku-Plugin-Version": "0.5.0" },
      "headersHelper": "echo '{\"Renku-Plugin-Version\":\"0.5.0\"}'"
    }
  }
}
```

- The header is named `Renku-Plugin-Version`, without the `X-` prefix
  (RFC 6648 retired it). Its value is strict `X.Y.Z`, the same rule
  `parseSemver` already enforces in the release.
- Because the build fills in the version, a maintainer's `pnpm codex:cloud`
  and the published plugin carry the same fields.
- The source `cloud.mcp.json` stays `type` + `url`. The manifests remain the
  only place the version is written.

**The required release** (decision 4 A). `cloud-plugin-required-release.json`
sits at the studio-skills root:

```json
{ "requiredRelease": null }
```

- Slice 1 adds it with `null`. From then on only the release writes it.
- `pnpm release:<bump> -- --required` sets it to the new tag and commits it
  with the manifests, in the same `release: vX.Y.Z` commit.
- `release-contract.test.mjs` checks that the value is null, or a strict
  `vX.Y.Z` tag no newer than the manifests' version.
- `ship.mjs` and `prepare.mjs` read the bump type as the first argument that
  does not start with `--`. Today they take the first argument other than
  `--dry-run`, which would read `--required` as the bump.
- The dry run prints whether the release would be required.
- The built plugin does not include the file; Renku Cloud reads it from the
  bundle (decision 3 A).

### What Renku Cloud Reads

**The installed version.** `routes/agent-mcp.ts` reads the header once per
request with `installedPluginVersion(request)` and passes it on.

- A value that is not strict `X.Y.Z` counts as "no version", and the Worker
  logs `CLOUD_PLUGIN_VERSION_UNREADABLE` with the value.
- The request is not refused. Refusing it would cut every person off from
  their projects because of a broken release. The release already refuses
  versions that are not strict SemVer, so this case is rare.

**The session's app** (decision 6 A). The route already has the initialize
request, for a new session and for a rebuilt one. It passes
`initialize.clientInfo.name` to `readPluginSession`, which takes the app from
core's `renkuAiAppOfMcpClient`. This is needed because the server's
instructions are set when the server is built, before the SDK reads the
client's name.

**The releases.** `generate-product-files.mjs` adds two fields to the
bundled `SKILLS_RELEASE.json`:

- `latestRelease`: the newest `vX.Y.Z` tag merged into the bundled commit.
- `requiredRelease`: the value of `cloud-plugin-required-release.json` at
  the bundled commit.

It fails with `CLOUD_PRODUCT_FILES_REQUIRED_RELEASE_INVALID` when the
required release is not a strict tag, or is newer than `latestRelease`. When
the bundle has no release tag at all (a fresh clone with no tags), there is
no notice, and the script prints that it found no release tag. Both paths
are tested.

### The Decision

For an installed version `I`, the latest release `L` and the required
release `R` (or none):

| Installed | Notice |
|---|---|
| `I` < `R` | **required** |
| `I` < `L`, and no `R` or `I` ≥ `R` | **available** |
| `I` ≥ `L` | none |
| no version | **unreported** (decision 7 A) |
| no `L` in the bundle | none |

### What The Agent Is Told

The notice is the first text in the server's instructions, ahead of today's
four sentences. With the drafted text below, a Codex session's notice is at
most 427 characters, inside the 512 Codex keeps self-contained. A Claude Code
session's is at most 541, far inside Claude Code's 4,096. Below, `<steps>`
is the step text for the session's app (decision 6 A):

- **`codex`:** "quit the ChatGPT app completely (closing its window isn't
  enough), reopen it, then start a new chat."
- **`other`:** "on claude.ai open Customize → Plugins → Add → Manage
  marketplaces, then ⋯ on renku-cloud-plugin → Check for updates; the
  desktop app can take up to about an hour and a half to download it, then
  start a new session."

Each is followed by "Steps: https://gorenku.com/renku-plugins/#update".

| Notice | Text |
|---|---|
| available | "This person's Renku Cloud plugin is I and L is out. Mention it once in your next reply, and how to update: `<steps>`" |
| required | "Renku Cloud no longer works correctly with this person's Renku Cloud plugin I; it needs R or later (latest L). Before any Renku work, tell them plainly that Renku may fail or give wrong results until they update, how to update (`<steps>`), and ask whether to go on." |
| unreported | the decision 7 A sentence, with `<steps>` |

The required notice asks whether to go on; Renku commands keep running
either way (decision 5 A).

**On command results** (decision 2 B). While the notice is **required**,
`renku_command` runs the command as usual and adds `pluginUpdate` to its
result:

```json
{ "pluginUpdate": { "kind": "required", "installed": "0.5.0", "required": "0.6.0", "latest": "0.6.1", "notice": "Renku Cloud no longer works correctly with …" } }
```

The notice text is the same as in the instructions, so old skills need no
line about it. The field never appears for **available** or
**unreported**.

**What the person sees** (written by the agent, so the words vary):

- available: "A newer Renku Cloud plugin is out (you have 0.5.0; the latest
  is 0.5.1). To update, quit the ChatGPT app completely, reopen it, and
  start a new chat."
- required: "Before we go on: your Renku Cloud plugin needs updating.
  Renku Cloud now needs 0.6.0 or later and you have 0.5.0, so Renku may fail
  or give wrong results until you update. To update, … Shall I go on
  anyway?"

**Who gets it.** The first release that carries the header (0.5.0 in the
examples) is the first one Renku Cloud can check. The version check doesn't
reach plugins 0.2.0–0.4.x; they get the unreported sentence instead.

## Architecture Shape Gate

**Owners.**

- The notice is part of Renku Cloud's MCP front door, so `packages/cloud`
  owns it. It reads no Project state and changes no durable metadata, so
  `packages/core` is not involved. It reuses core's `RenkuAiApp` as it is.
- The version fields and the required-release file belong to studio-skills'
  build and release, which already own the plugin version.
- No skill changes.

**Files in studio `packages/cloud`:**

- `src/agent-tools/plugin-release.ts` (new, under 150 lines). It owns:
  - `PLUGIN_VERSION_HEADER`;
  - `installedPluginVersion(request)`, a strict `X.Y.Z` or null;
  - `pluginReleases(skills: ProductFileSource)`, which returns
    `PluginReleases | null` from `SKILLS_RELEASE.json`;
  - `pluginUpdateNotice(installed, releases)`, which returns
    `PluginUpdateNotice | null` by the table in
    [The Decision](#the-decision);
  - `readPluginSession(request, clientName, releases)`, which returns the
    `PluginSession` (installed version, core's `RenkuAiApp`, notice);
  - `pluginSessionLogRecord(session)`, the log line's object.

  It contains no MCP, routing or text.
- `src/agent-tools/plugin-release.test.ts` (new).
- `src/agent-tools/mcp-server-info.ts`:
  - `RENKU_CLOUD_MCP_INSTRUCTIONS` becomes
    `renkuCloudMcpInstructions(notice, aiApp)`.
  - New `pluginUpdateNoticeText(notice, aiApp)` writes the one notice text.
  - New `PLUGIN_UPDATE_STEPS: Record<RenkuAiApp, string>` holds the steps.

  All of the server's words to the agent stay in this one file.
- `src/agent-tools/agent-tool-server.ts`: `createAgentToolServer(env,
  accountId, session)`, where `session` is a `PluginSession`. It passes the
  notice to the instructions, and (decision 2 B) to `AgentToolContext` as
  `pluginUpdateNotice`.
- `src/routes/agent-mcp.ts`: calls `readPluginSession` once per request with
  the initialize's client name, and passes the session on. On a new
  session's initialize only, it writes
  `console.log(JSON.stringify(pluginSessionLogRecord(session)))`. The route
  stays thin, with no comparison and no wording.
- `src/agent-tools/command-tool.ts` adds `pluginUpdate` to its result while
  the notice is required (decision 2 B), and still runs the command
  (decision 5 A). No other tool changes.
- `scripts/generate-product-files.mjs`: `readReleaseTag` stays, and two
  functions are added. `readLatestReleaseTag` finds the newest `vX.Y.Z` tag
  merged into HEAD. `readRequiredRelease` reads the committed file with
  `git show HEAD:cloud-plugin-required-release.json`.

**Files in studio `packages/studio/e2e/cloud`** (the cloud browser suite,
which runs the real Worker under `wrangler dev`):

- `fixtures/cloud-agent.ts`: `connectCloudAgent(agentToken, clientName,
  pluginVersion?)` sends `Renku-Plugin-Version` when given.
- `tests/plugin-update-notice.cloud.spec.ts` (new): a version older than the
  bundle's latest gets the available notice, with the Codex steps for
  `codex-mcp-client` and the Claude steps for another client name; the
  latest version gets none; no header gets the unreported sentence; each
  Codex notice is under 512 characters.

**Files in studio-skills:**

- `scripts/cloud-connection.mjs` (new): the pure builder for the built
  connection file, so it can be tested.
- `scripts/cloud-connection.test.mjs` (new).
- `scripts/build-cloud-plugin.mjs`: replaces `copy('cloud.mcp.json', …)` with
  a write from `cloud-connection.mjs`.
- `cloud-plugin-required-release.json` (new, decision 4 A).
- `scripts/release/release-contract.mjs`: `REQUIRED_RELEASE_FILE`,
  `readRequiredRelease`, `writeRequiredRelease`. Its test covers the file.
- `scripts/release/ship.mjs`, `scripts/release/prepare.mjs`: the
  `--required` flag and the bump-type parsing fix.

**Forbidden shapes:**

- comparison or notice wording in `routes/agent-mcp.ts`;
- a notice field added to every tool through `toolResult`;
- update steps chosen by anything but core's `RenkuAiApp`: no new app list,
  and no guessing which kind of install the person has;
- any provider or model name;
- the plugin version written anywhere but the manifests and the built
  connection file;
- the required release written anywhere but the release, or read from the
  version number;
- any change to a skill's text;
- refusing or blocking any tool call because of the plugin version.

**Stop and revise if:**

- the notice needs per-session storage (bring decision 2 back);
- the route grows past reading the header and the app and passing them on;
- a check on this Mac shows the header missing or a new sign-in in Claude
  Code or Codex (bring decision 1 back with the result);
- the notice can't fit in 512 characters for Codex (bring decision 6 back).

## Contracts

| Contract | Owner | Shape |
|---|---|---|
| Request header | studio-skills build (writes), `packages/cloud` (reads) | `Renku-Plugin-Version: X.Y.Z` on every `/mcp` request from `renku-cloud` 0.5.0 and later |
| Built connection file | studio-skills `build-cloud-plugin.mjs` | `cloud.mcp.json` as in [What The Release Writes](#what-the-release-writes) |
| Required-release file | studio-skills release | `cloud-plugin-required-release.json`: `{ "requiredRelease": "vX.Y.Z" \| null }` |
| Release flag | studio-skills `ship.mjs`, `prepare.mjs` | `--required` on `pnpm release`, `release:minor`, `release:major` |
| Bundle record | studio `generate-product-files.mjs` | `SKILLS_RELEASE.json`: `{ repository, commit, tag, latestRelease, requiredRelease, files }`, each release a `vX.Y.Z` tag or null |
| Releases type | `packages/cloud` `plugin-release.ts` | `PluginReleases = { latest: string; required: string \| null }` |
| Notice type | `packages/cloud` `plugin-release.ts` | `PluginUpdateNotice = { kind: 'available'; installed; latest } \| { kind: 'required'; installed; required; latest } \| { kind: 'unreported'; latest; required: string \| null }` |
| Session type | `packages/cloud` `plugin-release.ts` | `PluginSession = { pluginVersion: string \| null; aiApp: RenkuAiApp; notice: PluginUpdateNotice \| null }` |
| Session log line | `packages/cloud` `routes/agent-mcp.ts` (writes), `plugin-release.ts` (shape) | one line per new session: `{ "event": "renku-cloud-plugin-session", "pluginVersion": "0.5.0" \| null, "aiApp": "codex" \| "other", "notice": "available" \| "required" \| "unreported" \| "none" }`; no account or person |
| MCP instructions | `packages/cloud` `mcp-server-info.ts` | the notice first, when there is one, then today's text |
| `renku_command` result (decision 2 B) | `packages/cloud` `command-tool.ts` | adds `pluginUpdate?: { kind, installed, required, latest, notice }` while required; the command still runs |
| Logged warning | `packages/cloud` | `CLOUD_PLUGIN_VERSION_UNREADABLE` (a log line only; never sent to the agent) |
| Deploy failure | studio `generate-product-files.mjs` | `CLOUD_PRODUCT_FILES_REQUIRED_RELEASE_INVALID` |

## Implementation Slices

I run every slice on this Mac, in order, without stopping for you. A slice
starts only when the one before it passed. When a check fails, the run
stops, does nothing outward-facing after it, and reports what failed and
where. Commands likely to take over two minutes run in the background.

Other sessions share both folders. I commit only files this plan changes,
and I never stash, reset or switch branches.

**Slice 1 — the release writes the version and the required release**
(studio-skills).

- Add `scripts/cloud-connection.mjs`, then wire it into
  `build-cloud-plugin.mjs`.
- Add `cloud-plugin-required-release.json` with `null`, the
  `release-contract.mjs` functions, and the `--required` flag in
  `ship.mjs` and `prepare.mjs`.
- Add tests:
  - the two connection fields carry the manifest version;
  - the source file's `url` passes through unchanged;
  - a version that is not strict `X.Y.Z` is refused (`SKILLS_RELEASE001`
    through `parseSemver`);
  - `--required` writes the new tag, and a release without it leaves the
    file alone;
  - `--required` is never read as the bump type;
  - the file's value is null or a strict tag no newer than the manifests.
- Update `cloud-plugin-mirror.test.mjs` if it pins the built file.

**Slice 2 — Renku Cloud reads it and tells the agent** (studio
`packages/cloud` and the cloud browser suite).

- Add `plugin-release.ts` and its tests.
- Add `renkuCloudMcpInstructions`, `pluginUpdateNoticeText` and
  `PLUGIN_UPDATE_STEPS`. Then pass the `PluginSession` through
  `agent-tool-server.ts` and `routes/agent-mcp.ts`, with the session log
  line on new sessions.
- Add `latestRelease` and `requiredRelease` to `generate-product-files.mjs`.
- Add `pluginUpdate` in `command-tool.ts`.
- Extend `routes/agent-mcp.test.ts`:
  - an initialize with a version older than the latest gets the available
    notice;
  - a version older than the required release gets the required notice;
  - the same or a newer version gets none;
  - no header gets the unreported sentence;
  - a Codex client name gets the Codex steps, and any other name gets the
    Claude steps;
  - each Codex notice stays under 512 characters;
  - a malformed header is logged and counts as no version (the unreported
    sentence);
  - an existing session's later requests still work;
  - a new session writes one log line, and a replayed request writes none;
  - `renku_command` carries `pluginUpdate` only while required, and still
    runs the command.
- Add `pluginVersion` to `connectCloudAgent` and the new
  `plugin-update-notice.cloud.spec.ts`.

**Slice 3 — docs** (both repositories). See [Documentation](#documentation).
Write them before the release, so the release and the deploys carry them.

**Slice 4 — every local check on this Mac.** All must pass before slice 5.

- In studio-skills: `pnpm test`, `pnpm release:test`,
  `pnpm build:cloud-plugin`. Then read
  `dist/renku-cloud-marketplace/renku-cloud/cloud.mcp.json` and confirm both
  fields carry the manifest version.
- The release dry runs need local `main` to match `origin/main`, so they run
  in slice 5, right after `main` is pushed and before the release.
- In studio:
  - `pnpm --filter @gorenku/studio-cloud test`;
  - `pnpm --filter @gorenku/studio-cloud type-check`;
  - `pnpm --filter @gorenku/studio-cloud lint`;
  - `pnpm test:e2e:cloud -- plugin-update-notice mcp-sessions`, which runs
    the real Worker under `wrangler dev`.
- The header test again, against the plugin the build just made. This uses
  throwaway profiles, the fake OAuth server, the desktop app's own Claude
  Code and the ChatGPT app's own `codex`. For each app:
  - install the built plugin;
  - sign in;
  - rebuild with the next patch version and update;
  - confirm the new version's header arrives with the old token, and that
    no new sign-in is asked for.
- Architecture-shape review of the diff in both repositories (see
  [Final Verification](#final-verification)).

**Slice 5 — release, deploy and the production check** (covered by your
approval of this plan).

1. studio-skills: commit slices 1 and 3, then run `pnpm release:minor`. This
   tags and pushes **v0.5.0**, not required, together with the two docs
   commits already waiting on `main`. It then publishes the plugin to
   `GoRenku/renku-cloud-plugin`.
2. studio: commit slices 2 and 3 on `experimental-cloud-version`. Run
   `pnpm deploy:cloud`; the bundle now records `latestRelease: v0.5.0` and
   `requiredRelease: null`. Then run `pnpm deploy:website`, which also
   refreshes the changelog from GitHub Releases.
3. Start `wrangler tail` on the production Worker in the background. Keep
   only `renku-cloud-plugin-session` lines, and save none of the other
   output.
4. **Before the update.** This Mac's `renku-cloud` is 0.3.0, which sends no
   version. Run the desktop app's Claude Code with `claude -p` from the
   scratchpad, on your account. Ask it to quote the first sentence of the
   `renku` server's instructions.
   - Expected: the unreported sentence, with the claude.ai steps.
   - The tail shows `pluginVersion: null`, `aiApp: other`,
     `notice: unreported`.
5. **Update this Mac's plugin.** Run
   `claude plugin marketplace update renku-cloud` and
   `claude plugin update renku-cloud@renku-cloud`. Confirm that
   `~/.claude/plugins/cache/renku-cloud/renku-cloud/0.5.0/cloud.mcp.json`
   has both fields.
6. **After the update.** Run `claude -p` again. Expected:
   - no notice in the instructions;
   - one read-only `renku_command` call (`renku_guide` if it needs no
     project) answers;
   - no new sign-in is asked for;
   - the tail shows `pluginVersion: 0.5.0`, `aiApp: other`,
     `notice: none`.
7. **When something is wrong:**
   - If Renku stops answering, or the notice text is wrong, roll the Worker
     back with `wrangler rollback` and report.
   - If the header is missing or a new sign-in is asked for, keep the
     deploy (the server only adds text) and bring decision 1 back with what
     happened.
   - A published plugin release can't be withdrawn. It is harmless against
     an older server, which ignores the header.
8. Stop the tail, write the results into studio-skills
   `docs/renku-plugins.md` → "What Has Been Tried", and commit that
   (studio-skills `main`; it reaches GitHub with the next release).

The available and required notices are not shown in production, because
that would need a release after 0.5.0 or a real required mark. The route
tests and the browser-suite spec cover them against the real Worker code.

## Tests And Guardrails

- **Behaviour tests:**
  - `cloud-connection.test.mjs` (built fields);
  - `release-contract.test.mjs` (required-release file, flag parsing);
  - `plugin-release.test.ts` (parse, compare, both releases from the bundle
    record, no tag, the session and its log record);
  - `agent-mcp.test.ts` (the cases in slice 2);
  - `bundled-product-file-source.test.ts` (`latestRelease` and
    `requiredRelease` present);
  - a `generate-product-files` test for
    `CLOUD_PRODUCT_FILES_REQUIRED_RELEASE_INVALID`;
  - `plugin-update-notice.cloud.spec.ts` (the real Worker under
    `wrangler dev`).
- **Boundary test:** extend the existing `packages/cloud`
  `architecture.test.ts` import rules only if they already cover
  `agent-tools`. No name-based source checks (AGENTS.md).
- **No-new-sign-in check:** the header test in slice 4, run by me with both
  apps' own CLIs. Its scripts stay out of the repositories, because they
  drive both apps' CLIs through `expect`.
- **Skills check:** studio-skills `pnpm test`. No skill changes, so it
  should pass unchanged.

## Documentation

- studio-skills `docs/renku-plugins.md`:
  - "Versions And Updates": the header, the two notices, and required
    releases;
  - "Files In This Repository" and "How The renku-cloud Plugin Is Built":
    the built `cloud.mcp.json` carries the version, and the
    required-release file;
  - "What Has Been Tried": this plan's header test, why Windows and account
    plugins needed no separate test, and the slice 5 results.
- studio `docs/operations/distribution-and-release.md` → "Studio Skills
  Release" (where the release commands are documented; the studio-skills
  README has no release table): `--required`, with when to use it.
- studio `docs/cli/commands.md` (`renku info show`) and
  `docs/architecture/cloud-edition.md` (Files That Ship With Renku): the two
  new record fields.
- studio-skills `scripts/release/cloud-plugin-mirror-files.mjs`: the public
  README's update section says that the agent mentions a newer plugin, and
  says when an update is required.
- studio `packages/website/src/pages/renku-plugins.astro` `#update`: one line
  saying that from 0.5.0 the agent tells you when a newer Renku Cloud plugin
  is out, and when an update is required.
- studio `docs/operations/cloud-deploy.md`: deploy after each skills
  release, because the notice's releases come from the bundle. When a Renku
  Cloud change stops older skills working, cut the skills release that
  adapts to it with `--required`, then deploy both together. Also: the
  session log line, and how to read it with `wrangler tail`.
- studio `docs/decisions/0144-renku-cloud-plugin-version-header.md` (new
  ADR): the header, and why it is not a static header or a URL; the two
  notices; and why required releases are marked, not read from the version
  number.

## Final Verification

- Every slice 4 check passed before anything was committed for the release.
- Architecture-shape review:
  - read `git diff --stat` in both repositories;
  - read the whole of `routes/agent-mcp.ts`, `mcp-server-info.ts`,
    `plugin-release.ts`, `build-cloud-plugin.mjs`, `ship.mjs` and
    `prepare.mjs`;
  - confirm the route only reads, passes and writes the one log line;
  - confirm no `index.ts` grew;
  - confirm the steps are chosen only by `RenkuAiApp`;
  - confirm no skill changed;
  - confirm no formatting churn, and that each commit holds only files this
    plan changed.
- Slice 5's production check passed, or the run stopped with a rollback or
  a report as slice 5 says.
- The report to you names the commits, the v0.5.0 tag, both deploys, the
  two `claude -p` results and the two tail lines.

## Completion Checklist

### Review Area

- [x] All seven choices answered on the review page and written into this
      plan (2026-11-20).
- [x] You approved the autonomous run, including the actions listed in
      [Review Attention](#review-attention).
- [x] The implementation keeps the notice in `packages/cloud`, and the
      version and the required release in the studio-skills build and
      release.
- [x] The final file shape matches the Architecture Shape Gate.
- [x] No new broad dispatcher, catch-all helper or god file.

### Architecture And Contracts

- [x] `Renku-Plugin-Version` named and documented as a public contract.
- [x] `PluginReleases`, `PluginUpdateNotice` and `PluginSession` are the
      only new types; no convenience mirrors.
- [x] Route reads the session, passes it on and writes the one log line;
      comparison lives in `plugin-release.ts`; wording and steps live in
      `mcp-server-info.ts`.
- [x] Steps chosen only by core's `RenkuAiApp`; no provider or model names.
- [x] The log line carries no account or person.
- [x] Malformed header is logged as `CLOUD_PLUGIN_VERSION_UNREADABLE` and
      never refuses the request; this quiet path is tested and documented.
- [x] Missing release tag gives no notice; tested and documented.
- [x] A required release newer than the latest fails the deploy with
      `CLOUD_PRODUCT_FILES_REQUIRED_RELEASE_INVALID`.

### Implementation Slices

- [x] Slice 1: `cloud-connection.mjs` and its test; build writes both fields.
- [x] Slice 1: `cloud-plugin-required-release.json`, the release-contract
      functions, `--required`, and the bump-type parsing fix, with tests.
- [x] Slice 2: `plugin-release.ts`, `renkuCloudMcpInstructions`,
      `pluginUpdateNoticeText`, `PLUGIN_UPDATE_STEPS`, passed through server
      and route; the session log line.
- [x] Slice 2: `latestRelease` and `requiredRelease` in
      `SKILLS_RELEASE.json`.
- [x] Slice 2: `pluginUpdate` on `renku_command` while required; the
      command still runs.
- [x] Slice 2: `connectCloudAgent` plugin version and
      `plugin-update-notice.cloud.spec.ts`.
- [x] Slice 3: docs written before the release.
- [x] Slice 4: every local check passed, the header test included (two
      failures that already existed, listed in As Built).
- [x] Slice 5: v0.5.0 released; cloud and website deployed.
- [x] Slice 5: before the update, the unreported sentence and its tail line.
- [x] Slice 5: the 0.5.0 plugin with this Mac's sign-in: no notice, Renku
      answers, no new sign-in, and the tail line shows 0.5.0.
- [x] Slice 5: the desktop app's account copy, once at 0.5.0, checked the
      same way.

### Agent-Facing Text

- [x] Each notice is the first text in the instructions; each Codex notice
      is under 512 characters.
- [x] The required notice says Renku may fail or give wrong results, and
      asks whether to go on.
- [x] The steps match the website's `#update` section on the day of the
      release.
- [x] No skill's text changed.

### Tests And Guardrails

- [x] `cloud-connection.test.mjs`.
- [x] `release-contract.test.mjs` covers the required-release file and flag.
- [x] `plugin-release.test.ts`.
- [x] `agent-mcp.test.ts` cases from slice 2.
- [x] `bundled-product-file-source.test.ts` covers both releases.
- [x] `generate-product-files` refusal tested.
- [x] `plugin-update-notice.cloud.spec.ts` passes under `wrangler dev`.
- [x] No name-based architecture tests added.

### Documentation

- [x] studio-skills `docs/renku-plugins.md` sections updated, slice 5
      results included.
- [x] studio `distribution-and-release.md` release section names `--required`.
- [x] Public mirror README (generated) mentions the notice.
- [x] Website `#update` line added and deployed.
- [x] `docs/operations/cloud-deploy.md` says when to deploy, when to use
      `--required`, and how to read the session log line.
- [x] ADR 0144 written.
- [x] No historical plans edited.

### Final Verification

- [x] studio-skills `pnpm test`, `pnpm release:test` and
      `pnpm build:cloud-plugin` pass.
- [x] Both dry runs report correctly and change nothing.
- [x] studio cloud test, type-check and lint pass.
- [x] Header test re-run against the built plugin: header sent, no new
      sign-in, in both apps.
- [x] `git diff --stat` reviewed in both repositories; large or heavily
      changed files read in full; no formatting churn; commits hold only
      this plan's files.
- [x] `index.ts` files unchanged or still thin.
- [x] No checklist item satisfied by accepting unreviewable structure.
- [x] Only then mark this plan complete.
