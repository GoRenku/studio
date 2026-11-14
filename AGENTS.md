# Agent Rules for Renku Studio

## Top Instruction: Keep Scope Relevant And Make Expansion Obvious

Good engineering judgment is required. Identify edge cases that are directly
relevant to the requested behavior, preserve data integrity, fail clearly, and
add useful validation, warnings, and structured errors at the correct owning
layer. Do not interpret scope discipline as permission to ignore realistic
failure cases or deliver a fragile implementation.

The hard boundary is unrelated product expansion. Do not silently turn a
focused request into a redesign of an adjacent workflow, policy, permission
model, Settings surface, CLI contract, provenance model, or future system.

Before adding behavior or machinery that the user did not state directly:

- trace it to a current accepted product rule, a concrete edge case of the
  requested behavior, or a hard architecture, data-integrity, security, or
  operational requirement;
- explain why the requested outcome cannot be delivered safely without it;
- prefer the existing owner and contract when they already handle the concern;
- if it introduces an adjacent product choice rather than a necessary
  implementation detail, stop and present it to the user separately before
  implementation; and
- do not use a hypothetical future need as sufficient justification.

Plans and implementation handoffs must make expansion easy to notice. Do not
bury consequential choices in a long plan, migration section, or checklist.
Near the top of every substantial plan, add a concise **Review Attention**
summary that calls out:

- behavior added beyond the user's literal request and why it is necessary;
- new or changed Settings, flags, commands, routes, public contracts, schema,
  diagnostics, warnings, or error policies;
- migrations, data cleanup, file moves, deletions, and other destructive or
  difficult-to-reverse effects;
- existing behavior deliberately kept unchanged;
- assumptions that materially affect the implementation; and
- decisions or scope expansions that need explicit user approval.

Repeat these points in the user-facing plan handoff. A detailed plan may remain
long when the work is genuinely broad, but its major decisions and surprises
must never require the user to discover them by reading every section.

For example, a shared numbering and project-folder request may require relevant
collision handling, validation, and migration safety. It does not by itself
authorize redesigning the existing FDX import workflow. Any proposed FDX change
would need to be called out as separate scope and approved explicitly.

For the current local Studio work, Urban Basilica is the only populated local
Project database. A request for a fresh Urban Basilica folder means rebuilding
that folder from the backed-up populated database, not creating a fresh
database and not designing customer-fleet migration infrastructure, unless the
user explicitly changes that scope.

## Top Instruction: Architecture Is A Hard Gate

Do not make or accept a fix that is architecturally incorrect, even when it
appears to solve the immediate bug.

Renku Studio architecture rules are hard boundaries, not preferences. A change
is not complete, acceptable, or review-ready if it fixes behavior by putting
business logic in the wrong layer, bypassing the package that owns the domain
rule, duplicating validation in an adapter, or creating a shortcut around the
current contract.

The default behavior must be:

- fix the ownership boundary first, then fix the bug inside that boundary;
- stop and redesign the slice when the obvious patch would cross a package,
  storage, schema, command, or UI ownership line;
- reject route-local, CLI-local, React-local, or agent-local business rules
  when the rule belongs in `packages/core`;
- reject broad escape-hatch APIs that let adapters write arbitrary domain state
  instead of calling focused core commands;
- reject "temporary" server, CLI, or UI validation whose real purpose is to
  compensate for missing core validation;
- keep durable metadata mutations behind core-owned commands and services;
- keep Studio server handlers thin: read HTTP params/body, call core, serialize
  the core response, and translate structured errors;
- keep CLI handlers thin: parse flags/files, call core, format output, and
  report structured diagnostics;
- keep React feature code as a projection consumer that sends user intent to the
  server instead of enforcing project metadata rules locally.

If a bug exposes a missing core command, missing domain validator, weak service
contract, or vague ownership boundary, add or correct that architecture as part
of the fix. Do not patch around it in the caller.

Concrete examples of forbidden fixes:

