# Renku CLI Commands

Status: current

Role: CLI reference

Last reviewed: 2026-08-10

This file is the living reference for the `renku` command-line surface. Keep it
updated whenever a command, flag, output shape, or expected error changes.

The CLI is implemented in `packages/cli` and follows the human-first CLI
guidelines accepted in `docs/decisions/0004-use-human-first-cli-guidelines.md`.
Human-readable output is the default. Commands that support automation should
also support `--json`.

## Important Project Contexts

Renku currently has two different "current project" concepts:

- **Current authoring project**: the persisted project used by screenplay
  authoring commands. It is managed by `renku project open`,
  `renku project current`, and `renku project close`.
- **Current Studio selection**: the most recent active project and surface in a
  running Studio browser session. It is inspected with `renku studio current`
  and can be requested with `renku project select`.

Prefer explicit targeting when supported. The global parser accepting a flag
does not mean every command uses it. This table reflects the current handlers.

| Command family | Project targeting |
| --- | --- |
| `info`, `settings`, `cast` (facts, `design`, `arc`), `location` (including World), `prop`, `production-design`, `director context`, `inspiration`, `lookbook`, `screenplay` (including analysis, Beats, imports, and supporting material), `shot-plan`, `media`, `trash` | Use `--project <project-name>`; omitted targeting uses the current authoring project. `shot-plan validate` validates a document without selecting a project. |
| `asset` | Requires explicit `--project`. |
| `cast voice` | Supports `--project`. |
| `generation context`, `validate`, `execute`, `recover`, `preview show` | Supports `--project` for Project context/files. |
| `generation schema show`, `generation models`, `generation default-models link`, `generation price` | Global provider/model operations; `--project` is not a target. |
| `project open`, `select`, `migrate` | Positional project name. `open` changes authoring selection; `select` requests Studio selection. |
| `project list` | Lists the Project Library; no project target. |
| `project current`, `close` | Reads or clears authoring selection. |
| `create` | Positional new project name; successful creation establishes authoring selection. |
| `studio notify-refresh` | Requires `--project` and `--resource`. Other Studio lifecycle/current commands use runtime or browser state. |
| `init`, `credentials`, `about`, `update`, help/version | Global operations; no project target. |

For a current-authoring-only command, establish selection once with
`renku project open <project-name> --json` if the requested project is not
already verified as current. Do not reopen after successful creation. Explicit
targeting avoids unnecessary selection writes; it does not bypass required
cache, output, configuration, or network permissions.

There is no top-level `show` command. Reuse known task identity, list the
Project Library with `renku project list --json` when the project is unknown,
or consult the relevant command reference/help once. Do not attempt speculative
mutations to discover arguments. `cast show`, `location show`, and `prop show`
take positional ids; Shot Plan show takes `--shot-plan`.

Authorized Inspiration Analysis authoring for a known folder needs two CLI
calls: `inspiration show --project ... --folder ... --json`, then
`inspiration analysis write --project ... --folder ... --file ... --json`.
Inspect the folder images between them. Write validates before persistence and
returns the persisted analysis. Separate validation remains appropriate for
validation-only intent or a review pause. Read back when the report lacks needed
information, the outcome is uncertain, or relevant state changed.

## Studio Live Refresh Notifications

Commands that mutate durable project data may return `resourceKeys` in their
JSON output. When Studio is running, the CLI uses the fresh Studio runtime
descriptor to notify the local Studio server about those changed resources. The
server validates the notification, appends the local coordination event, and the
browser polling path refreshes matching visible resources.

If Studio is not running, resource-refresh notification is skipped. The durable
mutation still succeeds, and the next Studio launch reads the latest project
state from SQLite and project files. A `CLI026` warning means Studio appeared to
be running, but the CLI could not deliver the live refresh notification.

## Global Usage

```bash
renku <command> [options]
```

Common options:

- `--json`: print machine-readable JSON.
- `--help`, `-h`, or `renku help`: show top-level help.
- `--version`: show the CLI package version.

Exit codes: 0 on success, 1 on failure. Any answer with `valid: false` exits 1,
so a script or a `renku_command` batch can stop at a failed check.

In Renku Cloud, agents run commands through the `renku_command` tool, many in
one batch ([cloud edition](../architecture/cloud-edition.md)). It refuses
machine setup (`init`, `studio start|stop|mcp|server`, `credentials`,
`codex permissions`, `update`), `generation execute|recover`,
`telemetry enable|disable`, `--storage-root` and `--file -`, each with its
reason.

## `renku credentials status`

Show saved provider API key presence without an active Project or running Studio.

```bash
renku credentials status
renku credentials status --json
```

The JSON response is Core's `{ "providers": [{ "provider", "label",
"configured" }] }` resource for all six managed providers. Plain output gives
one `<label>: configured` or `<label>: not configured` line per provider. It
contains no key values and succeeds when every key is absent. A credential-file
read failure reports `PROVIDER_CREDENTIALS002`.

Agents can use `renku studio server status --json` for the local browser URL and
open `/?settings=provider-credentials` to guide the user to the existing global
Settings key editor. Closing or saving preserves the current route and other
query parameters.

## `renku settings casting`

Show or replace the Project's casting defaults: the models and counts that
pre-fill the Casting Round panel for a Look's candidates and, separately, for
a costume's character sheets, and the image detail of each. The panel's save
box writes the models, counts and detail of the subject it was opened for.

```bash
renku settings casting show --json
renku settings casting set --file <casting-json> --json
```

The file is
`{ "candidateRoutes": [{ "provider", "model": { "key", "name" }, "count" }], "characterSheetRoutes": [...], "candidateDetail", "characterSheetDetail" }`
with Skill provider ids and model guide keys; either route list may be empty.
`characterSheetRoutes` counts are per costume. Each
detail is `lowest`, `mid` or `highest` (defaults `lowest` and `highest`); the
Default Model List says what each level means for each image route.
Concurrency comes from the image generation type's `maxConcurrentGenerations`.

## `renku settings generation`

Show or change the generation types of Project Settings without replacing the
whole document. Agents change them only at the user's direct request.

```bash
renku settings generation show [--type image|image-edit|video|audio] --json
renku settings generation set --type image-edit --provider fal-ai
renku settings generation set --type video --model <model-guide-key> --model-name <name>
renku settings generation set --type video --clear-model
renku settings generation set --type image-edit --choose-route off --ask-before-generating on
```

`show` prints `{ "enableProviderPromptExpansion", "generationTypes": { "<generation type>": {
"provider", "model", "chooseRouteBeforeGenerating", "askBeforeGenerating",
"runGenerationsConcurrently", "maxConcurrentGenerations" } } }`. `model` is null
for the Skill's recommendation, or `{ "key", "name" }` from the Default Model
List. `set` calls Core's focused generation type command: `--model` requires
`--model-name`, `--clear-model` returns to the recommendation, and changing
`--provider` without a model clears the model. Invalid flags fail with
`CLI167`; an empty change or unknown generation type fails with `PROJECT_SETTINGS003`.
`set` notifies Studio like `settings set`.

## `renku init`

Create or inspect the global Renku config.

```bash
renku init <storage-root>
renku init <storage-root> --json
```

Arguments:

- `<storage-root>`: absolute or shell-expanded path where Renku projects are
  stored.

Behavior:

- Creates the platform config file if it does not exist:
  - macOS: `$HOME/.config/renku/config.yaml`;
  - Windows: `%LOCALAPPDATA%\Renku\Studio\config.yaml`;
  - Linux/Unix: `${XDG_CONFIG_HOME:-$HOME/.config}/renku/config.yaml`.
- Leaves an existing config in place and reports its current storage root.
- Fails when the storage root argument is missing.

The config directory holds only user-authored files: `config.yaml`, provider
keys in `.env`, `codex-plugin.json` and `model-library/`. Mutable Renku state
lives in the Renku state directory instead, so sandboxed agents can write it
without escalating:

- macOS and Linux/Unix: `${XDG_STATE_HOME:-$HOME/.local/state}/renku`;
- Windows: `%LOCALAPPDATA%\Renku\Studio\State`.

| File | Holds |
| --- | --- |
| `current-project.json` | The Project the CLI works on |
| `studio-runtime.json` | The running Studio's URL, port, pid, heartbeat and notification token |
| `studio-event-log.jsonl` | Studio events (refresh, resource-changed, focus and preview requests) that open Studio tabs receive |
| `studio-browser-sessions.json` | What each Studio tab connected to the running Studio shows, written by that Studio server |
| `cache/provider-metadata/` | Engines' cache of provider input schemas, prices and recorded price entries |
| `default-model-list-source.json` | Where the Skill's Default Model List is; Renku reads that file in place |
| `star-note.json` | When the one-time GitHub star note was shown |

Old state files under the config directory are not read; select the current
Project again after upgrading.

The global YAML config accepts `codexGenerationReviewDisplayMode: inline` or
`codexGenerationReviewDisplayMode: fullscreen` independently selects the initial
packaged review display preference. Omission defaults to `inline`; new configs
write that default. Invalid values fail with `CONFIG016`. The MCP resource
advertises both modes and supplies the configured initial preference. The host
controls its actual display mode; the app follows host switches without losing
edits. This setting does not affect Studio Preview.

Studio can create its recommended Project Library during first-run setup. Run
this command before completing onboarding when a custom Project Library is
required; Studio does not offer a folder picker or relocate an existing library.

## `renku create`

Create a clean movie project.

```bash
renku create <project-name> --title <title>
renku create <project-name> --title <title> --logline <text> --synopsis <text>
renku create <project-name> --title <title> --aspect-ratio 16:9 --json
```

Arguments:

- `<project-name>`: project folder name inside the configured storage root.

Options:

- `--title`: required human-readable movie title.
- `--aspect-ratio`: optional project aspect ratio.
- `--logline`: optional short project logline.
- `--synopsis`: optional project synopsis.
- `--storage-root`: override the configured storage root for this command.
- `--json`: print the creation report as JSON.

Behavior:

- Creates the project folder and project SQLite database.
- Opens the created project as the current authoring project after creation
  succeeds.
- The JSON output includes a `currentProject` descriptor for the project that
  was just opened.

## `renku cloud`

Link this computer to Renku Cloud and move projects in and out. These
commands run on a person's own computer; Renku Cloud's `renku_command`
refuses them.

```bash
renku cloud sign-in
renku cloud sign-in --cloud-origin http://localhost:8787
renku cloud upload --project <project name>
renku cloud upload --project <project name> --json
renku cloud download --project <project name>
renku cloud download --project <project name> --json
renku cloud sign-out
```

Behavior:

- `sign-in` opens the browser and signs in the way an AI app does, through
  the sign-in service the Renku Cloud address names (`--cloud-origin`,
  default `https://app.gorenku.com`). The tokens are kept in
  `cloud-session.json` in Renku's config folder, readable only by the user,
  and renewed when they near expiry. With no browser it prints the sign-in
  page address.
- `upload` sends the project to the signed-in Renku Cloud account as a new
  project. It first brings the local database to the current schema (after
  the usual backup). Renku Cloud refuses a project at another schema before
  anything is sent (`CLOUD_PROJECT_TRANSFER_SCHEMA_MISMATCH`, saying which
  side to update) and a name the account already has
  (`CLOUD_PROJECT_TRANSFER_PROJECT_EXISTS`). Then the file contents Renku
  Cloud does not hold yet go up by SHA-256, the table rows in batches, the
  file index, and the finish. Renku Cloud stages the rows and the index, and
  the finish writes them all in one transaction with foreign keys checked at
  its end, since Core's tables name each other both ways. `.renku/` and
  `tmp/` stay on this computer. The project is in the account's library only
  once the finish commits, so an interrupted upload shows nothing, and running
  it again sends only what is missing. Until then Renku Cloud keeps the name
  for it (`CLOUD_PROJECT_TRANSFER_IN_PROGRESS`), for 7 days after the upload's
  last request; after that the name is free again and what the upload staged
  is deleted, so running it again starts from the beginning.
- `download` brings a project of the account, with its database, into this
  computer's Project Library under the same name, which must be free
  (`CORE_CLOUD_DOWNLOAD_PROJECT_EXISTS`). The database is created with this
  Renku at the current schema, which must be Renku Cloud's
  (`CORE_CLOUD_TRANSFER_SCHEMA_MISMATCH`), then the rows, folders and files
  (each checked by its SHA-256) are put together in a hidden
  `.renku-cloud-download-<random>` folder and moved into place, so an
  interrupted download leaves nothing. It asks a running Studio to refresh
  its Project Library and does not change the current authoring project.
- Both need `--project` (`CLI_CLOUD_PROJECT_REQUIRED`) and honor
  `--storage-root`. JSON output is the report: for `upload`
  `{ projectName, origin, resumed, filesSent, filesSkipped, bytesSent, tables,
  rows, files, preMigrationBackup }`; for `download` `{ projectName, origin,
  projectPath, tables, rows, files, bytesReceived }`.
- `sign-out` deletes the session file.
- Without a sign-in, `upload` and `download` fail with
  `CORE_CLOUD_SIGN_IN_REQUIRED`.

## `renku sample-film install`

Download the Basilica sample film into the Project Library.

```bash
renku sample-film install
renku sample-film install --json
renku sample-film install --storage-root <path>
```

Options:

- `--storage-root`: override the configured storage root for this command.
- `--json`: print only the installation report as JSON.

Behavior:

- Downloads the latest published sample release from
  `GoRenku/sample-project` on GitHub, unpacks it
  and places it in the Project Library as `sample-project`. Core opens it,
  upgrading an older sample database after a verified backup. No API keys or
  provider calls are needed. Publishing a new sample needs no Studio release.
  A sample made by a newer Renku is not placed in the Library; the command
  fails with `SAMPLE_FILM_REQUIRES_NEWER_RENKU` and suggests updating Renku.
- Never overwrites. If `sample-project` already holds a Renku project, nothing
  is downloaded and the outcome is `alreadyInLibrary`. Any other folder or file
  at that path fails with `SAMPLE_FILM_FOLDER_IN_USE` and is left untouched.
- In Renku Cloud nothing is downloaded: the release Renku Cloud published is
  placed in the account as `sample-project`, its files naming the release's
  shared stored files, and the outcome is `installed` with the release
  `version`. Without a published release it fails with
  `CLOUD_SAMPLE_FILM_NOT_PUBLISHED`.
- Checks for free space of twice the download size when GitHub reports it.
  The download is staged in a hidden `.sample-project-download-<random>` folder
  in the Project Library,
  which is removed on success or failure.
- Human output prints a line at each 10% of the download, such as
  `Downloading the sample film: 40% (150 of 375 MB)`, then
  `Preparing the sample film…`, then the outcome with the title, the project
  name, the project path and the downloaded sample version. Without a reported
  total it prints download activity without a percentage.
- The JSON report is `{ "outcome", "projectName", "projectPath", "title",
  "version", "warnings" }`, where `outcome` is `installed` or
  `alreadyInLibrary`; `version` is null when opening an existing local sample.
- Asks a running Studio to refresh its Project Library, like `renku create`;
  a `CLI027` warning means the refresh request could not be written.
- Does not change the current authoring project.
- A missing or unknown subcommand fails with `CLI168`.

## `renku codex permissions`

Give Codex the permissions Renku needs, only in the Project Library. Renku
writes a Renku-owned `.codex/config.toml` into the Project Library; Codex
applies it only when it works in that trusted folder, so other Codex projects
and `~/.codex/config.toml` are unchanged. The file is also written
automatically when Renku creates the Project Library (Studio setup or
`renku init`) if the Codex plugin was installed, and `renku update` refreshes
it.

```bash
renku codex permissions status [--json]
renku codex permissions set [--yes] [--json]
renku codex permissions remove [--yes] [--json]
```

Behavior:

