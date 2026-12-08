# Renku Distribution And Release

Date: 2026-08-10

Status: current

## Product Boundaries

Renku is installed as two independently released products:

- `GoRenku/studio` publishes the `renku` CLI, browser Studio, local server,
  private Node runtime, migrations, and native archives.
- `GoRenku/studio-skills` publishes the Renku plugin and skills to the
  generated marketplace repository `GoRenku/renku-plugin` (plan 0269).

The repositories do not share versions, tags, release commits, or publication
commands. Studio artifacts never contain plugin, marketplace, or skills paths.

The Studio runtime bundles CLI, Engines, and provider runtime dependencies. The
separate Skills release delivers Media Producer routing plus provider-native
request and prompting instructions. Provider Skills invoke the installed
`renku generation` commands; they do not ship provider clients, SDKs, or extra
executables on `PATH`.

Pika ships as another provider module inside the existing Engines/runtime
bundle. It adds no SDK package, standalone executable, installer step, or PATH
entry; the separate Skills release supplies only its request-authoring guides.

## Fast Track (TL;DR)

Run these commands from a clean local `main` checkout. This patch-release path
loads Cloudflare credentials from the repository-root `.env` file when present.

```bash
gh auth status
pnpm release -- --dry-run
pnpm release
```

`pnpm release` creates and publishes the next patch release. For a minor or
major release, replace both `release` commands with the matching pair:

```bash
pnpm release:minor -- --dry-run
pnpm release:minor
```

or:

```bash
pnpm release:major -- --dry-run
pnpm release:major
```

If publication stops after the release has been prepared, resume with:

```bash
pnpm release:publish
```

The command uses the current checked-in Studio version to resolve the expected
`vX.Y.Z` tag and still verifies that the annotated tag exists and points at
`HEAD`. Pass `-- --tag vX.Y.Z` only when intentionally publishing a specific
prepared tag.

## User Installation

### 1. Install Renku

Run the platform installer yourself in Terminal or native Windows PowerShell.
Before downloading the runtime, the installer asks a yes/no question for the
dated Terms of Use at `https://gorenku.com/terms/2026-09-23/`. It saves the
accepted Terms version in `TERMS_ACCEPTANCE.txt` under the installation root.
Later installer runs, including updates, skip the question while that version
matches. Keep the dated page unchanged after publication; future terms need a
new dated page and an updated installer prompt and version. Publish the dated
page before releasing an installer that points to it. Declining or running
without an interactive terminal before acceptance stops before installation
changes are made. The Terms do not change the AGPLv3 license for Studio or the
MIT license for Skills.
The bundled Node runtime requires macOS 13.5 or newer. Windows requires x64
Windows 10 version 1803 or newer (including Windows 11), with its built-in
`tar.exe`. Unsupported systems are rejected before the runtime download.
Renku includes its own runtime; it does not require a separate Node.js install.

