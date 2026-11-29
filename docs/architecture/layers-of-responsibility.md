# Renku Studio Layers Of Responsibility

Date: 2026-05-10

Status: current

Role: topic overview

## Purpose

This document defines which package owns which responsibilities in Renku Studio.

The goal is one shared domain implementation used by the UI, local server, CLI,
agents, and future background workers.

Decision history:

- `../decisions/0001-create-renku-studio-monorepo.md`
- `../decisions/0002-use-engines-for-ai-integrations.md`
- `../decisions/0003-use-better-sqlite3-with-async-storage-boundary.md`
- `../decisions/0009-use-structured-diagnostics-at-package-boundaries.md`
- `../decisions/0010-use-domain-naming-and-remove-obsolete-compatibility.md`
- `../decisions/0018-use-project-native-visual-language-inspiration-analysis.md`
- `../decisions/0019-use-durable-lookbooks-as-project-visual-direction.md`
- `../decisions/0020-use-persisted-media-generation-specs-and-separate-media-import.md`
- `../decisions/0022-use-cli-backed-studio-skills-for-agent-workflows.md`
- `../decisions/0026-use-thin-structured-cli-command-handlers.md`

## Architecture Center

`studio-core` is the architectural center.

It owns the domain model, storage rules, validation, metadata mutation commands,
and projections.

Other packages are adapters around core.

## `studio-core`

`studio-core` owns the Renku Studio domain.

It should contain:

- public browser-safe contracts;
- Drizzle schema definitions;
- SQLite migrations;
- repository/query helpers;
- domain command handlers;
- validation rules;
- projection builders;
- asset registration;
- filesystem path allocation for assets;
- project-relative path validation and resolution;
- import/export helpers;
- shared DTOs for UI and CLI.
- Visual Language analysis and Lookbook mutation commands.
- temporary media-review and Asset-provenance envelope validation.
- Project workflow Settings, credential ownership, and focused media import.
- deterministic purpose/target media-generation context and advisory
  relationship-derived AssetFile suggestions.
- media import behavior that registers generated or imported files as assets.

Broader future generation/task responsibilities also belong in core once
accepted and implemented. Those include queue state, general task transition
logic, stale-state calculation, and broader cost approval state. They are
architectural direction, not current implemented tables or services.

The current accepted generation implementation uses Core to project current
Project evidence, Media Producer to make creative choices, provider Skills to
author exact native requests, standalone Engines to validate and execute
provider protocols, and focused Core commands to attach accepted output with
Asset provenance.

`studio-core` should be the only package that knows how to apply a metadata
mutation correctly.

Examples of core-owned mutations:

- add a cast member;
- rename a cast member;
- import a cast portrait;
- register a Markdown asset;
- mark an asset as a select;
- export a select into production assets;
- create a named cast reference set;
- bind a clip to a cast reference set;
- add or update a supported language;
- register a subtitle track or timed transcript;
- register generated media files as assets.
- write Inspiration Analysis documents;
- create, update, activate, and link Lookbooks to source Inspiration folders;
- attach inspected Lookbook media with optional exact generation provenance.

Future generation examples, after that model is accepted, include queueing a
generation task, marking a task completed, and computing whether a clip is
stale.

## Async Core Boundary

`studio-core` command, query, projection, and storage APIs should be async from
the beginning.

This is true even if the first implementation uses `better-sqlite3`, whose
driver calls are synchronous internally.

Recommended shape:

```text
UI/server/CLI
  await studio-core command/query/projection

studio-core
  await storage adapter

better-sqlite3 adapter
  synchronous driver calls internally
  async API at the adapter boundary

future storage adapter
  libSQL, Turso Sync, remote worker, or hosted-agent storage
  async internally and async at the adapter boundary
```

Rules:

- Do not expose `better-sqlite3` types in command, query, projection, or public
  contract signatures.
- Do not expose sync driver behavior outside the storage adapter.
- Keep transactions short and deterministic.
- Do not perform provider calls, long filesystem work, or network sync inside an
  open SQLite transaction.

Command handlers should generally follow this shape:

```text
validate inputs
prepare filesystem or provider-independent work
open a short database transaction
write metadata
close transaction
perform slow provider/runtime work outside the transaction
record completion metadata in another short transaction
```

## Browser-Safe Core Contracts

The browser should be able to import shared types without pulling in Node-only
dependencies.

Core should expose separate entry points:

