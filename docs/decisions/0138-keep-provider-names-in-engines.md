# 0138 Keep Provider Names In Engines

Date: 2026-11-13

Status: accepted (built by plan 0259)

Updates [ADR 0084](0084-use-global-renku-provider-credential-storage.md) (who owns
the list of providers whose keys Renku saves) and enforces
[ADR 0114](0114-describe-models-as-skill-data-in-codex-panels.md). Implemented
by plan 0259.

## Context

ADR 0114 says provider and model ids belong only in Engines provider modules
and the studio-skills. Before plan 0259, Core still kept its own list of the
providers whose keys Renku saves, set default providers for new projects,
listed provider file hosts for its request safety check and named the
Location World provider and its model. The CLI named each provider it
started, Studio excluded providers from its Settings menus by name, and tests
across the packages used real provider names. Nothing checked any of it.

## Decision

- **Engines owns provider descriptors.** Each provider module declares its
  descriptor: id, label, the variable its key is saved under, the kinds of
  media it makes (`image`, `video`, `audio`, `model`) and the hosts of its
  short-lived file links. `listProviderDescriptors()` lists them in Renku
  Settings order; `createMediaProviders()` lists the shipped media providers;
  `createLocationWorldProvider()` returns the Location World provider, whose
  result says which provider and model made the World.
- **Core takes the descriptors as a port.** Core defines `ProviderCatalog`
  (it does not import Engines). The key file, provider availability, the
  request safety check and every command that reads a review or saves a
  generation record take the catalog from their caller. Each runtime's
  composition root passes it: the CLI (`createProviderComposition`), Renku
  Cloud's objects through the CLI's composition, and Studio's dev server, which
  starts Studio without the CLI and lists Engines as a development-only
  dependency for that. Renku Cloud's tests list Engines as a development-only
  dependency too, to compose its fictional providers in place of Renku's own.
- **Behavior follows descriptor facts, not names.** Studio offers a provider
  for a generation type when the provider makes that type's kind of media.
  Core refuses a saved request holding a link on any host a descriptor lists
  as temporary, plus cloud storage hosts, everywhere it checked before.
- **Skills pick defaults.** New projects start with no provider for Image
  Editing, Video and Audio ("Not chosen"); such a generation type must keep
  Choose Provider and Model Each Time on. The Route Chooser preselects only
  the skill's suggestion or the Project's saved choice. The media-producer
  skill suggests the first provider in its Default Model List that it can use
  here: a saved key locally, a connected provider MCP server in Renku Cloud.
- **A check keeps it so.** An Engines test takes the names from the
  descriptors and fails when any appears in Core, CLI, Studio, Codex, Renku
  Cloud or diagnostics, tests included. Migrations of real
  development data and the opt-in paid provider tests in
  `packages/cli/tests/e2e/` keep real names on purpose.
- **"Lane" is now "generation type".** The group of generation defaults per
  kind of output (Image Generation, Image Editing, Video Generation, Audio
  Generation) is a generation type in code, the CLI (`--type`) and the skills.

## Consequences

- Adding a provider means adding its module and descriptor in Engines; no
  other package changes.
- Tests outside Engines use the fictional providers `acme` and `globex`.
- Bare model ids cannot be checked automatically, because no model list
  exists outside the skills; review keeps them out.
- The shot-design pictures' generation record moved to the repository's own
  asset skill (`.agents/skills/generate-assets/records/shot-design.json`).
