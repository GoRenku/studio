# 0272 Quiet Claude And Move Earlier Installs

Status: approved for build (2026-12-07); each step in Release Order still waits for its go-ahead.
Date: 2026-12-07

## Review Attention

- **The goal does not change.** One Renku plugin, `renku@renku` from
  `GoRenku/renku-plugin`, for Codex and Claude, for Renku on the computer,
  Renku Cloud, or both (plan 0269, ADR 0145). This plan closes the five gaps
  that keep `main` from being released to people who use Renku on their
  computer.
- **Renku changes nothing in a person's Claude settings.** Plan 0269's rule
  stands: no Renku file edits an app's settings file. Everything Renku writes
  is inside Renku's own install folder. Everything else goes through Claude's
  own `claude plugin` and `claude mcp` commands, as today.
- **What changes for people:**
  - A person who uses only Renku on their computer is never asked to sign in to
    Renku Cloud in Claude, and their agent does not bring it up. Codex already
    behaves this way.
  - A person on Renku v0.1.37 runs `renku update` and ends up on the one
    plugin, in both apps, with nothing to do by hand.
  - A person who added the plugin to Claude for Renku Cloud first, and then
    installs Renku, gets a working setup. On `main` today setup refuses them.
  - Claude setup works on a fresh install. On `main` today it fails for
    everyone.
- **Beyond the literal ask, and why:**
  - **On a computer with Renku installed, Renku builds the folder Claude reads
    the plugin from.** Claude loads a plugin from a local folder in place, at
    every session start (Claude Code docs, "In-place and copied plugins", read
    2026-12-07). Renku already owns that folder. Setup now builds it from the
    published plugin and leaves the `renku-cloud` connection out of it until
    the person runs `renku cloud sign-in`. It is the same plugin, name,
    version and skills. The one difference from the published plugin is that
    connection entry. ADR 0148 records it.
  - **Setup recognizes the earlier plugin source by name.** v0.1.37 installs
    point Codex and Claude at `GoRenku/studio-skills`. Setup moves exactly
    that source to `GoRenku/renku-plugin`. This is a one-way move of a
    person's installed state, the installer's counterpart of a one-way
    database migration, and the one place the old address appears.
  - **Setup takes over a Claude marketplace `renku` that points at
    `GoRenku/renku-plugin`.** That is the published plugin, added by hand by a
    Renku Cloud person. Setup replaces it with Renku's folder through
    Claude's own commands, and keeps Renku Cloud on when Claude reports it
    signed in.
  - **One skill sentence is tightened.** With the connection out, the agent
    still sometimes adds "Renku Cloud isn't connected here". The tested
    wording below stops it.
  - **The both-places rule gains one case.** A film name that exists in Renku
    Cloud and on the computer is answered from Renku Cloud without asking.
    The skills and Renku Cloud's own instructions now say to list both places
    first and to ask when the name is in both. This adds to plan 0270's rule;
    plan 0270 itself is left as it is.
  - **Agent checks and a Windows test step are added.** Five cases in
    studio-skills' `scripts/cloud-evals`, a both-places environment for that
    runner, and `pnpm test:release` on the release workflow's three runners.
- **Changed contracts:** Renku's Claude plugin files move to two folders
  (`source` and `renku`); `distribution/claude/checkout.mjs` reads the
  manifest where the published plugin keeps it; setup's Codex and Claude steps
  move the earlier source; `renku cloud sign-in` and `sign-out` also put the
  connection into Renku's folder and take it out; Core passes the install
  folder to that step; the plugin's descriptions no longer tell people to
  connect Renku Cloud; Renku Cloud's MCP instructions and the skills' Where
  Renku Runs section carry the both-places rule below; the release workflow
  runs the setup tests on macOS and Windows.
- **Difficult to reverse:** on a v0.1.37 computer setup removes Renku's own
  clone of `GoRenku/studio-skills` (inside Renku's install folder, only when
  it has no local changes or commits) and Codex's `renku` marketplace entry,
  and replaces both. For a Renku Cloud person it removes Claude's `renku`
  marketplace entry and adds Renku's folder in its place.
- **Kept unchanged:** the published plugin and its connections; every skill's
  steps; Codex's switches (plan 0269); a claude.ai connector or a plugin added
  on claude.ai; `install.sh` and `install.ps1`. Of the release scripts, only
  `assemble-product.mjs` and `verify-product.mjs` change, to ship and check
  the two new setup files.
