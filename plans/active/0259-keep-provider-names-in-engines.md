# 0259 Keep Provider Names In Engines

Status: built (2026-11-13)
Date: 2026-11-13

Builds on plan 0258 (built; not edited). Closes its one open Review Area item:
the scan proving that no provider or model id appears outside Engines and the
skills.

Branches: studio `experimental-cloud-version`; studio-skills
`experimental-cloud`. Commit on these branches only; never push.

## Review Attention

- **Scope.** Move every provider name that sits outside `packages/engines`
  into Engines, switch every test to fictional providers, and add the scan.
  The scan takes its names from Engines at run time; it holds no hand-written
  list. At the user's request, the plan also renames "lane" (below).
- **Answered by the user:**
  1. **New projects' default providers:** Image Editing, Video and Audio
     start with no provider ("Not chosen"). "Choose Provider and Model Each
     Time" is already on for every generation type, so the first generation
     asks. Following the user's note that only skills pick defaults from the
     Default Model List, the Route Chooser stops picking a provider by
     itself: it preselects the skill's suggestion, then the saved Project
     choice, else nothing. The media-producer skill suggests the first
     provider in the list that it can use here (a saved key locally; a
     connected provider MCP server in Renku Cloud), with that provider's
     recommended model. It already checks the MCP server in Renku Cloud and
     keeps jobs within `workflowPolicy.concurrencyLimit`; both are unchanged.
  3. **Paid provider tests** stay in `packages/cli/tests/e2e/` and keep using
     the key saved in Renku Settings. That folder is the scan's one named
     exclusion beyond migrations and binary files.
  5. **Delete `packages/studio/server/bin.ts`.** Nothing runs it.
- **Answered in round 2** (the user approved every recommendation):
  - **The new name for "lane": generation type** (CLI `--type`, code
    `GenerationType`). The CLI's existing `--type` flag (Asset type) now also
    carries the generation type for `settings generation` and
    `generation route options`. The rename covers code, the CLI flag, one Codex tool field,
    agent-facing fields, the Default Model List file and skill text (see
    slice 1). Stored project data has no "lane" in it and does not change.
  - **2. The temporary provider link check.** Today Core refuses saved
    requests holding `fal.media`, `replicate.delivery` or `cdn.wavespeed.ai`
    links. Chosen (after the user called the earlier gap significant): each Engines provider declares its temporary link hosts in
    its descriptor, and Core keeps the check everywhere it runs today, taking
    the hosts from the provider list its caller passes in. No gap. Cost: about
    eight Core commands take `providerCatalog` in their input. Not chosen: a
    checking script in the skills, which ships with the plugins but only runs
    when the agent runs it and needs Python on the person's computer.
  - **4. Studio's dev server** (`pnpm dev:studio`, Playwright e2e) starts
    Studio's server inside Vite, without the CLI, and today takes providers
    from Core's built-in list. Chosen: `packages/studio` lists
    `@gorenku/studio-engines` as a dev-only dependency, used only by
    `vite.config.ts` (real list in dev, fictional list in e2e). Adding it is a
    package-manager command (`sfw pnpm add -D`) that links the local
    workspace folder and downloads nothing; the user approved it.
  - **6. The shot-design pictures' record** (`shot-design/generated/manifest.json`:
    prompts, sheet layout and `fal-ai/nano-banana-pro/edit`). Studio never
    imports it and it does not ship; only the repo's own generate-assets
    skill writes it. Chosen: move it to
    `.agents/skills/generate-assets/records/shot-design.json`, so the prompts
    stay in the repo, outside the app, as the user asked.
- **Added beyond the literal request, and why:**
  - The "lane" rename and the Route Chooser preselection change come from the
    user's answers above.
  - Each provider declares the media kinds it makes (`image`, `video`,
    `audio`, `model`). Studio's generation types then follow that instead of
    excluding World Labs and ElevenLabs by name. Today's menus stay the same.
  - Engines lists the shipped media providers (`createMediaProviders()`), so
    the CLI stops naming each one and the catalog and the provider list
    cannot drift.
  - World Labs code becomes a provider-neutral Location World provider in
    Engines; Engines returns the provider id and model with the World.
