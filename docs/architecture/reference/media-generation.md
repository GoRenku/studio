# Media Generation Reference

This is the compact contract reference for the architecture accepted by
[Decision 0086](../../decisions/0086-use-skill-directed-provider-engines-and-asset-generation-provenance.md)
[Decision 0087](../../decisions/0087-use-deterministic-advisory-media-generation-context.md),
and [Decision 0088](../../decisions/0088-use-exact-request-references-and-source-derived-image-continuation.md).
Generation through a provider's own MCP server, with recorded jobs and
receipts, follows
[Decision 0137](../../decisions/0137-reach-renku-cloud-only-through-the-ai-apps-tools.md).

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

`MediaEngine` delegates `readInputSchema`, `validate`, `buildNativeRequest`,
`execute`, and `recover` by exact provider id, and keeps recorded schemas
(`recordInputSchema`, `readRecordedInputSchema`). `describeProvider(id)`
returns `{ id, label, cloudGeneration }`.
Providers receive `ProviderRequest { model, input, prompt? }`, cache, fetch,
cancellation and timing. Catalog work (schema, price, quote, validate) gets a
`ProviderCatalogContext`, whose credential is optional; `execute` and
`recover` get a `ProviderExecutionContext`, which always has the credential and
an output directory. Results
contain normalized downloaded artifacts, optional provider request id, and an
optional opaque receipt. Exact local files use
`{ $file, mimeType?, reviewLabel?, promptMention? }`; substitution replaces the
whole marker so review annotations never reach provider validation or upload.

Each provider declares `cloudGeneration`: `provider-mcp` when Renku Cloud
reaches it through the provider's own MCP server in the person's AI app, or
`unavailable`. fal, Replicate, WaveSpeed and ElevenLabs are `provider-mcp`;
Pika and Comfy Router are `unavailable`.

Supported production provider ids are `fal-ai`, `pika`, `comfy-router`,
`replicate`, `wavespeed-ai`, and `elevenlabs`. Pika accepts any live
asynchronous media operation with the implemented catalog contract; its Skill
separately curates the initial image/video choices. Comfy Router accepts any
model whose live OpenAPI document declares an image, video, or audio output; it
sends local files inline because Router has no general upload route: bare base64
where the field schema declares base64 content, otherwise a data URI. World Labs
uses the focused location-world API.
`codex` is review and provenance only.

## Catalog reads without a key

`generation schema show`, `validate`, `estimate`, `prepare`, `preview show` and
`price show|record` use the catalog context (`createCatalogContext` in the
CLI) and work without provider keys, in both editions. Each provider reads its
public catalog without a key, and sends a saved key only to catalog endpoints
it serves to key holders. Only `generation execute` and `recover` build the
execution context, so only they report `PROVIDER_CREDENTIALS004` for a missing
key.

A **recorded schema** is a route's input schema the agent read through the
provider's own tools, such as its MCP server's schema tool, and saved with:

```bash
renku generation schema record --provider <provider> --model <exact-provider-api-id> --file <schema.json>
```

It must be a JSON Schema object (`ENGINE_METADATA_INVALID` otherwise). It is
kept in the provider metadata cache beside recorded prices, never expires, and
recording again replaces it. When one exists it is the route's schema for
every provider: `schema show`, validation, `execute`'s validation and estimate
defaults all read it. ElevenLabs has no schema catalog; its built-in operation
checks apply unless a schema is recorded.

When a provider serves a schema or price only to key holders and there is no
key and nothing recorded, Engines fails with `ENGINE_CATALOG_KEY_REQUIRED`,
carrying `details.record` (`schema` or `price`). The CLI turns it into the
suggestion to run `generation schema record` or `generation price record`, so
Engines names no CLI command.

## The prompt written once

A review document may carry its prompt once, as the top-level `prompt`.
Engines (`applyReviewPrompt`) applies it the same way for validation,
estimates, `native-request` and `execute`:

- When the route's prompt field (`MediaProvider.promptField(model)`) is
  missing from `request` and the route's schema declares that field, the
  prompt is put there. A provider that serves no schema for a route names the
  field itself.
- A prompt field the request sets itself is sent as written, even when it
  differs from the top-level prompt. Media Producer keeps a readable top-level
  prompt beside a transformed native one on purpose, and prompt text is opaque
  to Renku.
- A route with no prompt field (`promptField` returns null, as for ElevenLabs
  speech and dialogue, where the top-level prompt is direction rather than
  spoken text) gets nothing.