- adding Studio server route logic that decides whether an asset belongs to a
  Cast Member, Location, Lookbook, dialogue, take, or dependency slot;
- allowing HTTP or CLI code to call a generic state patch API to mutate durable
  take metadata;
- adding React checks that decide whether generated media can be used as a
  selected dependency when core does not enforce the same rule;
- adding CLI-specific purpose or provider business logic instead of using the
  shared core generation service;
- accepting invalid project state and relying on a later panel, preflight, or
  render path to interpret or repair it.

When reviewing code, treat architectural boundary violations as high-severity
issues even if tests pass and the UI appears to work.

## Top Instruction: Architecture Tests Must Not Encode Implementation Names

Do not add or keep architecture tests that hard-code current implementation
function names, class names, private helper names, local variable names, or
command/service inventories as source-text strings.

Architecture tests must protect stable boundaries, not freeze today's internal
names. This is a hard rule. A test is not acceptable if a normal refactor inside
the owning layer, such as renaming a helper function or adding a routine command,
requires editing the architecture test.

Architecture tests should prefer:

- import-boundary checks, such as a UI package not importing server or database
  modules;
- stable public contract shape checks, when the exact public shape is the
  accepted architecture contract;
- runtime boundary tests that prove invalid state fails before a write;
- broad capability checks that name the forbidden capability rather than the
  current helper that happens to implement it.

Architecture tests must not:

- use source-text "needles" for project function names;
- list every allowed command, service method, helper, or purpose-specific
  implementation function;
- ban one retired function name when the real boundary is an import path, package
  layer, public contract shape, or runtime behavior;
- reintroduce old implementation names as compatibility sentinels.

Exceptions are allowed only for stable external APIs or package/import names when
the API or import itself is the architecture boundary being protected.

## Top Instruction: AI Artifacts And Prompts Are Opaque

Do not validate, semantically parse, score, repair, embellish, rewrite, or
otherwise try to understand the creative contents of AI prompts, generated
media, reference media, or sheet-like artifacts in Studio runtime code.

Presentation-only tokenization is allowed when it preserves the exact authored
value. For example, an editor may tokenize Markdown for syntax highlighting,
provided those tokens are used only to style the text and never to validate,
change, interpret, or make decisions from its creative contents.

This is a hard architecture rule. The accepted decision is
`docs/decisions/0041-keep-ai-artifacts-and-prompts-opaque.md`, and the current
cleanup plan is `plans/active/0103-opaque-ai-artifacts-and-prompts.md`.

Studio may validate the envelope it owns:

- generation purpose, target, owner relationship, and selected dependency slot;
- asset id, asset file id, media kind, MIME type, and project-relative path;
- provider model, route, parameter schema, input count, cost, approval token,
  and receipt/provenance;
- deterministic generation metadata such as prompt-sheet visual style and
  notation mode;
- prompt field presence and type when a provider route requires a prompt;
- preview safety, including rejecting local paths, secrets, or provider upload
  URLs in stored or displayed preview payloads.

Studio may also own deterministic generation transforms for accepted
application workflows. These are product-purpose optimizations, not user/agent
creative choices. For example, `scene.storyboard-sheet` may keep its strict
provider prompt and fixed composite layout because it exists to generate
several storyboard images in one request. Location hero images, profile images,
and similar app-specific display/reference artifacts may also have
Studio-owned prompt scaffolding when the product purpose is explicit.

Prompt-sheet metadata must use orthogonal options. Visual style and notation
mode are separate axes: motion annotation can apply to either a cinematic sheet
or a hand-drawn sheet.

Studio must not validate the creative artifact contents:

- do not require prompt text to mention specific shots, references, provider
  tokens, captions, panels, motion, or house-template phrases;
- do not require generated or reference images to contain panels, labels,
  readable text, diagrams, contact-sheet regions, style sections, shot coverage,
  character matches, location matches, or any other visual content;
- do not require audio or video references to contain expected words, timing,
  actions, camera movement, or continuity;
