# Media Generation Reference

This is the compact contract reference for the architecture accepted by
[Decision 0086](../../decisions/0086-use-skill-directed-provider-engines-and-asset-generation-provenance.md)
[Decision 0087](../../decisions/0087-use-deterministic-advisory-media-generation-context.md),
and [Decision 0088](../../decisions/0088-use-exact-request-references-and-source-derived-image-continuation.md).

## Public Core contracts

Inspiration images and research image, audio, and video references resolve through
their active registered AssetFile records. Generic research documents remain
retained files, but media review rejects unsupported kinds with
`CORE_MEDIA_GENERATION_LOCAL_MEDIA_UNSUPPORTED`; registration does not imply that
every consumer can preview every file kind.

```ts
type JsonValue = null | boolean | number | string | JsonValue[] |
  { [key: string]: JsonValue };

interface MediaGenerationReviewDocument {
  provider: string;
  model: string;
  mediaKind: 'image' | 'video' | 'audio';
  prompt: string | null;
  request: JsonValue;
}

interface MediaGenerationProvenance extends MediaGenerationReviewDocument {
  receipt?: JsonValue;
}

interface ReadMediaGenerationContextInput {
  purpose: MediaPurpose;
  target: MediaTarget;
  sceneStoryboardScope?: {
    sceneBeatsRevisionId?: string;
    beatIds: string[];
  };
}

interface MediaGenerationContextReport {
  valid: true;
  project: MediaGenerationProjectContext;
  purpose: MediaPurpose;
  target: MediaTarget;
  outputMediaKind: 'image' | 'video' | 'audio';
  workflowPolicy: GenerationWorkflowPolicy;
  outputGuidance: MediaGenerationOutputGuidance;
  targetContext: MediaGenerationTargetContext;
  visualLanguage: MediaGenerationLookbookContext[];
  assets: MediaGenerationAsset[];
  suggestedReferences: MediaGenerationReferenceSuggestion[];
  warnings: DiagnosticIssue[];
  resourceKeys: string[];
}
```

Generation context uses one `assets: MediaGenerationAsset[]` inventory, where
`MediaGenerationAsset = Omit<Asset, 'generationProvenance'>`. Every File and every
other Asset field is retained. Subject `assetFileIds`, Shot `imageAssetFileIds`, Lookbook
placement `assetFileId`, Voice `sampleAssetFileId`, and exact edit-source `assetFileId` resolve
into that inventory. Candidates contain `assetFileId`, availability,
display/workflow selection and optional dialogue range; their groups retain role,
subject and order. Different Assets sharing a path or hash stay distinct.

Full designs remain alongside `activeDesignId`. A Lookbook target identifies its
single entry in `visualLanguage` through `lookbookId` and retains source folders.
A Shot target identifies its entry in the full Shot Plan through `shotId`.
Authored documents and opaque `voiceIdentity` values survive unchanged. Full
domain resources and Inspector inputs retain history; generation attachment
continues to persist the exact new request. Core rejects conflicting facts for
one Asset id with `CORE_MEDIA_GENERATION_CONTEXT_INCONSISTENT_MEDIA`.

Casting (ADR 0127) adds two cast targets. `cast.casting-candidate` targets a
`castingRound` and reports the round, its Look and the Cast Member's Looks;
its `casting-identity` suggestion offers the round's references
(workflow-selected) and other Looks' cast candidates. `cast.character-sheet`
targets a `castCostume` and reports the costume and its Look; its
`cast-identity` suggestion is the Look's cast candidate. Scene contexts give
each Cast Member a `wardrobe` (Look, costume, picked sheet), and the picked
sheet leads the Cast Member's `cast-continuity` suggestion, workflow-selected.

Casting estimates use the same injected generation estimator as generation
review. Each offered model/provider is priced from its Default Model List
route: one output at the route's schema defaults, even when the route defaults
to a batch (`estimateRouteDefaultsCost` in Engines); the eventual request's
size, quality and references are accepted estimate error. Provider options
retain the complete `GenerationCostEstimate` envelope, including plan usage for
the Codex built-in provider. `estimateCastingRoundCost` in Core's browser-safe
casting API owns the shared candidate-count aggregation used by Codex and React.
The shared Studio estimate view displays the per-candidate estimate, warnings
and price source. Provider pricing remains in Engines.

Scene Beat authoring uses the same reference projections and exposes their
inventory at `visualReferences.assets`. Its creative department context remains
unchanged.

The CLI renders labeled sections by default. `--json` serializes this same report
for scripts; readable text is not a parsing contract. Both formats use one Core
read. See [Decision 0104](../../decisions/0104-use-consolidated-readable-generation-context.md).

`Asset.generationProvenance` is nullable, and every purpose accepts media
without it ([ADR 0136](../../decisions/0136-accept-media-without-a-generation-record.md)).
`Asset.authoredFrom` is nullable weak
Shot Plan context used only by current video grouping/invalidation behavior.
An unsigned provider output URL may be retained as an opaque receipt fact. The
imported local AssetFile is still the canonical media source, and runtime code
does not fetch or recover media from receipt URLs. Stored requests reject provider
transport URLs, and all provenance rejects signed or credential-bearing URLs.

Preview and Inspection share `MediaGenerationPreviewResource`. Its references
contain `requestPointer`, media kind, Project-relative path, required
`reviewLabel`, optional exact `promptMention`, optional browser URL, and
availability; they expose no Asset ids. Preview includes
`documentPath` and is editable only when a prompt exists. Inspection omits the
path and is never editable.