- The provider never receives the top-level prompt itself.

## Native requests

`generation native-request` gives the exact request a provider's own API or
MCP server receives for each approved review:

```bash
renku generation native-request \
  --file <review> --expected-request-sha256 <requestSha256> \
  [--file <review> --expected-request-sha256 <requestSha256> …] \
  [--output <path>] --json
```

- Each `--file` pairs, in order, with an `--expected-request-sha256`; a count
  that does not match fails with `CLI_NATIVE_REQUEST_REVIEWS_UNPAIRED`. A
  review whose bytes changed since approval fails before anything is built.
- Engines' `buildNativeRequest(provider, { model, input, prompt }, context)`
  validates the request and calls the provider's own `buildNativeRequest`,
  which `execute` also uses, so the cloud request is the one local Renku would
  send. A provider without one fails with `ENGINE_NATIVE_REQUEST_UNSUPPORTED`;
  a request that still holds a local `$file` marker fails with
  `ENGINE_LOCAL_MEDIA_INVALID`.
- The shape is each provider's own: fal `{ endpointId, input }`, Replicate
  `{ model | version, input }`, WaveSpeed `{ model, input }`, and ElevenLabs
  the request its SDK takes, in its camelCase field names (speech also carries
  `voiceId`).
- The answer is `{ results: [{ review, provider, model, request }] }` in the
  order given. `--output` writes that document as a file and answers with the
  path and each result's `review`, `provider` and `model`.

## Provider-input links

Before the native request is built, Core's `resolveReviewMediaReferences`
replaces every `$file` marker in the request with a link the provider can
fetch, issued through the `ProviderInputLinkIssuer` port. The review document,
and so the provenance, keeps the markers; links never enter provenance.

- In Renku Cloud the CLI's issuer posts to the sandbox control route
  `POST /provider-input-links` (`RENKU_PROVIDER_INPUT_LINKS_URL`). Each link is
  `/cloud/links/provider-input/<token>`: it lasts 24 hours, serves the stored
  file with its real content type and byte ranges, and holds the stored file
  against retention until it expires.
- Locally there is no issuer. A request with `$file` markers fails with
  `CORE_PROVIDER_INPUT_LINKS_UNAVAILABLE`; `generation execute` uploads local
  files to the provider itself. A request without markers is built as is.
- The agent can also ask for provider-input links directly with
  `renku_download({ paths, providerInput: true })`.

## Generation jobs

A generation job is a provider job started outside Renku from an approved
review, such as through the provider's MCP server. Jobs live in the project
database table `generation_job` (Drizzle schema
`core/src/server/schema/generation-jobs.ts`, migration 0101 generated by
drizzle-kit):

| Column | Meaning |
|---|---|
| `id` | `genjob_…` |
| `review_path` | The approved review document, Project-relative |
| `request_sha256` | The review's SHA-256 when the job was recorded |
| `provider`, `model` | From the review |
| `provider_job_id` | The provider's own id for the job |
| `draft_id` | Optional draft id, for routes that make drafts |
| `status` | `submitted`, `imported` or `closed` |
| `close_reason` | `failed` or `cancelled` once closed |
| `created_at`, `updated_at` | |

```bash
renku generation job record --file <generationJobs document> --json
renku generation job list [--unfinished] --json
renku generation job close --job <id> --reason failed|cancelled --json
```

- `job record` reads
  `{ "jobs": [{ "review", "expectedRequestSha256", "providerJobId", "draftId"? }] }`.
  Every entry is checked first (the review must still have the approved hash,
  and the provider job must not be recorded already), every issue is reported
  at once (`CORE_GENERATION_JOB_RECORD_INVALID`), and then all are written
  together, or none. One provider job is one recorded job: recording it again
  is refused with `CORE_GENERATION_JOB_DUPLICATE`.
- **States.** A job is `submitted` when recorded. Its first import makes it
  `imported`; it keeps taking imports, because one job can make several
  outputs. `job close` makes it `closed` with its reason; a closed job takes no
  imports (`CORE_GENERATION_JOB_CLOSED`), and closing it again is refused the
  same way. A reason other than `failed` or `cancelled` fails with
  `CORE_GENERATION_JOB_CLOSE_REASON_INVALID`.
- `job list` lists jobs in the order recorded. `--unfinished` keeps the
  `submitted` ones: nothing imported yet and not closed. A later session uses
  it to finish jobs after a broken session or a sandbox sleep.