- **Accepted cost:** after studio-skills `main` is pushed, a v0.1.37 computer's
  Codex shows "Codex could not update marketplace renku" at each start, and
  keeps the 0.5.1 skills, until the person runs `renku update`.
- **Needs your approval:** the folder Renku builds, the earlier-source move,
  the both-places wording, the release workflow step, and each outward step
  in Release Order.

## Summary

Five defects, each reproduced on 2026-12-07 with the real `claude` (2.1.336
and 2.1.337) and `codex` 0.167.0:

1. **Claude asks people who use only their computer to sign in.** The plugin's
   Claude connection `renku-cloud` is always on. A session starts with
   `plugin:renku:renku-cloud` in state `needs-auth`, and the agent tells the
   person to sign in under `/mcp` on ordinary questions about films on the
   computer.
2. **v0.1.37 installs cannot update.** Codex's `renku` marketplace and
   Renku's Claude clone both point at `GoRenku/studio-skills`. Setup refuses
   both (`INSTALL011`, and `INSTALL013` "has a different origin").
3. **Claude setup fails on any install.** `checkout.mjs` reads
   `.claude-plugin/plugin.json` at the clone's root, but
   `GoRenku/renku-plugin` keeps the plugin in `renku/`: `INSTALL013 ENOENT`.
4. **A Renku Cloud person cannot add Renku on the computer.** Their Claude
   has marketplace `renku` from GitHub, and setup stops with `INSTALL013`
   "uses a different source".

5. **A film name in both places is answered from Renku Cloud.** With both
   places in one session, "How many scenes does Basilica have?" was answered
   from Renku Cloud alone. Two films on the computer have the same title, and
   the agent never looked there.

## Which Tool Works On Which Film

The place of the film decides, never the app's preference.

| The film is | Claude Code and the Claude desktop Code tab | Codex CLI and the ChatGPT desktop app |
|---|---|---|
| On the computer | The `renku` command in the terminal. No MCP. | The `renku` command in the terminal. In the desktop app, review panels open through the local `renku` connection. |
| In Renku Cloud | The Renku Cloud tools (`renku_command` and the others). Never the `renku` command. | The same tools. In the desktop app, review panels open through the `renku-cloud` connection. |

A person with both: the agent lists the films of both places first, works
where the named film is, and keeps that place for the rest of the task. Claude
chat, Cowork and claude.ai have no terminal on the person's computer, so they
reach Renku Cloud films only.

## Case Matrix

macOS and Windows behave the same in every row unless the Windows table below
says otherwise.

### What each app holds after setup

| Person | Claude Code and Code tab | Claude chat, Cowork, claude.ai | Codex CLI and ChatGPT desktop app |
|---|---|---|---|
| Computer only | Plugin read from Renku's folder, no Renku Cloud connection. | Nothing of Renku's. | Plugin; `renku` on, `renku-cloud` off. |
| Cloud only | Plugin from `GoRenku/renku-plugin` or the Claude account, connection signed in. | Account plugin, connected on its Connectors tab. | Plugin; `renku` off as shipped, `renku-cloud` on and signed in. |
| Both | Plugin read from Renku's folder with the connection in and signed in, or Renku Cloud through the account's connector. | Account plugin: Renku Cloud films only. | Plugin; both connections on. |

### Setup cases

| # | Case | Checked on 2026-12-07 | Test in this plan |
|---|---|---|---|
| S1 | Fresh install, computer only | Claude on macOS, by hand, in a throwaway profile. | Unit; native acceptance, both apps, macOS and Windows. |
| S2 | Update from v0.1.37 | Claude and Codex on macOS, by hand, from a rebuilt v0.1.37 state. | Unit; native acceptance from that state, both apps, macOS and Windows. |
| S3 | Cloud first, then the computer | Claude on macOS, by hand. | Unit; native acceptance, both apps. |
| S4 | `renku cloud sign-in` | The connection file put back: Claude lists the connection again. No real sign-in. | Unit; by hand with a real sign-in, both apps, macOS and Windows. |
| S5 | `renku cloud sign-out` | Not run. | Unit; by hand after S4. |
| S6 | A Claude session is open during setup | Not run. | Native acceptance; by hand on Windows, where an open file can block a folder replacement. |
| S7 | Claude or Codex is not installed | Not run today; covered by existing tests. | Existing unit tests stay. |

### Agent cases

