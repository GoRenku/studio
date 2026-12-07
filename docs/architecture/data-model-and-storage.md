# Renku Studio Data Model And Storage

Previs reads retain every registered revision, including unavailable renders.
Each revision projects its exact retained Description, typed direction cues, localized
warnings and raw clip/take selections with assigned and unassigned video Assets. Assets may carry the nullable weak
`authoredFrom.previsRevisionId`; Core validates supplied ids against the target
Previs plan. It does not infer or backfill them. Video edits preserve that context.
See [ADR 0096](../decisions/0096-use-typed-previs-direction-timelines.md).

Date: 2026-08-06

Status: current

Role: topic overview

## Purpose

This document is the short entry point for Renku Studio data and storage
architecture.

The previous long draft was useful for exploration, but it had become too broad
to review safely. It now lives at
`plans/exploration/data-model-and-storage-long-draft.md` as historical design
context, not as the primary implementation reference.

Use the focused documents below for current direction.

## Current Decisions

- SQLite is the source of truth for durable metadata, exclusive AssetFile
  ownership, domain ordering, canonical selection, status, task records, cost
  records, and Asset registration.
- The filesystem owns content: Markdown, subtitles, transcripts, images, audio,
  video and generated media.
- Markdown files are assets when they are part of the project graph.
- SQLite stores project-owned file references as normalized
  `project_relative_path` values, never absolute local paths.
- Short single-line display text can remain in SQLite. Paragraph-length,
  formatted, or multi-line text should live in Markdown asset files.
- Markdown frontmatter is optional file-local authoring context only. It must
  not duplicate SQLite metadata, IDs, relationships, status, ordering, owner
  links, or file registration data.
- SQLite JSON text columns must be validated with AJV against explicit JSON
  Schemas before writes and after reads. TypeScript types, `JSON.parse`, and
  ad hoc guards are not enough for persisted JSON.
- Each Project database owns one `project_settings` singleton row containing
  one complete versioned JSON document. Core owns its sole defaults, AJV
  validation, reads, and full-document replacement. Studio, CLI, and skills do
  not merge fields or calculate settings policy. Future document versions use
  one-way Drizzle data migrations rather than runtime compatibility readers or
  per-setting columns. Version 5 includes the default-on provider prompt
  expansion preference; Skills apply it only against the selected route's live
  schema.
- Every retained physical file is one `AssetFile` record: identity, owner,
  authored metadata, physical facts, and lifecycle belong to that record.
  Inspiration images belong to their Inspiration folder; research files belong
  to the Project. Uploads register files immediately. Downloads use the explicit
  reference import command. Preview reads never register content.
  Inspiration Analysis remains opaque SQLite-owned creative data.
- Project owns story and development metadata directly: title, logline,
  synopsis, premise, audience, format/runtime, genres, tones, boundaries,
  conflict, dramatic question, themes, historical/dramatized notes, draft
  status, research, assumptions, open questions, and next steps. Screenplay
  storage does not mirror those fields.
- Each Project has one Scene-first Screenplay aggregate. Scenes are canonical
  ordered units. Optional Act and Sequence Sections provide non-owning
  organization through explicit structure entries; a flat ordered Scene list
  is valid. Deleting a Section splices its direct children into the parent.
- Screenplay text uses stable IDs for every Opening Element, Block, Dialogue
  Turn, and Dialogue Part. Separate references bind Cast Members, Locations,
  and Props to Scenes, headings, Blocks, dialogue cues/parts, and exact text
  ranges without mutating prose or requiring `@handle` tokens.
- A Project may deterministically import one supported Final Draft `.fdx` into
  an empty Screenplay and continuously refresh that FDX-backed aggregate. Core
  stores a flat source-ordered Scene projection in SQLite and points the
  singleton import record at the latest exact Project-owned `screenplay_source`
  Asset. Final Draft planning markers never become Act or Sequence Sections.
  Runtime Screenplay reads never parse that source.