- **Changed contracts:** Core credential, availability and request-safety
  entry points take a `providerCatalog`; `ProviderAvailability` gains
  `mediaKinds`; Studio server options gain `providerCatalog`; CLI runtime
  composition exports `createProviderComposition` in place of
  `createProviderAvailabilityReader`; Engines public exports change (see
  Contracts); the rename changes the CLI flag, Codex `saveAsLaneDefault`,
  route-choice and generation-policy fields, and the Default Model List key.
  New ADR 0138.
- **Kept unchanged:** the key file (`~/.config/renku/.env`) and its variable
  names; Settings section titles and onboarding text; stored data in existing
  projects (generation settings, Location World `origin: world-labs`);
  migration SQL and migration tests; `packages/website`; Codex built-in
  (`codex`), which is a Renku host provider, not an Engines provider; Shot
  Plan timeline "lanes", which are timeline rows, not this concept; ADRs and
  old plans (not edited for the rename).
- **What the scan cannot see:** bare model ids such as `kling/v4/text-to-video`.
  No model list exists outside the skills, so there is nothing to scan for.
  This plan removes every one found today (listed below), model ids that start
  with a provider id are caught, and final review checks the rest.
- **Assumption:** the Engines provider id, label and key variable name are the
  names to keep home. Vendor SDK package names (`@fal-ai/client`, `replicate`,
  `@elevenlabs/elevenlabs-js`) contain those ids, so the scan also forbids
  them; the SDK patterns in Core's and Studio's architecture tests go.

## Summary

ADR 0114 says provider and model ids belong only in Engines provider modules
and the studio-skills. Code from before plan 0258 still names providers in
Core, the CLI and Studio, and 62 test files use real ids. This plan moves each
piece to its owner, switches tests to the fictional `acme` provider, and adds
a scan that fails when a provider name appears outside Engines. It also
renames "lane" to a plain name.

## Context

- `AGENTS.md`: "Model Knowledge Lives In Engines And Skills", "Architecture
  Tests Must Not Encode Implementation Names", "No Shims", "Naming Is
  Architecture".
- ADR 0114 (models as skill data), ADR 0084 (Renku keeps provider keys in
  `~/.config/renku/.env`), ADR 0086 (skill-directed engines), ADR 0137.
- Plan 0258 slice 5: Core defines a port (`ProviderAvailabilityReader`); the
  CLI composes it from Engines (`runtime-composition/provider-availability.ts`).
  Core does not import Engines. This plan uses the same pattern.
- `packages/engines/src/testing/fictional-provider.ts`: the `acme` provider.
- `docs/architecture/architecture-test-registry.md`.
- How Studio's server starts today: `renku studio start`
  (`cli/src/commands/studio/start-command.ts`) and the Renku Cloud sandbox
  pass provider facts in; `pnpm dev:studio` and Playwright build the server in
  `studio/vite.config.ts`; `studio/server/bin.ts` is unused.

## Inventory

Search list: the ids Engines registers (`fal-ai`, `pika`, `comfy-router`,
`replicate`, `wavespeed-ai`, `elevenlabs`, plus `world-labs` from the World
Labs module), their labels and their key variable names, matched as whole
words, case-sensitive. Model ids were found with a separate search for model
routes.

### Production code

| Place | Names | Goes to |
|---|---|---|
| `core/src/server/provider-credentials/catalog.ts` | ids, labels, key variables of 7 providers | Engines `provider-catalog/catalog.ts`; Core receives the list from its caller |
| `core/src/server/project-settings/document.ts` | `fal-ai` (Image Editing, Video), `elevenlabs` (Audio) | Decision 1 |
| `core/src/server/media-generation-review/safety.ts` | `fal.media`, `replicate.delivery`, `cdn.wavespeed.ai` | Decision 2 |
| `core/src/client/location-worlds.ts`, `core/src/server/location-worlds/persistence.ts` | `world-labs`, model `marble-1.1`, "World Labs" in errors | Engines returns provider id and model; Core saves what it receives |
| `cli/src/commands/generation/engine-context.ts` | `world-labs` special case | the media engine's provider ids |
| `cli/src/commands/location-world-command.ts` | `world-labs`, `WLT_API_KEY`, "World Labs", World Labs function and types | Engines Location World provider |
| `cli/src/commands/generation/provider-registry.ts` | each provider factory | Engines `createMediaProviders()` |
| `studio/src/features/movie-studio/project-details/project-settings-fields.tsx` | `world-labs`, `elevenlabs` filters | provider media kinds |
| `studio/src/features/movie-studio/shot-design/generated/manifest.json` | `fal-ai/...` model ids | Decision 6 |
| `studio/server/bin.ts`, `studio/vite.config.ts` | (wiring that needs the list) | Decisions 4 and 5 |

