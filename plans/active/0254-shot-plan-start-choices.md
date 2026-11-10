# 0254 Shot Plan Start Choices

Status: implemented
Date: 2026-11-10

## Review Attention

- **Beyond the literal request:** the no-Beats empty state also shows the three
  choices, each asking for Beats first, because Shot lists, Staging and Blender
  previs all read the Scene's Beats. Today that state shows one Shot list
  request and the Blender line.
- **Changed copy:** the Blender previs request names the Scene instead of
  "this scene". `blenderPrevisRequest` is removed.
- **New shared UI:** `AgentRequestChoices` (in `ui/agent-request.tsx`), a
  `requestChoices` option on `PanelEmptyState`, and `MediaCardCreateTile`
  (in `ui/media-card/`).
- **Unchanged:** core, CLI, database, routes, skills; existing Shot Plan cards,
  open and delete behaviour; every other empty state. No plan-type badge.
- **Out of scope:** bringing in the user's own footage (dropped by the user).
- **No migrations, data changes, file moves or deletions** beyond removing the
  old request constant.

## Summary

The Shot Plans tab offers three equal ways to start a Shot Plan: a Shot list,
a Previs staged in Studio (Staging, ADR 0131), and a Previs in Blender
(ADR 0094). The empty tab shows them as three cards, each with its own agent
request to copy. When the Scene already has Shot Plans, a dashed
"New shot plan" card at the end of the grid opens a dialog with the same three
cards. Accepted UI: options A and X of the Shot Plan Starts study.

## Context

- `docs/decisions/0131-stage-previs-in-studio.md`: Staging is the default for a
  new previs; Blender stays available.
- `studio-skills/skills/previs-staging/SKILL.md`: used for any new previs
  unless Blender is named. `blender-shot-planner` handles Blender requests.
- `packages/studio/src/features/movie-studio/shot-plans/scene-shot-plans-empty-state.tsx`
  and `scene-shot-plans-tab.tsx`: current empty state and grid.
- `packages/studio/src/ui/agent-request.tsx`, `ui/panel-empty-state.tsx`:
  current request components.
- `docs/architecture/front-end-guidelines.md`; AGENTS.md shadcn-only controls
  and intentional UI copy rules.

The choices are agent requests only. Studio creates nothing itself; the agent
creates the plan through `renku` and the tab updates as it does today.

## Architecture Shape Gate

- **Owner:** `packages/studio` only. No core contract changes: choosing how to
  start is a copy-paste request to the agent, not project metadata.
- **Shared UI (`src/ui`):**
  - `ui/agent-request.tsx` gains `AgentRequestChoices({ choices })` and the
    exported `AgentRequestChoice` content type
    (`{ icon: LucideIcon; title: string; description: string; request: string }`).
    It lives here so it reuses the file's private `useCopiedRequest` and
    `RequestText`; those stay private.
  - `ui/panel-empty-state.tsx` gains `requestChoices?: AgentRequestChoice[]`.
    When set, the content column widens to fit three cards and the
    "Paste into Claude or Codex" line shows. `request` and `requestChoices`
    are not used together; the props type makes them mutually exclusive.
  - `ui/media-card/media-card-create-tile.tsx`: `MediaCardCreateTile({ label, ...buttonProps })`,
    a dashed `Button` sized to the grid's 16:9 card frame, plus icon and label.
    It takes button props so it can be a `DialogTrigger` child.
- **Feature (`features/movie-studio/shot-plans/`):**
  - `shot-plan-start-choices.ts`: `shotPlanStartChoices(sceneHeading, hasBeats)`
    returns the three `AgentRequestChoice` values in order. A fixed three-entry
    list, not a registry.
  - `scene-shot-plans-empty-state.tsx`: passes `requestChoices` in both the
    Beats and no-Beats states; drops `moreRequests`.
  - `new-shot-plan-dialog.tsx`: `NewShotPlanDialog({ projectName, sceneId, sceneHeading })`
    owns its open state and renders `MediaCardCreateTile` as its
    `DialogTrigger`, so focus returns to the tile on close. It uses
    `useSceneHasBeats` and `AgentRequestChoices`, with the same loading and
    retry states as the empty tab, and reads Beats only while open.
  - `scene-shot-plans-tab.tsx`: renders `NewShotPlanDialog` as the last grid
    child. No other logic moves into the tab.
- **Copy (`agent-request-copy.ts`):** adds `sceneStagedPrevisRequest`,
  `sceneBlenderPrevisRequest`, `sceneBeatsThenStagedPrevisRequest`,
  `sceneBeatsThenBlenderPrevisRequest`; removes `blenderPrevisRequest`.
- **Forbidden:** raw HTML controls; a plan-kind enum in the UI that mirrors core
  types; copy helpers re-exported from another file; the dialog fetching Beats
  through a different path than the empty tab.
- **Stop if:** the tab file starts owning choice copy or Beats loading, or
  `PanelEmptyState` grows a branch per feature.