- do not encode sheet internals such as panel count, panel ids, panel order,
  captions, annotation keys, hard constraints, or shot representation into
  schemas, DTOs, validators, previews, or UI state;
- do not validate generated media contents against deterministic metadata such
  as prompt-sheet visual style or notation mode;
- do not move these checks into Studio routes, CLI handlers, React components,
  or skill wrappers.

Agents, agent instructions, evals, and user review may inspect artifacts and
recommend prompt/sheet/reference strategies. Those recommendations must remain
agent-owned workflow guidance, not Studio runtime contracts. The key
differentiator is ownership of the choice: creative choices belong to the user
and agent loop; accepted application-specific output shapes and optimizations
may belong to Studio. If ownership is unclear, treat it as a product and
architecture decision before adding or removing core prompt logic.

## Top Instruction: Model Knowledge Lives In Engines And Skills

Provider and model ids, limits, labels and native request field names belong
only in `packages/engines` provider modules and in studio-skills. Codex panels,
Studio, CLI and Core consume Skill-supplied Route Descriptions and
schema-derived Native Request Controls; they never read, branch on or encode a
provider or model id beyond echoing it back and matching provenance against
the described route.

This is a hard architecture rule. The accepted decision is
`docs/decisions/0114-describe-models-as-skill-data-in-codex-panels.md`.

That means:

- do not add per-model folders, files, components, tools, UI resources, HTML
  builds, server options, Vite modes, fixtures or tests to Codex, Studio, CLI
  or Core;
- do not add a "route kind", "model family" or "panel variant" enum or any
  other disguised model discriminator;
- do not read native request fields from provenance except through a
  Skill-declared Script Location;
- variation in a panel is limited to its closed purpose-level vocabulary
  (script layout, voice binding, emphasis, region modes, control kind); a new
  interaction shape is a product decision and an ADR update, never a quiet
  field;
- Codex panel and Studio panel tests use fictional routes only.

Reviewers treat model knowledge in these packages as a high-severity boundary
violation even when tests pass.

## Top Instruction: Use Shadcn UI Controls Only

In `packages/studio`, it is strictly forbidden to use raw HTML form or
interactive controls in feature code. Always use the local shadcn-style
components from `packages/studio/src/ui`, with no exceptions.

That means:

- do not write raw `<button>`, `<input>`, `<select>`, `<textarea>`, `<dialog>`,
  or similar browser controls in feature components;
- use `Button`, `Input`, `Select`, `Textarea`, `Dialog`, `Slider`, `Tabs`, and
  other local shadcn primitives instead;
- if a needed shadcn primitive does not exist yet, add a local `src/ui/*`
  component first, then consume that component from feature code;
- feature code may use semantic non-control HTML such as `section`, `fieldset`,
  `legend`, `div`, `span`, and `p` for structure and copy.

## Top Instruction: Keep UI Copy Intentional

Do not invent visible UI text just to fill space. In particular, do not show raw
filenames, kebab-case identifiers, asset ids, generated role names, or generic
pick labels on visual cards unless that copy is meaningful product/domain text
that the user or current data model actually supplies.

If a visual surface does not have useful text to show, keep the surface quiet
and let the image, controls, and surrounding section title carry the interface.

## Top Instruction: Preserve Existing Formatting

Do not reformat existing files as part of an unrelated change. Format-only
churn is a defect even when tests, typechecks, and lint pass.

The default behavior must be:

- preserve each file's existing quote style, indentation, line wrapping,
  import layout, trailing-comma style, and other local formatting;
- make narrow edits with `apply_patch` instead of rewriting complete files for
  small changes;
- use only the repository-owned Prettier configuration when formatting is
  explicitly required;
- never run Prettier, ESLint `--fix`, or another formatter across touched files
  merely because those files were edited;
- never use formatter defaults when the repository does not provide an
  accepted formatter configuration;
- inspect `git diff --stat` and the complete diff before completion;
- stop and remove formatting churn when a small behavioral change produces
  widespread quote, whitespace, import-layout, or line-wrapping changes.