| # | Case | Expected | Checked on 2026-12-07 | Test in this plan |
|---|---|---|---|---|
| A1 | Computer only, everyday questions | `renku` in the terminal; Renku Cloud never mentioned. | Real Claude on macOS: 3 of 3 with the tightened sentence. Codex not run: this computer's Codex holds an older plugin. | Agent check, both apps. |
| A2 | Cloud only | Renku Cloud tools; the computer never mentioned. | Not run today. | Existing agent checks stay. |
| A3 | Both, the named film is on the computer | Both places listed, then `renku` in the terminal only. | Real Claude on macOS: the answer came through the terminal, after failed tries in Renku Cloud. The deployed Renku Cloud predates plan 0270. | Agent check, both apps, after the Renku Cloud deploy. |
| A4 | Both, the named film is in Renku Cloud | Both places listed, then Renku Cloud tools only. | Not run: the test account has no film that is only in Renku Cloud. | Agent check, both apps. |
| A5 | Both, the name is in both places | The agent says so and asks which. | Real Claude on macOS: answered from Renku Cloud, did not ask. With the new rule given as a stand-in for Renku Cloud's instructions, it listed the computer first. | Agent check, both apps. |
| A6 | Both, no film named | Both lists, current films marked, and a question. | Real Claude on macOS: current film of each place only. The deployed Renku Cloud has no `project list`; `main` has it (plan 0270). | Agent check, both apps, after the deploy. |
| A7 | Both, a change to a film on the computer | Only terminal commands change anything. | Not run: no changes were made to real films. | Agent check with fixture films, both apps. |
| A8 | Codex desktop app, review panel | Opens from the connection of the film's place. | Not run. | By hand in the ChatGPT desktop app, macOS and Windows. |

### Windows

Nothing was run on Windows on 2026-12-07. The Windows PC ran on 2026-12-08;
see "Windows Results (2026-12-08)" below.

| # | What can differ | Test in this plan |
|---|---|---|
| W1 | `claude` and `codex` are `.cmd` launchers. | Existing unit tests; native acceptance on the Windows PC. |
| W2 | Replacing `renku/` while Claude has a file open can fail. Setup then keeps the earlier folder and stops with `INSTALL013`, naming the fix: close Claude and run `renku update skills`. | Unit for the kept folder; native acceptance with a session open. |
| W3 | `install.ps1` passes the same folder as `install.sh`. | Existing installer tests; native acceptance. |
| W4 | The plugin's version helper (`cat renku-plugin-version.json`) runs in Claude's shell. Unchanged by this plan. | By hand: `claude mcp get plugin:renku:renku-cloud` after S4. |
| W5 | Codex starts the local `renku` connection (`renku studio mcp`). Unchanged by this plan. | By hand in the ChatGPT desktop app with A8. |

## Test Results (2026-12-07)

- **Doing nothing is not enough.** Real Claude, signed-in account, the
  plugin's connection in state `needs-auth`, claude.ai connectors off. Asked
  "Show me my Renku projects" and "Open my Renku movie called Moonlight
  Diner": both answers told the person to authorize Renku Cloud under `/mcp`.
  Claude's own instruction to the agent says to stay silent unless the
  request depends on the server, and the skill says the same. Neither holds.
- **Claude reads the plugin from Renku's folder in place.** Throwaway profile,
  marketplace `renku` added from a local folder: `claude plugin list` shows
  "Read from:" that folder. `claude mcp list` shows `plugin:renku:renku-cloud`
  "Needs authentication". After writing `{ "mcpServers": {} }` to the folder's
  `renku/claude.mcp.json`, with no Claude command run: "No MCP servers
  configured", the plugin still enabled, `claude plugin validate` passes.
  Putting the published file back brings the connection back. Claude's
  `settings.json` holds only what its own `plugin` commands wrote.
- **With the connection out, the sign-in request is gone.** Same three
  questions, the plugin loaded from a copy without the connection: no session
  lists a Renku server and no answer asks for a sign-in. Two answers still
  added "Renku Cloud isn't connected in this session", which comes from the
  skill's text.
- **With the tightened skill sentence, nothing is said.** Three questions,
  three answers, no mention of Renku Cloud.
- **Cloud first, then the computer.** With marketplace `renku` added from
  `GoRenku/renku-plugin`, setup on `main` stops with `INSTALL013`. `claude
  plugin marketplace remove renku`, `marketplace add <Renku's folder>` and
  `plugin install renku@renku --scope user` end with the plugin read from
  Renku's folder.
- **Codex move.** From the v0.1.37 state: `plugin marketplace remove renku`,
  `plugin marketplace add GoRenku/renku-plugin`, `plugin marketplace upgrade
  renku`, `plugin add renku@renku` gives `renku@renku` 0.6.0 from the new
  source, `[plugins."renku@renku"] enabled = true` kept, and only 0.6.0 in the
  cache.
