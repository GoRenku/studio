# Renku Studio Architecture Test Registry

Date: 2026-06-19

Status: current

Role: topic overview

## Purpose

Architecture tests are part of Renku Studio's architecture contract, but they
must earn their maintenance cost. Their job is to protect ownership boundaries
that would otherwise be easy to bypass from an adapter.

The preferred model is signal over inventory:

- static tests protect stable boundaries such as forbidden imports, raw browser
  controls, and broad adapter-facing mutation escape hatches;
- runtime tests prove concrete data-integrity behavior such as wrong-scene or
  wrong-owner mutations failing before writes;
- architecture tests should not list every legitimate command, helper, or
  service method in the codebase;
- a valid refactor inside the owning package should not require architecture
  test edits.

Hard rule: static architecture tests must not hard-code current implementation
function names, class names, private helper names, local variable names, or
command/service inventories as source-text strings. If the boundary is real,
write the test against the import boundary, public contract shape, package layer,
or runtime behavior instead of the current helper name that happens to implement
it.

When a feature changes a boundary, update this registry and the relevant tests
in the same implementation slice. Routine feature growth that stays inside an
already-protected boundary should usually need only an Architecture Test Impact
note in the plan.

## Registered Boundaries

### Studio Server Routes Are Thin Adapters

Owner docs:

- `docs/architecture/layers-of-responsibility.md`
- `docs/architecture/reference/studio-server-hono.md`
- `docs/architecture/structured-diagnostics.md`

Static tests:

- `packages/studio/server/architecture.test.ts`

Runtime tests:

- `packages/studio/server/routes/screenplay/index.test.ts`

Forbidden capabilities:

- route-local project database, schema, Drizzle, or SQLite access;
- route-local Beat validation or durable Scene Beats writes;
- route-local Shot persistence or production behavior;
- broad durable mutation escape hatches that let a route write arbitrary
  project state instead of calling focused Core behavior.

Maintenance owner:

- Studio server route work that adds or changes a metadata mutation must verify
  the route calls core-owned behavior and returns structured core errors
  unchanged. Add new static tests only when the route introduces a new boundary
  category that existing import and escape-hatch checks do not cover.

### CLI Commands Are Thin Core Adapters

Owner docs:

- `docs/architecture/layers-of-responsibility.md`
- `docs/decisions/0026-use-thin-structured-cli-command-handlers.md`

Static tests:

- `packages/cli/src/commands/command-architecture.test.ts`

Runtime tests:

- `packages/cli/src/cli.test.ts`
- `packages/cli/tests/integration/valid-false-exit-codes.test.ts` (every
  command family that answers `valid: false` exits 1, which `renku_command`
  batches rely on to stop at a failure)

Forbidden capabilities:

- arbitrary Scene Beats state patching;
- public raw Shot or Take state update commands;
- project database, schema, Drizzle, or SQLite access from command handlers;
- deep imports of core media-generation internals when the CLI should call the
  public core service contract.

Maintenance owner:

- CLI feature work must add command handlers through the focused registry, call
  core services, and keep command-boundary diagnostics structured. Runtime CLI
  tests should carry behavior such as Scene Beats commands preserving
  Core-owned validation and structured diagnostics.

### React Feature Code Is A Projection Consumer

Owner docs:

- `docs/architecture/frontend.md`
- `docs/architecture/reference/front-end-guidelines.md`
- `docs/decisions/0015-use-feature-service-ui-layering-for-the-studio-frontend.md`
- `docs/decisions/0023-use-domain-neutral-ui-primitives-for-shared-frontend-patterns.md`
- `docs/decisions/0030-use-unified-studio-resource-refresh-components.md`

Static tests:

- `packages/studio/src/architecture.test.ts`

Runtime tests:

- feature tests beside the changed React surface;
- service tests in `packages/studio/src/services/*test.ts` when HTTP DTOs
  change.

Forbidden capabilities:

- importing `@gorenku/studio-core/server`;
- importing Node filesystem APIs, Drizzle, or `better-sqlite3`;
- raw browser controls outside `packages/studio/src/ui`;
- direct resource-change event listeners outside the shared refresh hook;
- local copies of the Studio resource-change detail type.

Maintenance owner:

