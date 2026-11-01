# 0250 Read The Skill Model List In Place

Date: 2026-10-31

Status: accepted (2026-10-31)

Related: [ADR 0114](../../docs/decisions/0114-describe-models-as-skill-data-in-codex-panels.md),
[ADR 0116](../../docs/decisions/0116-publish-the-skill-default-model-list-to-the-renku-state-directory.md)
(replaced by this plan's ADR),
[ADR 0127](../../docs/decisions/0127-cast-looks-costumes-and-casting-rounds.md),
[ADR 0128](../../docs/decisions/0128-estimate-generation-cost-from-saved-prices.md).

## Review Attention

- **The stored copy goes away.** Renku stops copying the Skill's Default Model
  List into the state directory. It remembers only where the Skill's
  `default-models.json` is (a one-line pointer file) and reads that file each
  time. `renku generation default-models sync` is replaced by
  `renku generation default-models link`. The old copy
  (`~/.local/state/renku/default-models.json`) is no longer read; it is left on
  disk, not deleted.
- **Panels that list models take the file path as input.** `casting.round.open`
  and `generation.route.choose` gain a required `defaultModelList` path and
  update the pointer as they open. A panel can no longer show a stale list.
- **Casting strength lines are deleted, not moved** (user decision,
  2026-10-31: inaccurate and not useful). The table in
  `cast-casting-candidate.md`, the `notes` input of `casting.round.open` and
  the line under each model in the Casting Round panel all go. The model list's
  JSON shape does not change.
- **Studio Settings looks exactly as it does today** (user decision). Only the
  resource state names change underneath; no new copy, states or messages.
- **Claude Code gets the Route Chooser's equivalent** (user decision,
  2026-10-31: listing all defaults in chat is pointless, since Studio Settings
  shows them). When a generation needs a model choice, the agent asks with
  Claude Code's built-in question box, for that generation's lane only (image,
  image edit, video or audio). It offers the same choices as the Codex panel:
  the preselected model, alternatives on providers with saved keys, and
  "just this once", "save as Project default" or "save and don't ask again".
  No all-lanes defaults list or defaults question is added anywhere.
- **New read-only CLI command** `renku generation route options` prints the
  lane's choices (the same data the Codex panel shows) so Claude Code can build
  the question. Saving goes through the existing
  `renku settings generation set`.
- **The chooser's option logic moves from Codex to Core**
  (`routeChoiceProviderOptions`, `preselectRoute`), so the Codex panel and the
  CLI command use one owner. The option types move with it; the Studio Route
  Chooser app imports them from Core. Codex panel behaviour is unchanged.