- A Project may also own any number of immutable
  `screenplay_supporting_material` Assets independently of screenplay source
  ownership or content state. Each Asset retains one exact opaque file under
  `screenplay/` with neutral media kind `file`, role `source`, and MIME type
  `application/octet-stream`. Core validates and hashes the file envelope but
  never parses or summarizes its creative contents. Agents may use these files
  to author the Screenplay plus richer Cast Member, Location, and Prop
  descriptions and `CastMember.arc`; downstream workflows read those durable
  outputs rather than receiving the raw files again. FDX-backed Screenplays
  remain source-authoritative.
- Cast Member, Location and Prop `description` columns store a sectioned JSON
  object validated by the JSON Schemas in
  `packages/core/src/client/profile-descriptions/` on every write and read
  (decision 0124). The section keys are fixed per subject. Their text is opaque
  authored prose that Studio shows as written under Studio-owned headings.
  Only `packages/core/src/server/database/access/` parses the stored value.
- A Character Arc is stored per Cast Member as validated JSON
  (`{ writtenAt, arc }`) in `cast_member.character_arc`, validated on every
  write and read (decision 0125).
  - **Who writes it:** only the `screenplay-analyst` skill writes arcs,
    replacing the complete set after each analysis.
  - **Weak references:** scene references are checked when written and treated
    as weak afterwards (decision 0073). A newer screenplay revision makes the
    arcs `needsRefresh`.
  - **Single owner:** only `packages/core/src/server/character-arcs/` reads or
    writes the column.
- Screenplay Analysis is SQLite-owned project data. It stores validated,
  agent-authored critique history as hierarchy-independent JSON in
  `screenplay_analysis`, with one active analysis tracked in
  `screenplay_analysis_state`. Its three Act segments and optional Scene groups
  partition the canonical Scenes current when it is authored and do not
  reference screenplay Sections. An analysis records a story line, a turn and
  story line level for every Scene, and the audience questions (ADR 0147).
  Stored Analysis reads preserve obsolete Scene ids and never revalidate
  history against the current Screenplay. The Story Arc timeline is not
  stored: Core builds it on read from the active analysis and the current
  Scenes' measured length.
- Scene Beats are SQLite-owned project data. They store validated,
  agent-authored narrative breakdown history as tagged JSON in
  `scene_beats_revision`, with one active revision per Scene tracked in
  `scene_beats_state`. Runtime create, reset, and focused operations append
  immutable revisions; active selection never deletes history. Scene and Block
  ids are weak historical context, so revising Screenplay content does not
  invalidate or delete Scene Beats history.
- Every Scene has a production number in the shared
  `[1-9][0-9]*[A-Za-z]*` grammar. FDX-backed Projects preserve exact external
  numbers, while agent-authored Projects use durable Core-owned reservations.
  These numbers are human-facing references, not identity or canonical order.
- A Beat is a non-camera narrative unit with a Core-authored durable `id` and
  stable `number` plus the eight opaque authored fields `title`, `description`,
  `narrativeDevelopment`, `narrativePurpose`, `castMemberIds`, `locationIds`,
  `propIds`, and `screenplayBlockIds`. Beat order is the JSON array order, and
  Block relationships use stable IDs rather than array indexes. Missing current
  context produces authoring warnings and does not invalidate stored history.
  Beat descriptions and the other authored fields must not encode framing,
  lenses, camera movement, composition, coverage, or production instructions.
- Shot Plans are Scene-owned mutable authoring aggregates with ordered Shots.
  Every Plan has a Scene-local monotonically increasing integer number. Every
  Shot has a stable production number allocated and reserved by Core; movement
  changes only position, and deletion never releases the number.
  A plan remains editable regardless of generation, Run, or Asset history.
  Core stores no Shot Plan authoring history, revision, status, output table,
  owned video output, owned references, or dependency graph.