- React feature work that sends mutations must call a service API with the
  current DTO shape and let core/server decide domain validity. Shared
  invalidation matching belongs in `src/hooks/use-studio-resource-refresh.ts`.
  Prefer service or runtime tests over source-text scans when the concern is
  whether a mutation DTO preserves dependency ids correctly.

### Core Owns Durable Metadata Mutation

Owner docs:

- `docs/architecture/layers-of-responsibility.md`
- `docs/architecture/data-model-and-storage.md`
- `docs/architecture/structured-diagnostics.md`

Static tests:


Runtime tests:

- `packages/core/src/server/scene-beats/history.test.ts`

Forbidden capabilities:

- adapter-facing generic Scene Beats or Shot-state patch contracts;
- low-level durable Scene Beats writers imported outside the owning Core module;
- broad service wiring functions that directly own durable mutation rules;
- compatibility aliases for obsolete mutation shapes.

Maintenance owner:

- Core feature work that adds a durable mutation must add or update a focused
  core command, structured diagnostics, and invalid-input regression tests that
  prove bad state fails before a write. Static tests should protect the owner
  boundary, not require a central list of every focused command.

### Core Media Review And Provenance

Owner docs:

- `docs/decisions/0086-use-skill-directed-provider-engines-and-asset-generation-provenance.md`
- `docs/architecture/media-generation.md`
- `docs/architecture/reference/media-generation.md`

Static tests:

- `packages/core/src/server/architecture.test.ts`
- `packages/studio/src/architecture.test.ts`

Runtime tests:

- `packages/core/src/server/media-generation-review/document.test.ts`
- `packages/core/src/server/media-generation-review/preview.test.ts`
- `packages/core/src/server/generation-jobs/generation-jobs.test.ts` (an
  import whose review changed since its job was recorded, or whose receipt
  holds a secret or signed link, writes nothing; a failed list import leaves
  no row, file or job change)
- `packages/studio/src/features/media-generation-request/media-generation-request-view.test.tsx`

Forbidden capabilities:

- Core or Studio interpreting provider-native request fields or creative
  contents;
- routes or UI owning provenance, path, or attachment validation;
- Studio importing Engines or provider SDKs;
- Preview editing nested provider request fields or emitting execution intent;
- durable provider upload URLs, credentials, signed URLs, or unsafe paths;
- direct Drizzle schema imports outside database access and schema modules;
- compatibility routes, commands, or fields for removed request/job lifecycles.

Maintenance owner:

- Core owns the small review/provenance envelope, safety, local reference
  projection, prompt update, Asset provenance, and focused attachment. Studio
  renders Core projections. Tests protect behavior and import boundaries rather
  than private helper names.

### Standalone Media Engines Boundary

Owner docs:

- `docs/architecture/media-generation.md`
- `docs/architecture/reference/media-generation.md`
- `docs/decisions/0086-use-skill-directed-provider-engines-and-asset-generation-provenance.md`

Static tests:

- `packages/engines/src/media/engine.test.ts`
- `packages/core/src/server/architecture.test.ts`
- `packages/cli/src/commands/command-architecture.test.ts`

Runtime tests:

- `packages/engines/src/providers/supported-models.test.ts`
- `packages/engines/src/shared/metadata-cache.test.ts`
- `packages/engines/src/shared/retry.test.ts`

Forbidden capabilities:

- Engines depending on a Studio workspace package or Project concepts;
- Core or Studio importing Engines/provider SDKs;
- CLI handlers implementing provider validation, upload, polling, retry,
  recovery, normalization, or download;
- production registration of unindexed providers or models;
- generic catalog, pricing, simulation, Spec, Run, or approval lifecycle state.

Maintenance owner:

- Engines owns provider protocol execution behind `MediaProvider` and
  `MediaEngine`. Core owns review/provenance and focused attachment. CLI is the
  thin composition root. Static tests protect stable import/public boundaries;
  runtime tests prove execution, cache, retry, request, and error behavior.

### Stored Profile Descriptions Are Parsed Only By The Access Layer

Owner docs:

- `docs/decisions/0124-store-profile-descriptions-as-fixed-sections.md`
- `docs/architecture/json-storage-validation.md`

Static tests:

- `packages/core/src/server/architecture.test.ts`

Runtime tests:

- `packages/core/src/server/profile-descriptions/profile-descriptions.test.ts`