`generation-lane-section.tsx` names no provider; it only receives options.

### Tests and fixtures (switch to fictional providers)

- **Core (19):** `architecture.test.ts`; `asset-files/generation-provenance`;
  `casting/casting`; `generation/continuity-image-selection`;
  `generation/scene-storyboard-attachments`; `image-edit-attachments/attachment`;
  `image-edit-targets/targets`; `media-generation-context/context`;
  `media-generation-review/document`; `media-generation-review/preview`;
  `media-model-library/service`; `project-settings/generation-policy`;
  `project-settings/service`; `provider-credentials/service`;
  `provider-credentials/store`; `route-choice/service`;
  `shot-plans/image-copying`; `testing/project-data-fixtures.ts`;
  `video-edit-attachments/attachment`.
- **CLI (10):** `cli.test.ts`; `cast-voice-command-handlers`;
  `credentials-command`; `generation/engine-context`;
  `generation/execution-result`; `generation/models/command`;
  `generation/provider-registry`; `media-import/command`;
  `project-settings-command`; `tests/integration/cli-workflows`.
- **Codex (7):** `casting-round/casting-round`; `generation-review`;
  `generation-review-responses`; `generation-review-state`;
  `native-request-controls/validation`; `route-choice/route-choice`;
  `testing/casting-fixture.ts`.
- **Studio (26):** e2e `fixtures/studio-e2e-generation-preview.ts`,
  `fixtures/studio-e2e-project.ts`,
  `tests/regression/personal-media-model`, `tests/regression/visual-language`,
  `tests/smoke/provider-credentials-settings`; server
  `routes/provider-credentials`, `routes/generation-preview`,
  `routes/generation-requests`, `testing/fake-project-data-service.ts`; src
  `architecture.test.ts`, `codex-generation-review-panel`,
  `use-codex-generation-review`, `media-generation-prompt-mentions`,
  `media-generation-request-view`, `cast-member-panel`, `location-panel`,
  `project-settings-fields`, `project-settings-panel`,
  `beat-storyboard-image-candidates-dialog`, `shot-plan-assets`,
  `onboarding-screen`, `app-settings-dialog`, `provider-credentials-fields`,
  `studio-projects-api`, `studio-provider-credentials-api`,
  `media-card-audio-take`.
- **Excluded from the scan, unchanged:** `cli/tests/e2e/` (paid provider
  tests, decision 3); `core/drizzle/` (generated one-way migration SQL) and
  Core's migration tests (`server/database/lifecycle/migration-*.test.ts`,
  `server/commands/migrate-database.test.ts`), which feed migrations the real
  development data they convert; binary files (images carry generator
  metadata).
- **Sandbox, front door, diagnostics:** nothing found; scanned.

Fictional names: provider `acme` (label `Acme`, key `ACME_API_KEY`, makes
image, video, audio, temporary host `files.acme.test`; the Engines `acme`
media provider) and `globex` (label `Globex`, key `GLOBEX_API_KEY`, makes
`model`; keys only, no media provider), which stands in for a World Labs-like
provider. Models use the `acme` routes (`acme/image-basic`,
`acme/video-basic`, `acme/voice-basic`) or plainly fictional names.

## Architecture Shape Gate

- **Engines owns provider names.**
  - `src/provider-catalog/contracts.ts`: `ProviderDescriptor`,
    `ProviderMediaKind`.
  - `src/provider-catalog/catalog.ts`: `listProviderDescriptors()`, the
    ordered list of descriptors imported from each provider module.
  - Each provider declares its descriptor in its existing module
    (`providers/<name>/provider.ts`; `index.ts` for WaveSpeed and World Labs)
    and uses it for its `id` and `label`. No new per-provider files.
  - `src/providers/media-providers.ts`: `createMediaProviders()`.
  - `src/providers/world-labs/index.ts`: `createLocationWorldProvider()`.
  - `src/provider-catalog/provider-names-boundary.test.ts`: the scan.
  - `src/index.ts` stays a thin export list.