- The file grants read access to Renku's settings folder, write access to its
  state folder and network access, on top of Codex's `:workspace` rules.
- `set` shows the file and asks before writing; `remove` asks before
  deleting. Without a terminal, or with `--json`, both need `--yes`
  (`CLI170`); declining changes nothing (`CLI172`).
- A `.codex/config.toml` without Renku's header line is never replaced or
  deleted (`CODEX_PERMISSIONS001`).
- `status` and `set` run a Codex sandbox check from the Project Library when
  the `codex` command is found: `writable`, `refused` (usually the folder is
  not trusted in Codex yet) or `unavailable`.
- Agents may run `status`; only the user runs `set` or `remove`.

## `renku telemetry`

Show or change whether Renku sends usage statistics. They are off until the
user turns them on; the full field list is at
<https://gorenku.com/privacy#app-usage-statistics>.

```bash
renku telemetry status [--json]
renku telemetry enable [--json]
renku telemetry disable [--json]
```

Behavior:

- `enable` creates `telemetry.json` with a random install ID in the Renku
  configuration folder, or keeps the existing ID. `disable` sends one last
  `telemetry_opted_out` event (unless blocked), then deletes the file;
  `disable` also removes an invalid file without sending anything.
- All three print the status afterwards:

  ```text
  Usage statistics: on
  Install ID: 0b6f6c1e-8a7d-4f0e-9c55-2f1d1c7a9e10
  Sending: no (DO_NOT_TRACK is set)
  Debug printing: off
  Every field Renku sends: https://gorenku.com/privacy#app-usage-statistics
  ```

- `--json` prints `{ "enabled", "installId", "blockedBy", "debug" }`.
- Environment variables, read by every Renku process:
  - `DO_NOT_TRACK`, `RENKU_TELEMETRY_DISABLED`, `CI`: any value except empty,
    `0` or `false` blocks every send; the saved choice is unchanged.
  - `RENKU_TELEMETRY_DEBUG`: prints each event to stderr instead of sending
    it.
- An invalid `telemetry.json` fails `status` and `enable` with
  `CORE_TELEMETRY_FILE_INVALID`; file system failures use
  `CORE_TELEMETRY_FILE_IO_FAILED`.
- A missing or unknown subcommand fails with `CLI169`.

## `renku about`

Show released Studio product and CLI package information.

```bash
renku about
```

Behavior:

- Prints JSON containing the synchronized Studio product `version`, CLI package
  name, binary name, and linked core package information.

## `renku project list`

List the projects in the Project Library.

```bash
renku project list
renku project list --json
```

Behavior:

- Lists every project in the configured storage root, sorted by title, as
  Studio's Project Library shows them. In Renku Cloud it lists the account's
  projects.
- Opens no project and leaves the current authoring project as it is.
- Prints one `<title> (<project-name>)` line per project, or says the library
  is empty.
- The JSON shape is `{ "storageRoot": "...", "projects": [...] }`, each project
  with `projectName`, `title`, `folderPath`, `coverImage`, `logline`, `counts`
  and `validationError`.

## `renku project current`

Show the current authoring project.

```bash
renku project current
renku project current --json
```

Behavior:

- Prints the persisted current authoring project descriptor when one is open.
- Prints a clear "not set" message when no current authoring project exists.
- The JSON shape is `{ "project": null }` when no project is open.

## `renku project open`

Set the current authoring project.

```bash
renku project open <project-name>
renku project open <project-name> --json
```

Arguments:

- `<project-name>`: existing project folder name inside the configured storage
  root.

Behavior:

- Opens the project database, reads the project record, and writes
  `current-project.json` in the Renku state directory.
- Closes the SQLite handle after recording the descriptor. The current project
  is persisted as a descriptor, not as a long-lived CLI database session.
- Returns status `set` when the current project changes and `unchanged` when
  the same project was already current.

## `renku project close`

Clear the current authoring project.

```bash
renku project close
renku project close --json
```

Behavior:

- Removes the persisted current authoring project descriptor.
- Does not delete the project.
- Reports when no current authoring project was set.

## `renku project select`

Request Studio to select a project.

```bash
renku project select <project-name>
renku project select <project-name> --json
renku project select <project-name> --selection '<studio-selection-json>' --json
```

Behavior:

- Appends a Studio focus request for the project. Without `--selection` it
  focuses Story Arc.
- `--selection` opens that Studio selection instead, for example one Previs
  video:
  `{"type":"scene","id":"<scene-id>","sceneTab":"shotPlans","shotPlanId":"<plan-id>","shotPlanTab":"previs","previsRevisionId":"<revision-id>","previsCoverageVideoId":"<coverage-video-id>"}`.
  Omit `previsCoverageVideoId` for the revision's edit (the video filmed through
  the cuts).
- The selection is checked before anything is appended: JSON that does not parse
  reports `CLI030`; an invalid selection reports `CLI031` with its Core issues
  (for example `STUDIO_COORDINATION041` when a coverage video has no revision);
  a selection that names nothing in the project, such as a revision of another
  plan or a coverage video of another revision, reports `CLI177` with Core's
  diagnostics.
- This affects Studio coordination state, not the current authoring project used
  by screenplay commands.

## `renku project migrate`

Apply pending project database migrations.

```bash
renku project migrate <project-name>
renku project migrate <project-name> --json
```

Behavior:

- Opens the named project database and applies pending migrations.
- Creates a verified pre-migration backup before mutating an existing,
  non-empty project database.
- Reports the project path, database path, and pre-migration backup path in
  human-readable output.
- JSON output includes `preMigrationBackup` with `backupPath`, `metadataPath`,
  `createdAt`, source and target schema generations, and source and backup file
  sizes.
- `preMigrationBackup` is `null` only when there was no existing non-empty
  database to protect, such as the initial migration during project creation.

Backups are stored inside the project folder:

```text
<project-folder>/.renku/project-database-backups/
```

If migration fails after the backup is created, the structured error includes
the backup path and failed stage. `PROJECT_DATA046`, `047` and `048` identify
backup creation, verification and metadata failures. Located issues retain the
failed operation and available native cause. A cleanup issue does not replace
the primary error. A failed CLI command exits nonzero; it does not return a
successful migration report.