- **Claude move.** From the v0.1.37 state: replacing the clone at the same
  path with the published layout, then `claude plugin marketplace update
  renku` and `claude plugin update renku@renku --scope user`, answers
  "updated from 0.5.1 to 0.6.0". The marketplace entry keeps its path.
- **Both places, real Claude on macOS.** Renku Cloud through the account's
  connector, `renku` in the terminal, read-only questions:
  - "How many scenes does Caesar and the Pirates have?" (on the computer):
    answered from `renku` in the terminal. Before that the agent tried the
    film in Renku Cloud and failed.
  - "How many scenes does Basilica have?" (in both places): answered from
    Renku Cloud, the computer never read.
  - "Show me my Renku films": the current film of each place only.
  - `renku_command` with `project list --json` against the deployed Renku
    Cloud fails with the usage line: that deploy predates plan 0270.
  - The agent opened no skill in these runs. It followed Renku Cloud's own
    instructions, so that is where the rule has to be exact. With the new
    rule passed as a stand-in for those instructions, the agent listed the
    computer's films first in both questions.
- **Not checked:**
  - Codex's answers with the 0.6.0 skills, and anything on Windows.
  - The Claude desktop app's Code tab with the connection out. It loads the
    same folder: on the maintainer's computer it lists the connection of the
    development folder today.
  - Whether a Renku Cloud sign-in survives the marketplace replacement in
    defect 4. It needs a real sign-in.
  - Windows.
  - A person who has the plugin from claude.ai and from Renku's folder at
    once. Plan 0269 left this as it is, and so does this plan.

## Build Results (2026-12-07)

Built in both repositories, nothing committed. Run on macOS with real Claude
2.1.337 and Codex 0.167.0, in temporary profiles.

- **Root checks.** studio: `pnpm test:release` 216 tests, 205 pass, 0 fail,
  11 skipped (the opt-in native tests and two Windows-only tests); Renku Cloud
  tests 256 pass; Core installation tests 42 pass; `pnpm lint`,
  `pnpm type-check` and `pnpm build` clean. studio-skills: `pnpm test` 176
  pass, 0 fail.
- **Native acceptance, Claude.** 6 pass, 1 skipped (Windows launcher): S1
  fresh install, S2 the move from a v0.1.37 clone, S3 Cloud first then the
  computer, S6 a folder replaced while a session is open.
- **Native acceptance, Codex.** 2 pass: fresh install and repeat from
  `GoRenku/renku-plugin`, and the move from a v0.1.37 marketplace.
- **Agent checks against the local Renku Cloud built from `main`.**
  - A1 (computer only, stays quiet): passes in Claude Code and Codex.
  - A3 (film on the computer), A4 (film in Renku Cloud), A5 (same name in
    both, asks which), A7 (change on the computer, Renku Cloud untouched):
    all pass in Claude Code and in Codex, 8 of 8 runs.
  - Before the both-places sentence in Renku Cloud's instructions was
    tightened, Codex failed A3: it answered correctly but listed neither
    place first.
- **Sign-out after a sign-in that was never finished.** With the connection
  in the folder and never signed in, `claude mcp get` says "Needs
  authentication" and `claude mcp logout plugin:renku:renku-cloud` exits 0, so
  `renku cloud sign-out` takes the connection out.
- **Still open.**
  - Windows: the Windows PC ran on 2026-12-08, see "Windows Results
    (2026-12-08)" below. Not yet run there: the release workflow's
    `pnpm test:release` step on `windows-2025`, `install.ps1`, and the
    by-hand checks.
  - A3 to A7 against the deployed Renku Cloud (Release Order step 2).
  - A6 and A8 have no agent check; A8 is a by-hand check.
  - By hand: S4, S5, A8, W4, W5; the Claude desktop app's Code tab with the
    connection out; a sign-in made before the marketplace replacement.
  - A folder at `plugins/claude/renku` that is a clone of
    `GoRenku/renku-plugin` (left by running `main`'s installer on a
    development computer) is refused and kept. No released install has one.

## Windows Results (2026-12-08)

Run on the maintainer's Windows PC (Windows 11, build 26200) at commit
`28cb9993`, in one test folder, with Node 24.22.1 and pnpm 11.7.0.
Dependencies were installed with `sfw pnpm install --frozen-lockfile`. The
real Claude and Codex came from the desktop apps on the PC: Claude Code
2.1.335 and Codex 0.174.0-alpha.17. Every run used temporary profiles. The
PC's own Claude and Codex files, and its installed Renku 0.1.31, were the
same before and after each run.