- **Core owns the key file, availability and request safety, not the names.**
  `server/provider-catalog/contracts.ts` defines Core's own
  `ProviderDescriptor` and `ProviderCatalog` (same shape as Engines'; Core does
  not import Engines). `provider-credentials/catalog.ts` is deleted;
  `store.ts`, `service.ts`, `resolver.ts` and
  `provider-availability/local-reader.ts` take the catalog as input.
  `media-generation-review/safety.ts` reads temporary hosts from the catalog
  it is given.
- **The CLI composes.** `runtime-composition/provider-composition.ts`
  replaces `provider-availability.ts` and returns
  `{ providerCatalog, providerAvailability }` for the edition. Command files
  pass these on; they never name a provider.
- **Studio** receives `providerCatalog` with its server options and reads
  `mediaKinds` from availability.
- **The rename** is a straight rename: one concept, one new name, every
  caller updated, no aliases.
- **Forbidden:** a provider id, label, key variable or temporary host outside
  Engines in the scanned packages; a "model family", "provider kind" or
  "audio-only" flag; a second copy of the descriptor list; a Core global or
  registration call for provider data; Studio `src/` or `server/` importing
  Engines; listing helper names in the scan; a leftover `lane` name for this
  concept.
- **Stop and revise if:** Core needs Engines types to compile; a command
  handler starts branching on a provider; the Studio generation-type code
  needs more than "media kinds include the type's kind"; the scan needs a
  file-by-file allowlist beyond its named exclusions; threading
  `providerCatalog` reaches `createProjectDataService()` itself.

## Contracts

Engines (public entry):

```ts
type ProviderMediaKind = 'image' | 'video' | 'audio' | 'model';
interface ProviderDescriptor {
  id: string;
  label: string;
  environmentVariable: string;
  mediaKinds: readonly ProviderMediaKind[];
  temporaryMediaHosts: readonly string[];   // decision 2; [] when none
}
function listProviderDescriptors(): readonly ProviderDescriptor[];   // today's Settings order
function createMediaProviders(): MediaProvider[];                     // every shipped media provider
function createLocationWorldProvider(): LocationWorldProvider;
interface LocationWorldProvider { id: string; label: string; generate(input: LocationWorldRequest): Promise<LocationWorldResult> }
// LocationWorldResult = today's World Labs result + { provider: string; model: string }
```

- Removed from the public entry: the six `create<Provider>MediaProvider`
  factories, `generateWorldLabsLocationWorld`, `fetchElevenLabsVoiceSampleAudio`
  and the `WorldLabs*` types. Their only outside callers are updated or move
  into Engines.
- `@gorenku/studio-engines/testing` adds `FICTIONAL_PROVIDER_DESCRIPTORS`
  (`acme`, `globex`).

Core:

- `ProviderDescriptor`, `ProviderCatalog` (`readonly ProviderDescriptor[]`).
- `readProviderCredentials({ providerCatalog, homeDir })`,
  `updateProviderCredentials({ providerCatalog, homeDir, update })`,
  `resolveRenkuProviderCredential(provider, { providerCatalog, homeDir })`,
  `createLocalProviderAvailabilityReader({ providerCatalog, homeDir })`.
- Removed: `listProviderCredentialDescriptors`,
  `findProviderCredentialDescriptor`, `ProviderCredentialDescriptor`,
  `ProviderCredentialId`.
- `ProviderAvailability.mediaKinds: ProviderMediaKind[]`;
  `GENERATION_TYPE_MEDIA_KINDS: Record<GenerationType, ProviderMediaKind>`
  (image and imageEdit → image).
- `persistLocationWorldGeneration` input `provider` adds `name` and `model`;
  `LocationWorldGenerationReport.provider` becomes
  `{ name: string; model: string; operationId: string; worldId: string }`;
  the saved file's `origin` is `provider.name` (same stored value as today).
- Decision 1: generation type `provider: string | null`. A generation type
  with no provider must have `chooseRouteBeforeGenerating: true`; Core refuses
  otherwise with `PROJECT_SETTINGS003` (change) or `PROJECT_SETTINGS002`
  (document), at the `chooseRouteBeforeGenerating` path.
  `GenerationWorkflowPolicy.provider` becomes `string | null`. Settings
  version stays 10: every stored document remains valid. `preselectRoute`
  returns the skill's `suggested`, then the saved Project choice, else
  `null`; it no longer falls back to the first available provider.