`MediaGenerationContextReport` is a current, non-durable Core projection.
Suggested references are relationship-derived evidence, not an allowlist,
selection, priority, readiness result, or provider-field assignment. Candidates
identify exact AssetFiles in the inventory and preserve availability and distinct
display/workflow-selection state. Ownership is retained on the inventory Asset.

## Public Engines contract

`MediaEngine` delegates `readInputSchema`, `validate`, `execute`, and `recover`
by exact provider id.
Providers receive `ProviderRequest { model, input }`, opaque credentials, cache,
fetch, cancellation, timing, and—during execution—an output directory. Results
contain normalized downloaded artifacts, optional provider request id, and an
optional opaque receipt. Exact local files use
`{ $file, mimeType?, reviewLabel?, promptMention? }`; substitution replaces the
whole marker so review annotations never reach provider validation or upload.

Supported production provider ids are `fal-ai`, `pika`, `comfy-router`,
`replicate`, `wavespeed-ai`, and `elevenlabs`. Pika accepts any live
asynchronous media operation with the implemented catalog contract; its Skill
separately curates the initial image/video choices. Comfy Router accepts any
model whose live OpenAPI document declares an image, video, or audio output; it
sends local files inline because Router has no general upload route: bare base64
where the field schema declares base64 content, otherwise a data URI. World Labs
uses the focused location-world API.
`codex` is review and provenance only.

## Diagnostics

Core review/provenance codes:

- `CORE_MEDIA_GENERATION_REVIEW_PATH_INVALID`
- `CORE_MEDIA_GENERATION_REVIEW_INVALID`
- `CORE_MEDIA_GENERATION_REVIEW_UNSAFE`
- `CORE_MEDIA_GENERATION_LOCAL_MEDIA_NOT_FOUND`
- `CORE_MEDIA_GENERATION_LOCAL_MEDIA_OUTSIDE_PROJECT`
- `CORE_MEDIA_GENERATION_LOCAL_MEDIA_UNSUPPORTED`
- `CORE_MEDIA_GENERATION_REFERENCE_MARKER_INVALID`
- `CORE_MEDIA_GENERATION_REFERENCE_LABEL_INVALID`
- `CORE_MEDIA_GENERATION_REFERENCE_MENTION_INVALID`
- `CORE_MEDIA_GENERATION_REFERENCE_MENTION_DUPLICATE`
- `CORE_MEDIA_GENERATION_PROVENANCE_INVALID`
- `CORE_MEDIA_GENERATION_PROVENANCE_UNSAFE`
- `CORE_MEDIA_GENERATION_PROVENANCE_MISSING` (inspecting a file that has no record)
- `CORE_MEDIA_GENERATION_PROVENANCE_CONFLICT`
- `CORE_GENERATION_TARGET_INVALID`
- `CORE_MEDIA_GENERATION_CONTEXT_TARGET_NOT_FOUND`
- `CORE_MEDIA_GENERATION_CONTEXT_SCOPE_INVALID`
- `CORE_MEDIA_GENERATION_CONTEXT_GAP` (warning)
- `CORE_MEDIA_GENERATION_CONTEXT_REFERENCE_FILE_UNAVAILABLE` (warning)
- `CORE_IMAGE_EDIT_SOURCE_INVALID`
- `CORE_IMAGE_EDIT_SOURCE_REFERENCE_MISSING`
- `CORE_IMAGE_EDIT_CONTINUATION_UNSUPPORTED`
- `CORE_IMAGE_EDIT_OWNER_INVALID`
- `CORE_IMAGE_EDIT_SURFACE_UNAVAILABLE`
- `CORE_SHOT_PLAN_IMAGE_ASSETS_NOT_FOUND`
- `CORE_SCENE_STORYBOARD_CANDIDATE_CONTEXT_INVALID`

Engines reports `ENGINE_INPUT_SCHEMA_UNAVAILABLE` when the selected provider
does not expose live schema inspection and `ENGINE_LOCAL_MEDIA_INVALID` when an
exact local-file marker has malformed file or annotation values.

The CLI preserves closed `EngineErrorCode` values and uses
`PROVIDER_CREDENTIALS004` for a missing configured credential, `CLI144` when
Studio Preview delivery is unavailable, and existing structured input/path
diagnostics at its boundary.

## Hard boundaries

- Core and Studio never import Engines or provider SDKs.
- Core context contains no provider model catalog, native request schema,
  control metadata, execution permission, or creative-reference enforcement.
- Engines never imports a workspace package or reads Project state.
- CLI never implements provider fields, validation, upload, retries, polling,
  recovery protocol, output parsing, or downloads.
- Studio renders recursive JSON without a provider presentation registry.
- Runtime code never interprets creative prompt or artifact contents.
- No Spec/Run/approval/estimate/freeze/simulation compatibility surface exists.

## Personal model discovery

The [personal model library](../media-model-library.md) adds global three-field route bookmarks
through `generation models`. Effective choices merge bundled indexes with personal
names by exact provider/API identity. Engines remains a provider protocol registry;
execution is independent of discovery membership. Skills use selected live/cached
schemas and optional bundled/personal guidance, without a separate capability audit.
Missing guides are ordinary absence. Current bundled defaults and explicit personal
preferences apply independently of label precedence. Effective route hashes feed
existing configuration caches; guide changes do not invalidate schemas or templates.