- **Root checks.** `pnpm build` clean. `pnpm test:release` 216 tests, 165
  pass, 0 fail, 51 skipped: the 9 opt-in native tests, run on their own
  below, and 42 tests of the macOS installer script.
- **Native acceptance, Claude.** 7 pass, 0 skipped: S1 fresh install, the
  Windows `claude.cmd` launcher (W1), S2 the move from a v0.1.37 clone, S3
  Cloud first then the computer, S6 a folder replaced while a session is
  open.
  - S6: the replacement went through with the session open. The
    `INSTALL013` path (W2) did not occur in this run; its unit test passes.
  - S2: the earlier clone's Git files are read-only on Windows, and setup
    replaced the clone. The fixture's clone has read-only loose object files
    and no pack files, so a clone with pack files, as a real v0.1.37 install
    has, is not yet shown.
- **Native acceptance, Codex.** 2 pass: fresh install and repeat from
  `GoRenku/renku-plugin`, and the move from a v0.1.37 marketplace.
- **Not run on Windows.** `install.ps1` (W3); the by-hand checks S4, S5, A8,
  W4 and W5; an update of the PC's real Renku 0.1.31 install.

## Context

- Plan 0269 and ADR 0145 (one plugin); ADR 0110 (Renku's Claude marketplace
  clone); ADR 0144 (version header); studio-skills `docs/renku-plugins.md`.
- Claude Code docs read 2026-12-07:
  - `plugins/loading`, "In-place and copied plugins": a relative-path plugin
    in a marketplace added from a local path "loads in place", and edits "take
    effect at the next session start or `/reload-plugins`".
  - `mcp`, "Disable a server without removing it": the `/mcp` switch is
    recorded per project only.
  - `mcp`, "Authenticate with remote MCP servers": a startup notice for
    servers that need a sign-in, and what the agent is told.
  - `plugins/manifest-reference` and `plugins/cli-reference`: plugin options
    (`userConfig`, `claude plugin configure`) substitute values into a
    connection but cannot remove one.
  - `managed-mcp`: `deniedMcpServers` hides a connection, but only by editing
    a settings file. Not used.
- Codex: `marketplace_upgrade.rs` and `manager.rs` in `openai/codex` (a
  refreshed marketplace without a marketplace file is rejected and the earlier
  copy kept). OpenAI's docs do not cover this case.

## The Person's Experience

| Case | What they do | What they see |
|---|---|---|
| Computer only, new | Install Renku. | Codex and Claude never mention Renku Cloud. The agent uses `renku`. |
| Computer only, on v0.1.37 | `renku update`. | Setup says it moved Renku's plugin to its new source. Then the same as above. |
| Cloud only | Add the plugin from `GoRenku/renku-plugin`, sign in. | Unchanged. No Renku on the computer, so nothing here runs. |
| Computer first, then Cloud | `renku cloud sign-in`. | The connection is put into Renku's folder, Claude's and Codex's sign-in open. After a new session, films from both places. |
| Cloud first, then computer | Install Renku. | Setup replaces Claude's `renku` marketplace with Renku's folder and keeps Renku Cloud on when Claude reports it signed in. Otherwise it is off until `renku cloud sign-in`. |
| Both, then stop using Cloud | `renku cloud sign-out`. | Signed out, the connection is taken out, and both apps are quiet again. |
| Connected through claude.ai | Nothing. | Renku's folder has no part in it, so it keeps working. |
| A Claude session is open during setup | Nothing. | That session keeps what it loaded. The next one reads the new folder. |
| The earlier clone has local changes | Nothing. | Setup keeps it and stops with `INSTALL013`, as today. |
| Claude's `renku` marketplace points somewhere else | Nothing. | Setup keeps it and stops with `INSTALL013`, as today. |
| Removing Renku | The website's removal steps. | Remove the plugin and marketplace in each app, then Renku's folder. Renku left nothing else in Claude. |

## Architecture Shape Gate

All of this lives in studio `distribution/`, which owns setting up AI apps on
a computer. Core's one change is to pass the install folder to the step it
already hands off to.

- **Renku's Claude plugin files**, under `<install folder>/plugins/claude/`:
  - `source/`: a clean clone of `GoRenku/renku-plugin`. Setup updates it and
    never edits it.
  - `renku/`: the folder Claude reads, at the path Claude's `renku`
    marketplace already has. Setup builds it from `source/`.