Running `prettier --write`, `eslint --fix`, or an equivalent full-file rewrite
requires either an explicit user request to format the affected files or a
repository task whose accepted scope is formatting. A formatter configuration
reduces accidental style changes; it does not authorize unrelated full-file
formatting.

## Top Instruction: Desktop-First Verification

Renku Studio is not intended for mobile use. Do not test, optimize, or report
mobile viewport behavior unless the user explicitly asks for mobile support.

## Top Instruction: No Shims, No Compatibility Layers

Renku Studio is pre-customer software and will be continuously iterated.

During this phase, do not preserve backwards compatibility in code, tests, file
structure, package exports, command behavior, schemas, or documentation.

That means:

- do not keep old names as aliases;
- do not add shims for prior APIs;
- do not add fallback branches for old structures;
- do not add compatibility layers;
- do not add duplicate convenience fields, convenience DTO properties, derived
  mirrors, or parallel state whose purpose is to make an old or intermediate
  model easier to keep using;
- do not add wrapper components, wrapper functions, adapter files, facade
  modules, or thin pass-through helpers whose main purpose is to preserve,
  rename, or locally repackage another API, component, command, route, schema,
  or import path;
- do not add convenience re-exports to avoid fixing callers;
- do not keep tests whose only purpose is to reject, warn about, repair,
  translate, or otherwise recognize an obsolete format;
- do not keep old loaders after the model changes;
- do not add warnings, errors, diagnostics, repair paths, migration-at-read
  paths, or special validation branches whose purpose is to recognize an
  obsolete shape by name;
- do not mention obsolete names in new code unless a document is explicitly
  describing a historical decision or a one-way database migration is converting
  already-existing development data to the current shape.

When a name, owner package, API, folder structure, schema, route, command, or
file format changes, update callers directly to the new shape and delete the
obsolete code.

Tests should describe the current intended behavior only. They should not become
a museum of previous iterations.

Current code should read as if obsolete models never existed. One-way database
migrations may mention old table names, column names, ids, or JSON fields only
to transform existing development data into the current model. Runtime code
must not preserve those names as recognized concepts.

When working in this repository, prioritize clarity, explicit contracts, and
small focused changes.

## Project Shape

Renku Studio is a pnpm monorepo with these initial packages:

- `packages/core` (`@gorenku/studio-core`) owns Studio domain types, validation,
  workflow primitives, and shared non-UI logic.
- `packages/cli` (`@gorenku/studio-cli`) owns the `renku-studio` command-line
  surface.
- `packages/engines` (`@gorenku/studio-engines`) owns model-provider catalogs,
  schema-first validation, simulation, and AI provider adapters.
- `packages/studio` (`@gorenku/studio`) owns the browser Studio application.

`packages/engines` should stay focused on asset generation engines. Do not add
legacy Renku timeline/export producers, Remotion, FFmpeg final-render producers,
or old execution-plan bridge code unless the user explicitly decides to redesign
those concepts for Studio.

## Local Companion Projects

This machine has two local projects that are relevant when working on Renku
Studio:

- `$HOME/Projects/aitinkerbox/studio-skills/` is the sister project for
  defining and maintaining Studio agent skills. When a change affects skill
  contracts, workflows, examples, or agent-facing instructions, check that
  project instead of assuming all skill guidance lives in this repository.
- `$HOME/renku-movies/urban-basilica` is the real sample movie project
  being built alongside Studio. Use it for debugging and verification when a
  bug or workflow needs realistic project data.

The old in-repository `sample-project/` directory and `sample-project.yaml`
file are no longer current. Do not use them as examples, fixtures, fallback
formats, or debugging targets. Any current instructions that point to those
paths are stale and should be removed or replaced with the real project above.

## Build and Test Commands

Use root commands for the new Studio workspace only:

```bash
pnpm build
pnpm test
pnpm lint
pnpm check
```

Use focused commands when touching one package:

```bash
pnpm build:core
pnpm test:engines
pnpm test:cli
pnpm dev:studio
```