Release archives bundle Node 24.22.1, including the
[October 21, 2026 security fixes](https://nodejs.org/en/blog/vulnerability/october-2026-security-releases/).
The CLI accepts Node `^22.23.4 || ^24.22.1`. Updating a system Node installation
does not replace the private runtime inside an existing Renku archive; those
installations need a Renku release containing the patched runtime.

macOS:

```bash
(set -o pipefail; curl -fsSL https://downloads.gorenku.com/install.sh | sh) && export PATH="$HOME/.local/bin:$PATH"
```

Windows PowerShell, without WSL:

```powershell
irm https://downloads.gorenku.com/install.ps1 | iex
```

When releasing the plugin-only installer, publish the updated website bootstrap
alongside the runtime. Already-shipped updaters require the generic skills
executable during archive validation and cannot perform this transition. Existing
users must stop Studio and rerun the website installer once. Do not ship a dummy
skills executable; subsequent updates use the corrected validation.

### 2. Automatic plugin setup

The platform installer uses Renku's bundled Node to install Claude and Codex
plugins. It does not bundle a generic skills tool or ask users to select agents.
Other harnesses use the website guide at `/agent-skills/` and manage installation
scope themselves. Existing skill files and agent settings are retained.

Setup checks Git for plugin marketplaces. Windows reuses working Git from PATH
or downloads official MinGit 2.55.0.5 into the install root's `tools/` directory,
verifying its pinned SHA-256 before extraction. Subsequent runs reuse that copy.
Update the Git version and checksum together from the official release. Bundled
Node and private Git are added only to the setup process PATH. On macOS, missing
Git opens Apple's Command Line Tools installer; complete it and press Return.
Terms acceptance and missing-Git setup can still require interaction.

The runtime launch command is printed before plugin setup. Git failures use
`INSTALL008`, checksum failures `INSTALL003`, and Claude failures `INSTALL013`.
A failed plugin step leaves the installed runtime available. Resolve the reported
problem and run `renku update skills` to retry plugin setup.

The focused bundled `distribution/install-codex-plugin.mjs` also installs the
Codex plugin using the user's existing CLI profile and the public commands:

```text
codex plugin marketplace add GoRenku/renku-plugin --json
codex plugin marketplace upgrade renku --json
codex plugin add renku@renku --json
codex plugin list --json
```

When Codex's `renku` marketplace still has the source Renku v0.1.37 added,
`https://github.com/GoRenku/studio-skills.git`, setup first runs
`codex plugin marketplace remove renku --json`, then the commands above, and
reports "Moved Renku's plugin to its new source." once. That address is named
only in `distribution/earlier-plugin-source.mjs`.

It checks installed/enabled state, then sets the plugin's two connection
switches through Codex's own `config/value/write` request to `codex
app-server` (`distribution/codex-plugin-connections.mjs`): the local panel
connection `renku` on, and `renku-cloud` off unless Codex already holds a
Renku Cloud sign-in. It writes only switches that aren't set yet. A failed
switch is reported with `INSTALL014` and records false. Only then does Core
record `codex-plugin.json` beside the platform config. CLI absence or unsupported plugin commands records false
and skips this step. Any other marketplace source, disabled plugins, network errors and
failed verification are reported with `INSTALL011`; Claude setup still
runs. Core state failures use `CONFIG017`. Codex CLI is never installed by Renku.
Both `renku update` and `renku update skills` repeat the plugin step.

Before shipping the runtime, publish the sister plugin with matching strict
SemVer manifest versions to `GoRenku/renku-plugin`.
Run native Mac/Windows Desktop acceptance with and without Codex CLI, reopen
Desktop, exercise the Route Chooser and review panel and update an installed plugin.

### Claude plugin setup

`distribution/claude/discovery.mjs` selects one compatible Claude Code CLI from
PATH or the native `~/.local/bin` launcher. If none is compatible, it checks
Claude Desktop's identity and selects its newest compatible cached Code runtime.
Desktop and CLI use a single user-scope plugin installation under the inherited
`CLAUDE_CONFIG_DIR`; setup never runs twice just because both apps are present.
Windows command launchers are invoked through PowerShell with literal arguments.
No Claude installation is downloaded by Renku.

Desktop cache layouts remain observed application details, not a stable API:

- Mac: `~/Library/Application Support/Claude/claude-code/<version>/<hash>/claude.app/Contents/MacOS/claude`.
- Windows: `%APPDATA%\Claude\claude-code\<version>\<hash>\claude.exe`.

Renku keeps two folders for Claude under `<install-root>/plugins/claude`
([ADR 0148](../decisions/0148-leave-renku-cloud-out-of-renkus-claude-plugin-folder-until-sign-in.md)):

- `source/` is a clean clone of `https://github.com/GoRenku/renku-plugin.git`,
  owned by `checkout.mjs`. On later setup and update runs it checks the origin
  and a clean working tree, fetches the remote default branch, and
  fast-forwards without overwriting local work. It reads the plugin manifest
  at `renku/.claude-plugin/plugin.json`, where the published plugin keeps it.
  Setup never edits this clone.
- `renku/` is the folder Claude's `renku` marketplace points at, owned by
  `plugin-folder.mjs`. Setup builds it from `source/`: the marketplace file
  `.claude-plugin/marketplace.json` and the plugin folder `renku/`, with the
  connection file the manifest names in `mcpServers` written with or without
  the `renku-cloud` entry. It is built in a new folder beside `renku/` and then
  put in its place; a failure keeps the earlier folder as it was. Claude reads
  a local-folder marketplace in place at every session start, so the next
  session loads what setup built.

Both folders survive runtime version changes, and both platforms use the same
flow. The platform installers pass `<install-root>/plugins/claude/renku` to
`plugin.mjs`, which runs these steps in order:

1. Reads `claude plugin list` and stops when `renku@renku` is disabled.
2. Reads Claude's `renku` marketplace. Renku's folder, or no marketplace, goes
   on. `GoRenku/renku-plugin` on GitHub, which a Renku Cloud person adds by
   hand, is replaced in step 6. Any other source is refused and kept.
3. Decides whether Renku Cloud goes into the folder: yes when the built folder
   already has the `renku-cloud` entry, or when
   `claude mcp get plugin:renku:renku-cloud` reports it connected; otherwise
   no.
4. Updates `source/`.
5. Builds `renku/`. When `renku/` is still the clone Renku v0.1.37 made of
   `https://github.com/GoRenku/studio-skills.git`, with no local changes and
   no commits of its own, the build replaces it and setup reports "Moved
   Renku's plugin to its new source." once. A clone with changes or commits, a
   clone of another origin, or files Renku did not put there are kept, and
   setup stops.
6. Runs `claude plugin marketplace remove renku` when the marketplace was the
   published one on GitHub. Then `claude plugin marketplace update renku` for
   Renku's folder, or `claude plugin marketplace add <folder>`.
7. Runs `claude plugin update renku@renku --scope user` when a user-scope
   install exists and the marketplace was not replaced in step 6, and
   `claude plugin install renku@renku --scope user` otherwise. Then it
   verifies enabled user scope and the version in `source/`'s manifest.

Plugin releases must bump the manifest version; `renku update` and
`renku update skills` refresh `source/` and rebuild `renku/`. Setup inherits
`CLAUDE_CONFIG_DIR` and changes Claude only through `claude plugin` and
`claude mcp` commands: no file under `distribution/` opens a Claude settings
file (`scripts/release/distribution-boundaries.test.mjs`). Every failure is
reported with `INSTALL013`. On Windows, an open Claude session can stop the
folder replacement: setup keeps the earlier folder and says to close Claude
and run `renku update skills`. Opening Desktop's Code tab or updating Desktop
may be necessary to initialize a compatible runtime. Start a new local Code
session after successful setup.

**Renku Cloud first, then Renku on the computer.** A person who added the
plugin from `GoRenku/renku-plugin` in Claude and then installs Renku ends with
the plugin read from Renku's folder (steps 2 and 6). When Claude reports
Renku Cloud connected, the folder keeps the `renku-cloud` entry; otherwise it
is left out until `renku cloud sign-in`. A plugin on the person's Claude
account, added on claude.ai, is not touched by setup.

Existing loose skill files and their enabled/disabled settings are unchanged.
WSL and Cowork remain outside this native plugin setup scope.

See [ADR 0109](../decisions/0109-install-claude-desktop-plugin.md),
[ADR 0110](../decisions/0110-manage-claude-marketplace-checkout.md) and
[ADR 0148](../decisions/0148-leave-renku-cloud-out-of-renkus-claude-plugin-folder-until-sign-in.md).

Renku owns the Git checkout to avoid Claude's Windows Git-marketplace
finalization `EPERM` error, reproduced with cached CLI 2.1.289 and 2.1.288.
The installer does not repair Claude's cache or change security settings.
See plan 0224 for native verification evidence and Desktop UI acceptance limits.

### Renku Cloud sign-in and sign-out in the AI apps

`renku cloud sign-in` signs the computer in to Renku Cloud, then Core runs the
installed product's `distribution/renku-cloud-connection.mjs connect`;
`renku cloud sign-out` signs the computer out, then runs it with `disconnect`.
Core passes `RENKU_INSTALL_ROOT`, from which the script finds
`plugins/claude/renku`. A sign-in to another `--cloud-origin` leaves the AI
apps as they are.

| Step | Codex | Claude Code |
|---|---|---|
| `connect` | Switches `renku-cloud` on, then runs `codex mcp login renku-cloud`. | Puts the `renku-cloud` entry into Renku's folder, then runs `claude mcp login plugin:renku:renku-cloud`. |
| `disconnect` | Runs `codex mcp logout renku-cloud`, then switches `renku-cloud` off. | Runs `claude mcp logout plugin:renku:renku-cloud`, then takes the entry out of Renku's folder. |

- When Renku's folder has no `renku-cloud` entry, Claude does not know the
  connection, so `disconnect` runs no logout and reports "Claude Code: Renku
  Cloud was not on; nothing to sign out of."
- When `plugins/claude/renku` is not a folder Renku built, Claude's plugin
  comes from elsewhere and only the sign-in or sign-out runs.
- An app that isn't on the computer is skipped with a line saying so.
- Failures are reported with `INSTALL015`. Each sign-in opens in the browser.
  A Claude session or Codex chat started after the change uses it.

### Native acceptance tests

`pnpm test:release` runs the setup and release script tests, and the release
workflow runs it on all three runners (see
[Optional GitHub Actions Release](#optional-github-actions-release)). The
native acceptance tests run the real `claude` and `codex` in temporary
profiles, and reach GitHub for the published and earlier plugin sources. They
never use the real profile, copy credentials, send a model request, or prove
Desktop UI behavior. Run them on a Mac and on the Windows PC before a release.

`scripts/release/claude-desktop-native.test.mjs` covers a fresh install with
no Renku Cloud connection in the folder, a fixture version advance, a
Desktop-only runtime, the Windows command launcher, the move from a v0.1.37
clone, the move from a GitHub `GoRenku/renku-plugin` marketplace, and a
folder replacement while a Claude session is open.
`scripts/release/codex-skills-native.test.mjs` covers a fresh install and
repeat setup from `GoRenku/renku-plugin`, and the move from a v0.1.37
marketplace.

On a Mac, in Terminal:

```bash
RENKU_TEST_CLAUDE_DESKTOP=1 node --test scripts/release/claude-desktop-native.test.mjs
RENKU_TEST_CODEX_EXECUTABLE="$(command -v codex)" RENKU_TEST_CODEX_PUBLIC_MARKETPLACE=1 node --test scripts/release/codex-skills-native.test.mjs
```

On the Windows PC, in PowerShell:

```powershell
$env:RENKU_TEST_CLAUDE_DESKTOP = '1'; node --test scripts/release/claude-desktop-native.test.mjs
$env:RENKU_TEST_CODEX_EXECUTABLE = (Get-Command codex).Source; $env:RENKU_TEST_CODEX_PUBLIC_MARKETPLACE = '1'; node --test scripts/release/codex-skills-native.test.mjs
```

### 3. Start Studio

The macOS install command refreshes PATH in the invoking terminal after setup;
the Windows installer updates the current PowerShell PATH directly. Both
installers print a quoted full-path launch command that also works immediately,
including for custom installation folders. Restart agent apps to load the skills.
Verify the runtime with `renku about`, then run:

```bash
renku studio start
```

The installer does not create user configuration, choose a Project Library, or
save provider credentials. Complete setup in the browser. Studio recommends a
whitespace-free `Renku` directory for the platform. To use a custom Project
Library, run `renku init <storage-root>` before completing that setup. Enter
provider keys directly in Studio, never in an agent conversation.

Keep the terminal session running Studio open; it can be minimized. Stop with
`renku studio stop` or Ctrl+C when finished, and run `renku studio start` again
for later sessions.
Closing a browser tab does not stop Studio. Start a new agent conversation to
load the installed skills; they invoke the separately installed `renku` command
through the agent's local shell capability.

Website publishing remains separate from runtime and skills releases. The
website's `/changelog/` reads GitHub Releases when it is built, so redeploy the
website after a release to show its notes there.

## Studio Release

Studio's root `package.json` is the canonical product version. The diagnostics,
engines, core, Studio, and CLI runtime manifests must match it. The website is
outside this product release.

Initial Studio releases run completely from the maintainer's machine. The
GitHub Actions workflow remains available for a future full-platform release,
but the default release commands do not dispatch it.

The local machine must have:

- `fnm` with Node 24;
- pnpm 11, `gh` authenticated for the Studio repository, and `tar`;
- `CLOUDFLARE_ACCOUNT_ID` and an R2 API token's S3 credentials for the existing
  R2 bucket;
  and
- a native host matching one accepted release target. The current maintainer
  machine executes the full installed-product verification for `darwin-arm64`
  and cross-packages the other declared targets.

The local release pnpm commands load the repository-root `.env` file when it is
present. Keep that file gitignored and add:

```dotenv
CLOUDFLARE_ACCOUNT_ID=your-account-id
CLOUDFLARE_R2_ACCESS_KEY_ID=your-r2-access-key-id
CLOUDFLARE_R2_SECRET_ACCESS_KEY=your-r2-secret-access-key
```

The release publisher uses the R2 S3-compatible API. Create the S3 credentials
from Cloudflare Dashboard → R2 → Manage R2 API Tokens, grant Object Read &
Write access to `renku-downloads`, and copy both values when the token is
created. The publisher uses multipart upload for large archives, so the R2
access key and secret are required in addition to the account ID.

The repository configures pnpm's dependency-status check to warn instead of
automatically running `pnpm install` before a script. This prevents a stale
workspace install from deleting development modules during a release command;
it does not modify or repair the workspace. Run `pnpm install` deliberately
only when you want to refresh dependencies.

Dependency installation is also protected by the repository's supply-chain
policy: package versions must be at least 10,080 minutes (7 days) old,
versions that do not satisfy that age fail resolution, missing registry publish
times fail resolution, and lockfiles are rechecked rather than trusted
blindly. The product assembler applies this policy while creating the bundled
dependency tree on all three release targets. End-user setup invokes the bundled
plugin setup modules without npm resolution. The `GoRenku/renku-plugin`
repository supplies plugin content, fetched independently from runtime releases.
This closes the unguarded npm-download path; the dependency policy is not a
guarantee that every accepted package or skill is free of malicious content.

Explicitly exported environment variables and CI-provided secrets remain
available when `.env` is absent.

From a clean local `main` that exactly matches `origin/main`:

```bash
pnpm release:preflight
pnpm release
```

`pnpm release` performs a patch release. Use `pnpm release:minor` or
`pnpm release:major` for those bumps. Prepare synchronizes runtime versions,
runs `pnpm check`, creates `release: vX.Y.Z`, and creates an annotated local
tag. Publish then:

1. builds the shared application once with Node 24;
2. downloads and checksum-verifies the official Node 24 runtime for
   `darwin-arm64`, `darwin-x64`, and `win32-x64`;
3. assembles one self-contained product per target under
   `release/local/vX.Y.Z`;
4. executes the packaged CLI and database migration checks, and imports the
   packaged Studio server module for the native host target, while structurally
   verifying the bundled Node runtime,
   better-sqlite3 prebuild, esbuild package, release metadata, and content
   boundary for cross-packaged targets. Every product must bundle its setup
   scripts in `distribution/`, among them `earlier-plugin-source.mjs` and
   `claude/plugin-folder.mjs`; a missing one fails with `RELEASE025`;
5. records `runtime` or `structural` verification evidence for every artifact;
6. packages all three target products;
7. pushes `main` and the annotated tag;
8. creates or resumes a draft GitHub release and uploads all three declared
   targets;
9. downloads the GitHub assets into a fresh temporary directory and verifies
   their complete manifest, names, hashes, and bytes;
10. promotes those exact downloaded bytes to immutable and beta R2 keys; and
11. publishes the GitHub release and marks it Latest only after R2 verification
    succeeds.

Product assembly uses pnpm's modern deploy mode with the workspace injection
setting enabled only for that command. Windows additionally uses
`node-linker=hoisted` to create real dependency directories without requiring
Windows symlink permissions. The installer uses the system `tar.exe` for ZIP
extraction, avoiding PowerShell Archive's long-path limitations and progress
overlay. ZIP packaging rejects
directory symlinks and broken file links with `RELEASE011`, and materializes
valid file links (such as `.bin` entries) into ordinary files. Merely
dereferencing an isolated pnpm tree is insufficient because transitive package
resolution depends on that tree's real paths. macOS retains the isolated layout
in its tar archive. Assembly installs dependencies into
the release staging directory and does not remove or reinstall the development
workspace's `node_modules` directories.

Installer regression coverage and remaining native validation are recorded in
[the installer review](installer-review.md).

Local releases retain the alpha verification policy: the host target receives
CLI/database and Studio module checks; other targets receive structural checks.
Reports preserve those levels and explicitly record untested HTTP startup.
Native verification on the maintainer's other Windows and Linux machines is
follow-up work for a separate session, not a prerequisite for local publication.
This does not add Linux as a release target.

The optional GitHub Actions workflow runs the full native upgrade matrix before
its publication job. Its upgrade reports must include every fixture/process
check, actual HTTP serving, and matching archive checksums. If an upgrade report
is supplied to either publication path, incomplete or stale evidence is rejected
with `RELEASE077`; ordinary local smoke reports do not claim upgrade coverage.

`pnpm release:build:local -- --tag vX.Y.Z` assembles all current targets locally.
The fuller native archive verifier is also available explicitly:

```bash
node scripts/release/verify-release-upgrades.mjs --archive <candidate-archive> --report <verification.json>
```

The verifier downloads source archives declared in
`scripts/release/upgrades/fixtures.json`, checks their immutable digests and
compares shipped SQL/journals/snapshots. Required source releases are v0.1.3,
v0.1.4, v0.1.5, v0.1.24 and v0.1.25. Source runtimes create synthetic populated
Projects. Native fixture results, before/after observations, database evidence
and independently readable backups are retained under `upgrade-evidence`.
Urban Basilica data, screenplay and media are never release or CI inputs.

If prepare succeeded but publication needs to be resumed:

```bash
pnpm release:publish
```

The recovery command revalidates tag, version, commit, and `origin/main`
ancestry, then rebuilds locally using the release-local private Node runtime
and resumes the draft release. When the draft already has the complete declared
asset set, the command downloads and verifies those existing assets and uses
those exact bytes for R2 recovery instead of replacing them with a rebuild. An
incomplete draft is repaired before R2 publication; a complete draft whose
bytes fail verification stops with an error. The command never bumps,
recommits, or moves the tag.

To exercise the local build and publication staging without changing refs or
remote release state:

```bash
pnpm release:publish -- --dry-run
```

Dry-run builds locally and validates GitHub/R2 staging without pushing refs,
uploading or promoting releases. Products remain under `release/local/vX.Y.Z`.
Local publication requires network access and `gh` authentication, but no GitHub
Actions runners. Neither retry nor dry-run bumps a version or moves the tag.

R2 publication logs object probes, uploads, completed multipart parts, and
verification downloads separately. Public probes have a 60-second deadline.
Verification downloads time out after 10 minutes per attempt or after 30 seconds
below 1 KiB/s, with up to three retries started within a 10-minute retry window.
A stalled verification fails with `RELEASE045` and leaves GitHub as a draft;
resume publication after resolving the connection problem. Existing immutable
objects are reused only after their downloaded bytes pass checksum verification.

### Release notes

The draft release's notes are composed from commit subjects since the previous
annotated `v*` tag (`scripts/release/release-notes.mjs`): `feat:` under
Features, `fix:` under Fixes, everything else under Other changes, and
`release:` commits left out. Commit subjects therefore become public text, so
write them for readers. To correct a published page, edit the notes and run
`gh release edit vX.Y.Z --notes-file <file>`.

The GitHub release is a full release marked Latest
([ADR 0123](../decisions/0123-publish-studio-releases-as-latest-with-commit-notes.md));
the download channel and product remain beta.

## Optional GitHub Actions Release

The retained `.github/workflows/release.yml` builds one self-contained Node 24
artifact natively for each of `darwin-arm64`, `darwin-x64`, and `win32-x64`.
Each build job, on `macos-14`, `macos-15-intel` and `windows-2025`, runs
`pnpm test:release` after `pnpm build`, so the setup tests pass on macOS and
Windows before a product is assembled.

This is an optional future release path; `release:publish` does not invoke it.
Explicit dispatch waits for completion and supports immutable-tag retry:

```bash
pnpm release:dispatch -- --tag vX.Y.Z
```

Use one invocation to drive a release; another invocation finds the same
commit/tag run and resumes it.
Do not run local publication and Actions dispatch for the same tag.
The workflow creates or resumes a draft GitHub release, uploads uniquely
named archives and checksums for all three targets, verifies the complete asset
set, and downloads the release assets again. R2 promotion consumes only that
fresh GitHub Release download. It publishes immutable version keys before beta
aliases, the beta manifest, and the two root installers. An immutable R2 key is
reused only when its public bytes have the same SHA-256 as the released asset.

Both installers read the beta `release.json` once, select their target artifact,
and download its immutable `versionKey`. The archive is verified against the
SHA-256 in that same manifest. Installers must not pair a mutable beta archive
alias with a separately downloaded checksum: CDN caches or an in-progress
promotion can serve those two objects from different releases. A cached manifest
may select an older release, but its versioned archive and checksum stay paired.

Before downloading an archive, both installers check the selected version's
installation folder, its release version and target, and whether the bundled
CLI runs successfully. A healthy matching runtime is reused;
the installer proceeds to plugin setup without downloading or
extracting the runtime again. This also applies after failed
plugin setup, and to full updates when the runtime is already current. Missing
or damaged installations are downloaded and validated before activation. An
incomplete runtime executing its own update must instead be repaired by rerunning
the installer from a terminal, so Windows does not replace its running Node binary.

## Studio Skills Release

Studio Skills uses the version in `.codex-plugin/plugin.json`; the version in
`.claude-plugin/plugin.json` must match. Its operator-only `package.json`
has no version and adds no runtime dependency.

From a clean local `main` that exactly matches `origin/main`:

```bash
pnpm release
```

Patch is the default; `pnpm release:minor` and `pnpm release:major` are also
available. Prepare changes only the two manifest version fields, runs the
focused release tests, commits `release: vX.Y.Z`, and creates an annotated tag.

`--required` (`pnpm release:minor -- --required`) also writes the new tag into
studio-skills' `cloud-plugin-required-release.json`, in the same commit: the
oldest Renku plugin release that still works with Renku Cloud. Use it
for the release that adapts the skills to a Renku Cloud change older skills
can't follow, then deploy Renku Cloud (`docs/operations/cloud-deploy.md`,
After A Skills Release). The bump type is the one argument that is not an
option; an unknown option fails with `SKILLS_RELEASE025`. A required-release
file that is missing or holds neither null nor a tag fails with
`SKILLS_RELEASE026` (a malformed tag with `SKILLS_RELEASE003`), and one newer
than the manifests with `SKILLS_RELEASE027`. The dry run says whether the
release would be required.
Publish pushes `main` and the tag, creates or reuses the tag's generated-notes
GitHub Release, verifies that release exists, and then publishes the Renku
plugin to its generated repository.

Resume publication with:

```bash
pnpm release:publish -- --tag vX.Y.Z
```

The release tooling does not change the marketplace catalogs, plugin manifest
shape, hooks, skills, references, prompts, examples, or evals.

### The Renku Plugin Repository

`GoRenku/renku-plugin` is generated: it holds the `renku` plugin exactly as
studio-skills' `pnpm build:plugin` builds it, a generated `README.md` and the
`LICENSE`. Renku's setup adds it, and people add it in the Claude app (Plugins
→ Add → Add marketplace) or the ChatGPT app (Settings → Manage plugins,
skills, and MCPs → Add → Add a marketplace). Nobody edits it. It was
`GoRenku/renku-cloud-plugin` before plan 0269 renamed it; GitHub forwards the
old address.

- **Publishing.** After the GitHub Release, publish clones the repository, replaces every
  file except `.git` with the build, the README and the LICENSE, commits
  `Renku Skills vX.Y.Z` (body: the studio-skills commit), tags it `vX.Y.Z` and
  pushes `main` and the tag atomically, never forced. If the repository
  already has the tag with the same files, it reports that and stops; with
  different files it fails with `SKILLS_RELEASE022`. If the repository's `main`
  is not its latest release tag's commit, it was changed outside the release
  and publish fails with `SKILLS_RELEASE023`. After the push, `main` must be
  the new commit (`SKILLS_RELEASE024`).
- **Only the release can push.** Two rulesets, "Updated only by the Renku
  Skills release (branches)" and "(tags)", restrict creating, updating and
  deleting every branch and tag and block force pushes. Their only bypass is
  deploy keys, and the repository's only deploy key is its release key
  (write). GoRenku allows deploy keys
  (`deploy_keys_enabled_for_repositories`, turned on with
  `gh api -X PATCH orgs/GoRenku -F deploy_keys_enabled_for_repositories=true`).
- **The key.** studio-skills' git-ignored `.env` names its private key file:
  `RENKU_PLUGIN_DEPLOY_KEY=<path to the key file>`
  (`.env.example` has the line). The release commands run
  `node --env-file-if-exists=.env`. `pnpm release` and publish check that the
  key exists (`SKILLS_RELEASE020`) and reaches the repository, and that GitHub
  answers an SSH sign-in with the key as "Hi GoRenku/renku-plugin!"
  (`SKILLS_RELEASE021`), before anything is prepared or pushed;
  `pnpm release -- --dry-run` checks the same. Git pushes with SSH using only
  that key (`-F /dev/null -o IdentityAgent=none -o IdentitiesOnly=yes -i <key>`):
  an SSH agent's own keys are offered before `-i`, and GitHub then sees the
  person, whom the rulesets refuse.

## Sample Film Release

The Basilica sample film is released from its own repository,
`GoRenku/sample-project`, by the maintainer. Studio and the sample never share
a version, and Studio release archives never contain the sample. A fresh
installation resolves the latest published sample release when the user starts
it, through Core's `sample-film-release.ts`
([ADR 0122](../decisions/0122-offer-a-pinned-sample-film-and-a-one-time-star-note.md)).
Renku Cloud never downloads the sample: each release is published once to
Renku Cloud's bucket, its files under `sample-film/<version>/blobs/` and its
rows and file index in `sample-film/<version>/template.json`, and every
account that opens it gets a Project whose files name those shared files;
nothing is copied ([cloud deploy](cloud-deploy.md#publishing-the-sample-film)).

Tag rules:

- the sample version is an annotated tag `vX.Y.Z` on the sample repository;
- the GitHub Release of that tag carries one asset,
  `sample-project-X.Y.Z.tar.gz`, built from the tag with `git archive`, so
  uncommitted files never ship;
- the archive holds one top-level `sample-project/` folder containing
  `sample-project/.renku/project.sqlite`;
- an asset is never replaced or re-uploaded. New or fixed content means a new
  tag and a new release.

From a clean checkout of `GoRenku/sample-project` with the new content
committed (shown for 1.0.0):

```bash
git tag -a v1.0.0 -m "Sample film 1.0.0"
git archive --format=tar.gz --prefix=sample-project/ -o sample-project-1.0.0.tar.gz v1.0.0
git push origin v1.0.0
gh release create v1.0.0 sample-project-1.0.0.tar.gz -R GoRenku/sample-project \
  --title "Sample film 1.0.0" --notes "Basilica sample film for Renku Studio."
```

Publish it as the latest release, not a draft or prerelease. No Studio source
edit, size entry, checksum entry or Studio release is needed. Core uses GitHub's
latest-release API to get the version, asset download URL and reported size.
The reported size supports progress and an upfront free-space check when
available; installation also works without it. Opening the Library makes no
GitHub request, and existing samples are opened locally without being replaced.

The existing Core database store upgrades older databases after a verified
backup. An older Studio that downloads a newer sample stops before placing it
and asks the user to update Renku (`SAMPLE_FILM_REQUIRES_NEWER_RENKU`). Test a new sample
with the Studio versions you intend it to support; there is no separate sample
schema manifest or Studio release gate.

When a sample's database needs Core migrations newer than the latest Renku
release, push its tag without creating the GitHub Release, so local
installations keep getting the current latest sample. Publish it to Renku
Cloud from the tag's archive with
`pnpm publish:sample-film --archive sample-project-X.Y.Z.tar.gz --version X.Y.Z`,
and create the GitHub Release from the same tag once a Renku release with
those migrations is out. Sample 1.1.0 (tag `v1.1.0`, the three.js previses of
Scenes 02 and 04) waits this way for the first Renku release after v0.1.37.

After publishing a sample release:

1. Run `pnpm build`, then
   `node packages/cli/dist/cli.js sample-film install --storage-root <scratch> --json`.
   Confirm outcome `installed`, title **Basilica**, a database that opens at
   the runtime generation (with an upgrade backup in
   `.renku/project-database-backups/` when the sample generation is older),
   and no `.sample-project-download-*` folder left in `<scratch>`.
2. Run the same command again and confirm outcome `alreadyInLibrary` with no
   GitHub requests. Its report has `version: null` because an existing local
   project does not record a downloaded release version.

## Current Codex Evidence

Implementation was checked on 2026-08-10 against:

- [OpenAI Plugins overview](https://learn.chatgpt.com/docs/plugins), fetched
  that day;
- [OpenAI plugin packaging and marketplace documentation](https://developers.openai.com/plugins/build/plugins),
  fetched that day;
- `codex-cli 0.145.0`; and
- ChatGPT desktop app `26.803.41515` (build `6321`).

The official pages and installed CLI agree that repository marketplaces use
`codex plugin marketplace add`, accept `--ref`, refresh through
`codex plugin marketplace upgrade`, expose `/plugins` in Codex CLI, and load
newly installed skills in a new task/session. An isolated temporary Codex
profile successfully added `GoRenku/studio-skills --ref main`, exposed the
marketplace as `renku`, and directly installed enabled version
`0.1.0+codex.20260716161911` with `codex plugin add renku@renku`. The released
`beta` ref does not exist yet, so that result verifies the current marketplace
and direct-install contract without satisfying the first-publication gate.

The installed ChatGPT desktop build was recorded, but automated inspection of
its Plugins tab was blocked by the host's Computer Use safety policy. Desktop
installation and skill invocation therefore remain manual first-publication
acceptance steps rather than claimed implementation evidence.

The first live release still requires a clean-profile acceptance run from the
published `beta` ref in both supported hosts. That gate must record the exact
installed version before and after a second released test version. Do not
publish the first beta based only on the local marketplace baseline.

## Existing Cloudflare Contract

Routine releases use the existing `renku-downloads` bucket and
`https://downloads.gorenku.com`. They do not create or reconfigure buckets,
DNS, Workers, Pages, custom domains, or dashboard settings.

Rollback is a channel operation using a previously verified release. Immutable
version objects, tags, and GitHub Release assets are never replaced.


## Package size and interface assets

Studio's browser dependencies belong in `packages/studio` devDependencies:
Vite bundles them into `dist`. Only the server's runtime imports belong in
production dependencies. Release deployment selects the target OS and CPU,
disables lifecycle scripts and the side-effects cache, and uses locked native
prebuilds. This avoids host binaries and script-triggered downloads during cross
packaging. SQLite's additional platform prebuilds are removed from the staged
product. Target verification must still find the required SQLite and esbuild
binaries; native smoke verification exercises database creation and Studio.

Shot Design illustrations are built-in camera/framing/rig examples, not movie
Project media. The interface imports `generated/images/*.webp`. Final tile
artwork is stored as lossless WebP; redundant PNG copies are removed after
pixel-equality verification. Original reference sheets remain separate source
assets. The generation helper writes WebP tiles and uploads them with the correct
MIME type. For a manually prepared tile, convert it losslessly:

```sh
cwebp -lossless -m 6 source.png -o source.webp
```

The product packages built application files and dependencies. Project databases,
Project media, and source illustration sheets are not release inputs.

## Updating and uninstalling the current beta

An installed Studio checks the beta release when its browser application opens
and every six hours while it stays open. When a newer version is available,
an update icon appears before Settings in the Project Library and Movie Studio
headers. Open it, finish any edits, and choose **Download and update**. Studio
closes, then the interactive `renku update` runs in a visible Terminal or
PowerShell window. Follow any plugin setup instructions there. A successful update
reopens Studio through the installed launcher. If the update or restart fails,
the terminal displays the failure and the full manual `renku studio start`
command. A failed plugin step can happen after the new runtime is active.
The terminal handoff preserves Studio's agent-profile directory overrides and
clears overrides that were absent, so plugin setup uses the originating profiles.

To update from the CLI, stop Studio with `renku studio stop` or Ctrl+C in its
terminal, then run `renku update`.
It downloads the complete current beta, activates that version, and runs plugin
setup again. After activation, both platform installers invoke the newly installed
release's bundled installer in skills-only mode, passing the activated product
and installation paths. This ensures agent setup follows the downloaded release
rather than the installer that started the update. A setup failure remains a
failed update; the activated runtime remains available for retry.
`renku update skills` uses the installed runtime to update only
Claude/Codex plugins, without downloading the application. Restart agent apps afterward.
The installer records absolute installation and launcher directories in
`INSTALLATION.json` inside the installed version; updates preserve those paths.
Release archives include both platform installer scripts in `distribution`.
The CLI calls the core installation service, which checks Studio state and
invokes the bundled installer. An update of the already active version skips
runtime replacement, including the running Windows `node.exe`.
The browser check downloads only the release manifest. There is no background
check while Studio is closed, incremental download, or automatic cleanup of
earlier version folders. The optional native desktop update rehearsal accepts
genuinely distinct extracted source and candidate archives, each with its
checksum receipt from `extractVerifiedArchive`:

```bash
node scripts/release/verify-studio-update.mjs --source-product <source-renku> --target-product <candidate-renku> --report <desktop-report.json>
```

It preserves genuine versions and archive bytes, isolates installation and agent
profiles, and guides the existing Terminal or PowerShell installer/browser flow.
It verifies shutdown, launcher replacement, the new process/version, a structured
backup failure followed by repaired retry, full Project preservation, HTTP media
and repeat opens. Browser visibility, two-tab behavior and closing/reopening the
browser during handoff require operator acceptance. An unrun rehearsal is
**not verified**, never an automatic pass. Verification on the maintainer's other
machines and supported OS baselines is deferred to a separate session. These
reports are not prerequisites for the current local release workflow. Newer CI
runners alone do not establish older OS support. Do not stop a real Studio to
run the isolated rehearsal without the user's authorization.

Node and Windows MinGit are private installation tools. Only `renku` is added
to the public PATH. Other harnesses use the separate website guide at
`/agent-skills/`; their skill installation is independent of Renku updates.

There is no built-in uninstaller yet. For default installation locations:

First uninstall the Renku plugin through Claude's plugin interface, or use
`claude plugin uninstall renku@renku --scope user` when a Claude CLI is available.
Remove its marketplace registration through Claude as well
(`claude plugin marketplace remove renku`) before deleting Renku's Claude
folders. Both, `plugins/claude/source` and `plugins/claude/renku`, are under
`plugins/claude` in the installation root; they are not inside a versioned
runtime directory. In Codex, run `codex plugin remove renku@renku`, then
`codex plugin marketplace remove renku`.

- macOS: stop Studio; remove `~/.local/share/renku` and the
  `~/.local/bin/renku` launcher. Remove the marked Renku PATH block from the shell
  profile only if that PATH entry is no longer needed by other programs.
  `~/.config/renku` holds settings and credentials; retain it unless intentionally
  resetting those too. `~/.local/state/renku` holds only rebuildable state and
  caches.
- Windows: stop Studio; remove `versions`, `bin`, `tools`, and `current.txt` from
  `%LOCALAPPDATA%\Renku`. Remove `%LOCALAPPDATA%\Renku\bin` from the user's PATH.
  Preserve `%LOCALAPPDATA%\Renku\Studio` to retain settings and credentials.
  Deleting the entire Renku folder also deletes those settings.
- Manually installed agent skills are separate copies. With system Node/npm and
  Git available, run `npx skills remove --agent <agent-id>` from the folder where
  project skills were installed, or add `--global` for a global installation.
  Select only Renku skills and repeat for each installation scope and agent, or
  remove their individual folders from the selected agents' skill directories.
  Do not delete the agents' entire shared skills folders.
- On Windows, also remove `%LOCALAPPDATA%\Renku\plugins\claude` after
  unregistering the Claude marketplace. Keep other agents' directories intact.
- Preserve the Project Library, including the default `~/Movies/Renku` on macOS
  or `%USERPROFILE%\Videos\Renku` on Windows, and any custom Project locations.
  Renku's private tools can be removed with the runtime; system Node, Git, and
  Apple developer tools are shared installations and should be left alone.

Apply custom `RENKU_INSTALL_ROOT` and `RENKU_BIN_ROOT` locations when used.