For recovery, stop all Studio and CLI users. Preserve the failed database with
its WAL/SHM or rollback journal, independently verify the selected backup, and
restore into a clean Project copy without those failed sidecars. Retain media
and failure evidence. Inspect using the original runtime before retrying the
upgrade after fixing its cause. Follow the
[manual recovery procedure](../architecture/reference/drizzle-migrations.md#manual-recovery-from-a-failed-migration).
Normal Project opens also use the Core readiness gate; command syntax is unchanged.

## `renku director context`

Show a director-readiness projection for `--project`, or for the current
authoring project when omitted.

```bash
renku director context --json
renku director context --project <project-name> --json
renku director context --selection '{"type":"scene","id":"<scene-id>"}' --json
```

Options:

- `--selection`: optional Studio selection JSON. When omitted, the command reads
  current Studio focus when a live focus is available.
- `--json`: print the full machine-readable projection.

Behavior:

- Without `--project`, requires a current authoring project and fails with
  `PROJECT_DATA202` when none is open.
- Summarizes screenplay, active Screenplay Analysis, Inspiration folders,
  authored Production and Storyboard Lookbooks, selected cast visuals, selected
  Location Sheets, and selected-scene Beat readiness.
- Reports structured director diagnostics for missing screenplay state, missing
  Production or Storyboard Lookbooks, missing selected visual media, missing
  active Scene Beats revisions, and missing storyboard images.
- Returns ordered `nextSteps` such as `draft-screenplay`, `analyze-screenplay`,
  `author-production-lookbook`, `author-storyboard-lookbook`, `design-cast`,
  `design-production`, `design-scene-beats`, and `generate-storyboards`.
- Does not mutate project state and does not run paid generation.

## `renku cast`

List, inspect, validate, and mutate Cast Member facts for `--project`, or for
the current authoring project when omitted.

```bash
renku cast list --json
renku cast show <cast-member-id> --json
renku cast context --cast <cast-member-id> --json
renku cast context --cast <cast-member-id> --include-generation-provenance --json
renku cast validate --file <cast-operations-json> --json
renku cast validate --file - --json
renku cast apply --file <cast-operations-json> --json
renku cast apply --file <cast-operations-json> --dry-run --json
```

Options:

- `--cast`: required for `context` and accepted by `show` when the id is not
  passed positionally.
- `--include-generation-provenance`: for `context` and `design context`, each
  of the Cast Member's Assets carries its `generationProvenance`. Without it,
  the field is left out.
- `--file`: required for `validate` and `apply`. Use `-` to read stdin.
- `--dry-run`: for `apply`, validates and reports planned changes without
  writing.
- `--json`: print machine-readable JSON.

Behavior:

- Requires a current authoring project.
- `list` and `show` read the canonical Cast Member facts.
- `context` returns the Cast Member, scenes where the Cast Member appears,
  active Cast Design summary, selected cast media, asset role counts, active
  Lookbook summary, and generation readiness signals for `cast.character-sheet`
  and `cast.profile`.
- `validate` checks a tagged `kind: "castOperations"` document without
  writing.
- `apply` creates, updates, deletes, or moves Cast Member facts through the
  canonical cast authoring path.
- Cast handles must stay unique across Cast Members and Locations.
- Delete operations fail when the Cast Member is still referenced by the
  screenplay.
- Successful mutations emit Studio resource keys for cast navigation and the
  affected Cast Member surfaces.

Input JSON shape:

```json
{
  "kind": "castOperations",
  "operations": [
    {
      "operation": "castMember.add",
      "castMember": {
        "key": "ada",
        "handle": "ada",
        "name": "Ada",
        "role": "protagonist"
      }
    },
    {
      "operation": "castMember.update",
      "castMember": {
        "id": "cast_ada",
        "handle": "ada",
        "name": "Ada",
        "role": "protagonist",
        "voiceNotes": "Dry, controlled, and low."
      }
    }
  ]
}
```

New Cast Members use `key`, not `id`. Existing Cast Members use durable `id`.

## `renku cast voice`

List, inspect, validate, attach, and remove durable Cast Voice references for a
Cast Member. Cast Voice records own the Renku reference name, purpose, sample
Asset, sample provenance, default state, and optional opaque provider-owned
voice identity. Core does not interpret provider/model fields in that identity.

```bash
renku cast voice list --cast <cast-member-id> --json
renku cast voice show --cast <cast-member-id> --voice <cast-voice-id-or-name> --json
renku cast voice validate --file <cast-voice-attachment-json> --json
renku cast voice validate --file - --json
renku cast voice attach --file <cast-voice-attachment-json> --json
renku cast voice attach --file - --json
renku cast voice attach --file <cast-voice-attachment-json> --job <generation-job-id> --receipt <provider-receipt-json> --json
renku cast voice remove --cast <cast-member-id> --voice <cast-voice-id-or-name> --json
```

Options:

- `--cast`: required for `list`, `show`, and `remove`.
- `--voice`: required for `show` and `remove`; accepts either the durable Cast
  Voice id or the Cast Voice reference name.
- `--file`: required for `validate` and `attach`. Use `-` to read stdin.
- `--job` and `--receipt`: for `attach`, a sample a recorded generation job
  made, with the provider's receipt file. Core writes the sample's provenance
  from the job's review and the receipt, as `media import --job` does. The
  document's `sample` then carries no `generationProvenance`
  (`CORE_GENERATION_IMPORT_SOURCE_CONFLICT` otherwise).
- `--json`: print machine-readable JSON.

Behavior:

- Requires a current authoring project.
- Cast Voices are Cast Member-owned editorial voice references, not Cast Design
  JSON fields.
- `attach` copies the sample audio file into the Cast Member voice sample asset
  folder, registers a `cast_voice_sample` audio asset, and creates the Cast
  Voice record. The first attached voice becomes that Cast Member's default;
  Studio lets the user select another default in Cast Assets.
- `voiceIdentity` is optional bounded JSON owned by the provider Skill. A
  file-backed Seed Audio sample needs no extra identity; an ElevenLabs sample
  may carry `{"provider":"elevenlabs","voiceId":"<exact-id>"}`.
- `remove` discards the Cast Voice and linked
  sample asset metadata into Trash. The copied audio file remains in place until
  Empty Trash runs.
- Generic asset discard fails for Cast Voice sample assets. Remove the Cast
  Voice instead, then restore through `renku trash restore` if needed.
- Successful mutations emit Studio resource keys for the affected Cast Member
  asset rail and surface.

Input JSON shape:

```json
{
  "kind": "castVoiceFileAttachment",
  "castMemberId": "cast_ada",
  "name": "urban-normal",
  "purpose": "Normal speaking voice for dialogue and testing",
  "voiceIdentity": {
    "provider": "elevenlabs",
    "voiceId": "21m00Tcm4TlvDq8ikWAM"
  },
  "sample": {
    "sourceProjectRelativePath": "generated/ada-urban-normal.mp3",
    "title": "Ada urban normal voice sample",
    "generationProvenance": {
      "provider": "elevenlabs",
      "model": "voice-sample-audio",
      "mediaKind": "audio",
      "prompt": null,
      "request": { "voiceId": "21m00Tcm4TlvDq8ikWAM" }
    }
  }
}
```

## `renku cast arc`

Print the contract, validate, write, list and show Character Arcs for
`--project`, or for the current authoring project when omitted. Arcs are
written by the `screenplay-analyst` skill right after a Screenplay Analysis.

```bash
renku cast arc schema --json
renku cast arc validate --file <character-arcs-json> --json
renku cast arc write --file <character-arcs-json> --json
renku cast arc list --json
renku cast arc show --cast <cast-member-id> --json
```

- **`schema`** prints the JSON Schemas for the write document and for one
  arc.
- **`write`** replaces the complete set: listed Cast Members get their arc,
  and every other Cast Member's arc is cleared. Its report lists `written` and
  `cleared` Cast Member ids and emits Studio resource events.
- **`list` and `show`** report `freshness: "needsRefresh"` when the
  screenplay changed after the arcs were written.

Input JSON shape:

```json
{
  "kind": "characterArcs",
  "arcs": [
    {
      "castMemberId": "cast_edward",
      "arc": {
        "kind": "characterArc",
        "arcType": "flat",
        "startState": "Telling your life as a story is being yourself.",
        "endState": "Unchanged; his son carries the story on.",
        "ends": { "high": "Certain of his story", "low": "Lost without it" },
        "spine": {
          "want": { "text": "A life as big as he is.", "sceneIds": ["scene_35"] },
          "truthHeld": { "text": "Living your story is being yourself.", "sceneIds": ["scene_118"] }
        },
        "turningPoints": [
          { "sceneIds": ["scene_26"], "label": "Sees his death in the eye", "state": "Fear gone.", "position": 5 },
          { "sceneIds": ["scene_181"], "label": "Tell me how it happens", "state": "Scared and lost.", "position": -2, "characterSheetAssetFileId": "asset_file_sheet" }
        ]
      }
    }
  ]
}
```

**Rules:**

- **Arc types:** `arcType` is `positiveChange`, `flat`, `disillusionment`,
  `fall` or `corruption`.
- **Spine:**
  - `flat` arcs need `spine.truthHeld` and no `spine.falseBelief`;
  - every other arc type needs `spine.need` and `spine.falseBelief`.
- **Turning points:**
  - at least two;
  - in screenplay order by their first Scene, with the Scene ids inside one
    turning point also in order;
  - `position` is an integer from −5 to 5.
- **Character sheets:** `characterSheetAssetFileId` must name an available
  character sheet of the same Cast Member.
- **Failures:** they report `CHARACTER_ARC_INVALID` with every issue.

## `renku cast looks`, `renku cast wardrobe` and `renku cast casting`

Cast Looks, the wardrobe plan and casting rounds (ADR 0127). The same person
is one Cast Member at every age; each visible age or large physique change is
a Look covering a list of scenes. Commands act on `--project`, or on the
current authoring project without it.

```bash
renku cast looks show --cast <cast-member-id> --json
renku cast looks validate|write --file <cast-looks-plan-json> --json
renku cast wardrobe show --cast <cast-member-id> --json
renku cast wardrobe validate|write --file <cast-wardrobe-plan-json> --json
renku cast casting round create --file <casting-round-json> --json
renku cast casting round create --look <look-id> --json
renku cast casting round create --costume <costume-id> --json
renku cast casting show --look <look-id> --json
renku cast casting show --costume <costume-id> --json
renku cast casting candidate status --asset-file <asset-file-id> --status candidate|hidden --json
renku cast casting candidate status --asset-file <id> --asset-file <id> --status candidate|hidden --json
renku asset select --project <project> --target look:<look-id> --asset-file <casting-candidate-asset-file-id> --json
renku asset select --project <project> --target costume:<costume-id> --asset-file <character-sheet-asset-file-id> --json
```

- **`looks write`** replaces the Cast Member's Looks. A listed `id` keeps an
  existing Look (rename freely); an omitted Look is removed only when no
  costume or casting round depends on it (`CASTING_LOOK_IN_USE`). A scene
  belongs to at most one Look (`CASTING_LOOK_SCENE_CONFLICT`), and a Look
  cannot drop scenes its costumes still wear.
- **`wardrobe write`** replaces the Cast Member's costumes. Each costume
  belongs to one Look, its scenes are within that Look's scenes
  (`CASTING_COSTUME_SCENE_OUTSIDE_LOOK`), and a scene has one costume
  (`CASTING_COSTUME_SCENE_CONFLICT`). A costume with character sheet rounds
  keeps its Look (`CASTING_COSTUME_LOOK_CHANGE_HAS_SHEETS`). A removed
  costume's pick is cleared (`clearedSheetSelections`) and its sheet rounds
  are deleted; their sheets stay in Assets (`releasedSheetAssetFileIds`).
- **`casting round create`** records a confirmed round for a Look
  (`"subject": { "kind": "castLook", "id" }`) or a costume
  (`"subject": { "kind": "castCostume", "id" }`) before its images are
  generated. References must be active files of the same Cast Member
  (`CASTING_ROUND_REFERENCE_NOT_OWNED`), and a costume's Look must be cast
  (`CASTING_ROUND_LOOK_NOT_CAST`). Images are then imported into the round with
  `renku media import --purpose cast.casting-candidate|cast.character-sheet --target casting-round:<round-id> --casting-model <route-model-key>`,
  naming which round route made it (`CASTING_CANDIDATE_MODEL_INVALID` otherwise).
  Importing never selects.
- **`casting round create --look|--costume`** builds the round from the
  Project's casting defaults instead of a document: the Look's candidate
  models and counts (or the costume's character sheet models and counts), the
  image generation type's `maxConcurrentGenerations`, and the identity references the
  Casting round panel starts from (a costume's Look's cast candidate; none for
  a Look). `estimatedCost` prices one image of each route at the saved detail
  level from saved provider prices, through the linked Default Model List
  (`DEFAULT_MODELS004` before one is linked). The answer adds `detail`, the
  level to generate at. No saved models fail with `CASTING_ROUND_DEFAULTS_EMPTY`;
  saved models the list no longer offers fail with
  `CASTING_ROUND_DEFAULT_ROUTE_NOT_LISTED`, every one reported. Pass exactly
  one of `--file`, `--look` and `--costume` (`CLI174`); keep `--file` for
  rounds with other models or counts.
- **`casting show`** reads a Look's rounds (`--look`) or a costume's character
  sheet rounds (`--costume`); pass exactly one.
- **Casting** a Look selects one candidate of its own rounds with the
  `look:<id>` target; picking a costume's sheet selects one sheet of its own
  rounds with the `costume:<id>` target (`CORE_ASSET_SELECTION_INVALID`
  otherwise). `casting candidate status` hides or restores candidates and
  sheets alike. One `--asset-file` answers with its `candidate`; repeated
  `--asset-file` answers with `candidates`, in order. Every id is checked
  first and every unknown one is reported (`CASTING_CANDIDATE_NOT_FOUND`);
  then all change together, or none.
- Every issue in a document is reported together with stable `CASTING_`
  codes.

Input JSON shapes:

```json
{ "kind": "castLooksPlan", "castMemberId": "cast_sintel", "looks": [
  { "id": "cast_look_main", "name": "Young", "description": "About 16, slender and agile, 165 cm.", "sceneIds": ["scene_3", "scene_4"] },
  { "name": "Fifteen years later", "sceneIds": ["scene_1", "scene_13"] }
] }
```

```json
{ "kind": "castWardrobePlan", "castMemberId": "cast_sintel", "costumes": [
  { "name": "Young Ishtar survivor", "lookId": "cast_look_main", "wardrobe": ["Plain worn leather separates."], "continuityNotes": [], "sceneIds": ["scene_3", "scene_4"] }
] }
```

```json
{ "kind": "castingRoundCreate", "subject": { "kind": "castLook", "id": "cast_look_main" },
  "routes": [{ "provider": "fal-ai", "model": { "key": "<model-guide-key>", "name": "<name>" }, "count": 4 }],
  "maxConcurrentGenerations": 4, "referenceAssetFileIds": [], "estimatedCost": { "amount": 0.67, "currency": "USD" } }
```

## `renku cast design`

Read, validate, write, and activate durable Cast Design documents for one Cast
Member.

```bash
renku cast design context --cast <cast-member-id> --json
renku cast design list --cast <cast-member-id> --json
renku cast design show --active --cast <cast-member-id> --json
renku cast design show --design <cast-design-id> --json
renku cast design validate --file <cast-design-json> --json
renku cast design validate --file - --json
renku cast design write --file <cast-design-json> --json
renku cast design write --file - --json
renku cast design set-active --cast <cast-member-id> --design <cast-design-id> --json
```

Behavior:

- Requires a current authoring project and an existing Cast Member.
- `context` returns the Cast Member facts, screenplay appearances, active Cast
  Design when present, selected cast media, Production Lookbook summary,
  and media generation readiness.
- `validate` checks a tagged `kind: "castDesign"` document without writing.
- `write` creates a Cast Member-owned design history row and makes it active.
- `set-active` changes only the active Cast Design pointer.
- Unknown fields are rejected.
- Costume variants can be scoped to the project, a sequence, or a scene. They
  are authored design content, not standalone media targets.
- Voice casting notes live under Cast Design. Provider voice ids and generated
  audio samples live in Cast Voice records and are managed with
  `renku cast voice`.

## `renku location`

List, inspect, validate, and mutate Location facts for `--project`, or for the
current authoring project when omitted.

```bash
renku location list --json
renku location show <location-id> --json
renku location context --location <location-id> --json
renku location validate --file <location-operations-json> --json
renku location validate --file - --json
renku location apply --file <location-operations-json> --json
renku location apply --file <location-operations-json> --dry-run --json
renku location world generate --file <location-world-generation-json> --json
renku location world show --location <location-id> --json
```

Behavior:

- Requires a current authoring project.
- `context` returns the Location, scenes that use it, active Location Design
  summary, selected Location Sheet media, asset role counts, Production
  Lookbook summary, and generation readiness for `location.sheet`.
- `validate` checks a tagged `kind: "locationOperations"` document without
  writing.
- `apply` creates, updates, deletes, or moves Location facts through the
  canonical location authoring path.
- `world generate` validates either one temporary panorama path or two to eight
  temporary reconstruction image paths. Panorama input is sent directly with
  `is_pano: true`; multi-image input uses reconstruction without directional
  azimuths. Both preserve an authored prompt without provider recaptioning,
  download the full-resolution SPZ once, persist a Location-owned
  `location_world` Asset, and select it. Renku does not persist the provider's
  panorama asset.
- `world show` returns the Location and its currently selected World Asset.
- Location handles must stay unique across Cast Members and Locations.
- Delete operations fail when the Location is still referenced by the
  screenplay.
- Successful mutations emit Studio resource keys for location navigation and
  affected Location surfaces.

Panorama World input:

```json
{
  "kind": "locationWorldGeneration",
  "version": 1,
  "locationId": "location_...",
  "prompt": "Exact optional World prompt.",
  "source": {
    "kind": "panorama",
    "projectRelativePath": "tmp/media/location-world/example/panorama.png"
  }
}
```

Retained multi-image reconstruction input uses:

```json
{
  "kind": "locationWorldGeneration",
  "version": 1,
  "locationId": "location_...",
  "source": {
    "kind": "multiImage",
    "images": [
      { "projectRelativePath": "tmp/media/location-world/example/view-01.png" },
      { "projectRelativePath": "tmp/media/location-world/example/view-02.png" }
    ]
  }
}
```

Input JSON shape:

```json
{
  "kind": "locationOperations",
  "operations": [
    {
      "operation": "location.add",
      "location": {
        "key": "control-room",
        "handle": "control-room",
        "name": "Control Room",
        "timePeriod": "Late 1970s",
        "description": {
          "overview": "A cramped civic control room under budget pressure.",
          "spaceAndLayout": "Banks of consoles face one wall of monitors."
        }
      }
    }
  ]
}
```

New Locations use `key`, not `id`. Existing Locations use durable `id`.

`description` is a sectioned object, not a string. Each value is plain text,
and blank lines separate paragraphs. Studio owns the headings and their order.
An empty object is invalid; omit `description` instead. Unknown keys fail
with `PROJECT_DATA214`. Allowed keys:

| Subject | Keys |
|---|---|
| Cast Member | `overview`, `appearance`, `behavior`, `wardrobe`, `performance`, `sourceNotes` |
| Location | `overview`, `storyUse`, `spaceAndLayout`, `statesAndChanges`, `sourceNotes` |
| Prop | `overview`, `storyUse`, `formAndMaterials`, `statesAndContinuity`, `sourceNotes` |

`overview` is shown first, with no heading. `sourceNotes` is shown as a
footnote saying which Scenes the facts come from and which statements are
interpretation. The same `description` shape applies to `renku cast` and
`renku prop` operation files.

## `renku prop`

List, inspect, validate, and mutate ordered Prop facts for `--project`, or for
the current authoring project when omitted.

```bash
renku prop list --json
renku prop show <prop-id> --json
renku prop context --prop <prop-id> --json
renku prop validate --file <prop-operations-json> --json
renku prop apply --file <prop-operations-json> --dry-run --json
renku prop apply --file <prop-operations-json> --json
```

`kind: "propOperations"` documents add, update, delete, or move Props. Adds use
a request-local `key`; existing Props use their durable `id`. Handles are
unique across Cast Members, Locations, and Props. Delete fails while Prop
Assets or Prop Design history depends on the Prop.

## `renku production-design`

Read, validate, write, and activate durable production-design documents for
Locations and Props in `--project`, or in the current authoring project when
omitted.

```bash
renku production-design location context --location <location-id> --json
renku production-design location list --location <location-id> --json
renku production-design location show --active --location <location-id> --json
renku production-design location show --design <location-design-id> --json
renku production-design location validate --file <location-design-json> --json
renku production-design location write --file <location-design-json> --json
renku production-design location set-active --location <location-id> --design <location-design-id> --json
renku production-design prop context --prop <prop-id> --json
renku production-design prop list --prop <prop-id> --json
renku production-design prop show --active --prop <prop-id> --json
renku production-design prop show --design <prop-design-id> --json
renku production-design prop validate --file <prop-design-json> --json
renku production-design prop write --file <prop-design-json> --json
renku production-design prop set-active --prop <prop-id> --design <prop-design-id> --json
```

Behavior:

- Location Design is location-level production design: spatial thesis,
  architecture, set dressing, materials, atmosphere, recurring objects, continuity, and
  Location Sheet guidance in `locationSheetGuidance`.
- Prop Design is Prop-level production design: form, materials, construction,
  scale and handling, states, continuity, Prop Sheet guidance, and generation
  guidance.
- `context` commands return the relevant screenplay hierarchy, the Production
  Lookbook summary, active design summary when present, selected media, and
  downstream readiness signals.
- `validate` checks tagged `kind: "locationDesign"` documents without writing.
- `write` creates a history row and makes it active.
- `set-active` changes only the active pointer.
- Unknown fields are rejected.

## `renku screenplay status`

Inspect whether the current authoring project has screenplay data.

```bash
renku screenplay status --json
```

Behavior:

- Requires a current authoring project.
- Returns counts for opening elements, Sections (including Act/Sequence type
  counts), Scenes, Blocks, and references. An all-zero result is an empty
  Screenplay.
- Returns `sourceOwnership: renku|fdx`. Agents must check it before authoring:
  FDX ownership permits source refresh through `import-fdx` but blocks every
  generic Screenplay mutation, including organization and references.

Expected no-project failure:

- Error code: `PROJECT_DATA202`
- Suggestion: open an existing project with `renku project open <project-name>`,
  or create a new project with `renku create <project-name> --title <title>`.

## `renku screenplay show`

Show the current screenplay document, or the screenplay as plain text.

```bash
renku screenplay show --json
renku screenplay show --text [--scenes <first>-<last>] [--character <NAME>] [--outline] [--json]
```

Behavior:

- Requires a current authoring project.
- Fails with `PROJECT_DATA202` when no current authoring project is open.
- Prints the canonical Scene-first Screenplay with `opening`, `scenes`,
  optional `sections`, `structure`, and `references`.
- `--text` prints the screenplay as plain text, Scene by Scene in screenplay
  order, each heading led by its production number (`12. EXT. HARBOR - DAY`).
  The whole screenplay also prints its opening. With `--json` the answer is
  `{"text": "..."}`.
  - `--scenes` takes production numbers, `<first>-<last>` or one number, and
    keeps every Scene from the first to the last, numbered or not. A number
    that names no current Scene, or a reversed range, fails with
    `SCREENPLAY_SCENE_RANGE_INVALID`.
  - `--character` keeps the Scenes where the name, exactly as the screenplay
    writes it, speaks or appears as a whole word in a heading or action line.
    A name no Scene features fails with `SCREENPLAY_CHARACTER_NOT_FOUND`.
  - `--outline` prints only the numbered headings, one per line.
  - `--scenes`, `--character` and `--outline` without `--text` fail with
    `CLI_SCREENPLAY_TEXT_FLAGS_INVALID`.

## `renku screenplay create`

Create screenplay data for the current authoring project.

```bash
renku screenplay create --file <screenplay-json> --json
```

Options:

- `--file`: required JSON input file. Use `-` to read stdin.
- `--json`: print the create report as JSON.

Behavior:

- Requires a current authoring project.
- Fails with `SCREENPLAY_FDX_BACKED_READ_ONLY` when the Screenplay is backed by
  an FDX import.
- Creates the initial Screenplay only when its current aggregate is empty.
- Accepts a complete `opening`, `scenes`, `sections`, `structure`, and
  `references` object without a redundant `kind` envelope.
- References existing Cast Members, Locations, and Props through separate
  reference objects; it never creates Project subjects or requires handle
  tokens in screenplay text.
- Returns `generatedIdentities` for request-local keys and records a Screenplay
  revision.

## `renku screenplay import-fdx`

Import or refresh the supported semantic subset of a Final Draft XML screenplay.

```bash
renku screenplay import-fdx --file /absolute/path/to/script.fdx
renku screenplay import-fdx --file /absolute/path/to/script.fdx --json
```

Options:

- `--file`: required readable `.fdx` file path; stdin is not supported. In
  Renku Cloud the path names a Project file, such as the FDX the agent sent
  with `renku_upload` (`tmp/uploads/script.fdx`); a path with no file there
  fails with `CORE_PROJECT_FILE_NOT_FOUND`.
- `--json`: return retained source IDs, SHA-256, counts, resource keys, and
  character-cue/Scene-heading/tag candidates.

Behavior:

- An empty Renku-owned Screenplay performs the initial import. An existing
  FDX-backed Screenplay performs an unchanged check or refresh. A populated
  Renku-authored Screenplay cannot be converted.
- Hashes and retains the exact source as the Project-owned
  `screenplay_source` Asset at
  `screenplay/<safe-source-basename>[-<collision-number>].fdx`.
- Imports opening text, Scenes, supported text blocks, complete Dialogue and
  Parentheticals, cue extensions, Dual Dialogue, and optional Scene numbers.
- Always creates a flat source-ordered Scene list. Final Draft New Act, End of
  Act, Sequence, Summary, Outline, Note, ScriptNote, and editor metadata remain
  only in the retained source and never create Renku Sections.
- Preserves exact supported FDX Scene numbers without inventing missing values.
- Makes the imported Screenplay read-only to Renku Screenplay authoring
  commands. Downstream production workflows remain available.
- Creates no Cast Member, Location, Prop, or identity binding. Report
  candidates are evidence for later user/agent reconciliation.
- Fails atomically on malformed/unsafe XML, unsupported visible screenplay
  content, invalid dialogue, a destination conflict, or persistence
  failure.
- Returns `status: imported`, `refreshed`, or `unchanged`. An unchanged source
  writes nothing. Every valid changed source is accepted automatically; an
  equal canonical projection updates only retained-source state, while a
  canonical change replaces the complete aggregate and creates one revision.
- Has no partial merge, FDX export, or Renku-to-FDX conversion mode.

Formatting, ScriptNotes, Title Page layout, revision presentation, pagination,
and editor state remain only in the retained source. They are intentionally not
reported as omissions. See
[`screenplay-fdx-import.md`](../architecture/screenplay-fdx-import.md) for the
exact supported subset.

## `renku screenplay fdx update`

Put an updated Final Draft export in place of the project's External
screenplay file, `screenplay/edit/script.fdx`, as exporting from Final Draft
into the project folder does. In Renku Cloud the edited file is uploaded first
and then put in place with this command, or uploaded in Studio's External
screenplay dialog.

```bash
renku screenplay fdx update --source <fdx-path> --json
```

- `--source`: required path to the edited `.fdx` file; it must parse as a
  supported FDX screenplay, at most 10 MiB. In Renku Cloud the path names the
  Project file the edited export was uploaded to, such as
  `tmp/uploads/script.fdx`.
- Works only for an FDX-backed Screenplay. The screenplay itself does not
  change: the person reviews and applies the update in Studio, as for a file
  exported from Final Draft.
- Returns `exportPath`, the file's `sourceSha256`, `state` (`pending` when it
  differs from the accepted screenplay, `current` when it is the same) and
  `nextStep`.

## `renku screenplay supporting-material import`

Import one opaque source file for later screenplay, Cast Member, Location, or
Prop authoring. Import itself does not change the Screenplay.

```bash
renku screenplay supporting-material import \
  --file /absolute/path/to/research.pdf \
  --json
```

Options:

- `--file`: required path to any readable regular file. In Renku Cloud the
  path names a Project file, such as one the agent sent with `renku_upload`.
- `--project`: optional Project name; otherwise the current Project is used.
- `--json`: return the typed Project-owned Asset and exact retained path.

Behavior:

- Works in every Renku Project, whether its Screenplay is empty,
  Renku-authored, or FDX-backed.
- Applies no extension, MIME, media-format, content, or byte-size allowlist.
- Stores exact bytes as a `screenplay_supporting_material` Asset with neutral
  media kind `file`, role `source`, and `application/octet-stream` MIME type
  under `screenplay/`.
- Preserves recognized and unknown extensions. An extensionless source is
  retained with `.bin`.
- Returns `imported` for a new byte identity and `unchanged` when an active
  exact-byte Asset already exists. Same-name changed bytes allocate `-2`, `-3`,
  and so on as a new immutable Asset.
- Does not parse, summarize, index, update descriptions, mutate screenplay
  content, or supply raw source files to downstream generation and planning
  contexts.

List active imports with the existing Asset command:

```bash
renku asset list \
  --project <project-name> \
  --owner project \
  --type screenplay_supporting_material \
  --limit 200 \
  --json
```

Asset listing is paginated. When `nextCursor` is not `null`, repeat the same
command with `--cursor <nextCursor>` and accumulate `items` until the response
returns `nextCursor: null`. Reading every active supporting-material source
requires exhausting all pages.

## `renku screenplay apply`

Apply focused screenplay operations.

```bash
renku screenplay apply --file <operations-json> --json
```

Options:

- `--file`: required JSON input file. Use `-` to read stdin.
- `--json`: print the operation report as JSON.

Behavior:

- Requires a current authoring project.
- Fails with `SCREENPLAY_FDX_BACKED_READ_ONLY` when the Screenplay is backed by
  an FDX import.
- Applies the closed `opening.replace`, `scene.*`, `section.*`, and
  `reference.*` operation union atomically.
- Scene and Section add operations use request-local keys plus explicit
  structure-entry keys. Incremental placement uses optional `parentSection`
  and exactly one of `at`, `beforeEntry`, or `afterEntry`.
- Does not create, update, delete, or move Cast Members, Locations, or Props.
- Validates the final Screenplay and writes one revision history row only after
  the complete batch succeeds.

## `renku screenplay revision`

List, read, and restore durable screenplay revision history.

```bash
renku screenplay revision list --json
renku screenplay revision show --revision <revision-id> --json
renku screenplay revision restore --revision <revision-id> --json
```

Options:

- `--revision`: required for `show` and `restore`.
- `--json`: print machine-readable JSON.

Behavior:

- `list` returns revision summaries ordered newest first.
- `show` returns one stored screenplay revision document.
- `restore` replaces the current screenplay with the stored revision, records a
  new revision history row for the restore operation, and reports shot-list
  impact details for scenes whose narrative changed.
- `restore` fails with `SCREENPLAY_FDX_BACKED_READ_ONLY` when the Screenplay is
  backed by an FDX import. Listing and reading revisions remain available.

## `renku screenplay analyze`

Read, validate, write, and activate durable Screenplay Analysis documents.

```bash
renku screenplay analyze context --json
renku screenplay analyze context --scenes <first>-<last> --json
renku screenplay analyze list --json
renku screenplay analyze show --active --json
renku screenplay analyze show --active --scenes <first>-<last> --json
renku screenplay analyze show --analysis <analysis-id> --json
renku screenplay analyze validate --file <analysis-json> --json
renku screenplay analyze validate --file - --json
renku screenplay analyze write --file <analysis-json> --json
renku screenplay analyze write --file - --json
renku screenplay analyze set-active --analysis <analysis-id> --json
```

Options:

- `--file`: required for `validate` and `write`. Use `-` to read stdin.
- `--analysis`: required for `show` by id and `set-active`.
- `--active`: shows the active analysis. Returns `analysis: null` when no
  active analysis exists.
- `--scenes`: production numbers, `<first>-<last>` or one number. For
  `context` it limits `screenplay.scenes`; for `show` it limits
  `sceneAnalyses`, and the Act segments and Scene groups to those holding a
  Scene of the range, each listing only those Scenes. The story line, key
  beats, audience questions and suggested Scenes stay whole.
- `--json`: print machine-readable JSON.

Behavior:

- Requires a current authoring project and existing screenplay data.
- `context` returns `analysisMethod`, direct Project story metadata, opening content, canonical
  ordered Scenes and stable Blocks, Cast Member/Location/Prop references,
  and the active analysis summary.
- `validate` checks a hierarchy-independent Screenplay Analysis without
  writing. A valid analysis answers with `valid`, `warnings`, `project` and
  `resourceKeys` only; an invalid one fails with every issue.
- `write` creates a new analysis history row and makes it active.
- Zero source Acts use analysis-owned three-act segments. Every FDX-backed
  Screenplay takes this flat path; retained Final Draft planning markers are not
  analysis context. Exactly three canonical Renku-authored Acts must be
  reflected by those segments; boundary criticism belongs in critique
  suggestions. Any other positive Act count is rejected before model work with
  `SCREENPLAY_ANALYSIS_THREE_ACT_UNSUPPORTED`.
- Read responses compute `freshness` from existing Screenplay revision and
  analysis timestamps. `needsRefresh` keeps the analysis readable and uses the
  help text “Screenplay changed since this analysis.”
- `set-active` changes only the active analysis pointer.
- `write` and `set-active` append Studio resource-change events for
  `surface:story-arc`, `screenplay-analysis`, and the specific analysis id.
- The command uses US spelling only: `analyze`. There is no `analyse` alias.

Input JSON shape:

```json
{
  "structureModel": "threeAct",
  "title": "Three-act screenplay analysis",
  "summary": "Short critique summary.",
  "storyLine": {
    "castMemberId": "will-bloom",
    "centralValue": "Will knowing his father",
    "levelNames": {
      "good": "understanding his father",
      "bad": "weary distance",
      "worse": "estrangement",
      "worst": "losing him a stranger"
    },
    "startLevel": "good"
  },
  "actSegments": [],
  "keyBeats": [],
  "sceneGroups": [],
  "sceneAnalyses": [
    {
      "sceneId": "scene_176",
      "synopsis": "Josephine tells Will that Edward had a stroke.",
      "turn": {
        "valueAtStake": "hope of recovery",
        "before": "positive",
        "after": "negative",
        "reason": "Edward will not come back to how he was."
      },
      "storyLineLevel": "worst",
      "critique": { "summary": "", "evidence": [], "suggestions": [] }
    }
  ],
  "audienceQuestions": [
    {
      "key": "know-his-father",
      "question": "Will Will ever really know who his father is?",
      "isMain": true,
      "raisedInSceneId": "scene_010",
      "answeredInSceneId": "scene_193",
      "answer": "Yes: Will tells the last story himself."
    }
  ],
  "suggestedScenes": []
}
```

Each Scene analysis records its `turn`: the value at stake, its charge
`before` and `after` the Scene (`positive` or `negative`; the same charge
means nothing changes) and why. `storyLineLevel` is the story line's level
after the Scene (`good`, `bad`, `worse` or `worst`). `conflict` is optional.
Read responses add `timeline`, which Core builds from the analysis and the
screenplay's measured length; see [ADR 0147](../decisions/0147-story-arc-from-turns-and-questions.md).

Validation rules:

These current-context rules apply to `validate` and `write`. `list` and `show`
validate stored Analysis schema without requiring its historical Scene ids or
order to match the current Screenplay.

- The current v1 structure model is `threeAct`.
- Three-act documents contain exactly three `actSegments` with
  roles `actOne`, `actTwo`, and `actThree`. Their Scene ids partition every
  current Scene exactly once in canonical order and never store screenplay
  Section ids. With exactly three source Acts, each segment must match the
  source Act's returned Scene membership.
- `storyLine.castMemberId` must name a current Cast Member.
- `audienceQuestions` keys are unique and at least one question has
  `isMain: true`. `raisedInSceneId` and `answeredInSceneId` name current
  Scenes, a question is never answered before the Scene that raises it, and
  `answer` is given exactly when `answeredInSceneId` is.
- `keyBeats` contains every accepted role exactly once; `sceneId` is optional
  for a missing or weak beat.
- `sceneAnalyses` contains every current Scene exactly once in order. Optional
  `sceneGroups` form another complete ordered Scene partition.
- Suggested Scenes are critique only, use exactly one current Scene anchor,
  and do not create Scene rows.
- Unknown fields are rejected for this agent-authored JSON format.

## `renku screenplay beats`

Read, validate, create, reset, revise, and activate durable Scene Beats
revisions for one Scene.

```bash
renku screenplay beats context --scene <scene-id> --json
renku screenplay beats context --scene <scene-id> --scene <scene-id> --json
renku screenplay beats context --scene <scene-id> --include-visual-references --json
renku screenplay beats list --scene <scene-id> --json
renku screenplay beats show --active --scene <scene-id> --json
renku screenplay beats show --revision <revision-id> --json
renku screenplay beats validate --file <scene-beats-json> --json
renku screenplay beats create --file <scene-beats-json> --json
renku screenplay beats reset --file <scene-beats-json> --json
renku screenplay beats validate-operations --file <operations-json> --json
renku screenplay beats apply --file <operations-json> [--dry-run] --json
renku screenplay beats storyboard status --scene <scene-id> --revision <revision-id> --json
renku screenplay beats storyboard status --scene <scene-id> --scene <scene-id> --json
renku screenplay beats set-active --scene <scene-id> --revision <revision-id> --json
```

`context` and `storyboard status` take repeated `--scene`. One `--scene`
answers with that Scene's report; several answer `{"scenes": [...]}`, in the
order given, read in one project session. Every id that is not a current Scene
is reported together. `storyboard status` reads `--revision` for one Scene, and
each Scene's active revision when `--revision` is not given; `--revision` with
several Scenes fails with `CLI_STORYBOARD_STATUS_REVISION_INVALID`. Other
commands take one `--scene` (`CLI154` when repeated).

`create` requires no existing revision. `reset` requires an active revision and
creates a fresh active revision whose new Core-authored Beat ids and numbers
start at `1..N`. Neither operation deletes history. `set-active` changes only
the active revision pointer, so selecting an earlier or later revision is the
restore workflow.

Input JSON contains `sceneId` and ordered creative Beat inputs. Callers do not
provide Beat ids or numbers:

```json
{
  "sceneId": "scene_control_room",
  "beats": [
    {
      "title": "The room is empty",
      "description": "Ada enters expecting the night operator and finds the consoles abandoned.",
      "narrativeDevelopment": "Expectation gives way to unease.",
      "narrativePurpose": "Establish the absence that forces Ada to investigate.",
      "castMemberIds": ["cast_ada"],
      "locationIds": ["location_control_room"],
      "propIds": ["prop_status_key"],
      "screenplayBlockIds": ["screenplay_block_entry"]
    }
  ]
}
```

Focused operations carry an exact `baseRevisionId`. Inserted Beats also omit
ids and numbers; Core allocates both. Updates preserve id and number, deletes
carry the retired number forward in the derived revision's reservation set,
and `activate` controls whether the new immutable revision becomes active.

Current-context mismatches in Screenplay Block, Cast Member, Location, and Prop
ids are warnings. Stored revisions remain readable after upstream context
changes. Creative Beat text remains opaque and must not carry camera, framing,
lens, movement, coverage, generated-image, or production-logistics contracts.
Obvious absolute Unix or Windows filesystem paths in those reference-id arrays
are invalid; Renku does not rewrite them into ids.

## `renku screenplay structure`, `section`, and `scene`

Read canonical Scene order, optional organization, or one focused value.

```bash
renku screenplay structure --json
renku screenplay section show <section-id> --json
renku screenplay scene show <scene-id> --json
```

Behavior:

- `structure` returns the complete Screenplay plus canonical ordered Scene ids.
- `section show` returns one Act/Sequence Section, its direct structure entries,
  and the ordered Scene ids inside that subtree.
- `scene show` returns one Scene and its exact Screenplay references.
- Scenes are canonical and need no Section ancestry. Acts and Sequences are
  optional non-owning organization.

## `renku screenplay scene-number`

List current Production Scene Numbers, resolve a user-facing number to its
durable Scene id, or renumber every Scene 1 to N in screenplay order.

```bash
renku screenplay scene-number list --json
renku screenplay scene-number resolve --number 22A --json
renku screenplay scene-number renumber --json
renku screenplay scene-number renumber --force --json
```

Options:

- `--number`: required for `scene-number resolve`. The exact non-empty authored
  value is used; it is not normalized or treated as identity.
- `--force`: for `scene-number renumber`, renumber even when Scenes that would
  change already have Scene Beats or an active Shot Plan.

Behavior:

- Requires a current authoring project.
- List output follows current screenplay order and includes each authored
  production number, durable Scene id, heading, and optional title.
- Resolution returns the same three references for one current Scene.
- Production numbers live directly on current Scenes; there is no separate
  reservation or omitted-number registry.
- `screenplay scene show` and all `--scene` options use durable Scene ids.
- `scene-number renumber` releases every earlier number, so deleted Scenes'
  numbers can be used again (ADR 0146). It reports each change and is all or
  nothing. When any Scene that would change has Scene Beats or an active Shot
  Plan, it changes nothing, returns `applied: false` with one
  `SCREENPLAY_SCENE_RENUMBER_HAS_PRODUCTION_WORK` warning listing those Scenes,
  and exits 1; run it again with `--force` to renumber every Scene. Beats and
  Shot Plans stay attached because they use Scene ids. To undo a renumber,
  restore the Screenplay revision saved before it. FDX-backed Screenplays
  cannot be renumbered.

## `renku info show`

Show project information.

```bash
renku info show --project <project-name>
renku info show --project <project-name> --json
```

Options:

- `--project`: explicit project name. If omitted, the command uses the current
  authoring project.

Behavior:

- Shows immutable `projectName`, durable `id`, title, aspect ratio, all direct
  story/development fields, and languages. There is no nested identity or
  duplicate Screenplay metadata object.
- Where Renku bundles the skills (`RENKU_SKILLS_ROOT`, set in Renku Cloud),
  also shows `bundledSkills`: the studio-skills `commit` and its release `tag`,
  `null` when that commit is not a release; `latestRelease`, the newest
  release merged into that commit; and `requiredRelease`, the oldest Renku
  Cloud plugin release that still works with this Renku (each a `vX.Y.Z` tag
  or `null`). A missing or invalid
  `SKILLS_RELEASE.json` beside the skills fails with
  `CORE_SKILLS_RELEASE_INVALID`.
- If `--project` is omitted and no current authoring project is open, fails
  with `PROJECT_DATA202`.

## `renku info set`

Update project information fields.

```bash
renku info set --project <project-name> --title <title>
renku info set --project <project-name> --logline <text> --synopsis <text>
renku info set --project <project-name> --premise <text> --target-runtime-minutes 112 --themes responsibility,craft
renku info set --project <project-name> --aspect-ratio 16:9 --json
```

Options:

- `--project`: explicit project name. If omitted, the command uses the current
  authoring project.
- `--title`: set the title.
- `--aspect-ratio`: set the aspect ratio.
- `--logline`: set the logline.
- `--synopsis`: set the synopsis.
- Story/development flags also include `--premise`, `--intended-audience`,
  `--format`, `--target-runtime-minutes`, `--primary-genre`,
  `--secondary-genres`, `--tones`, `--content-rating-intent`,
  `--creative-boundaries`, `--central-conflict`, `--dramatic-question`,
  `--themes`, `--historical-basis`, `--dramatized-elements`,
  `--screenplay-draft-status`, `--research-sources`, `--assumptions`,
  `--open-questions`, and `--next-steps`. List values are comma-separated.

Behavior:

- Requires at least one field flag.
- Appends Studio refresh and focus events after a successful mutation.

## `renku info clear`

Clear optional project information fields.

```bash
renku info clear --project <project-name> --logline
renku info clear --project <project-name> --synopsis clear --json
```

Options:

- `--project`: explicit project name. If omitted, the command uses the current
  authoring project.
- `--aspect-ratio`: clear the aspect ratio.
- `--logline`: clear the logline.
- `--synopsis`: clear the synopsis.
- Every optional direct Project story/development flag accepted by `set` can be
  cleared; the supplied flag value is ignored by the clear command.

Behavior:

- Requires at least one clearable field flag.
- Does not clear the required title.

## `renku info language`

Add, update, remove, or set the base language for project information.

```bash
renku info language add <locale-tag> --project <project-name> --display-name <name>
renku info language update <locale-tag> --project <project-name> --display-name <name>
renku info language remove <locale-tag> --project <project-name>
renku info language set-base <locale-tag> --project <project-name>
```

Options:

- `--display-name`: human-readable language label for add/update.
- `--base`: mark the language as base when adding or updating.
- `--audio`, `--no-audio`: set audio support.
- `--subtitles`, `--no-subtitles`: set subtitle support.
- `--json`: print the updated project information as JSON.

Behavior:

- Uses the current authoring project when `--project` is omitted.
- Appends Studio refresh and focus events after a successful mutation.

## `renku inspiration`

Manage Visual Language Inspiration folders for the current authoring project.

```bash
renku inspiration list --json
renku inspiration create --name <name> --json
renku inspiration show --folder <folder-id> --json
renku inspiration rename --folder <folder-id> --name <name> --json
renku inspiration reorder --file <folder-order-json> --json
renku inspiration discard --folder <folder-id> --json
```

Options:

- `--project`: optional explicit project name. If omitted, the command uses the
  current authoring project.
- `--folder`: Inspiration folder ID for commands that target one folder.
- `--name`: folder name for create and rename.
- `--file`: JSON file for reorder. The file may be either an array of folder IDs
  or an object with `folderIds`.

Behavior:

- `show` returns folder metadata, the project-relative folder path, the absolute
  folder path for agent filesystem inspection, any existing analysis, and
  Studio resource keys.
- Renku does not return per-image listings from this CLI surface. Agents should
  inspect folder files with normal filesystem commands such as `cd`, `ls`, and
  `find`.
- Inspiration images are not registered as assets or tracked as per-image
  SQLite rows.

## `renku inspiration analysis`

Validate, write, and show schema-validated Inspiration Analysis JSON.

```bash
renku inspiration analysis show --folder <folder-id> --json
renku inspiration analysis validate --folder <folder-id> --file <analysis-json> --json
renku inspiration analysis write --folder <folder-id> --file <analysis-json> --json
renku inspiration analysis validate --folder <folder-id> --file - --json
renku inspiration analysis write --folder <folder-id> --file - --json
```

Input JSON:

```json
{
  "kind": "inspirationAnalysis",
  "analysis": {
    "thesis": {
      "statement": "Visual-language thesis.",
      "principles": ["Repeatable cinematography principle."],
      "imageFiles": ["frame-001.png"]
    },
    "palette": {
      "description": "Muted blues with restrained practical warmth.",
      "colors": [
        {
          "hex": "#334455",
          "name": "Siege steel",
          "meaning": "Controlled pressure and distance."
        }
      ],
      "observations": [
        {
          "text": "Cool shadows dominate the frame.",
          "imageFiles": ["frame-001.png"]
        }
      ]
    },
    "toneMood": {
      "tone": "controlled dread",
      "moodTags": ["restrained"],
      "description": "Low saturation and soft contrast keep the images subdued.",
      "imageFiles": ["frame-001.png"]
    },
    "composition": {
      "description": "Frames use stillness and negative space as pressure.",
      "patterns": [
        {
          "name": "Centered pressure",
          "description": "Subjects hold center while empty space bears down.",
          "imageFiles": ["frame-001.png"]
        }
      ]
    },
    "lighting": {
      "description": "Light is motivated, directional, and quick to fall off.",
      "patterns": [
        {
          "name": "Practical falloff",
          "description": "Faces fall away quickly from practical sources.",
          "imageFiles": ["frame-001.png"]
        }
      ]
    },
    "texture": {
      "description": "Surfaces feel tactile and worn.",
      "observations": [
        {
          "text": "Fine grain supports worn metal and stone.",
          "imageFiles": ["frame-001.png"]
        }
      ]
    },
    "inspiredBy": {
      "description": "Visual lineage is treated as affinity, not confirmed influence.",
      "items": [
        {
          "category": "cinematographer",
          "name": "Roger Deakins",
          "confidence": "medium",
          "why": "Disciplined contrast and negative space are visible affinities.",
          "imageFiles": ["frame-001.png"]
        }
      ]
    }
  }
}
```

Behavior:

- The input must be a tagged `kind: "inspirationAnalysis"` document with all
  required analysis sections.
- `imageFiles` values are folder-local filenames only.
- Validation checks referenced filenames against files in the Inspiration
  folder, but Renku still does not store per-image rows.
- `write` appends Studio resource refresh events after a successful mutation.
- The old `renku visual-language inspiration ...` command surface is not kept
  as a compatibility alias.

## `renku lookbook`

Manage Visual Language Lookbooks for the current authoring project.

```bash
renku lookbook show --kind production --json
renku lookbook show --kind storyboard --json
renku lookbook validate --file <lookbook-json> --json
renku lookbook apply --file <lookbook-json> --json
```

Production Lookbook input JSON:

```json
{
  "kind": "productionLookbook",
  "productionLookbook": {
    "name": "Project visual language",
    "thesis": {
      "statement": "Project visual-language thesis.",
      "principles": ["Repeatable visual principle."]
    },
    "palette": {
      "description": "How color works in this movie.",
      "colors": [
        {
          "hex": "#39FF75",
          "name": "Acid tenderness",
          "meaning": "Care that has become unstable."
        }
      ],
      "observations": [{ "text": "Green should feel alive, not decorative." }]
    },
    "toneMood": {
      "tone": "surgical intimacy",
      "moodTags": ["charged", "bodily"],
      "description": "Clean surfaces feel too bright and too close."
    },
    "composition": {
      "description": "Overall composition strategy.",
      "patterns": [
        {
          "name": "Clinical symmetry",
          "description": "Use centered frames when a body becomes an argument."
        }
      ]
    },
    "lighting": {
      "description": "Overall lighting strategy.",
      "patterns": [
        {
          "name": "Contaminated practicals",
          "description": "Let green sources corrupt clean environments."
        }
      ]
    },
    "texture": {
      "description": "Surface, grain, and material strategy.",
      "observations": [{ "text": "Clean rooms should feel biological." }]
    },
    "camera": {
      "description": "Movement, motion, and framing strategy.",
      "movement": [
        {
          "name": "Controlled drift",
          "description": "Move slowly when unease merges with desire."
        }
      ],
      "motion": [
        {
          "name": "Sudden rupture",
          "description": "Reserve abrupt motion for collapse."
        }
      ],
      "framing": [
        {
          "name": "Body as diagram",
          "description": "Frame bodies like evidence without losing empathy."
        }
      ]
    }
  },
  "sourceInspirationFolderIds": ["inspiration_folder_abc"]
}
```

Storyboard Lookbook input JSON:

```json
{
  "kind": "storyboardLookbook",
  "storyboardLookbook": {
    "name": "Naturalistic storyboard language",
    "styleBrief": { "text": "Naturalistic full-color story visualization." },
    "lineAndFinish": { "text": "Continuous tonal forms without visible linework." },
    "valueAndAccent": { "text": "Restrained contrast with selective color emphasis." },
    "guardrails": { "text": "Keep action and geography immediately legible." }
  },
  "sourceInspirationFolderIds": []
}
```

Behavior:

- The input must be a tagged `kind: "productionLookbook"` or
  `kind: "storyboardLookbook"` document with all required sections for that
  role.
- `apply` creates an absent role or updates its existing durable row without
  changing the Lookbook id.
- `sourceInspirationFolderIds` is optional. When present on apply,
  every folder id must exist and duplicates are rejected.
- Lookbook JSON must not contain `imageFiles`; generated examples are attached
  through Lookbook image commands.
- Production and Storyboard are fixed project roles. There is no list,
  selection command, or Storyboard-to-Production source pointer.
- The old `renku visual-language lookbook ...` command surface is not kept as a
  compatibility alias.

## `renku lookbook image`

Edit generated or imported Lookbook image placement and lifecycle.

```bash
renku lookbook image set-placement --image <lookbook-image-id> --sections camera,texture --json
renku lookbook image set-placement --image <lookbook-image-id> --sections camera --anchor <lookbook-point-id> --json
renku lookbook image set-placement --image <lookbook-image-id> --sections thesis,texture --anchor <texture-point-id> --json
renku lookbook image discard --image <lookbook-image-id> --json
```

Behavior:

- `--image` is always a Lookbook image id.
- Use `image set-placement` to retag or anchor an existing image. Do not discard
  and re-import an image just to change its Lookbook section or point placement.
- `--anchor` pins the section that owns the point id. Additional `--sections`
  values remain section-level placements, so `--sections thesis,texture
  --anchor texture-cannon-material-states` shows the same image under Thesis
  and beside that Texture point.
- `thesis` is a single-image Production Lookbook slot. Importing or placing another
  image with `--sections thesis` replaces the previous Thesis placement without
  discarding the previous image or removing its other placements.
- Other Production section and point placements append images until the placement
  slot has 10 images. Move or discard an existing Lookbook image before adding
  another image to a full slot.
- `thesis` and `toneMood` have no point ids; tag them with `--sections` only.
- `image discard` is only for intentional removal from the Lookbook.
- Valid section keys are `thesis`, `palette`, `toneMood`, `composition`,
  `lighting`, `texture`, and `camera`.
- Section placement is stored in `lookbook_image_section`, not in Lookbook JSON.
- Use `renku media import --purpose lookbook.image` to attach a new generated,
  uploaded, or downloaded file to a Lookbook. Add `--select` when that same
  accepted intent should also make it the Lookbook's canonical image.
- To choose an existing candidate, use `renku asset list --owner
  lookbook:<lookbook-id>` followed by `renku asset select --target
  lookbook:<lookbook-id> --asset-file <asset-file-id>`. Use `asset clear-selection` to
  clear the canonical image.

## `renku lookbook inspiration`

Read or replace the durable source Inspiration folders for a Lookbook.

```bash
renku lookbook inspiration list --lookbook <lookbook-id> --json
renku lookbook inspiration set --lookbook <lookbook-id> --file <source-json> --json
```

Input JSON:

```json
{
  "kind": "lookbookSourceInspirations",
  "inspirationFolderIds": ["inspiration_folder_abc"]
}
```

Behavior:

- Source Inspiration relationships are ordered and durable.
- The CLI stores relationships only. It does not copy Inspiration analysis into
  the Lookbook.
- To inspect Inspiration images, use `renku inspiration show` to get the folder
  path, then use normal shell commands such as `find` or `ls`.

## `renku shot-plan`

Shot Plans are mutable Scene-owned camera plans. JSON authoring files are
temporary tagged inputs; SQLite remains the durable source of truth.

Read:

```bash
renku shot-plan list --scene <scene-id> --json
renku shot-plan show --shot-plan <shot-plan-id> --json
```

Create or update plan details:

```bash
renku shot-plan validate --file <shot-plan-create-or-update.json> --json
renku shot-plan create --file <shot-plan-create.json> --json
renku shot-plan update --shot-plan <shot-plan-id> --file <shot-plan-update.json> --json
renku shot-plan copy --shot-plan <shot-plan-id> --json
renku shot-plan delete --shot-plan <shot-plan-id> --json
```

Iterate one Shot:

```bash
renku shot-plan shot add --shot-plan <shot-plan-id> --file <shot.json> --json
renku shot-plan shot add --shot-plan <shot-plan-id> --file <shot.json> --placement start --json
renku shot-plan shot add --shot-plan <shot-plan-id> --file <shot.json> --placement before --shot <anchor-shot-id> --json
renku shot-plan shot update --shot-plan <shot-plan-id> --shot <shot-id> --file <shot.json> --json
renku shot-plan shot move --shot-plan <shot-plan-id> --shot <shot-id> --position <one-based-position> --json
renku shot-plan shot remove --shot-plan <shot-plan-id> --shot <shot-id> --json
```

`--position 1` means the first Shot. Core stores zero-based positions and
rejects negative, zero, fractional, and out-of-range requested positions.
For `shot add`, `--placement` accepts `start`, `end`, `before`, or `after`;
`before` and `after` require the anchor Shot id in `--shot`. Core allocates the
stable Shot number. Plan and Shot numbers are returned in read/mutation reports
and never come from JSON authoring documents.

Shot image selection remains explicit:

```bash
renku asset list --project <project> --owner shot:<shot-id> --json
renku asset select --project <project> --target shot:<shot-id> --asset-file <asset-file-id> --json
renku asset clear-selection --project <project> --target shot:<shot-id> --json
renku shot-plan shot image discard --shot-plan <plan-id> --shot <shot-id> --asset-file <asset-file-id> --json
```

Importing a `shot.image` candidate with `--select` persists import and selection
as one accepted intent. Use `asset select` only when choosing an existing
candidate. Discarding the selected candidate clears that Shot's selection.

Current document tags are `shotPlanCreate`, `shotPlanUpdate`, and `shot`. Shot
documents contain only `title`, exact Markdown `description`, and `brief`.
Brief subjects are Framing, Camera, Motion, Optics, Lighting, plus optional
positive `durationSeconds`. No document contains ids, position, status, media
paths, prompts, or provider settings.

`optics.focalLengthMm` is a positive numeric millimeter value without a unit
suffix in JSON. Optional `optics.depthOfField` accepts only `"shallow"` or
`"deep"`; `rack-focus` is a Motion value, not depth of field. Description,
Optics intent, focus target, and Lighting intent remain exact opaque strings.
Agents may use relevant Markdown sections, canonical screenplay `@handle`
references, and deliberate strong emphasis in descriptions, but the CLI and
Core do not interpret those creative conventions. Agent-authored
`optics.focusTarget` names one primary optical subject, plane, or distance;
shared deep-focus legibility belongs in `optics.intent`.

## `renku generation`

Read the complete current Core-owned Project briefing for one media purpose and
target before authoring a provider request:

```bash
renku generation context \
  --purpose <purpose> \
  --target <target>

renku generation context \
  --purpose scene.storyboard-sheet \
  --target scene:<scene-id> \
  --revision <scene-beats-revision-id> \
  --beat <beat-id> \
  --beat <beat-id>
```

Default context output uses labeled readable sections and a single complete Media
inventory. Add `--json` when parsing fields or constructing a request in code;
it returns the same Core facts. Choose the format for the next operation, without
routinely requesting both. Text is presentation, not a machine parsing contract.

Repeat `--target` to read several targets of one purpose in one command. The
answer is `{ contexts: [...] }`, one context per target in the order given; one
`--target` keeps the single context. `--revision` and `--beat` name one Scene,
so they take one `--target` (`CORE_MEDIA_GENERATION_CONTEXT_SCOPE_INVALID`
otherwise).

Repeat `--section <name>` to keep only some sections. Each context then holds
its envelope (`valid`, `project`, `purpose`, `target`, `warnings`) plus the
report keys of the chosen sections, and readable output shows only those
sections. `--list-sections` lists the names and the report keys each keeps; it
takes no other context flag.

```bash
renku generation context --list-sections --json

renku generation context \
  --purpose cast.profile \
  --target cast:<id> \
  --target cast:<id> \
  --section target-context \
  --section media \
  --json
```

| Section | Report keys |
| --- | --- |
| `workflow-policy` | `workflowPolicy` |
| `output-guidance` | `outputMediaKind`, `outputGuidance` |
| `target-context` | `targetContext` |
| `visual-language` | `visualLanguage` |
| `reference-suggestions` | `suggestedReferences` |
| `media` | `assetFiles` |
| `resource-keys` | `resourceKeys` |

Reference suggestions name each candidate's `assetFileId`; add `media` for the
candidates' titles and paths. An unknown name fails with
`CORE_MEDIA_GENERATION_CONTEXT_SECTION_UNKNOWN`, listing the valid names.

Examples of direct reading across workflows:

```bash
renku generation context --purpose cast.character-sheet --target costume:<id>
renku generation context --purpose cast.casting-candidate --target casting-round:<id>
renku generation context --purpose location.sheet --target location:<id>
renku generation context --purpose shot-plan.video-generation --target shot-plan:<id>
renku generation context --purpose shot-plan.dialogue-audio --target shot-plan:<id>
renku generation context --purpose image.edit --target assetFile:<id>
```

For JSON consumers, resolve candidate `assetFileId` directly in top-level `assetFiles`. Subjects use `assetFileIds`, Shots `imageAssetFileIds`, Lookbook
placements `assetFileId`, and voices `sampleAssetFileId`. Full documents remain present;
`activeDesignId` identifies the design, `lookbookId` identifies the target in
`visualLanguage`, and `shotId` identifies the target in the full Shot Plan.
Candidate roles, availability, display/workflow selection and dialogue ranges
remain separate relationship facts. Readable output also shows candidate title
and path for direct use. Other generation subcommand outputs are unchanged.

`workflowPolicy` resolves the purpose's generation type: `generationType`, `provider`,
`model` (null for the Skill recommendation, or `{ key, name }`),
`chooseRouteBeforeGenerating`, `askBeforeGenerating`, `concurrencyLimit` and
`enableProviderPromptExpansion`. `image.edit` uses the Image Editing generation type; every
other purpose uses the generation type of its output media kind.
`workflowPolicy.codexPluginInstalled` returns the verified installation flag from
`codex-plugin.json` beside the global config. Missing installation state means
false; invalid state uses `CONFIG017`.
`workflowPolicy.codexGenerationReviewDisplayMode` returns the effective global
`inline` or `fullscreen` preference, defaulting to `inline`.
Skills use trusted host context and the current Renku connection to select presentation.
Codex Desktop probes available panel capabilities; advertised support selects the
panel even without an installer record. An unavailable or failed probe, a missing
probe with installation recorded, or a failed handshake stops without opening
another review. Panel review never automatically delivers Studio Preview;
CLI/non-Codex sessions use it when "Ask Before Generating" is on. The CLI context
command makes no hosting-interface guesses.

The report contains current Project and target facts, workflow policy,
purpose-level output guidance, relevant Lookbooks and domain relationships, and
exact relationship-derived AssetFile suggestions. Suggestions are advisory and
non-exhaustive: they are not selection, priority, readiness, provider-field
assignment, or permission. Missing creative context returns warnings rather
than preventing a later generation. Invalid purpose/target identity, a revision
from another Scene, or Beats outside the requested revision fail with structured
diagnostics. `context` is read-only and emits no Studio mutation event.

The briefing omits prior `generationProvenance` envelopes from candidates and
all typed Asset positions, including exact edit sources and voice samples.
Current design text, media facts, and opaque voice identities remain intact.
For deliberate history inspection/reuse/debugging, capture `renku asset list
--project <name> --owner <owner> --json`, follow pagination if needed, and inspect
the exact Asset id locally. `renku cast voice show` retains specific voice
sample history. Do not fetch those recipes automatically for ordinary references.

Provider Skills write one temporary review document under
`tmp/operations/media-generation/`. The document contains only provider, model,
media kind, prompt, and opaque provider-native request JSON. Local project media
uses exact recursive
`{ "$file": "path", "mimeType": "...", "reviewLabel": "meaning", "promptMention": "exact token" }`
markers. `reviewLabel` is required for Renku review; `promptMention` is optional
and is never derived from media kind.

Inspect the selected provider/model's current raw input schema before authoring
its native request. `--output` atomically saves the same unmodified JSON:

```bash
renku generation schema show \
  --provider <provider> \
  --model <exact-provider-api-id> \
  --output tmp/scratch/current-input-schema.json \
  --json
```

This command supplies technical fields and constraints only. Retained model
prompt guides remain the editorial authority for writing an effective prompt.
The provider Skill's canonical model-guide key is not accepted as a substitute
for the exact provider API id.

`schema show`, `validate`, `estimate`, `prepare`, `preview show` and
`price show|record` need no provider key: they read the provider's public
catalog, or a schema or price recorded earlier. Only `execute` and `recover`
need the key (`PROVIDER_CREDENTIALS004` without it). When a provider serves a
route's schema or price only to key holders and none is recorded, the command
fails with `ENGINE_CATALOG_KEY_REQUIRED` and suggests recording one.

Record a schema read through the provider's own tools, such as its MCP
server's schema tool in Renku Cloud:

```bash
renku generation schema record \
  --provider <provider> \
  --model <exact-provider-api-id> \
  --file tmp/scratch/input-schema.json \
  --json
```

The file must hold a JSON Schema object (`ENGINE_METADATA_INVALID`
otherwise). The answer is `{ provider, model, schema }`. From then on it is the
route's schema for `schema show`, validation and estimates, for every
provider; it never expires, and recording again replaces it.

For example, a Pika image-to-video request first inspects the exact operation:

```bash
renku generation schema show \
  --provider pika \
  --model minimax/h3/image-to-video \
  --json
```

Its temporary review JSON keeps the provider-native field and annotated local
marker intact for Preview and provenance:

```json
{
  "provider": "pika",
  "model": "minimax/h3/image-to-video",
  "mediaKind": "video",
  "prompt": "Slow forward movement through soft changing light.",
  "request": {
    "prompt": "Slow forward movement through soft changing light.",
    "first_frame_image": {
      "$file": "tmp/scratch/first-frame.png",
      "mimeType": "image/png",
      "reviewLabel": "Reviewed opening frame"
    }
  }
}
```

The Pika Skill uses the current schema for all remaining native fields and values;
the CLI adds no Pika-specific command or request interpretation.

Prepare a single Engines request and deliver its Preview in one command:

```bash
renku generation prepare --file tmp/operations/media-generation/request.json --json
```

The command loads the request once, delegates provider validation to Engines,
projects that same document through Core, and delivers Preview to Studio.
It returns provider, model, media kind, `requestSha256`, the cost `estimate`,
reference diagnostics, and `studio.delivery`; the estimate is also shown in
Studio Preview. `studio.delivery` is `delivered` when a Studio tab is open on
the Project, and `waiting` when none is: the preview shows when a tab opens
the Project, and a later preview of the same document replaces it. Invalid
requests never open Preview; unavailable Studio
returns `CLI144` rather than readiness. It does not execute generation or wait
for confirmation. Skills retain the hash for Execute after normal confirmation.
Use standalone Validate when "Ask Before Generating" is off, and standalone
Preview for Codex or an ordered multi-request review.

Validate an Engines-owned provider request:

```bash
renku generation validate \\
  --file tmp/operations/media-generation/request.json \\
  --json
```

The result includes `requestSha256`, the SHA-256 digest of the exact file bytes
validated. Retain it for the prepared-request execution below.

`validate`, `estimate` and `prepare` take several request files by repeating
`--file`:

```bash
renku generation validate \
  --file tmp/operations/media-generation/candidate-1.json \
  --file tmp/operations/media-generation/candidate-2.json \
  --json
```

The answer is `{ results: [...] }`: one result per file, in the order given,
each naming its file as `review` beside that command's single answer. One
`--file` keeps the single answer. Every file is tried; when any fails, the
command fails once with `CLI_GENERATION_REQUESTS_FAILED` and one issue per
failing file, carrying that file's own error code, path (`files.<index>`) and
file. `prepare` with several files delivers every preview to Studio in one
notification and answers `{ results, studio: { delivery } }`; when any file
fails, it delivers nothing.

Show one or more review files in Studio in command-line order:

```bash
renku generation preview show \\
  --file tmp/operations/media-generation/first.json \\
  --file tmp/operations/media-generation/second.json \\
  --json
```

Preview accepts a `codex` review document. Each preview carries a cost estimate;
a `codex` document shows plan usage instead. It returns promptly after delivery and
never executes generation. Studio may update only the top-level prompt; the Skill
rereads the document and rebuilds provider-native request JSON conversationally.

Execute through the selected standalone Engines provider and download artifacts
under a Project-relative output directory:

```bash
renku generation execute \\
  --file tmp/operations/media-generation/request.json \\
  --output tmp/operations/media-generation/output \\
  --expected-request-sha256 <requestSha256-from-validation>
```

Recover a provider job when that provider supports stateless recovery:

```bash
renku generation recover \\
  --file tmp/operations/media-generation/request.json \\
  --request-id <provider-job-id> \\
  --output tmp/operations/media-generation/output
```

Validate, execute, and recover reject `codex`; Codex built-in image generation is
harness-gated and invoked directly by Media Producer. World Labs Location World
generation remains under `renku location world generate`.

Execute's optional `--expected-request-sha256` compares the file it loads before
provider work. A changed file stops with `CLI_GENERATION_REQUEST_CHANGED`; inspect
the edits and reprepare the native request before executing. The comparison is
not consent and does not replace Engines validation.

Execute/recover save exact provenance to `provenance-<uuid>.json` inside the output
directory before reporting success. Default output shows downloaded `artifacts`,
optional `requestId`, and the absolute `provenancePath`. Pass that file directly
to `media import --provenance`. `--json` includes those fields plus the complete
`provenance` object. A successful result requires no receipt extraction or
provider recovery. Provenance assembly, validation, or write failures identify
completed media, the provider request id when available, and any complete
temporary provenance file; they must not trigger another generation. Validation
failures retain Core diagnostics and do not publish invalid provenance.

Get the exact request a provider's own API or MCP server receives, for sending
it from another app, such as the provider's MCP server in Renku Cloud:

```bash
renku generation native-request \
  --file tmp/operations/media-generation/request.json \
  --expected-request-sha256 <requestSha256-from-validation> \
  [--file <review> --expected-request-sha256 <sha> …] \
  [--output tmp/operations/media-generation/native-requests.json] \
  --json
```

Each `--file` pairs, in order, with an `--expected-request-sha256`
(`CLI_NATIVE_REQUEST_REVIEWS_UNPAIRED` when the counts differ), and a review
changed since approval stops before anything is built. The answer is
`{ results: [{ review, provider, model, request }] }` in the order given;
`request` is the provider's own shape, the same object `execute` sends, with
the review's prompt in the route's prompt field when the request leaves it
out. In Renku Cloud every `$file` marker becomes a 24-hour link the provider
fetches the file from; the review document keeps its markers. Locally a
request with `$file` markers fails with
`CORE_PROVIDER_INPUT_LINKS_UNAVAILABLE`: use `execute`, which uploads them. A
provider that cannot build one fails with `ENGINE_NATIVE_REQUEST_UNSUPPORTED`.
`--output` writes `{ results }` to that file and answers with the path and
each result's `review`, `provider` and `model`. See the
[media generation reference](../architecture/reference/media-generation.md#native-requests).

Record provider jobs started from approved reviews outside Renku, list them,
and close one the provider failed:

```bash
renku generation job record --file tmp/operations/media-generation/jobs.json --json
renku generation job list [--unfinished] --json
renku generation job close --job <job-id> --reason failed|cancelled --json
```

The `generationJobs` document is:

```json
{ "jobs": [ { "review": "tmp/operations/media-generation/request.json",
              "expectedRequestSha256": "<requestSha256>",
              "providerJobId": "<the provider's job id>",
              "draftId": "<optional draft id>" } ] }
```

- `record` checks every job first (the review must still have the approved
  hash; one provider job is recorded once, `CORE_GENERATION_JOB_DUPLICATE`),
  reports every issue at once (`CORE_GENERATION_JOB_RECORD_INVALID`), and
  then writes all, or none. It answers `{ valid, jobs }`.
- A job is `submitted` until its first import, then `imported`; it keeps
  taking imports until it is `closed`. `list --unfinished` lists the
  `submitted` jobs, for a later session to finish. `close` refuses a closed
  job (`CORE_GENERATION_JOB_CLOSED`) and any reason other than `failed` or
  `cancelled` (`CORE_GENERATION_JOB_CLOSE_REASON_INVALID`).
- Import a job's media with `media import --job <job-id> --receipt <file>`
  (below).

Estimate one prepared request without delivering Preview, or one output of a
route at its defaults before any request exists (for example to compare
models in a chat casting round):

```bash
renku generation estimate --file tmp/operations/media-generation/request.json --json
renku generation estimate --provider <provider> --model <exact-provider-api-id> --json
```

The route form needs no Project; take the route from the provider's entry in
the Default Model List. A route that defaults to several outputs is still
priced for one, and `requestSha256` is null. Add `--detail lowest|mid|highest`
to price an image route at that detail level's native fields from the synced
Default Model List.

It returns Core's `GenerationCostEstimate`: `state` (`computed`,
`missingPrice`, `unpriced` or `hostPlanUsage`), `amountUsd` (null whenever no
amount is known, never 0 for a missing price), `basis`, `observedAt`,
`sourceUrl`, `notes` and `requestSha256`. Engines uses the saved price only: a
recorded price, else the provider's API price, reused for up to 30 days with
one quick refresh after that. Providers that quote exact settings (Pika,
Comfy Router, WaveSpeed) are asked first and their quote is saved the same way.
Codex built-in requests return `hostPlanUsage`. A failed estimate returns
`missingPrice` with the reason in `notes`; it never blocks generation.

Show or record the saved price of one route:

```bash
renku generation price show --provider <provider> --model <exact-provider-api-id> --json
renku generation price record --provider <provider> --model <exact-provider-api-id> --file tmp/scratch/price.json --json
```

`show` returns `{ provider, model, price }`, where `price` is null or
`{ price, ageHours }` for the price estimates use (`price.source.kind` is
`recorded` or `providerApi`). `record` stores an agent-researched `RoutePrice`
in the provider metadata cache; it does not expire, and recording again
replaces it:

```json
{
  "currency": "USD",
  "components": [{
    "unit": "second",
    "unitPriceUsd": 0.1,
    "quantity": { "kind": "field", "pointer": "/duration" },
    "tiers": [{ "when": { "/resolution": "1080p" }, "unitPriceUsd": 0.2 }]
  }],
  "source": { "kind": "recorded", "url": "https://provider.example/pricing", "observedAt": "2026-10-12T10:00:00Z" },
  "notes": []
}
```

Units are `request`, `image`, `megapixel`, `second`, `character` and `credit`;
quantities are `constant`, request `field` (JSON Pointer with optional default),
`characters` and `imageMegapixels` (a guessed image size times an optional
image count field). Engines validates the entry (`ENGINE_PRICE_INVALID`).

Tell Renku where the Skill's Default Model List is, for Studio Settings:

```bash
renku generation default-models link --file <media-producer>/references/default-models.json --json
```

`--file` may also be `skill:media-producer/references/default-models.json`,
the bundled skill's file (see [skill files](#skill-files)). Renku Cloud links
that file when it starts.

It needs no Project and no running Studio, validates the list
(`DEFAULT_MODELS001`), records its absolute path in
`default-model-list-source.json` in the Renku state directory, and returns
`{ file, changed }`; Renku keeps no copy and reads the file in place. A linked
file that has gone missing fails with `DEFAULT_MODELS003`.

List the provider and model choices of one generation type, for hosts that ask the user
without a panel (the Claude Code model question):

```bash
renku generation route options --project <name> --purpose <purpose> \
  --type <image|image-edit|video|audio> \
  --file <media-producer>/references/default-models.json \
  [--provider <id> --model <key>] --json
```

It links `--file` (a path or a `skill:` reference), and prints the Route
Chooser's data: `generationType`, `generationTypeLabel`,
`purpose`, `providers` (each `{ provider, label, available, reason, models:
[{ key, name, recommended }] }`; `reason` is `key-saved` or `key-missing`
locally, `through-ai-app` or `not-in-cloud` in Renku Cloud, and `built-in`
for Codex built-in, which is offered only when the AI app is Codex or not
known),
`preselected` (the `--provider`/`--model` suggestion when offered, then the
Project's saved choice when its provider is available here; otherwise `null`:
Renku picks no provider itself, the skill suggests one) and
`chooseRouteBeforeGenerating`. A purpose outside the generation type fails with
`ROUTE_CHOICE001`; a list provider this runtime does not know, with
`ROUTE_CHOICE002`.

There is no Spec, Run, approval token, freeze, or simulation command.

## `renku media import`

Attach an inspected Project-relative media file through its focused Core owner.
Generation and attachment remain separate.

For `shot-plan.video-generation`, optional `--previs-revision <revision-id>`
associates the take with an exact registered revision of the target Previs plan.
Copy the id from `renku shot-plan previs show`; Core never infers the latest
revision. This is weak source context, not Asset ownership or canonical selection.
Keep the id when the provider input is a derivative of that revision. `video.edit`
inherits the source Asset's revision context without an override flag.

General form:

```bash
renku media import \\
  --purpose <purpose> \\
  --target <target> \\
  --source <project-relative-path> \\
  --title <title> \\
  --summary <one-line-summary> \\
  --reference-name <name> \\
  --tag <tag> \\
  --provenance <media-generation-provenance-json> \\
  --turns <N-or-N-M> \\
  --select \\
  --json

renku media import \\
  --purpose <purpose> \\
  --target <target> \\
  --source <project-relative-path> \\
  --job <generation-job-id> \\
  --receipt <provider-receipt-json> \\
  --json

renku media import --file <media-import-list.json> --json
```

`--provenance` is optional for every purpose; media without it is attached as
outside media (ADR 0136). Its JSON is
preserved exactly on the attached Asset after Core safety and relationship
validation. `--tag` is repeatable. Summary, reference name, tags, provenance,
and attachment are persisted atomically.

`--job <id> --receipt <file>` imports media a recorded generation job made
(`renku generation job record`), for every purpose, including
`shot-plan.dialogue-audio` with `--turns`. The two go together, and they
cannot be combined with `--provenance`
(`CORE_GENERATION_IMPORT_SOURCE_CONFLICT`). The receipt is a JSON file of what
the provider returned, such as its request id. Core reads the job's review
again and refuses it when it changed since the job was recorded
(`CORE_GENERATION_JOB_REQUEST_CHANGED`), refuses a closed job
(`CORE_GENERATION_JOB_CLOSED`), and refuses a receipt holding secrets, signed
links or local paths, naming every field
(`CORE_MEDIA_GENERATION_PROVENANCE_UNSAFE`). It then writes the review and the
receipt as the Asset's provenance, in the shape `execute` writes, and marks the
job `imported`. One job can bring in several outputs.

`--file` without `--purpose` imports a `mediaImportList`, for every purpose
except `scene.storyboard-sheet`, which keeps its own list below:

```json
{ "imports": [
  { "purpose": "cast.casting-candidate", "target": "casting-round:<id>",
    "source": "tmp/media/candidate-1.png", "castingModel": "<route-model-key>",
    "job": "<generation-job-id>", "receipt": "tmp/operations/media-generation/receipt-1.json" },
  { "purpose": "shot-plan.dialogue-audio", "target": "shot-plan:<id>",
    "source": "tmp/media/take-1.mp3", "turns": "2-4",
    "title": "Take 1", "summary": "…", "referenceName": "…", "select": false,
    "provenance": "tmp/operations/media-generation/provenance.json" }
] }
```

Each entry takes `purpose`, `target` and `source`, and optionally `title`,
`summary`, `referenceName`, `select`, `castingModel` (as `--casting-model`),
`turns` (as `--turns`), `job` with `receipt`, or `provenance`. `receipt` and
`provenance` are Project-relative files. Every entry is checked as a single
import is, every issue is reported at once (`CORE_MEDIA_IMPORT_LIST_INVALID`),
and then all are written in one transaction, or none; a failed write leaves no
row, file or job change. The answer lists `imports: [{ purpose, target,
assetFile, generationJobId }]` in list order.

Supported focused purposes include Project cover; Lookbook image/video/storyboard
sheets; Cast character sheet/profile/voice sample; Location and Prop sheets/heroes;
Scene storyboard images; Shot images; Shot Plan video and its supporting image
roles; image create/edit; source-derived video edit; and Shot Plan Dialogue Audio.
Each purpose accepts only its Core-owned target kind.

Examples:

```bash
renku media import --purpose cast.profile --target cast:<cast-member-id> \\
  --source tmp/operations/media-generation/output/profile.png \\
  --provenance tmp/operations/media-generation/provenance.json \\
  --title "Profile" --select --json

renku media import --purpose lookbook.image --target lookbook:<lookbook-id> \\
  --source media/lookbook-reference.png --title "Lookbook image" --select --json

renku media import --purpose image.create --target shot-plan:<shot-plan-id> \\
  --source tmp/operations/media-generation/output/reference.png \\
  --provenance tmp/operations/media-generation/provenance.json --json

renku media import --purpose image.edit --target assetFile:<source-asset-id> \\
  --source tmp/operations/media-generation/output/edited.png \\
  --provenance tmp/operations/media-generation/provenance.json --json

renku media import --purpose video.edit --target assetFile:<source-asset-id> \\
  --source tmp/operations/media-generation/output/edited.mp4 \\
  --provenance tmp/operations/media-generation/provenance.json --json

renku media import --purpose shot-plan.dialogue-audio \\
  --target shot-plan:<shot-plan-id> --turns 2-4 \\
  --source tmp/operations/media-generation/output/dialogue.mp3 \\
  --provenance tmp/operations/media-generation/provenance.json --json
```

`--turns` is required only for `shot-plan.dialogue-audio`. It accepts one
positive Turn number or one ascending consecutive inclusive range. It does not
accept lists or create durable Dialogue Turn relations.

`image.create` becomes an unselected generic Reference Image beside that exact
Shot Plan. `image.edit` accepts no destination flag: Core verifies that
provenance references a current source file and derives the new candidate's
same-place owner, type, canonical path, and surface from the source Asset's
durable relationships. When that owner and type have a canonical selection
(cover, Cast profile, Location or Prop hero, Lookbook image, Shot image, Scene
Beat storyboard image), the new candidate becomes the selection; sheets and
Shot Plan images have no selection and are only added.

`video.edit` accepts any active registered Asset with a current video file,
regardless of type or owner. Core requires that exact source path once in safe
video provenance and creates a separate unselected Asset beside it with an
`edited-video-gxxx` name. The source remains unchanged.

Scene Storyboard Sheet keeps its focused grouped attachment document:

```bash
renku media import \\
  --purpose scene.storyboard-sheet \\
  --target scene:<scene-id> \\
  --revision <scene-beats-revision-id> \\
  --file <scene-storyboard-images-import.json> \\
  --json
```

Each grouped Beat entry may contain `generationProvenance`, or `job` and
`receipt` (a recorded job and a Project-relative receipt file). A single Beat
may use `--beats <beat-id> --source <path> --provenance <file>`; it does not
take `--job` or `--receipt`, so a Beat image from a recorded job goes in the
list. Core validates the current Scene Beats revision and writes all accepted
images atomically.

## `renku asset`

List or update Assets, and select or clear canonical owner-scoped imagery.

```bash
renku asset list --project <project-name> --owner <owner> --json
renku asset list --project <project-name> --owner <owner> --include-generation-provenance --json
renku asset update <asset-file-id> --project <project-name> --title <title> --summary <summary> --reference-name <name> --tag <tag> --tag <tag> --locale <locale-id> --json
renku asset update <asset-file-id> --project <project-name> --clear-tags --json
renku asset select --project <project-name> --target <selection-target> --asset-file <asset-file-id> --json
renku asset select --project <project-name> --file <asset-selection-list.json> --json
renku asset clear-selection --project <project-name> --target <selection-target> --json
renku asset face-mask show --project <project-name> --asset-file <image-asset-file-id> --json
renku asset face-mask import --project <project-name> --asset-file <image-asset-file-id> --file tmp/<painted-image> [--replace] --json
```

Options:

- `--project`: required project name.
- `--owner`: Asset listing owner. Supported forms are `project`, `cast:<id>`,
  `location:<id>`, `sequence:<id>`, `scene:<id>`, `lookbook:<id>`,
  `shot:<id>`, and `beat:<scene-id>:<beat-id>`.
- `--target`: selection target for `select` and `clear-selection`. Supported
  forms are Cast, Location, Lookbook, Shot, and Scene Beat only.
- `--asset-file`: required by `select` without `--file`.
- `--file`: for `select`, an Asset selection list,
  `{"selections": [{"target": "<selection-target>", "assetFile": "<asset-file-id>"}]}`.
  Every selection is checked as one `select` checks it, every issue is
  reported at once (`CORE_ASSET_SELECTION_LIST_INVALID`, a target listed twice
  included), and then all are written together, or none. It cannot be combined
  with `--target` or `--asset-file` (`CLI_ASSET_SELECTION_FLAGS_INVALID`).
- `--include-generation-provenance`: listing items carry their
  `generationProvenance`. Without it, the field is left out.
- `--type`, `--media-kind`, and `--locale`: optional listing filters.
- `--limit`: optional listing page size. Core accepts at most 200 Assets per
  page and defaults to 60.
- `--cursor`: optional opaque `nextCursor` returned by the previous listing
  page. Keep all other listing filters unchanged when requesting the next page.
- `--title`, `--summary`, `--reference-name`, and `--locale`: Asset-owned
  metadata updates.
- repeated `--tag` replaces the complete ordered tag list. `--clear-tags`
  stores `[]`; it cannot be combined with `--tag`. Omitting both leaves tags
  unchanged. Core trims, rejects empty entries, and removes exact duplicates
  without interpreting tag meaning.

`face-mask show` returns an image Asset's fixed face-masked path and whether the
copy exists. `face-mask import` copies an agent-painted file from `tmp/` to that
name: the same folder and name with `.face-masked`
before the extension, for example `costume-sheet-g003.face-masked.png`.
`--asset-file` names an active image Asset and `--file` must use its extension.
An existing copy is an error unless `--replace` is given. The copy is not an
Asset: no listing shows it, and a request reference uses its path directly
(ADR 0129). Core never reads or edits the image.

Character Sheets, Location Sheets, Lookbook Sheets, and Dialogue Audio Takes
have no global selection command. Their exact choices belong to the consuming
provider request inputs.

JSON listing returns an `AssetPage` with `items`, `nextCursor`, and
`selectedAssetFileId`, so callers receive the owner’s current canonical choice with
the candidate collection. Callers that require the complete collection must
request pages until `nextCursor` is `null`.

## `renku trash`

List, restore, preview, and empty recoverable discarded project content.

```bash
renku trash list --project <project-name> --json
renku trash restore --project <project-name> --trash-item <trash-item-id> --json
renku trash empty preview --project <project-name> --json
renku trash empty run --project <project-name> --confirmation-token <token> --json
```

Options:

- `--project`: required project name.
- `--trash-item`: required for `restore`; pass a Trash item id from
  `renku trash list`.
- `--confirmation-token`: required for `empty run`; pass the token returned by
  `renku trash empty preview`.
- `--older-than-iso`: optional ISO timestamp cutoff for Empty Trash preview and
  run.
- `--dry-run`: validate an Empty Trash run and write its report without moving
  files.

Behavior:

- Discard commands keep content recoverable in Trash. Restore with
  `renku trash restore`.
- Empty Trash stages files into `.renku/trash/emptied/<operation-id>/`; ordinary
  discard commands do not move or remove project media files.
- Agents must not run `renku trash empty run` unless the user explicitly asks to
  empty Trash after reviewing the preview.
- Restore can return structured warnings when content is restored but an active
  selected or picked replacement remains in place.

## `renku studio mcp`

Start the packaged local generation review MCP server for the Codex plugin:

```bash
renku studio mcp
```

This is a stdio protocol process, not the Studio web server. Only MCP messages
appear on stdout. It exposes the combined review HTML, scoped review/reference
resources, and four tools: `generation.review.capabilities`, `generation.review`,
app-only `generation.review.respond`, and `generation.review.consume`.
It has no generation execution tool or Studio sidebar entrypoint.

The capability probe reports the initialized client and its advertised panel
support. Opening requires Codex's MCP App UI capability; the app also verifies
inline/fullscreen display and conversation messaging. Unsupported opening reports
`CODEX_REVIEW_UNSUPPORTED`. Skills use this connection evidence alongside the
global review preference, then keep generation on the existing CLI/provider path.
No localhost TLS certificate or OS trust setup is required.

## `renku studio start`

Start the local browser Studio in the foreground.

```bash
renku studio start
renku studio start --no-browser
```

The default command binds the canonical local Studio URL at
`http://localhost:5173`, opens the system browser, and remains attached until
the user stops it. `--no-browser` starts the same server without opening a
browser. Renku does not install or launch an Electron/native desktop app.

## `renku studio stop`

Stop the local Studio server started by `renku studio start` or the canonical
Studio development server. The command waits up to five seconds for the server
to release its runtime descriptor. If Studio accepted the shutdown but is still
finishing active requests, the command reports that shutdown is pending and
exits successfully; `--json` returns `{ "stopped": false, "stopping": true }`.
It reports when no server is running. Closing the browser tab does not stop
the server.

```bash
renku studio stop
renku studio stop --json
```

## `renku studio current`

Show current Studio focus and context.

```bash
renku studio current
renku studio current --json
```

Behavior:

- Reads the latest active Studio coordination state.
- JSON output carries `studio.url`, where the person opens Studio: the running
  local server's address (null when none runs), or the front door's address
  in Renku Cloud.
- Reports "No active Studio selection is available" when Studio has no active
  project selection.
- When Studio is showing a Previs revision, text output adds its shared name,
  for example `Previs video: Revision 2 · Loukas close 24.0–30.0 s` or
  `Previs video: Revision 2 · Edit`. JSON output carries the ids in
  `selection.previsRevisionId` and `selection.previsCoverageVideoId`, and
  `context.previsVideo: { shotPlanId, revisionId, revisionNumber,
  coverageVideoId, name }`. A revision or video Studio reports that is not in
  the project gives the warning `STUDIO_COORDINATION042` instead.

## `renku studio server status`

Show the canonical local Studio dev-server status for agents and humans.

```bash
renku studio server status
renku studio server status --json
```

Behavior:

- Reports the canonical browser URL as `http://localhost:5173`.
- Reports whether a fresh Studio runtime descriptor exists and its recorded
  process is still alive.
- Reports whether the runtime descriptor matches the canonical dev server.
- Reports runtime descriptor token presence as a boolean only. It never prints
  the CLI notification token or the browser Studio API token.
- Summarizes the Studio coordination event store with line counts and invalid
  historical event counts instead of dumping every warning.
- JSON output includes `agent.serverPolicy: "foreground"` and
  `agent.browserUrl`. Reuse a fresh canonical server. When the user asks to start
  Studio and none is running, run `renku studio start` in a dedicated visible
  terminal window that remains open independently of the agent task.
- Verify the server status and browser page after launching. The terminal can
  be minimized; stopping its command or closing its session stops Studio.
  Browser interaction depends on the tools available in the active agent host.

## `renku update [skills]`

Run from an interactive Terminal or PowerShell window:

```bash
renku update
renku update skills
```

`renku update` downloads and checksum-verifies the latest beta runtime, activates
it, and refreshes the Renku plugins for detected Claude and Codex installations.
Stop Studio with `renku studio stop` or Ctrl+C first; `UPDATE004` reports a
running Studio instance.
Installed Studio also shows a conditional update icon before Settings when a
newer beta version is available. Confirming its dialog opens the existing
interactive command in a visible terminal after Studio stops, then restarts
Studio on success. Finish edits before confirming. If the terminal reports a
failure, use the displayed full `renku studio start` command to reopen Studio.
Both commands run plugin setup in the existing agent profiles. Codex setup uses
a compatible CLI from PATH or Desktop and verifies installation before recording
its flag; an unavailable compatible CLI skips that step. A Codex failure is
reported and Claude setup still runs. Claude setup prefers a compatible terminal
CLI, otherwise Desktop's cached Code runtime, and installs once at user scope.
Missing Claude installations are skipped; an incompatible installation or failed
Claude plugin setup reports a failure.

When that runtime version is already active, it is retained and plugin setup
still runs. Previous version folders, configuration, and Projects are preserved.

`renku update skills` refreshes only the Claude/Codex plugins using Renku's
private Node and the available Git tools. It does not download or replace the
runtime, and Studio may remain open. Restart the agent and start a new
conversation afterward. Neither command requires a system npm.
Other agents' skills are installed and updated separately through the
[skills installation guide](https://gorenku.com/agent-skills/). Renku updates
leave those skill files and their settings unchanged.

These commands operate on the installed application, not a Project or Studio
selection. They do not support `--json`; the installer prints progress and can
require interaction for Terms acceptance or missing Git setup.
`UPDATE001` reports missing installation metadata or updater files; `UPDATE002`
reports an unsupported OS; `UPDATE003` reports an installer failure. A plugin
failure may occur after a successful runtime update and can be retried with
`renku update skills`.

## Maintenance Checklist

When adding or changing a CLI command:

- Update this file in the same change as the command implementation.
- Add or update tests for help text, success output, failure output, and JSON
  output when the command supports `--json`.
- Use structured diagnostics for package-boundary failures.
- Document whether the command uses the current authoring project, the current
  Studio selection, an explicit `--project`, or a positional project name.
- Keep obsolete command names out of this file unless the document is explicitly
  explaining a historical decision.

### Manual FDX Refresh Versus Studio Detection

`renku screenplay import-fdx --file /absolute/path/to/script.fdx --json` remains
an explicit immediate import. It has no review flag or approval token and may
replace an affected Scene and all its nested identities even for a punctuation
edit. Historical production work stays attached to old identities.

For the interactive Studio workflow, export to the exact path shown by
**External screenplay**: `<project>/screenplay/edit/script.fdx`. Studio detects,
reviews, and confirms that version. Do not automatically invoke the CLI to
bypass a pending Studio review, and never overwrite a retained source Asset.
`renku screenplay fdx update --source <path>` puts an edited file at that path
for the same review; it is how the agent hands back an edited FDX in Renku
Cloud.

### Previs timeline documents

`shot-plan previs show --shot-plan <id> [--revision <revision-id>|latest] --json`
reads every revision, or only the one named; `latest` is the newest. A revision
the plan does not have, or `latest` before the first, fails with
`CORE_PREVIS_REVISION_NOT_FOUND`.

```bash
renku shot-plan previs register --shot-plan <id> --source-directory <project-relative-folder> \
  --render <project-relative-video> [--title <render title>] --json
```

`shot-plan previs register` validates a supplied candidate `playback.json` before
writing a revision. `shot-plan previs show --json` projects the same typed timeline:
`frameRate: {numerator, denominator}`, `frameCount`, `segments: [{id, startFrame,
label}]`, `subjects: [{key, label, color}]`, and `cues`.
Dialogue cues use `{id, kind: "dialogue", startFrame, endFrame?, speaker, text,
audio?}`. Action cues use `{id, kind: "action", startFrame, subject?, text}`;
Camera cues use `{id, kind: "camera", startFrame, text}`. Exact optional audio is
`{assetFileId, offsetSeconds?}`. Positions are zero-based integer frames;
ends are exclusive. First segment starts at zero; later starts are cuts.
See ADR 0096. No additional commands or flags are required. Missing playback is
valid; malformed supplied timelines report `CORE_PREVIS_PLAYBACK_INVALID`.

Each revision also lists `coverageVideos: [{id, cameraKey, cameraLabel,
startFrame, endFrame, video}]`, where `endFrame` is exclusive and `video` is the
AssetFile (or `null` when unavailable). `render` stays the edit: the video filmed through the cuts. Revisions
registered from Blender have `coverageVideos: []`. Each clip in
`revisions[].clips.clips` carries `coverageVideoId`: the coverage video it was
made from, or `null` for the cut. Clip numbers stay unique per revision across
all its videos. See ADR 0132.

### Previs raw clips

```bash
renku shot-plan clip list   --project <name> --shot-plan <id> --previs-revision <id> --json
renku shot-plan clip create --project <name> --shot-plan <id> --previs-revision <id> [--coverage-video <id>] --json
```

`clip create` adds the revision's next numbered clip. Without
`--coverage-video` the clip is made from the cut; with it, from that coverage
video of the same revision (copy the id from `shot-plan previs show`). A
coverage video of another revision reports
`CORE_SHOT_PLAN_CLIP_COVERAGE_VIDEO_INVALID`. Attach takes with
`renku media import --clip`.

### Shot Plan references

```bash
renku shot-plan reference import --shot-plan <id> --source <path> --media-kind image|video|audio --title <title> [--summary <text>] [--previs-revision <id>] --json
renku shot-plan reference import --shot-plan <id> --file <shot-plan-reference-list.json> --json
```

A reference is a frame, excerpt or other file the agent made for the plan's
video generation. A Previs plan needs the exact revision it was made from. The
list form takes
`{"references": [{"source", "mediaKind", "title", "summary"?, "previsRevision"?}]}`
and answers with `assetFiles` in list order. Every reference is checked first,
every issue is reported at once (`CORE_SHOT_PLAN_REFERENCE_LIST_INVALID`), and
then all are registered together, or none. `--file` cannot be combined with
the single-reference flags (`CLI_SHOT_PLAN_REFERENCE_FLAGS_INVALID`).

### Previs staging

```bash
renku shot-plan staging schema
renku shot-plan staging show   --project <name> --shot-plan <id> --json
renku shot-plan staging write  --project <name> --shot-plan <id> --file <staging.json> --expected-version <new|n> --json
renku shot-plan staging record --project <name> --shot-plan <id> --json
renku location set-layout schema | show | write --project <name> --location <id> [--file <layout.json> --expected-version <new|n>] --json
renku cast stand-in schema | show | write --project <name> --cast <id> [--file <stand-in.json> --expected-version <new|n>] --json
renku prop stand-in schema | show | write --project <name> --prop <id> [--file <stand-in.json> --expected-version <new|n>] --json
```

Every `write` replaces the whole document. `--expected-version` is `new` for a
first write, otherwise the version printed by `show`; a different stored version
reports `CORE_STAGING_VERSION_CONFLICT`, `CORE_SET_LAYOUT_VERSION_CONFLICT` or
`CORE_STAND_IN_VERSION_CONFLICT` and writes nothing. `show` returns the resolved
staging with the set layout and stand-ins it uses, a `resolvedHash` and
`nextRevisionNumber`.

`record` renders the staging in Google Chrome in the background through Studio's
recorder page (`/record/staging/<project>/<shot-plan>`), using a running Studio or
a temporary one on a free port, and prints the new Previs revision. One revision
holds the cut plus one coverage video for each camera run with extra coverage;
runs fully inside the cut get none. JSON output lists them in
`revision.coverageVideos: [{id, cameraKey, cameraLabel, startFrame, endFrame,
assetFileId}]`; text output states the count, for example
`Recorded Previs revision 2 (<id>): edit and 1 coverage video`.
`CLI_STAGING_CHROME_MISSING` means Chrome could not start: press Record in the
Staging tab instead. `CLI_STAGING_RECORDING_TIMEOUT` means the page did not
finish. Core refuses a recording with `CORE_STAGING_RECORDING_STALE` when the
staging, set or a stand-in changed during recording, and with
`CORE_STAGING_RECORDING_INVALID` when the video's frame count, size or frame rate
differs. A staged plan's revisions come only from its staging:
`shot-plan previs register` reports `CORE_PREVIS_STAGING_PLAN`. See ADR 0131.

In Renku Cloud no browser runs beside the command, so `record` first prints
the recorder page's link on the front door (`{"recorderUrl": "…"}` as the
first line with `--json`) for the person to open in their own Chrome or Edge.
The page records and saves through Studio as it does locally; the command
waits, checking every half second, for a revision saved after it handed out
the link, and prints it as above. In a `renku_command` batch the link reaches
the agent through the running report's `runningCommand`. When no recording is
saved in time it fails with `CLI_STAGING_RECORDING_TIMEOUT`; a recording saved
later is the newest revision in
`renku shot-plan previs show --shot-plan <id> --revision latest`.

## Personal media models

These commands are global and work without a Project, credentials, or running Studio:

```bash
renku generation models list [--route-index <bundled-index> ...] [--provider <id>] [--query <text>] --json
renku generation models show --provider <id> --model <exact-api-id> [--route-index <bundled-index> ...] --json
renku generation models import --file <route.json> --if-revision <sha256-or-absent> --json
renku generation models remove --provider <id> --model <exact-api-id> --if-revision <sha256-or-absent> --json
renku generation models guide show --provider <id> --model <exact-api-id> --json
renku generation models guide write --provider <id> --model <exact-api-id> --file <guide.md> --json
```

`guide show` returns `{ provider, apiId, guidePath, markdown }`; `markdown` is
the personal guide exactly as written, or null before one is written. `guide
write` replaces it with the file's bytes and returns `{ provider, apiId,
guidePath, bytes }`. The guide is opaque Markdown: Renku checks only that it
is UTF-8 and at most 1 MiB (`CORE_MEDIA_MODEL_GUIDE_INVALID`). It lives at
`personalGuidePath`.

Import JSON contains exactly `provider`, `apiId`, and `name`. Read the library
first and pass its revision, or `absent` for null. The installed media engine
supplies accepted provider identities. No guide or authenticated request is needed.

`list` returns `{ revision, libraryPath, routeCatalogSha256, routes }`; each route
has the three fields plus `source` and `hasBundledEntry`. Repeated route indexes
supply bundled choices; omission lists personal entries only. The digest covers
the complete effective list before filtering by provider or query. Core matches
all query terms against provider, executable id, and display name without case
sensitivity. This is identity discovery, not capability or model selection.

`show` returns `{ revision, libraryPath, route, personalGuidePath }`; `route` is
null for an unlisted identity. The Markdown path does not imply a file exists.
Mutations return `{ revision, libraryPath, provider, apiId }`. Removal affects
only personal discovery and preserves notes. Stale revisions and busy locks fail
with structured errors; see [library recovery](../architecture/media-model-library.md).

### Skill files

`--route-index`, `generation default-models link --file`,
`generation route options --file` and the panels' `defaultModelList` take a
path, or `skill:<skill>/<path>` for a file of the bundled skills under
`RENKU_SKILLS_ROOT/skills/<skill>/`, such as
`skill:<provider-skill>/references/supported-routes.json`. Without
`RENKU_SKILLS_ROOT` a reference fails with `CORE_SKILL_REFERENCE_UNAVAILABLE`;
a path that leaves the skill's folder (`..`, an absolute path, or a link
outside) with `CORE_SKILL_REFERENCE_OUTSIDE_SKILL`; a missing file with
`CORE_SKILL_REFERENCE_NOT_FOUND`; and a reference without a skill or a path
with `CORE_SKILL_REFERENCE_INVALID`. Plain paths are read as before.

## Reference file imports

`renku asset import` registers an atomic set of retained files.
A single source uses `--source <project-relative-path> --owner project` for
research or `--owner inspirationFolder:<id>` for an Inspiration image, with
optional `--title`. A batch uses `--file <json-path>` alone:

```json
{
  "destination": { "kind": "inspiration", "folderId": "<folder-id>" },
  "files": [{ "sourceProjectRelativePath": "tmp/reference.png" }]
}
```

The result contains `assetFiles`, warnings and resource keys. Unchanged in-place
adoption retains its ID; changed, foreign-owned or discarded path conflicts fail
without replacement. A copy allocates a collision-safe destination. Titles are
nullable and are never derived from filenames. Common media serving uses
`/studio-api/projects/:projectName/asset-files/:assetFileId`.