- Decision 2: `assertSafeMediaGenerationRequest(value, kind, providerCatalog)`
  refuses a link whose host ends with any descriptor's
  `temporaryMediaHosts`, plus today's generic `storage.googleapis.com` and
  `amazonaws.com`; error codes unchanged
  (`CORE_MEDIA_GENERATION_REVIEW_UNSAFE`, `CORE_MEDIA_GENERATION_PROVENANCE_UNSAFE`).
  `validateMediaGenerationProvenance(value, providerCatalog)`. These take
  `providerCatalog` in their input: `readMediaGenerationReview`,
  `readMediaGenerationPreview`, generation job record and import
  (`generation-jobs/commands.ts`, `generation-jobs/provenance.ts`), media
  attachments (`generation/attachments.ts`,
  `generation/scene-storyboard-attachments.ts`,
  `shot-plan-dialogue-audio/attachment.ts`) and cast voice samples
  (`cast-voices/validation.ts`), through the project data service methods that
  reach them. Receipts keep today's rule (no signed links or secrets).

Rename (recommended name shown; the alternative swaps the same places):

| Today | New |
|---|---|
| `GenerationLane`, `GENERATION_LANES`, `GENERATION_LANE_LABELS`, `GENERATION_LANE_SLUGS` | `GenerationType`, `GENERATION_TYPES`, `GENERATION_TYPE_LABELS`, `GENERATION_TYPE_SLUGS` |
| `GenerationLaneSettings`, `GenerationLaneModel`, `MEDIA_PURPOSE_GENERATION_LANES` | `GenerationTypeSettings`, `GenerationTypeModel`, `MEDIA_PURPOSE_GENERATION_TYPES` |
| `workflowPolicy.lane` | `workflowPolicy.generationType` |
| route choice `lane`, `laneLabel` | `generationType`, `generationTypeLabel` |
| Codex route chooser `saveAsLaneDefault` | `saveAsProjectDefault` |
| CLI `--lane` (`settings generation show/set`, `generation route options`), `CLI175` message | `--type`, "Unknown generation type" |
| Default Model List `lanes`; `DefaultModelListResource.lanes` | `generationTypes`; `formatVersion` up by one |
| `core/src/client/generation-lanes.ts`, `studio/.../generation-lane-section.tsx` (`GenerationLaneSection`), `cli/.../project-settings/generation-lane-command.ts` | `generation-types.ts`, `generation-type-section.tsx` (`GenerationTypeSection`), `generation-type-command.ts` |