## Imports with a job and receipt

Every import path that takes provenance takes a recorded job and the
provider's receipt instead:

| Path | Job and receipt |
|---|---|
| `media import --purpose … --target … --source …` | `--job <id> --receipt <file>`, for every purpose, including Shot Plan Dialogue Audio (with `--turns`) |
| `media import --file <mediaImportList>` | `job` and `receipt` on each entry |
| `media import --purpose scene.storyboard-sheet --file <list>` | `job` and `receipt` on each Beat entry; a single Beat image refuses `--job`/`--receipt` |
| `cast voice attach --file <attachment>` | `--job <id> --receipt <file>` |

- A receipt is always a JSON file: the `--receipt` flag's file, or a
  Project-relative path in a list. The same holds for `provenance` in a list.
- Job and receipt go together. An import takes them or a provenance document,
  not both (`CORE_GENERATION_IMPORT_SOURCE_CONFLICT`).
- Renku reads the job's review again and checks it still has the hash
  recorded with the job. A changed review fails with
  `CORE_GENERATION_JOB_REQUEST_CHANGED` and writes nothing; a changed request
  needs its own approval and a new job. An unknown job fails with
  `CORE_GENERATION_JOB_NOT_FOUND`, a closed one with
  `CORE_GENERATION_JOB_CLOSED`.
- The provenance written is the review document with the receipt
  (`buildGenerationJobProvenance`): today's `MediaGenerationProvenance` shape,
  with the same validation and safety checks a local run's provenance gets.
  Asset Inspection, draft completion and dialogue route matching read it as
  they read a local one.
- The import and its jobs change in one transaction. A list is checked whole
  first (`CORE_MEDIA_IMPORT_LIST_INVALID`, every issue at once) and then
  written together; if a write fails, no rows are left and the files the list
  copied are removed.
- Media without a job or provenance still imports as `origin: 'external'`
  ([ADR 0136](../../decisions/0136-accept-media-without-a-generation-record.md)).

## Receipt safety

A receipt is stored as the agent reports it, so Renku checks it before any
write. `CORE_MEDIA_GENERATION_PROVENANCE_UNSAFE` names every offending value at
once, each as an issue with the path `receipt.<path inside the receipt>`.
Refused:

- a field whose name is `authorization`, `cookie`, `set-cookie`, `api-key`,
  `api_key`, `apikey`, `token`, `access-token`, `access_token`, `secret`,
  `credential` or `password`, in any letter case, at any depth;
- a link with a user name or password in it;
- a link whose query has a signing field: `x-amz-signature`,
  `x-amz-credential`, `signature`, `sig`, `token`, `access_token`,
  `key-pair-id` or `policy`;
- an absolute local path.

An unsigned provider output link may stay in a receipt as an opaque fact.
Requests are stricter: they also refuse provider transport links.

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
- `CORE_PROVIDER_INPUT_LINKS_UNAVAILABLE` (a `$file` marker with no link
  issuer, in the local edition)
- `CORE_GENERATION_JOB_RECORD_INVALID`
- `CORE_GENERATION_JOB_DUPLICATE`
- `CORE_GENERATION_JOB_NOT_FOUND`
- `CORE_GENERATION_JOB_CLOSED`
- `CORE_GENERATION_JOB_CLOSE_REASON_INVALID`
- `CORE_GENERATION_JOB_REQUEST_CHANGED`
- `CORE_GENERATION_IMPORT_SOURCE_CONFLICT`
- `CORE_MEDIA_IMPORT_LIST_INVALID`

Engines reports `ENGINE_INPUT_SCHEMA_UNAVAILABLE` when the selected provider
does not expose live schema inspection and `ENGINE_LOCAL_MEDIA_INVALID` when an
exact local-file marker has malformed file or annotation values, or when a
native request still holds one. `ENGINE_CATALOG_KEY_REQUIRED` and
`ENGINE_NATIVE_REQUEST_UNSUPPORTED` are described above.

The CLI preserves closed `EngineErrorCode` values and uses
`PROVIDER_CREDENTIALS004` for a missing configured credential (execute and
recover only), `CLI144` when Studio Preview delivery is unavailable,
`CLI_NATIVE_REQUEST_REVIEWS_UNPAIRED` for unpaired `native-request` flags,
`CLI_PROVIDER_INPUT_LINKS_URL_MISSING` when the cloud edition has no
provider-input link service, and existing structured input/path diagnostics
at its boundary.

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