Do not run `pnpm install`, `pnpm add`, or other package-management commands
unless the user explicitly asks for dependency installation.

## Documentation Rules

- Use `docs/` for accepted project documentation.
- Use `plans/active/` for current implementation plans and open design work.
- Use `plans/exploration/` for rough product, UI, story, and workflow
  exploration.
- Use `docs/decisions/` for accepted technical or product decisions.
- During naming sweeps, do not edit old or historical plan files just to replace
  names. Update only the currently used plan when the naming change affects the
  active implementation direction.
- When a plan becomes accepted project direction, summarize the final decision
  in `docs/` instead of leaving the plan as the only source of truth.
- Write plans for the current pre-customer iteration model. Do not describe
  long-lived coexistence, migration periods, compatibility aliases, fallback
  command paths, or "until the new path exists" behavior unless the user
  explicitly asks for a staged migration. When a plan changes an API, command,
  schema, file structure, or workflow, plan to update callers directly and
  remove the old path in the same implementation slice.
- Plans must be reviewable before implementation. Name public commands,
  contracts, folders, files, package responsibilities, and domain concepts
  deliberately in the plan. Do not defer interface-level naming with phrases
  such as "names can be refined during implementation"; only low-level local
  variable or private helper naming may be left to implementation.
- Use `plans/PLAN_TEMPLATE.md` for new active implementation plans. Any plan
  that changes production code must include an Architecture Shape Gate before
  implementation begins. That gate must name the intended module/file layout,
  public entrypoints, internal ownership split, dispatcher or registry shape,
  and explicit stop conditions for preventing god files, broad switchboards,
  catch-all helpers, and monolithic owning-layer implementations.
- Every active implementation plan must include a detailed, comprehensive
  completion checklist near the end of the document, similar in depth to
  `plans/active/0042-shot-video-take-generation-plan-architecture.md`. Group
  checklist items by review area, architecture/contracts, implementation slices,
  UI/CLI/agent surfaces when relevant, validation/tests, documentation/ADR work,
  and final verification. The checklist should be specific enough that a reviewer
  can track implementation progress without rereading the full plan.
  The checklist must include final architecture-shape verification: inspect the
  diff, inspect large or heavily modified files, confirm `index.ts` files remain
  thin entrypoints unless explicitly planned otherwise, and confirm no checklist
  item was satisfied by accepting unreviewable code structure.

## Very Important: Fail Fast With Structured Errors

Do not add fallback behavior unless there is a very good reason for a valid,
explicitly specified case.

The default behavior should be:

- fail fast when required configuration, mappings, files, schema data, or inputs
  are missing or invalid;
- report failures through a systematic error mechanism with clear error codes;
- avoid loose `throw new Error(...)` usage at package boundaries;
- avoid silent defaults that hide broken setup or incomplete data;
- avoid guessing user intent from old names, old folder structures, or partial
  matches.

Fallbacks are allowed only when the behavior is deliberately designed,
documented, and tested as part of the current architecture. They must not be used
to preserve obsolete behavior or paper over invalid state.

## Very Important: Naming Is Architecture

Naming is a core architecture concern in Renku Studio. Never create generic
placeholder names when a domain name exists.

The default behavior should be:

- use deliberate names from the domain vocabulary in
  `docs/architecture/data-model-and-storage.md`;
- follow the detailed naming rules in `docs/architecture/naming-guidelines.md`;
- use plain domain names for public contract objects, such as `Project`,
  `Episode`, `Sequence`, `Scene`, `Clip`, `CastMember`, and `VisualLanguage`;
- reserve suffixes such as `Setup` and `Record` for internal boundary-specific
  shapes;
- avoid broad placeholder names such as `data`, `item`, `manager`, `helper`,
  `detail`, `snapshot`, `view`, and one-off verb filenames such as `create.ts`
  or `open.ts`;
- rename callers directly when names change instead of adding aliases.

If a name feels temporary or vague, stop and choose a clearer domain name before
writing code.