Visible Studio text does not change: sections keep their titles ("Image
Generation", "Image Editing", "Video Generation", "Audio Generation").

CLI: `createProviderComposition({ homeDir?, mediaEngine? })` →
`{ providerCatalog, providerAvailability }` from `runtime-composition`.
`createExecutionContext` refuses a provider the media engine does not
register with today's `ENGINE_PROVIDER_UNSUPPORTED`. The paid tests compose
their catalog from `listProviderDescriptors()`.

Studio: `startMovieStudioServer` and `createStudioApiMiddleware` options gain
`providerCatalog`; provider-credentials and generation preview routes pass it
to Core. Generation type options: a provider is offered when its `mediaKinds`
include `GENERATION_TYPE_MEDIA_KINDS[type]`. Decision 1: the provider select
shows "Not chosen" for a generation type with no provider.

studio-skills (`experimental-cloud`): `media-producer/references/default-models.json`
key and `formatVersion`; "lane" wording and `--lane` in every skill;
`media-producer/SKILL.md` and `references/route-choice.md`: with no saved
provider, pass `suggested` = the first provider in the list usable here (saved
key locally, connected MCP server in Renku Cloud) with its recommended model.

## Implementation Slices

1. **Rename "lane".** Every row of the rename table across Core, CLI, Codex,
   Studio and studio-skills; current docs (`docs/cli/commands.md`,
   `docs/architecture/cloud-edition.md`, `media-generation.md`,
   `reference/domain-vocabulary.md`, `reference/studio-skills.md`). Done
   first, so later slices use the new name. Shot Plan timeline lanes stay.
2. **Engines catalog and provider list.** Descriptors in each provider module
   (with `mediaKinds` and `temporaryMediaHosts`); `provider-catalog/`;
   `createMediaProviders()`; Location World provider; `/testing` fictional
   descriptors; public entry updated. Engines tests: every shipped media
   provider has a descriptor with the same id and label; order matches
   today's Settings.
3. **Core takes the catalog.** New `provider-catalog/contracts.ts`; delete
   `provider-credentials/catalog.ts`; store, service, resolver and local
   reader take `providerCatalog`; `mediaKinds` and
   `GENERATION_TYPE_MEDIA_KINDS`; Location World persistence takes `name` and
   `model`. Core tests use a fictional catalog.
4. **CLI composition.** `provider-composition.ts`; `provider-registry.ts` uses
   `createMediaProviders()`; `engine-context.ts`, `credentials-command.ts`,
   `location-world-command.ts`, `studio/start-command.ts`,
   `staging-recording/chrome-recording.ts`, `codex-server-options.ts`,
   `generation/route-options.ts` pass the catalog. Sandbox
   `studio-process.ts` spreads `createProviderComposition()`.
5. **Studio.** Server options and routes; generation type options by media
   kind; `vite.config.ts` (decision 4); delete `server/bin.ts` (decision 5).
6. **Decision 1.** `document.ts` defaults, settings schema and validation,
   generation policy type, `preselectRoute`, Studio "Not chosen", CLI
   `settings generation show` output; studio-skills route-choice text.
7. **Decision 2.** `safety.ts` reads hosts from the catalog; the Core commands
   in Contracts take `providerCatalog`; CLI generation, media import, cast
   voice and job commands, the Studio preview routes and the Codex server
   options pass it.
8. **Tests to fictional providers:** every file in the Inventory test list.
9. **Decision 6:** move the manifest; update
   `.agents/skills/generate-assets/scripts/generate-shot-design-asset.mjs`,
   its `SKILL.md` and `references/shot-design-asset-map.md`.
10. **The scan** and its registration.

## Tests And Guardrails

- **The scan** (`packages/engines/src/provider-catalog/provider-names-boundary.test.ts`):
  - names: every descriptor's `id`, `label`, `environmentVariable` and
    `temporaryMediaHosts`, plus every `createMediaProviders()` id;
  - files: `git ls-files` for `packages/{core,cli,studio,codex,sandbox,front-door,diagnostics}`,
    skipping files with a NUL byte, `packages/cli/tests/e2e/`,
    `packages/core/drizzle/` and Core's migration tests;
  - match: whole word, case-sensitive; the failure lists every file, line and
    name;
  - a self-check proves the matcher finds a planted name in a sample string,
    so an empty list cannot pass silently.
  - Added to `check:architecture`; registered in the registry as
    "Provider Names Stay In Engines".
- Core's and Studio's architecture tests drop the vendor SDK names; Core keeps
  its "no Engines import" check.
- Behavior tests:
  - credentials read, save and resolve with a fictional catalog; an unknown
    provider is refused as today;
  - generation types: `acme` in all four, `globex` in none, a fictional
    audio-only provider only in Audio;
  - cloud availability: `globex` is `not-in-cloud`; media kinds carried;
  - Location World report and saved `origin` come from the provider's
    result;
  - decision 1: new project defaults; refusing "ask" off with no provider;
    the Route Chooser preselects the suggestion, then the saved choice, else
    nothing;
  - decision 2: a review, preview, recorded job and imported record holding
    an `acme` temporary link are each refused with today's codes, naming
    every field; the same link passes with a catalog that does not list the
    host;
  - rename: existing settings and route-option tests use the new flag and
    field names; no test mentions the old name.
- `pnpm check` (includes `check:cloud-parity`); studio-skills `pnpm test`.

## Documentation

- New `docs/decisions/0138-keep-provider-names-in-engines.md`: Engines owns
  descriptors and temporary hosts; Core takes them as a port; the scan;
  decisions 1–2 as chosen; the name that replaces "lane".
- Update notes at the top of ADR 0084 (catalog owner) and ADR 0114 (the scan
  exists).
- `docs/architecture/media-generation.md` (credential ownership lines),
  `docs/architecture/architecture-test-registry.md`,
  `packages/engines/README.md` (catalog, provider list, Location World
  provider), the docs in slice 1.
- Plan 0258 is not edited.

## Final Verification

- `pnpm build`, `pnpm check`, `pnpm test`, `pnpm test:integration`,
  `pnpm test:e2e:studio:smoke`; studio-skills `pnpm test`.
- Run the scan alone and read its output; plant a provider id in a scratch
  test file, confirm it fails, remove it.
- `renku credentials` and Studio Settings on this machine list the same seven
  providers in the same order; a saved key still resolves (no paid request).
- Urban Basilica: `renku settings generation show` shows its stored providers
  unchanged; Location World `show` unchanged.
- `git grep -n -w -i -E "lanes?"` in the scanned packages and studio-skills
  finds only Shot Plan timeline uses.
- Shape review: `git diff --stat`; read every changed `index.ts`;
  `provider-composition.ts`, `catalog.ts`, `safety.ts` stay small; no
  formatting churn.

## Build Notes

- Codex also checks the values people pick in panels (native request
  controls) with the catalog, so the temporary-link check runs everywhere it
  did before, Codex panels included.
- Codex's casting round ticks no route in advance when the image generation
  type has no provider; the skill or the person picks one.
- Studio's Route Chooser says no provider can be used only when none is
  available; an empty preselection is now the normal case.
- The CLI's `RunRenkuCliOptions` and `CliCommandRuntime` take an optional
  `providerCatalog` beside `mediaEngine`, so test runtimes (CLI tests, the
  sandbox's test CLI) compose fictional providers.
- Provider folder `index.ts` files stay the module entries; the Engines lists
  import through them.
- Engines unit 227, Core 1,039, Codex 161, CLI 263, Studio 993, skills 157;
  `pnpm check`, `pnpm test`, `pnpm test:integration` and
  `pnpm test:e2e:studio:smoke` pass. Under heavy machine load, some
  integration scenarios fail on shared temporary folders and pass when rerun
  alone.

## Completion Checklist

### Review Area

- [x] Decisions 1, 3 and 5 answered by the user.
- [x] The new name, decisions 2, 4 and 6 answered before code.
- [x] No provider id, label, key variable or temporary host outside Engines in
      the scanned packages; the scan proves it.
- [x] No model id outside Engines and skills: every model id in the Inventory
      is gone; final review found no new one.
- [x] Final shape matches the Architecture Shape Gate; no god file or broad
      dispatcher.
- [x] No compatibility shims: removed exports, Core functions and old names
      have no aliases.

### Architecture And Contracts

- [x] Engines: descriptors (with media kinds and temporary hosts),
      `listProviderDescriptors`, `createMediaProviders`,
      `createLocationWorldProvider`, `/testing` fictional descriptors.
- [x] Core: `ProviderCatalog` port; credential, availability and safety entry
      points take it; `catalog.ts` deleted; `mediaKinds`; Location World
      provider input.
- [x] Core does not import Engines; `createProjectDataService()` unchanged.
- [x] CLI: `createProviderComposition`; no command names a provider.
- [x] Studio: server option; generation types by media kind; Studio `src/`
      and `server/` import no Engines.
- [x] Structured errors unchanged in code and meaning, plus the decision 1
      issue and the renamed `CLI175` message.

### Implementation Slices

- [x] Slices 1–10 complete, each in its planned files.
- [x] studio-skills: rename, Default Model List key and `formatVersion`,
      route-choice suggestion text.

### Tests And Guardrails

- [x] Every Inventory test file uses fictional providers.
- [x] Paid suites unchanged in place, skipped without `RUN_*`, excluded from
      the scan by name.
- [x] Scan in `check:architecture` and in the registry.
- [x] Behavior tests from Tests And Guardrails.

### Documentation

- [x] ADR 0138; update notes on 0084 and 0114.
- [x] media-generation.md, architecture-test-registry.md, Engines README,
      slice 1 docs, generate-assets skill files.

### Final Verification

- [x] Commands in Final Verification pass.
- [x] Planted-name check done.
- [x] Local Settings, `renku credentials` and Urban Basilica checks done.
- [x] No "lane" left for this concept.
- [x] `git diff --stat` reviewed; large files inspected; `index.ts` files
      thin; no formatting churn.
- [x] Only then mark the plan built.