- Shot `description` is an intentional SQLite `TEXT` exception for opaque
  Markdown-capable authored text. Agents may author relevant headings, strong
  cinematography terms, and canonical screenplay `@handle` references. Studio
  may enrich exact known handles for read-only presentation, but runtime code
  does not validate, interpret, rewrite, or derive facts from the creative
  text. Each Shot also stores a non-empty title.
  Shot `brief` contains optional Framing, Camera, Motion, Optics, Lighting, and
  approximate duration facts. `optics.focalLengthMm` is a positive number and
  `optics.depthOfField` is optional `shallow | deep`; Optics intent, focus
  target, and Lighting intent remain exact opaque strings. Shot Plan Beat
  `coverage` stores soft Beat context. Both are strict AJV-validated JSON text.
  Missing or stale coverage references produce warnings rather than invalid
  state.
- Cast Design, Location Design, and Prop Design are SQLite-owned project data. They store
  validated, agent-authored department design history as tagged JSON in
  `cast_design`, `location_design`, and `prop_design`, with one active document
  per owner tracked in their corresponding state table.
- Cast Looks, Cast Costumes and Casting Rounds are SQLite-owned project data
  (ADR 0127). One person is one Cast Member at every age; each Look covers a
  list of scenes (`cast_look`, `cast_look_scene`), each costume belongs to one
  Look and covers some of its scenes (`cast_costume`, `cast_costume_scene`),
  and each round records the confirmed models, counts and estimate for one
  subject: a Look's casting candidates or one costume's character sheets
  (`casting_round`, exactly one of `cast_look_id` and `cast_costume_id`).
  Casting candidates (`casting_candidate` Asset files) and Character Sheets
  (`character_sheet` Asset files) are linked to their round with a durable
  status in the `casting_candidate` table. Core saves a casting candidate or
  Character Sheet only into a round (ADR 0143); its `model_key` names the
  round route that generated it, or is null for an edited or added image. A
  stored round lists no routes when every image in it was added. The Look's
  cast candidate and each costume's picked Character Sheet are scoped
  selections (`castLook`, `castCostume`), each chosen only from the
  subject's own rounds.
- Cast Members, Locations, and Props have one canonical authoring path each:
  `renku cast`, `renku location`, and `renku prop`. Screenplay JSON references
  all three existing Project subject types by durable ids without embedding or
  duplicating their facts.
- Lookbooks are durable SQLite-owned project direction. Each project has at
  most one Production Lookbook and at most one Storyboard Lookbook. Lookbook
  owner rows are permanent and cannot enter Trash. The two roles share one
  internal Lookbook asset model while keeping typed definitions. Source
  Inspiration folders and Lookbook image placement are focused domain facts,
  not embedded section JSON. A Lookbook may select one `lookbook_image` for
  canonical card imagery; there is no Storyboard-to-Production source
  relationship.
- Temporary media-generation review documents are filesystem operation files,
  not SQLite records. Generated output remains unregistered until a focused
  media import attaches it. An attached Asset may store exact safe generation
  provenance; there is no Generation Spec or Run lifecycle.
- A Shot Plan stores authoring state only: Scene ownership, title, optional Beat
  coverage, ordered Shots, selected/candidate Shot images, timestamps, and
  Trash lifecycle. It stores no generation request id or generation lifecycle
  state. Copy and Trash operations never read, copy, or mutate generation
  records.
- Durable generated and imported asset files live under the folder for the
  domain object that owns them. Current asset paths must not start with
  `generated/`; temporary agent/debug files belong under top-level `tmp/`;
  retained research references belong under `research/` and must be registered.
  A temporary file becomes reusable Project state only after an explicit import.
- Location Sheets are durable image Assets owned by Locations with canonical
  type `location_sheet`. Each sheet is one retained image file and a concise
  persisted description. A Location can have many Location Sheets. Video
  requests may use exact Location Sheet files without adding Shot Plan
  relationships.
- A Storyboard continuity sheet is an ordinary Character, Location, or Prop
  Sheet whose Asset tags include exact `storyboard`. The tag is agent-owned
  intended-use metadata, not a new Asset type, owner, selection, or runtime
  classifier. Production and Storyboard variants remain exact request-scoped
  candidates.
- Location Hero Images are Location-owned Assets with canonical type
  `location_hero`. Common selection chooses zero or one Hero for
  overview/detail imagery and does not create a generation reference.