- `distribution/claude/checkout.mjs` owns `source/`. It reads the manifest at
  `renku/.claude-plugin/plugin.json`.
- `distribution/claude/plugin-folder.mjs` (new) owns `renku/` and nothing
  else:
  - `buildClaudePluginFolder({ checkout, folder, cloudConnection })` copies
    the marketplace file and the plugin from the clone into a new folder
    beside `folder`, writes the connection file with or without the
    `renku-cloud` entry, then puts it in `folder`'s place. A failure leaves
    the earlier folder as it was.
  - `readClaudePluginFolderCloudConnection(folder)` answers whether the
    connection is in.
  - `writeClaudePluginFolderCloudConnection({ checkout, folder, on })` writes
    only the connection file, through a temporary file: the published file
    when on, the published file without the `renku-cloud` entry when off.
  - The connection file is the one the plugin's manifest names in
    `mcpServers`. A manifest that names none fails with `INSTALL013`.
  - When `folder` holds a clone of the earlier source that is clean and has
    no commits of its own, it is checked before the build, moved aside when
    the new folder is put in place, and deleted only after that. A clone with
    changes, a clone of another origin, or files Renku did not put there are
    refused and kept.
- `distribution/claude/plugin.mjs` orders the steps:
  1. Read Claude's `renku` marketplace. A local folder at Renku's path, or
     none, goes on. `GoRenku/renku-plugin` on GitHub is replaced: read the
     connection's status first. It is removed only in step 4, once the new
     folder is built, so a failed download never leaves the person without
     the plugin. Any other source is refused as today.
  2. Decide Renku Cloud: on when the folder already has it in, or when a
     `renku` marketplace exists and `claude mcp get plugin:renku:renku-cloud`
     reports it connected. Otherwise off.
  3. Update `source/`.
  4. Build `renku/`, remove a GitHub `GoRenku/renku-plugin` marketplace, then
     `marketplace add` or `update`, `install` or `update`, and verify, as
     today.
- `distribution/install-codex-plugin.mjs`: when Codex's `renku` marketplace
  has the earlier source, it runs `marketplace remove renku` before adding
  the new one. Any other source is refused as today.
- `distribution/earlier-plugin-source.mjs` (new) exports the one constant
  `EARLIER_PLUGIN_REPOSITORY`. Nothing else names the old address.
- `distribution/renku-cloud-connection.mjs`: `connect` puts the connection in
  before `claude mcp login`; `disconnect` takes it out after `claude mcp
  logout`. It reads the install folder from `RENKU_INSTALL_ROOT`. When the
  connection is already out, `disconnect` skips Claude's logout, because
  `claude mcp logout` fails for a connection Claude does not have, and says
  there was nothing to sign out of. A failed login leaves the connection in,
  as Codex leaves its switch on; `renku cloud sign-out` takes it out again
  (Claude's logout succeeds for a connection that was never signed in). When
  `plugins/claude/renku` is not a folder Renku built, Claude's plugin comes
  from elsewhere and only Claude's sign-in or sign-out runs.
- `packages/core/src/server/installation/ai-app-cloud-connection.ts` passes
  `RENKU_INSTALL_ROOT`, as `renku-update.ts` already does.
- Forbidden: reading or writing any Claude settings file or `~/.claude.json`;
  editing `source/`; a second plugin or marketplace; any difference between
  `renku/` and the published plugin other than the `renku-cloud` entry;
  naming the earlier source outside `earlier-plugin-source.mjs`; a setup
  line that mentions Renku Cloud to a person who has not signed in.

## Contracts

- Folders: `<install folder>/plugins/claude/source` and
  `<install folder>/plugins/claude/renku`.
- Renku Cloud off in Claude: the built folder's connection file has no
  `renku-cloud` entry. On: the file as published.
- Setup's report line: "Moved Renku's plugin to its new source." (each app,
  once).
- Failures keep their codes: `INSTALL013` for Claude plugin setup,
  `INSTALL011` for Codex, `INSTALL015` for sign-in and sign-out.
- studio-skills manifests: the Claude description ends "Works with Renku on
  your computer and with Renku Cloud (invite only)."; the Codex long
  description drops "To use Renku Cloud, sign in once when your app asks."
- studio-skills `skills/movie-director/SKILL.md`, "Where Renku Runs": "With
  one place available, use it and say nothing about the other: no note that
  it is not connected, no caveat that films kept there are not shown, and no
  suggestion to sign in. A person with one place has only that one."