Forbidden capabilities:

- importing the stored-description validator outside
  `packages/core/src/server/database/access/`;
- reading a Cast Member, Location or Prop description as free text.

### Character Arcs Are Stored Only Through The Character Arcs Module

Owner docs:

- `docs/decisions/0125-store-character-arcs-as-one-json-document-per-cast-member.md`
- `docs/architecture/json-storage-validation.md`

Static tests:

- `packages/core/src/server/architecture.test.ts`

Runtime tests:

- `packages/core/src/server/character-arcs/character-arcs.test.ts`
- `packages/core/src/server/character-arcs/validation.test.ts`

Forbidden capabilities:

- reading or writing `cast_member.character_arc` outside
  `packages/core/src/server/character-arcs/`;
- route-, CLI- or React-local rules about who has an arc, reference
  resolution, scene presence or arc validity.

### Cloud Packages Stay At The Edge

Owner docs:

- `docs/decisions/0134-run-the-cloud-edition-as-one-sandbox-per-person.md`
- `docs/decisions/0137-reach-renku-cloud-only-through-the-ai-apps-tools.md`
- `docs/architecture/cloud-edition.md`

Static tests:

- `packages/sandbox/src/architecture.test.ts`, which also holds the sandbox's
  program runners to three modules: the command runner (the `renku` CLI), the
  view tool (`ffmpeg` for video frames) and `archives/tar-archive.ts` (the
  system `tar`). Added by plan 0258 slice 2.
- `packages/codex/src/architecture.test.ts` (panel media link contract stays type-only)

Runtime tests:

- `packages/sandbox/src/agent-tools/command-tool.test.ts`
- `packages/sandbox/tests/scenarios/running-commands.test.ts` (a batch with
  one refused command runs nothing)
- `packages/sandbox/src/archives/tar-archive.test.ts` and
  `packages/sandbox/tests/scenarios/library-files.test.ts` (an archive with an
  unsafe member writes nothing)
- `packages/front-door/src/storage/storage-api.test.ts`
- `packages/front-door/src/links/links.test.ts`

Forbidden capabilities:

- starting a child process through a shell anywhere in `packages/sandbox`;
- starting any program other than the `renku` CLI outside the view tool's
  `ffmpeg` frames and the tar archive module; in particular, running code an
  agent wrote;
- network clients in `packages/sandbox` other than its storage and links
  clients;
- Cloudflare runtime modules, `jose` or `aws4fetch` outside
  `packages/front-door`, or knowledge of the internal cloud hosts in Core,
  Studio, CLI, Codex or Engines;
- any package depending on `@gorenku/studio-sandbox` or
  `@gorenku/studio-front-door`;
- a storage request reaching another account's prefix.

### Provider Names Stay In Engines

Owner docs:

- `docs/decisions/0114-describe-models-as-skill-data-in-codex-panels.md`
- `docs/decisions/0138-keep-provider-names-in-engines.md`

Static tests:

- `packages/engines/src/provider-catalog/provider-names-boundary.test.ts`: the
  names come from Engines at run time (each provider descriptor's id, label,
  key variable and temporary file hosts, and every shipped media provider's id
  and label); it scans the tracked files of Core, CLI, Studio, Codex, sandbox,
  front door and diagnostics, whole word and case-sensitive, and a self-check
  proves it finds every name it looks for. Run by `check:architecture`.

Runtime tests:

- `packages/engines/src/provider-catalog/catalog.test.ts` (every shipped
  provider has a descriptor with its own id and label)
- `packages/cli/src/runtime-composition/provider-composition.test.ts`

Kept on purpose, outside the scan:

- one-way migrations and their tests (`packages/core/drizzle/`, Core's
  migration tests), which convert real development data;
- the opt-in paid provider tests in `packages/cli/tests/e2e/`;
- binary files.

Forbidden capabilities:

- a provider id, label, key variable or temporary file host outside Engines
  in the scanned packages, including tests;
- a second hand-written provider list, or a Core global or registration call
  for provider data: each runtime's composition root passes the catalog;
- choosing a provider by name in Core, CLI, Studio or Codex code; behavior
  follows descriptor facts such as media kinds.

What it cannot see: bare model ids. No model list exists outside the skills,
so model ids are kept out by review.