- Props are ordered durable continuity subjects in `prop`. Prop Design history
  lives in `prop_design` with active state in `prop_design_state`.
- Prop Sheets are Prop-owned `prop_sheet` Assets chosen explicitly by provider
  requests. Prop Heroes are Prop-owned `prop_hero` Assets with optional
  canonical owner-scoped selection.
- Shot Plan Dialogue Audio Takes are Project-owned audio Assets with one durable
  `shot_plan_dialogue_audio_take` row. Each row stores the exact Shot Plan, one
  positive consecutive inclusive Turn range, the audio Asset/File, and optional
  independent selection. Turn numbers are lightweight current-screenplay aids;
  Core stores no Dialogue Turn ids, stale-range relations, grouping, or repair
  behavior. Any number of active Takes may be selected as separate exact
  provider request references.
- Generated Shot Plan media Assets may retain optional weak
  `authoredFromShotPlanId` context. The stored value is nullable, indexed,
  one-way, and has no foreign key. Missing or discarded source plans never
  invalidate independently owned Assets.
- `shot.image` outputs are exclusively Shot-owned planning image candidates
  with canonical type `shot_image`. Common selection chooses zero or one
  candidate. Import may atomically select when that is the accepted intent.
  Plan copy creates independent AssetFile identities for only the
  selected images.
- Scene Storyboard Images are ordinary Assets exclusively owned by logical
  Scene Beats. The
  `scene.storyboard-sheet` generation purpose may create a temporary composite
  sheet for batch prompting, but import stores only the cropped images as
  `scene_storyboard_image` Assets with direct Beat ownership. Common selection
  chooses each Beat's current image. Core does not store crop boxes, grid
  cells, or extraction metadata for storyboard slicing.
- Cast Voices are durable Cast Member-owned records in `cast_voice`. A Cast
  Voice stores the Renku reference name, editorial purpose, playable sample
  Asset, and optional opaque provider-owned `voiceIdentity` JSON. Core validates
  only the bounded JSON envelope and never interprets provider, model, or
  capability fields. `cast_voice_default` selects at most one current default
  per Cast Member. Provider Skills decide whether a request uses the sample file
  or understands the opaque identity.
  The playable sample is still a normal Cast Member-owned audio Asset with type
  `cast_voice_sample`; generic Asset deletion must reject that sample while the
  Cast Voice points at it.
- Every retained `AssetFile` has exactly one owner key on `asset_file`. That row owns
  title, one-line summary, reference name, ordered intended-use `tags`, locale,
  origin, type, and media kind. Tags are non-null JSON text, structurally
  normalized without semantic interpretation, and default to `[]`. Focused
  attachment may persist summary, reference name, and tags atomically with the
  AssetFile and provenance. Internal owner keys are shared with
  `selected_asset_file` but never enter public contracts.
- Canonical selection exists only for Project Cover, Cast Profile, Location
  Hero, Prop Hero, Lookbook card, Shot image, and Scene Beat Storyboard targets.
  A selected Project Cover is a Project-owned `project_cover` image AssetFile; Project and Project Library project
  that file's canonical identity rather than a root filename. Character Sheets,
  Location Sheets, Prop Sheets, Lookbook Sheets, and Dialogue Audio Takes have
  no canonical common-Asset selection. Dialogue Audio uses its focused
  multi-selection described above; provider requests receive only those exact
  selected Asset Files.
- The canonical project database path is:

```text
<project-folder>/.renku/project.sqlite
```

- `studio-core` owns schema, migrations, validation, project-relative path
  handling, asset path allocation, mutation commands, and projections.
- Studio browser project-open uses bounded project shell and resource queries,
  not a full project-wide surface snapshot. Large navigation and asset
  collections are loaded through paginated resource contracts.
- CLI, Studio server, and UI must call shared core operations instead of
  implementing separate metadata rules.
- Renku Studio is pre-customer software. Do not preserve compatibility with old
  schemas, old setup formats, or old folder structures.

The durable decision history is recorded in:

- `docs/decisions/0003-use-better-sqlite3-with-async-storage-boundary.md`
- `docs/decisions/0006-use-sqlite-for-project-data-and-studio-events-for-ui-coordination.md`
- `docs/decisions/0011-use-drizzle-kit-for-project-sqlite-migrations.md`
- `docs/decisions/0012-store-project-file-references-as-project-relative-paths.md`
- `docs/decisions/0013-use-core-owned-project-assets-and-production-exports.md`
- `docs/decisions/0017-use-scalable-studio-resource-loading.md`
- `docs/decisions/0018-use-project-native-visual-language-inspiration-analysis.md`
- `docs/decisions/0019-use-durable-lookbooks-as-project-visual-direction.md`
- `docs/decisions/0020-use-persisted-media-generation-specs-and-separate-media-import.md`
- `docs/decisions/0021-defer-generic-media-purpose-frameworks-until-concrete-duplication-exists.md`
- `docs/decisions/0025-use-shared-media-generation-purpose-architecture.md`
- `docs/decisions/0028-use-durable-department-design-documents.md`
- `docs/decisions/0029-use-cast-voice-as-durable-project-data.md`
- `docs/decisions/0036-use-unsliced-location-sheets.md`
- `docs/decisions/0061-use-mutable-copy-and-freeze-shot-plans.md`
- `docs/decisions/0064-use-exclusive-asset-membership-and-scoped-selection.md`
- `docs/decisions/0067-use-structured-shot-depth-and-presentational-mentions.md`
- `docs/decisions/0071-use-scene-first-screenplay-and-direct-project-story-metadata.md`
- `docs/decisions/0072-use-hierarchy-independent-screenplay-analysis.md`
- `docs/decisions/0074-use-core-owned-project-workflow-settings.md`

`docs/decisions/0016-use-active-project-sessions-and-eager-surface-data-for-studio-performance.md`
is still accepted for active project SQLite sessions, but its eager surface data
direction is superseded by ADR 0017.

## Focused References

- `docs/architecture/reference/domain-vocabulary.md`
  Defines canonical product/domain terms used across docs, schema, core APIs,
  CLI commands, and UI copy.

- `docs/architecture/core-design-principles.md`
  Defines the shared engineering rules for source of truth, mutation boundaries,
  fail-fast behavior, and compatibility.

- `docs/architecture/layers-of-responsibility.md`
  Defines what belongs in core, server, frontend, CLI, and agent workflows.

- `docs/architecture/reference/project-storage-boundaries.md`
  Explains what belongs in SQLite, what belongs on disk, and how rich text is
  stored.

- `docs/architecture/reference/project-files-and-assets.md`
  Defines assets, asset files, takes, selects, production assets, localization
  folders, and the production/working asset split.

- `docs/architecture/reference/project-relative-paths.md`
  Defines the `ProjectRelativePath` contract and how paths are validated and
  resolved.

- `docs/architecture/project-asset-storage-conventions.md`
  Defines the current owner-folder placement rules for durable assets,
  `tmp/`, `research/`, Storyboards, and image edit version suffixes.

- `docs/architecture/reference/visual-language.md`
  Defines Inspiration Analysis, Lookbooks, source Inspiration relationships,
  and Lookbook image placement.

- `docs/architecture/reference/media-generation.md`
  Defines standalone provider execution, temporary review documents, Asset
  provenance, and separate focused media import.

- `docs/architecture/json-storage-validation.md`
  Defines the AJV and JSON Schema validation rule for SQLite JSON columns.

- `docs/architecture/naming-guidelines.md`
  Defines public contract, setup, and record naming conventions.

- `docs/architecture/reference/drizzle-migrations.md`
  Defines the Drizzle Kit migration workflow.

- `docs/architecture/reference/structured-diagnostics.md`
  Defines package-boundary diagnostics and error reporting.

## Active Work

Implementation planning for this storage update is split across:

- `plans/active/0005-project-storage-foundation.md`
- `plans/active/0006-asset-commands-and-selects.md`
- `plans/active/0007-production-asset-materialization.md`
- `plans/active/0008-create-from-narrative-starter.md`
- `plans/active/0009-studio-text-asset-editing.md`
- `plans/active/0125-project-asset-storage-conventions-and-urban-basilica-migration.md`