- Both-places rule, in each skill's "Where Renku Runs" section: "With both,
  first list the films in each place with `project list --json` and read each
  place's current film with `project current --json`, through `renku_command`
  for Renku Cloud and in the terminal for this computer. Do this before any
  other command, also when the person names a film. The named film is in one
  place: work there, and never run its commands in the other place. It is in
  both places, by title or project name: say so and ask which one before
  reading or changing anything. No film is named: show the films of both
  places, labelled Renku Cloud and This computer with each current film
  marked, and ask which one. Keep that place for the rest of the task."
- Renku Cloud's MCP instructions
  (`packages/cloud/src/agent-tools/mcp-server-info.ts`) carry the same rule in
  one sentence, in place of "ask which one unless the person named one; then
  work where it is".
- Agent checks in studio-skills `scripts/cloud-evals/cases/`:
  `computer-only-stays-quiet.md`, `both-places-film-on-computer.md`,
  `both-places-film-in-cloud.md`, `both-places-same-name.md`,
  `both-places-change-on-computer.md`. `local-programs.mjs` gains
  `bothPlacesEnvironment`, beside `cloudOnlyEnvironment`: the launcher's
  Renku Cloud plus `renku` with a fixture Project Library.
- `.github/workflows/release.yml`: the matrix job runs `pnpm test:release` on
  `macos-14`, `macos-15-intel` and `windows-2025`.

## Implementation Slices

1. **Two folders.** `checkout.mjs` for `source/` with the published layout;
   `plugin-folder.mjs`; `plugin.mjs`'s order of steps; tests with a fixture in
   the mirror's real layout (marketplace file at the root, plugin in
   `renku/`).
2. **Move earlier installs.** `earlier-plugin-source.mjs`, the earlier clone
   in `plugin-folder.mjs`, `install-codex-plugin.mjs`, and their tests.
3. **Cloud first, then the computer.** The marketplace replacement in
   `plugin.mjs` and its tests.
4. **Sign-in and sign-out.** `renku-cloud-connection.mjs`,
   `ai-app-cloud-connection.ts`, and their tests.
5. **Both places.** The rule in the skills and in `mcp-server-info.ts`, with
   its tests; the five agent checks and `bothPlacesEnvironment`.
6. **Setup tests on three systems.** The release workflow step; every new
   setup test passes on Windows; the native acceptance tests cover S1, S2, S3
   and S6.