- **Claude means Claude Code.** Tested 2026-10-31: Claude Desktop chat does not
  show local MCP App panels (ours or Anthropic's example), and it cannot run the
  `renku` CLI. Claude Desktop chat is not a supported Renku surface in this
  plan. The Claude Code plugin gets no MCP server entry.
- **Unchanged:** Studio Settings' look and behaviour; the list's JSON shape;
  saved Project Settings (they keep storing `{ key, name }`); the Codex-only
  check in `generation-review-capabilities.ts`.
- **Needs user approval:** the three review-page questions (pointer instead of
  copy, Claude Code only, Claude Code's question box as the Route Chooser
  equivalent).

## Summary

The Default Model List lives in studio-skills
(`skills/media-producer/references/default-models.json`). ADR 0116 had the
agent copy it into `${XDG_STATE_HOME:-~/.local/state}/renku/default-models.json`
with `renku generation default-models sync`, because Studio could not find the
installed Skills. Only `media-producer` ran the copy step, so the casting
flow (casting-director opens `casting.round.open` itself) showed a copy from
2026-10-25 that lacked the four image models added on 2026-10-28. The Codex
plugin cache already had them
(`~/.codex/plugins/cache/renku-local/renku/0.1.0/.../default-models.json`).

Outcome: one list, read in place. Renku stores a pointer to the Skill file,
not its contents. Every reader parses the file at read time. Panels that list
models are handed the path directly. The hand-kept casting strength lines are
deleted. Users see all defaults in Studio Settings (unchanged). At generation
time they pick the model for that lane in the Codex Route Chooser or, in Claude
Code, in the built-in question box with the same options and save choices.

## Context

- Readers of the list today: Studio `GET /studio-api/default-models`
  (`packages/studio/server/routes/default-models.ts`) for the Settings model
  select; `packages/codex/src/casting-round/opening.ts`;
  `packages/codex/src/route-choice/opening.ts`;
  `packages/cli/src/commands/generation/estimate.ts` through
  `readImageDetailFields`.
- Core owner: `packages/core/src/server/default-models/` (`document.ts`,
  `service.ts`, `store.ts`, `index.ts`) and
  `packages/core/src/client/default-models.ts`.
- Settings commands that already exist: `renku settings generation show|set`
  and `renku settings casting show|set` (`docs/cli/commands.md`).
- Skill text that mentions the copy step: `media-producer/SKILL.md` (Choose the
  provider and model), `media-producer/references/route-choice.md`,
  `media-producer/evals/forward-test-cases.md`,
  `casting-director/references/casting-rounds.md`,
  `docs/plugin-installation-and-review-routing.md`,
  `docs/codex-renku-permissions.md`.
- Claude Desktop test, 2026-10-31: the chat called `renku` tools through the
  `remote-devices` bridge, listed resources, never read a `ui://` resource, and
  stored no `is_mcp_app` flag on any local tool call, including Anthropic's
  `server-customer-segmentation@2.0.4`.

Worked example (Big Fish, current data). `renku settings generation show
--project big-fish` gives image `codex` / model `null`, image edit `fal-ai` /
`null`, video `fal-ai` / `null`, audio `elevenlabs` / `null`. Casting candidate
defaults are GPT Image 2.5 on Codex × 2 and Nano Banana on WaveSpeed × 1,
detail `lowest`. The saved name "Nano Banana" stays as stored. Studio Settings
already labels listed keys with the list's name, so it shows "Nano Banana 2.0"
for key `nano-banana` with no change.

## Architecture Shape Gate

- **Owner:** `packages/core/src/server/default-models/`. Core owns the pointer
  and reading and validating the file.
- **Files after the change:**
  - `document.ts`: parse and validate list contents (unchanged rules); loses
    the stored-copy envelope (`StoredDefaultModelList`,
    `parseStoredDefaultModelList`).
  - `source.ts` (new, replaces `store.ts`): read and write the pointer file
    `default-model-list-source.json` in the Renku state directory.
  - `service.ts`: `linkDefaultModelList`, `readDefaultModelList`,
    `readImageDetailFields`.
  - `index.ts`: re-exports those three functions only.
  - `store.ts`: deleted.
- **Route choice options:** `packages/core/src/server/route-choice/` (new)
  - `options.ts`: `routeChoiceProviderOptions`, `preselectRoute`,
    `isOffered`, moved from `packages/codex/src/route-choice/options.ts`.
  - `service.ts`: `describeRouteChoice`, which links the list, reads Project
    lane settings and credentials, checks purpose against lane, and returns
    `RouteChoiceOptions`.
  - `index.ts`: exports `describeRouteChoice`, `isOffered`.
  - Types in `packages/core/src/client/route-choice.ts`.
- **Callers stay thin.** Codex `openRouteChooser` calls `describeRouteChoice`
  and adds only `choiceId`, revision and session state. The CLI
  `route options` handler parses flags, calls `describeRouteChoice`, prints. The CLI `link` handler parses `--file`, calls
  `linkDefaultModelList`, prints the report. The Codex opening tools call
  `linkDefaultModelList({ file: input.defaultModelList })` and use the returned
  lanes. The Studio route calls `readDefaultModelList` and serializes it.
- **Forbidden:** keeping any copy of list contents in the state directory;
  fallback from a missing linked file to an older copy; reading the Codex or
  Claude plugin cache by guessing its path; model ids or names in Core,
  Codex, CLI or Studio code or tests (fictional entries only); an all-lanes
  defaults panel, command or chat listing; choosing or ordering Claude Code's
  question options in CLI code (the Skill picks from the command's output); an
  MCP server entry in `.claude-plugin/plugin.json`; any visible change
  to Studio Settings.
- **Stop if** `service.ts` starts handling CLI formatting or panel options, or a
  caller re-validates the list.

## Contracts

Core client (`packages/core/src/client/default-models.ts`):

```ts
// DefaultModelListEntry and DefaultModelListProvider are unchanged.

export type DefaultModelListResource =
  | { state: 'notLinked' }
  | { state: 'linked'; file: string; lanes: DefaultModelListLanes };

export interface DefaultModelListLinkReport {
  file: string;            // absolute path now recorded
  changed: boolean;        // false when the pointer already named this file
  lanes: DefaultModelListLanes;
}
```

`DefaultModelListSyncReport` is deleted.

Core server (`@gorenku/studio-core/server`):

- `linkDefaultModelList(input: RenkuConfigPathOptions & { file: string }):
  Promise<DefaultModelListLinkReport>`: resolves the path to absolute, parses
  and validates the file (fails before writing), then writes the pointer.
- `readDefaultModelList(options): Promise<DefaultModelListResource>`: no
  pointer → `notLinked`; pointer present → read and parse the file now.
- `readImageDetailFields(...)`: unchanged signature; reads through
  `readDefaultModelList`.
- `syncDefaultModelList` and `resolveDefaultModelListPath` are deleted.

Pointer file: `${RenkuStateDir}/default-model-list-source.json` =
`{ "formatVersion": 1, "file": "<absolute path>" }`.

Diagnostics:

- `DEFAULT_MODELS001`: invalid list contents (exists, unchanged).
- `DEFAULT_MODELS002`: pointer file cannot be read or written (exists for the
  store; now about the pointer).
- `DEFAULT_MODELS003` (exists for an unreadable source file; now also a
  linked file that is missing or unreadable).
  Suggestion: "Ask the agent to link the Skill's Default Model List again:
  renku generation default-models link --file <path>."
- `readImageDetailFields` keeps failing when nothing is linked, reworded from
  "not synced" to "not linked".

CLI:

```bash
renku generation default-models link --file <media-producer>/references/default-models.json --json
```

prints `{ "file", "changed" }`. `generation default-models sync` is deleted.

```bash
renku generation route options --project <name> --purpose <purpose> \
  --lane <image|image-edit|video|audio> --file <path> \
  [--provider <id> --model <key>] --json
```

Read-only (apart from updating the pointer, like the panels). Prints
`RouteChoiceOptions`:

```ts
// packages/core/src/client/route-choice.ts
// RouteChoiceModelOption, RouteChoiceProviderOption and RouteChoiceSelection
// move here from packages/codex/src/route-choice/contracts.ts, unchanged.
export interface RouteChoiceOptions {
  lane: GenerationLane;
  laneLabel: string;
  purpose: MediaPurpose;
  providers: RouteChoiceProviderOption[];   // available=false when no key
  preselected: RouteChoiceSelection | null;
  chooseRouteBeforeGenerating: boolean;
}
```

Codex `RouteChooser` becomes `RouteChoiceOptions & { choiceId; revision;
answer }`. Core diagnostics: `ROUTE_CHOICE001` purpose does not belong to the
lane; `ROUTE_CHOICE002` the list names a provider this runtime does not know.
The Codex panel maps them to its error result as it does other core errors;
`CODEX_ROUTE_CHOICE_INVALID` stays only for Codex-owned session errors.

Claude Code question (Skill guidance, not code), one `AskUserQuestion` call
with two questions:

- **Model** (header "Model"): up to four options, each "<model> · <provider
  label>". First the preselected route marked "(Recommended)", then models on
  available providers, the provider's recommended ones first, in list order.
  The built-in "Other" lets the user type any model name; the agent matches it
  to the command output and asks again if it is not offered on a provider with
  a key.
- **Default** (header "Default"): "Just this once", "Save as Project
  default", "Save and don't ask again". The last two run
  `renku settings generation set --lane <lane> --provider <id> --model <key>
  --model-name <name>`, the last also with `--choose-route off`.

When `preselected` is null or the default is missing, the agent says why in one
sentence before asking, as the Codex flow already does.

Codex tools:

- `generation.route.choose` input gains required
  `defaultModelList: string` (absolute path to the Skill's
  `default-models.json`). The not-synced error path is deleted.
- `casting.round.open` input gains required `defaultModelList: string` and
  loses `notes`. The model option contract loses `note`, and the Casting Round
  panel (`packages/studio/src/features/codex-casting-round/casting-round-panel.tsx`)
  stops drawing the line under each model.

Studio: `GET /studio-api/default-models` returns the new resource. The Settings
page keeps today's look exactly: `notLinked` renders as `notSynced` does now
(an empty, disabled select with its current placeholder), `linked` renders as
`synced` does now, and a `DEFAULT_MODELS003` error reaches the page through the
existing model-list load error path, with no new copy or layout.

Skill data (`default-models.json`): unchanged.

## Implementation Slices

1. **Core pointer and in-place read.** Add `source.ts`; rewrite `service.ts`;
   update `document.ts` (drop stored envelope); delete `store.ts`; update
   `index.ts`, `packages/core/src/server/index.ts` and client types. Tests in
   `service.test.ts`: link writes pointer only after a valid parse; invalid
   file fails before write; read after the file changes returns new contents;
   missing linked file fails with `DEFAULT_MODELS003`.
   Then add `packages/core/src/server/route-choice/` and
   `packages/core/src/client/route-choice.ts`; move the option logic and its
   tests from Codex; `describeRouteChoice` tests cover lane mismatch, unknown
   provider, missing key and suggestion preselection.
2. **CLI.** Replace `generation/default-models-sync.ts` with
   `default-models-link.ts`; add `generation/route-options.ts` registered at
   `['route', 'options']`; update `generation/command.ts` registration and
   suggestion text; update `default-models-sync.test.ts` →
   `default-models-link.test.ts`, add `route-options.test.ts`; check
   `estimate.ts` messages.
3. **Codex panels.** `route-choice/opening.ts` calls `describeRouteChoice`;
   delete `route-choice/options.ts`; `contracts.ts` keeps only Codex session
   types; Studio `features/codex-route-chooser/*` and
   `services/codex-route-choice.ts` import the option types from Core.
   `route-choice/schemas.ts` (adds `defaultModelList`);
   `casting-round/schemas.ts`, `contracts.ts`, `opening.ts`, `options.ts`
   (delete `notes`, `note` and the notes-key validation);
   `testing/casting-fixture.ts` links a fictional list instead of syncing.
   Remove the note line from `casting-round-panel.tsx`. Update tests.
4. **Studio Settings, no visible change.** `server/routes/default-models.ts`
   (pass-through) and the state check in `generation-lane-section.tsx`
   (`synced` → `linked`). Existing Settings tests keep passing with only the
   state name updated; no copy, layout or behaviour changes.
5. **studio-skills.** `cast-casting-candidate.md` (delete the strength table
   and the "keep in step" line);
   `media-producer/SKILL.md` (link step, and: every panel that lists models
   gets `defaultModelList`); `route-choice.md` (replace "Ask in other
   harnesses: one short question" with "Ask in Claude Code: the model
   question", built from `renku generation route options` as described in
   Contracts; other hosts keep a plain-text question from the same output);
   `casting-rounds.md` and its samples (`defaultModelList`, no `notes`, no
   strength lines in the chat round summary); evals in
   `evals/generation-context/route-choice.mjs` and `forward-test-cases.md`;
   `docs/plugin-installation-and-review-routing.md`;
   `docs/codex-renku-permissions.md`.
6. **Docs.** New ADR `0130-read-the-skill-default-model-list-in-place.md`
   (replaces 0116, records the Claude Desktop finding); mark 0116 replaced; fix
   the 0116 note at the top of ADR 0100; `docs/cli/commands.md`;
   `docs/architecture/reference/studio-skills.md`;
   `docs/architecture/media-generation.md` and its reference copy; `README.md`
   state-directory list.

## Tests And Guardrails

- Core behavior tests listed in slice 1; Codex opening tests prove a panel
  opened with an edited file shows the edit without any other step.
- Architecture: an import-boundary or capability test that nothing outside
  `packages/core/src/server/default-models/` writes into the Renku state
  directory for the list (stated as the capability, not helper names).
- All new and changed tests use fictional model entries.

## Final Verification

```bash
pnpm build
pnpm test
pnpm lint
pnpm check
```

- Manual: link the real studio-skills file, open Studio Settings for
  `big-fish`, switch the image lane to Fal.ai and confirm the model menu lists
  Nano Banana 2.1 and the other new models; edit a name in the file and
  confirm Settings shows it after reload. Compare a screenshot with today's
  Settings page: same layout and copy.
- Manual in Codex: open the Casting Round for a Big Fish Look and confirm the
  new models appear, with no line under each model. Open the Route Chooser for
  a Big Fish image and confirm it looks and saves as before.
- Manual in Claude Code: with "ask before generating" on for the image lane,
  ask for a Big Fish image; confirm the question box shows image models only,
  with the lane default first, and that "Save as Project default" shows up in
  Studio Settings.
- Inspect `git diff --stat`; read the full diff of `default-models/` and the
  two Codex opening files; confirm `index.ts` files stay thin and no
  formatting churn.

## Completion Checklist

### Review Area

- [ ] User answered the three review-page questions.
- [ ] Final module shape matches the Architecture Shape Gate.
- [ ] No new broad dispatcher, catch-all helper or god file.

### Architecture And Contracts

- [ ] No list contents stored anywhere in the Renku state directory.
- [ ] `syncDefaultModelList`, `resolveDefaultModelListPath`, `store.ts`,
      `DefaultModelListSyncReport` and the `sync` command deleted, no aliases.
- [ ] Casting strength notes gone everywhere: Skill table, `notes` input,
      `note` option field, panel line.
- [ ] No model ids or names in Core, Codex, CLI or Studio code or tests.
- [ ] `DEFAULT_MODELS003` is structured and carries the link suggestion.
- [ ] Route choice options owned by Core; Codex `options.ts` deleted; Studio
      Route Chooser imports option types from Core.
- [ ] `ROUTE_CHOICE001`/`002` structured; no all-lanes defaults surface added.

### Implementation Slices

- [ ] Slice 1 Core pointer, in-place read and `describeRouteChoice`.
- [ ] Slice 2 CLI `link` and `route options`.
- [ ] Slice 3 Codex panels take `defaultModelList` and use Core options; notes
      removed.
- [ ] Slice 4 Studio Settings: state name only, no visible change.
- [ ] Slice 5 studio-skills data, guidance, evals and docs.
- [ ] Slice 6 ADR 0130 and doc updates.

### Tests And Guardrails

- [ ] Core tests: link, invalid file, edited file, missing file.
- [ ] Codex tests: panel shows an edited list without a separate step.
- [ ] Core `describeRouteChoice` tests and CLI `route options` test.
- [ ] Skill evals cover the Claude Code model question for one lane.
- [ ] Capability test for state-directory writes.

### Documentation

- [ ] ADR 0130 written; ADR 0116 marked replaced; ADR 0100 note fixed.
- [ ] CLI, architecture, README and skills docs describe `link`, not `sync`.
- [ ] Historical plans left untouched.

### Final Verification

- [ ] `pnpm build`, `pnpm test`, `pnpm lint`, `pnpm check` pass.
- [ ] Manual Studio Settings, Codex Casting Round, Codex Route Chooser and
      Claude Code model question checks on Big Fish.
- [ ] `git diff --stat` and large-file review done; no formatting churn.
- [ ] No checklist item satisfied by accepting unreviewable code.