## Exploration

Design material that is useful but not yet accepted as implementation direction
belongs under `plans/exploration/`.

Current related exploration:

- `plans/exploration/data-model-and-storage-long-draft.md`
- `plans/exploration/generation-definitions-and-catalog.md`
- `plans/exploration/project-generation-definitions.md`

## Weak Shot Plan generation source

Generated Shot Plan media uses ordinary Project-owned AssetFiles. An AssetFile may
retain weak `authoredFrom` Shot Plan context for grouping, reference, and
invalidation behavior, but Shot Plans do not own the generated Asset and do not
store request, video, dependency, selection, or completion pointers. Durable
provider or Codex generation facts live only in the Asset's optional
`generationProvenance` document.


### Shot Plan representations and Previs revisions

`ShotPlan.type` is `shot-list` (Shot List) or `previs` (Previs), chosen at creation.
Existing Shot Plans are migrated to Shot List while retaining their identities and
numbers. Shot List authoring operates on ordered Shots; Previs authoring operates
on plan-local Python and directing parameters. Previs plans do not contain fake
Shot rows. The existing list-edit/copy operations remain Shot List operations.

`shot_plan_previs_revision` stores id, Shot Plan id, revision number, source
directory/hash, render hash, AssetFile id and creation time. The associated AssetFile is
procedural video (`shot_plan_previs`, origin `rendered`) with exact plan authorship.
The source/render hash pair makes registration retries idempotent. Core validates
the optional retained `PrevisPlayback` envelope: rational frame rate/count, typed
Dialogue/Action/Camera cues and ordered shot segments whose starts define cuts.
Creative text remains opaque. Local speakers reference explicit subjects, without
Cast, Beat or screenplay-turn foreign keys or parallel SQL timeline entities. AI generation uses
the existing independent Project video Asset path and safe provider provenance.

A staged Previs plan (decision 0131) has one row in `shot_plan_staging`
(Shot Plan id, staging JSON, version, update time). The shared documents it
uses are versioned JSON columns: `location.set_layout` (`{ version, layout }`),
`cast_member.stand_in` and `prop.stand_in` (`{ version, standIn }`). Core
validates each on every write and read and is the only reader of these
columns. A staging starts only on a Previs plan without revisions, and its
recorded revisions keep `staging.json`, `description.md` and `playback.json`.

A staging may list extra coverage (decision 0132): stretches a camera also
films beside the cuts. A recording saves the revision's own video (the cut)
plus one `shot_plan_previs_coverage_video` row per camera run with extra
coverage: id, revision id, camera key and label at recording time, start and
end frames on the scene's clock (end exclusive) and its AssetFile
(`shot_plan_previs`, origin `rendered`). A camera saved with `fullLength`
(decision 0133) records one coverage video from 0 to `frameCount` in place of
its extra coverage, unless the cuts keep it on air throughout. Blender
revisions have no coverage videos.

See `project-asset-storage-conventions.md` for paths and registration commands.


### Raw Clips and Takes

`shot_plan_clip` stores a stable number within one Previs revision, a nullable
coverage video id (null when the clip was made from the revision's edit, the
video filmed through the cuts;
otherwise one of the same revision's coverage videos) and a nullable selected
Take pointer. `shot_plan_clip_take` stores a stable number within its Clip,
optional opaque title, exact AssetFile identity and optional source-Take
attribution. Assets remain Project-owned. Existing files are assigned explicitly;
there is no title-based inference or media move. Core commands allocate numbers,
validate ownership and active video-file envelopes, register imports atomically,
and mutate selection. Discard clears selection; restoration does not reselect.

`ShotPlanClips` projects ordered clips, takes, assigned/unassigned Asset files and
source-attribution display context. Source attribution may cross plans/revisions
and refer to discarded Takes in the same Project. It is not a generation dependency,
frame contract or readiness gate. Skills choose continuation inputs; Engines owns
provider capabilities and execution. Core does not inspect words, appearance or
continuity. See ADR 0098 for raw playback and selection behavior.