For `packages/studio` frontend structure, component naming, service boundaries,
hooks, and React conventions, follow the progressive guidance in
`docs/architecture/front-end-guidelines.md`.

## Very Important: Drizzle Migrations Use Drizzle Kit

Before changing database schemas or migrations, look up the current Drizzle
migration documentation and follow the documented Drizzle Kit workflow.

For Renku Studio project databases:

- the Drizzle TypeScript schema is the source of truth;
- generate SQL migrations with the `drizzle-kit` CLI;
- apply SQL migrations with the `drizzle-kit` CLI;
- do not hand-write TypeScript migration registries;
- do not copy generated SQL into TypeScript files;
- do not manually edit generated migration SQL unless the current architecture
  explicitly calls for a custom migration;
- keep generated migration files in the package-owned migrations folder;
- document any intentional custom migration before adding it.

The accepted details live in
`docs/architecture/reference/drizzle-migrations.md`.

## Very Important: Structured Diagnostics At Package Boundaries

Use `@gorenku/studio-diagnostics` for package-boundary errors, validation
issues, and agent-readable command failures.

The default behavior should be:

- report structured errors with stable domain-prefixed codes;
- collect all actionable validation issues before failing;
- distinguish warnings from errors;
- include locations and suggestions when they help the caller fix the problem;
- serialize structured errors consistently in CLI and Studio HTTP responses.

Do not create structured diagnostics specifically for obsolete schemas,
commands, fields, aliases, or compatibility shapes. Once a model is replaced,
runtime validation should describe only the current contract; obsolete shapes
should not get named warnings, repair suggestions, compatibility errors, or
agent-readable guidance.

For import YAML, unknown fields are warnings and must be ignored. They must
never drive database schema, DTO, or API shape changes. Required fields that are
missing or invalid are errors.

The accepted details live in
`docs/architecture/structured-diagnostics.md`.

## Very Important: No Re-Export Stubs Or Compatibility Barrels

Do not add files whose purpose is to re-export types, functions, classes,
constants, components, commands, resources, or database access helpers from
another module. This rule applies both across workspace packages and inside a
single package.

The default behavior should be:

- import from the package that owns the concept;
- add that package as an explicit dependency when needed;
- update callers directly when ownership changes;
- avoid barrels that make one package, folder, or layer look like it owns
  another module's API;
- delete obsolete import paths instead of preserving them through re-export
  files;
- move the implementation to the owning module if ownership has genuinely
  changed, then update callers to import from that owner.

Re-exporting is allowed only in `index.ts` files when the index is an
intentional public entrypoint for a package or clearly bounded module API. Even
then, it must not be used as a shortcut to avoid fixing callers after a rename,
move, or ownership change. Non-index files must not be re-export facades.

## Very Important: Keep Code Structure Reviewable

Follow `docs/architecture/coding-practices.md`.

Do not write large exported functions that route many unrelated command paths,
dispatch many purposes, parse files, call services, format output, and emit side
effects in one body.

The default behavior should be:

- keep functions focused and shallow;
- avoid nested ternary dispatch;
- avoid long `if` / `else if` command and purpose chains;
- use command handlers, dispatch tables, typed registries, focused parsers, or
  purpose-specific modules when code branches by command, purpose, provider,
  route, or media kind;
- keep exported command entry points thin but properly structured;
- add lint rules or focused static tests when refactoring a complex command area
  so the complexity does not return.

The CLI is a crucial human-facing and agent-facing contract. It must remain a
thin wrapper over core, but thin code is not allowed to be a single tangled
function.

## Coding Rules

- Keep package names product-scoped under `@gorenku/studio-*`.
- Keep local folder names short: `core`, `cli`, `studio`, and later `engines`.
- Do not introduce dependencies on the old `@gorenku/core`,
  `@gorenku/providers`, or `@gorenku/compositions` packages from the Studio app.
- Prefer straightforward TypeScript over speculative defensive code.
- Do not generate build artifacts into source directories.
- Never delete files, reset changes, or run destructive git commands without
  explicit user confirmation.