## Contracts

Request copy (exact text):

| Choice | With Beats | Without Beats |
| --- | --- | --- |
| Shot list | `Plan the shots for “{heading}”.` (existing) | `Design the beats for “{heading}”, then plan its shots.` (existing) |
| Previs in Studio | `Stage a previs for “{heading}”.` | `Design the beats for “{heading}”, then stage a previs.` |
| Previs in Blender | `Block “{heading}” as a Blender previs.` | `Design the beats for “{heading}”, then block it as a Blender previs.` |

Card copy:

- Shot list: "Your agent writes each shot and describes its camera move." Icon `ListVideo`.
- Previs in Studio: "Your agent stages the scene in 3D here. You can adjust it yourself in the Staging tab." Icon `Box`.
- Previs in Blender: "Your agent blocks and renders the scene in Blender. Needs Blender on this computer." Icon `Shapes`.

Empty state text with Beats: title "No shot plans yet"; description "A shot
plan lists the camera coverage for this scene, beat by beat. Pick how you want
to start." Without Beats: keep the StepChain and title "Shot plans start from
beats"; description "This scene has no beats yet. Your agent can write them and
start the plan in one go."

Dialog: title "New shot plan"; description "Copy a request into Claude or
Codex. Studio updates while your agent works." Tile label "New shot plan".

## Implementation Slices

1. **Requests.** Edit `agent-request-copy.ts`: add the four functions, remove
   `blenderPrevisRequest`, update its one caller.
2. **Choice cards.** Add `AgentRequestChoices` and the `AgentRequestChoice`
   type to `ui/agent-request.tsx`; add `requestChoices` to `PanelEmptyState`.
   Tests in `ui/agent-request.test.tsx` and `ui/panel-empty-state.test.tsx`.
3. **Shot plan choices.** Add `shot-plan-start-choices.ts`; switch
   `scene-shot-plans-empty-state.tsx` to `requestChoices` in both states.
4. **New plan tile and dialog.** Add `MediaCardCreateTile` and
   `new-shot-plan-dialog.tsx`; wire both into `scene-shot-plans-tab.tsx`.
5. **Verification.** Tests, lint, typecheck, and a check in the running app on
   Urban Basilica (empty Scene, Scene with plans, dialog open, copy works).

## Tests And Guardrails

- Empty state with Beats renders three choices with the exact requests above;
  each Copy button copies its own request.
- Empty state without Beats keeps the StepChain and the three beats-first
  requests.
- Existing loading/retry tests stay and pass.
- `shotPlanStartChoices` returns the three choices in order for both cases.
- `MediaCardCreateTile` is a button with its label and calls `onActivate`.
- Shot Plans grid ends with the tile; activating it opens the dialog with the
  three choices; closing returns focus to the tile.
- No architecture test changes.

## Documentation

- None required in `docs/`: no contract, command or decision changes.
- No studio-skills changes: existing skill descriptions already route
  "stage a previs" and Blender-named requests.

## Final Verification

- `pnpm --filter @gorenku/studio test`, `pnpm lint`, `pnpm check`.
- Run Studio on Urban Basilica: empty-tab with and without Beats, grid tile,
  dialog, copy; desktop width only.
- `git diff --stat` and full diff: no formatting churn, no raw controls.

## Completion Checklist

### Review Area

- [x] All changes stay in `packages/studio`; core, CLI, database and skills untouched.
- [x] File shape matches the Architecture Shape Gate.
- [x] No new broad dispatcher, catch-all helper or god file.
- [x] `scene-shot-plans-tab.tsx` only gained the tile and dialog state.

### Architecture And Contracts

- [x] `AgentRequestChoices` reuses the private copy hook; no new re-exports.
- [x] `PanelEmptyState` props make `request` and `requestChoices` exclusive.
- [x] `blenderPrevisRequest` removed with no alias.
- [x] Only shadcn `src/ui` controls used in feature code.

### Implementation Slices

- [x] Slice 1: four new request functions with the exact contract copy.
- [x] Slice 2: choice cards and the `PanelEmptyState` option.
- [x] Slice 3: `shotPlanStartChoices` and the empty state switched over.
- [x] Slice 4: `MediaCardCreateTile`, `NewShotPlanDialog`, tab wiring.

### Validation And Tests

- [x] Empty state tests cover both Beats states and per-card copy.
- [x] Choices, tile and dialog tests added.
- [x] Studio tests, lint and typecheck pass.

### UI Verification

- [x] Empty tab with Beats checked in the app on Urban Basilica.
- [x] Empty tab without Beats checked.
- [x] Grid tile and dialog checked; Copy works in each card.

### Final Verification

- [x] `git diff --stat` and full diff inspected; no formatting churn.
- [x] Large or heavily modified files inspected.
- [x] No `index.ts` changes beyond thin entrypoints.
- [x] No checklist item satisfied by accepting unreviewable structure.