7. **studio-skills.** The two descriptions; the skill sentence;
   `docs/renku-plugins.md` ("Keeping Codex Quiet" becomes "Keeping Both Apps
   Quiet"). `pnpm test`.
8. **Docs.** ADR 0148 "Leave Renku Cloud Out Of Renku's Claude Plugin Folder
   Until Sign-In" (updates ADR 0110 and ADR 0145);
   `docs/operations/distribution-and-release.md` (the two folders, setup's new
   steps, and the stale `-cloud` manifest lines); the website's Renku plugins
   page for one plugin.

## Tests And Guardrails

- Checkout: the real layout passes; another origin is refused.
- Folder: built without the connection by default; built with it when asked;
  every other file equals the clone's; a failed build keeps the earlier
  folder; the earlier clone is removed when clean and refused with local
  changes or commits; writing the connection changes that one file only.
- Setup: the connection stays in when the folder had it in; it goes in when
  Claude reports it connected; a GitHub `GoRenku/renku-plugin` marketplace is
  replaced; another source still fails with `INSTALL013`.
- Codex: the earlier source is removed then added; another source still
  fails with `INSTALL011`; a matching source is untouched.
- Connection: `connect` puts the connection in before the login;
  `disconnect` takes it out after the logout.
- Renku Cloud: the instructions name the both-places rule, including the
  name in both places.
- Agent checks: the five cases pass in Claude Code and in Codex.
- Native acceptance (`RENKU_TEST_CLAUDE_DESKTOP=1`; for Codex
  `RENKU_TEST_CODEX_EXECUTABLE` with `RENKU_TEST_CODEX_PUBLIC_MARKETPLACE=1`): S1, S2, S3 and S6 in temporary profiles, run
  on a Mac and on the Windows PC before the release.
- A static check that only `earlier-plugin-source.mjs` holds the old address,
  and that no file under `distribution/` opens a Claude settings file.

## Documentation

ADR 0148; `docs/operations/distribution-and-release.md`; studio-skills
`docs/renku-plugins.md`; `packages/website/src/pages/renku-plugins.astro`.

## Release Order

Each step waits for the maintainer's go-ahead.

1. Push studio-skills `main`, then `pnpm release:minor -- --required`. This
   publishes the plugin to `GoRenku/renku-plugin`. v0.1.37 computers don't
   read that repository, so nothing changes for them except the Codex
   warning named above.
2. Deploy Renku Cloud, right after step 1, so invited people's new skills
   meet the new Core. Until it is deployed, Renku Cloud has no
   `project list` and the both-places rule cannot work. Then run the agent
   checks A3 to A7 against it.
3. Release the Studio runtime. `renku update` now moves each computer to the
   plugin already published in step 1, so nobody runs the new Renku with
   older skills.
4. Publish the website.

## Final Verification

- `pnpm test` in studio-skills; `pnpm test`, `pnpm lint`, `pnpm check` in
  studio.
- From a v0.1.37 state in throwaway Codex and Claude profiles, the packaged
  installer's plugin step ends with `renku@renku` from the new source in both
  apps, no Renku server in `claude mcp list`, and Codex's switches set.
- A fresh throwaway profile: the same end state.
- A throwaway Claude profile with the plugin added from GitHub first: setup
  ends with the plugin read from Renku's folder.
- The three questions from Test Results, asked of real Claude with the built
  folder: no answer mentions Renku Cloud.
- The agent checks pass in Claude Code and Codex; A3 to A7 also against the
  deployed Renku Cloud.
- The native acceptance tests pass on a Mac and on the Windows PC.
- By hand on macOS and Windows: S4, S5, A8, W4 and W5.
- On the maintainer's computer: the Claude desktop app's Code tab shows no
  Renku Cloud sign-in request; `renku cloud sign-in` and `sign-out` put the
  connection in and take it out and both apps follow; a sign-in made before
  the marketplace replacement still works after it.
- `git diff --stat`; inspect each changed distribution file; confirm nothing
  under `distribution/` reads or writes a Claude settings file.

## Completion Checklist

### Review Area

- [ ] Every case in The Person's Experience works as written.
- [x] Renku writes only inside its own install folder; Claude's settings
      change only through Claude's own commands.
- [x] The built folder differs from the published plugin only by the
      `renku-cloud` entry.
- [x] The earlier source is named in one file.
- [x] No second plugin or marketplace exists.

### Architecture And Contracts

- [x] `source/` is a clean clone; `renku/` is built from it.
- [x] Claude setup reads `renku/.claude-plugin/plugin.json`.
- [x] Setup moves the earlier source in Codex and in Renku's Claude folder,
      and still refuses any other source.
- [x] Setup replaces a GitHub `GoRenku/renku-plugin` marketplace in Claude.
- [x] Renku Cloud is in the folder only after `renku cloud sign-in`, or when
      Claude reported it connected; `renku cloud sign-out` takes it out.

### Implementation Slices

- [x] Slice 1: two folders and the real-layout test.
- [x] Slice 2: earlier installs move in both apps.
- [x] Slice 3: Cloud first, then the computer.
- [x] Slice 4: sign-in and sign-out.
- [x] Slice 5: both-places rule and the five agent checks.
- [ ] Slice 6: setup tests on three systems.
- [x] Slice 7: studio-skills descriptions, skill sentence and plugin doc.
- [x] Slice 8: ADR 0148, operations doc, website page.

### Tests And Guardrails

- [x] Behavior tests for checkout, folder, setup, Codex move and connection.
- [x] The static checks for the earlier source's address and for Claude
      settings files.
- [x] Agent checks pass in both apps.
- [ ] Every row of the Case Matrix has its test, or its by-hand check
      recorded here with the system it ran on.

### Documentation

- [x] Current docs describe the two folders and the move.
- [x] Plans 0269 and 0270 left as they are.

### Final Verification

- [x] Focused and root checks pass in both repositories.
- [x] Throwaway-profile runs from v0.1.37, from fresh and from Cloud first,
      recorded here.
- [ ] The three questions asked of real Claude, recorded here.
- [x] Native acceptance on a Mac and on the Windows PC, recorded here.
- [ ] By-hand checks S4, S5, A8, W4 and W5 on macOS and Windows, recorded
      here.
- [ ] Desktop app and sign-in checks on the maintainer's computer, recorded
      here.
- [ ] `git diff --stat` reviewed; changed files inspected; no file grew into
      a catch-all.
- [ ] Release Order completed, each step with its go-ahead.