```text
@gorenku/studio-core
  browser-safe contracts, DTOs, constants, pure validation helpers

@gorenku/studio-core/server
  filesystem access, SQLite driver setup, Drizzle database, migrations,
  command handlers that touch disk
```

The root entry point should stay browser-safe.

The Node entry point may expose programmatic project operations.

Neither entry point should own terminal argument parsing, command help text,
process exit behavior, HTTP routing, or CLI-specific formatting.

## `renku-studio/server`

The local server is an adapter.

It should:

- read requested projects and serve route/API data;
- call `studio-core/node`;
- expose HTTP endpoints;
- stream events or projection updates to the UI;
- translate structured errors into API responses;
- avoid duplicating business rules.

The server should not own:

- schema definitions;
- project mutation logic;
- validation rules;
- Project relationship projection for advisory generation context, canonical
  Asset selection, and Take media ownership rules;
- cast pinning or clip binding behavior;
- queue transition rules.
- generation cost rules or live provider approval policy.

## `packages/studio/src`

The frontend is a projection consumer.

It should:

- fetch project projections;
- render workspace state;
- send user actions to the server;
- subscribe to updates;
- keep only local ephemeral UI state in React.

The UI should not:

- write SQLite directly;
- infer relationships from folder paths;
- encode domain mutation rules;
- own long-running task state;
- decide whether a generation is priced or approved for live provider execution;
- import `@gorenku/studio-core/server`;
- import `better-sqlite3`, Drizzle's SQLite driver, or Node filesystem modules.

## `studio-cli`

`studio-cli` is a command adapter over core.

It owns:

- argument parsing;
- command help text;
- terminal output;
- JSON output formatting;
- process exit codes.

It should not own business logic.

The key rule:

> CLI behavior is separate. CLI business logic is not.

Command entry points must stay small. They should build a command runtime,
dispatch to a focused handler by command path, and write the handler result.
Purpose routing belongs in typed handler registries or core purpose registries,
not in long nested `if` chains inside exported command functions.

For example:

```text
studio-cli parses:
  renku movie cast add --name "Mehmed II"

studio-cli calls studio-core:
  createCastMember(project, input)

studio-core validates and mutates:
  cast_member rows
  folder allocation
  projection events
```

If the UI can perform a metadata mutation, the CLI should be able to perform the
same mutation through the same core command handler.

## Agents

Agents may inspect project folders and artifact files.

Agents may directly edit content files when the user asks them to edit content,
for example:

- a research note;
- a narration draft;
- a subtitle file;
- a timed transcript file;
- a localization glossary;
- a freeform Markdown brief;
- an image or audio file produced outside Renku.

Agents must call Renku commands when they need to mutate metadata.

Examples:

- registering a new file as an asset;
- changing which cast assets a clip uses;
- marking an asset as a select;
- adding a cast member;
- changing a cast member's role;
- adding or enabling a supported language;
- registering a subtitle track or timed transcript;
- setting a budget;
- queueing a generation task.
- writing Screenplay Analysis, Inspiration Analysis, or Lookbook JSON into
  project metadata;
- reading or updating a temporary media-generation review prompt;
- importing generated media into a Lookbook.

If an agent creates a new file directly, that file is not project metadata until
it is registered through a Renku command.

External Studio Skills are operational guides over these CLI boundaries. They
may inspect project files, but they must not write `.renku/project.sqlite`
directly.

## Cloud Edition Packages

`packages/cloud` (`@gorenku/studio-cloud`) is the whole cloud runtime: the
Cloudflare Worker (sign-in, routing, stored-file delivery, signed links and
`/mcp`), the `AccountObject` and `ProjectObject` Durable Objects that run
Core, Studio's routes, the CLI's commands and the Codex panels in-process,
the cloud implementations of Core's host interfaces (`ProjectFileStore`,
`ProjectDatabaseHost`, `AccountStateStore`, `ProductFileSource`), and the
five agent tools. It composes the existing packages through their host
interfaces and composition inputs only; no other package imports it, and
Core, Studio, the CLI and Codex import nothing from Cloudflare. See
[Renku Cloud edition](cloud-edition.md).

## Distribution Notes

Packaging and distribution details can evolve, but all distributions should use
the same underlying Studio implementation:

- Vite browser UI build;
- local Node server build;
- `studio-core` domain/storage code;
- provider/runtime dependencies needed by generation;
- native SQLite support on the Node side only.

The browser bundle must never include native SQLite dependencies or Node-only
core code.
