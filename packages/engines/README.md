# @gorenku/studio-engines

Standalone media-provider execution for Renku.

The package owns provider protocols and shared provider mechanisms:

- exact-model metadata/schema retrieval and raw conditional caching;
- provider-native request validation;
- recursive `LocalMediaFile` discovery and upload substitution;
- provider-classified retry, polling, cancellation, and recovery;
- normalized output discovery, safe download, MIME/size checks, and atomic files;
- closed, secret-safe `EngineErrorCode` failures.

It does not depend on another workspace package. It knows nothing about Projects,
Assets, purposes, targets, Preview, Studio UI, Project Settings, credentials on
disk, pricing, approvals, or agent workflows. Catalog reads and validation take
a `ProviderCatalogContext`, where the opaque credential is optional: public
catalogs need none, and a catalog served only to key holders fails with
`ENGINE_CATALOG_KEY_REQUIRED`. Generation and recovery take a
`ProviderExecutionContext`, which always carries the credential.

## Public surface

Create a `MediaEngine` with `createMediaEngine(createMediaProviders())` and call `readInputSchema`,
`validate`, `execute`, or `recover` by provider id. Schema inspection returns
the route's recorded schema when one was saved with `recordInputSchema`, and
otherwise the provider loader's raw live input schema; a recorded schema is
also the schema validation checks against. Requests contain the exact
provider API model id, passed unchanged to the provider, and opaque JSON input.
A local file is represented exactly as:

```ts
interface LocalMediaFile {
  $file: string;
  mimeType?: string;
  reviewLabel?: string;
  promptMention?: string;
}
```

The two annotations are opaque caller review metadata. Engines replaces the
entire marker during validation/upload and never interprets provider prompt
syntax.

Execution returns normalized downloaded artifact paths and an optional opaque
provider receipt. The caller decides how those facts are stored or attached.

`buildNativeRequest` returns, after validation, the exact request `execute`
sends for the same input, for another app to send through the provider's own
tools; its media references must already be links. Fal.ai, Replicate,
WaveSpeed and ElevenLabs build one; Pika and Comfy Router fail with
`ENGINE_NATIVE_REQUEST_UNSUPPORTED`. A request may carry the review's
top-level `prompt`: when the input leaves out the route's prompt field
(`promptField`) and the route's schema declares it, Engines writes the prompt
there; a different value already in that field fails with
`ENGINE_PROMPT_CONFLICT`.

`listProviderDescriptors()` describes every provider Renku ships, in Renku
Settings order: id, label, the variable its key is saved under, the kinds of
media it makes and the hosts of its short-lived file links. These are the only
place provider names live (ADR 0138); the CLI passes them to Core as its
provider catalog, and a test proves no other package names a provider.
`createMediaProviders()` returns the shipped media providers: currently Fal.ai,
Pika, Comfy Router, Replicate, WaveSpeed, and ElevenLabs. Pika uses provider id `pika`, receives one opaque
`PIKA_API_KEY` value from its caller, and reads the exact selected operation
from Pika's live catalog. It has no Engines model allowlist or checked-in schema
fallback. Comfy Router uses provider id `comfy-router` and one opaque
`COMFY_API_KEY`. It reads the exact `{provider}/{model}` id's live OpenAPI
document for the input schema and declared output kind, sends local media inline
(bare base64 where the field schema declares base64 content, otherwise a data
URI), runs through Router's queue, and keeps only result media of the
declared kind, because Router results have no common envelope.
`createLocationWorldProvider()` returns the Location World provider (World
Labs) because a 3D World is not ordinary image/video/audio generation; its
result names the provider and model that made the World. Codex built-in image generation is not an Engines
provider.

`@gorenku/studio-engines/testing` exports the fictional `acme` provider
(`createAcmeMediaProvider`) for tests in other packages: static schemas and
prices for `acme/image-basic`, `acme/video-basic` and `acme/voice-basic`, no
key, no network, and deterministic output files. `FICTIONAL_PROVIDER_DESCRIPTORS`
describes `acme` and `globex` (a key-only maker of 3D models, like a Location
World provider) for tests that compose a provider catalog. It is not part of the main
entry and no production composition uses it.

## Checks

```bash
pnpm --dir packages/engines type-check
pnpm --dir packages/engines test:typecheck
pnpm --dir packages/engines test
pnpm --dir packages/engines build
pnpm --dir packages/engines lint
```

Paid smoke tests are manual and explicit. See
[`tests/e2e/README.md`](tests/e2e/README.md). For the provider extension contract,
see [`docs/adding-a-provider.md`](docs/adding-a-provider.md).
