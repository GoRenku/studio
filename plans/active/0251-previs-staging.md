# 0251 Previs Staging

Status: accepted (implemented 2026-11-07; see Implementation Notes)
Date: 2026-11-07

## Summary

Add **Staging**: a three.js 3D direction view inside Studio for previs Shot
Plans. The director and the agent place simple stand-ins (blocky figures for
Cast Members and extras, block shapes for props and set pieces) on a rough
location set, then direct position, walking, body poses, gaze, cameras, camera
moves, cuts and dialogue timing on one timeline. A recording turns the current
staging into an ordinary previs revision: a silent MP4 plus its description and
direction cues. The existing Previs tab, revision history and AI video handoff
keep working unchanged.

Blender previs stays for now. The user will retire it later, after judging
Staging on real scenes. The first real material is two new, separate staging
Shot Plans in Urban Basilica:

- scene 02 "The First Patron" (seated and standing figures, a half-rise and
  lean to whisper, five cameras with six hard cuts, an image card of the
  bombard drawing that unrolls on the table, recorded dialogue);
- scene 03 "The Harbor Argument" (a walk and talk with a following camera, six
  extras busy working, turns and looks).

Both reuse the direction of their current Blender previs (scene and timing data
in `scenes/02/02-shot-plan/previs/source/scene.json` and
`scenes/03/01-shot-plan/previs/source/scene.json`). The Blender plans are not
changed.

The approved interaction model is the private mockup
`https://claude.ai/artifact/FUZGdGL81DtMQNoSdFnHD4` (built from the real data
of both scenes). The user reviews decisions on a separate review page, not in
this file.

## Decisions Already Made By The User (2026-11-07)

| Topic | Decision |
|---|---|
| Making the video | Studio has a Record button **and** the agent can record without the user, by driving Google Chrome installed on the machine in the background. |
| Blender | Keep both for now. Blender is removed later, only after the user is happy with Staging. Not part of this plan. |
| Reuse | Shared set and stand-ins. Each Location keeps one rough set; each Cast Member and Prop keeps one stand-in. A Shot Plan stores placement, motion, cameras, timing, and its own extras and dressing. |
| Agent edits | The agent uses exactly the same building blocks as the UI, through `renku` commands. No custom code, no per-plan scripts. |
| Body motion | Walking between marks (automatic), turning, looking, and a fixed pose list: stand, sit, kneel, lean, point, reach, raise arm, talking gesture, hands working. |
| Location 3D world | Not now. Rough block geometry only. |
| Dialogue | Lines sit on the timeline at their frames. A line with a recorded take plays during preview. The recorded MP4 stays silent. |
| First test | New separate staging Shot Plans for scene 02 and scene 03, using the direction of the existing Blender previs. Do not base the design on one example. |

## Answered Decisions (review page, 2026-11-07)

The user took every recommendation.

1. Stand-in look: **Blocks**. The Rounded look is not built.
2. When asked for a new previs without naming a method, the agent uses
   **Staging**. Blender is used only when the user asks for it by name.
3. Tab name: **Staging**.
4. Approved: `mediabunny` (writes MP4 files in the browser, MPL-2.0) in
   `packages/studio` and `playwright-core` (drives an installed Chrome,
   Apache-2.0) in `packages/cli`, installed with `sfw`.

Recording size defaults to 1280×720 at 24 fps, stored per staging. Change only
if the user asks.

## Implementation Notes (2026-11-07)

Built as planned, with these differences from the shapes named below:

- **Recording fingerprint.** `recordShotPlanStaging` takes `resolvedHash` (a
  hash of the resolved staging the browser rendered) instead of a staging
  version, so a change to the shared set or a stand-in during recording is
  also refused. HTTP header: `X-Renku-Staging-Hash`.
- **Versions in the resolved staging.** Location set, Cast and Prop stand-ins
  carry their own `version` inside `ResolvedStaging`, so the Staging tab can
  write them with an expected version.
- **Reports carry the project id** (`project: { id, projectName }`): Studio
  matches resource events by project id.
- **Prop stand-ins are blocks only.** The optional prop `imageCard` was not
  needed by either scene; plan-only images are image-card dressing.
- **Plan images before the first revision.** `shot-plan reference import`
  accepts a staged plan without `--previs-revision`.
- **Names.** CLI flags reuse the existing `--cast` and `--prop`. HTTP routes
  follow the existing paths: `/screenplay/shot-plans/:id/staging`,
  `/screenplay/shot-plans/:id/staging/recordings`,
  `/locations/:id/set-layout`, `/cast/:id/stand-in`, `/props/:id/stand-in`.
  `ResolvedStaging` lives in `shot-plan-staging/types.ts`; the recorder
  contract is `shot-plan-staging/recorder.ts`. One Studio route file,
  `staging-shared-documents.ts`, holds the set layout and stand-in writes.
  Core's shared JSON validator is `server/staging-json/`. The figure motion
  is `scene/figure-motion.ts` beside `scene/staging-evaluation.ts`.
- **Temporary recording Studio** starts on a free port, so it never collides
  with a server that holds Studio's usual port without being registered.
- **A fill light** keeps walls facing away from the sun readable.

- **Changes finish at their mark** (review on 2026-11-07, see Motion rules).
  The two Urban Basilica stagings were rewritten so their motion stays the
  same: each converted pose, turn or look change moved later by its blend time
  and its cue note stayed at the onset frame. The director's own later edits
  were kept as made.

Not done: the Playwright end-to-end test (edit, save, record, see the
revision). The same flow was checked by hand in an isolated Studio against a
copy of Urban Basilica. Both real Urban Basilica staging plans have a recorded
revision 1.

## Review Attention

- **Added beyond the literal request, and why.**
  - Camera moves (camera marks with position, aim and lens). The user asked for
    "camera moves"; the Blender plans only had fixed and following cameras.
  - The shared Location set is **locked** in the Staging view until unlocked,
    because moving it changes every scene at that location.
  - A staging Shot Plan accepts recordings only from its staging, and a staging
    cannot be added to a Shot Plan that already has Blender revisions. This
    enforces the user's "new separate plan" choice and keeps every revision of
    a staging plan reproducible from its snapshot.
  - Save conflicts: every write carries the document version it was based on.
    If the agent and the user change the same document at once, the later
    write fails with a clear error and Studio reloads the latest version.
  - Recordings keep an exact snapshot of the resolved staging, including the
    shared set and stand-ins at that moment, so editing a Location set later
    never changes old revisions.
  - Figures nod slightly while their own dialogue line plays (uses only the
    line's speaker and frames, never its text).
  - Mark notes become the Previs tab's Action and Camera direction cues, and
    dialogue placements become its Dialogue cues. There is no second copy of
    timing to keep in sync.
- **New or changed contracts.**
  - Database: new table `shot_plan_staging`; new nullable JSON columns
    `location.set_layout`, `cast_member.stand_in`, `prop.stand_in`. Generated
    with drizzle-kit.
  - Core client schemas: Shot Plan Staging, Location Set Layout, Cast Stand-in,
    Prop Stand-in, Set Blocks.
  - CLI: `renku shot-plan staging schema|show|write|record`,
    `renku location set-layout schema|show|write`,
    `renku cast stand-in schema|show|write`,
    `renku prop stand-in schema|show|write`.
  - Studio HTTP routes for reading and writing these documents and for
    uploading a recording.
  - `ShotPlanDetailTab` gains `staging`.
  - A recorder page in the Studio app that renders frames without the app
    chrome; the agent's background recording opens it.
  - New diagnostics codes (listed under Contracts).
- **Destructive or hard-to-reverse effects.** None. No data is migrated,
  moved or deleted. Urban Basilica gains two new Shot Plans, two set layouts,
  four Cast stand-ins and one imported drawing AssetFile.
- **Kept unchanged.** Previs tab, revision numbering and storage, the
  playback (direction timeline) contract, `renku shot-plan previs register`
  for Blender plans, the Blender skill, media-producer's previs handoff and
  previs revision ids, AI video generation.
- **Assumptions.** Chrome's WebCodecs H.264 encoder is available headless on
  macOS (verified in slice 1 before anything else is built). Studio's browser
  for the in-app Record button supports WebCodecs H.264; if not, Record fails
  with a clear message naming a browser that works.
- **User approval.** All four open decisions answered (see Answered Decisions).

## Context

- Today's previs: `studio-skills/skills/blender-shot-planner/` (agent writes
  per-plan Blender Python, renders, registers with
  `renku shot-plan previs register`). Storage and timeline contract:
  `references/plan-files-and-generations.md`.
- Core previs: `packages/core/src/server/shot-plan-previs/` (registration,
  playback validation in `timeline.ts`, projection), schema
  `packages/core/src/server/schema/shot-plan-previs.ts`, client types
  `packages/core/src/client/shot-plan-previs.ts`.
- Previs tab: `packages/studio/src/features/movie-studio/shot-plans/previs/`.
  Shot Plan tabs: `shot-plans/shot-plan-detail-page.tsx`.
- three.js is already a Studio dependency (`three@^0.185.1`), used by the
  Location 3D world viewer (`locations/spark-location-world-viewer.tsx`).
- JSON-in-SQLite rule: `docs/architecture/json-storage-validation.md`;
  precedent ADR 0125 (one JSON document per Cast Member, Core-owned schema,
  `schema` command for agents, whole-document writes).
- Opaque artifacts rule: ADR 0041. Cue text, dialogue text and the
  description are opaque strings. Staging coordinates, poses and frames are
  Studio-owned structure and may be validated.
- Cloud direction (user memory, 2026-11-01): hosted Renku never runs tools.
  Recording runs in a browser (the user's, or Chrome driven by the agent's
  harness) and uploads the result. That holds for Staging.
- Plans 0200–0202 and 0205 describe the Blender previs, Previs monitor UI,
  direction cues and durable previs references. They stay valid for Blender
  plans.
- Real project: `$HOME/renku-movies/urban-basilica`. Scenes reference
  Locations through screenplay references (a Scene can reference several), so
  a staging names its Location explicitly.

## Product Behavior

### Where it lives

A previs Shot Plan made with Staging shows tabs **Previs · Staging ·
AssetFiles · Audio**. Previs is unchanged and shows recorded revisions.
Staging is new. A Blender previs plan shows no Staging tab.

A new staging plan is created by the agent (`renku shot-plan create` with
`type: "previs"`, then `renku shot-plan staging write`). Before a staging
exists, a previs plan with no revisions shows the existing empty state, with an
agent request to stage the scene in 3D.

### Layout (from the mockup)

- **Toolbar:** plan title, save status, undo, redo, a chip with length, frame
  rate and size, and **Record revision N**.
- **Left, scene contents:** Cameras (lens; red dot on the camera on air),
  Cast (shared), Extras (this plan), Props (shared), Dressing (this plan,
  including image cards), Set (Location name, locked or unlocked, its objects).
- **Center, Set view:** Orbit and Top modes. Drag a figure, camera, prop or
  dressing to move it; drag empty space to orbit (pan in Top); scroll to zoom.
  Shows figure names, dashed walking paths with mark rings, camera bodies with
  view outlines (amber when selected, red when on air), and the floor grid.
  Clicking a locked set piece selects it and explains why it does not move.
- **Right top, Camera window:** what will be recorded at the playhead, 16:9,
  with camera name, lens and ON AIR. It follows the Cuts track, or the selected
  camera.
- **Right, Inspector:** Selection and Description tabs.
  - Figure: at the playhead, which mark changes will edit (or that a new mark
    will be added at the playhead), position, Body (Stand/Sit/Kneel), Torso
    (Upright/Lean), Arms (Rest, Point, Reach, Raise arm, Talking gesture,
    Hands working), Look at, Turn to (a figure or prop, or a fixed facing
    angle), Cue note. Then the marks list. Then the stand-in: height, color,
    details (beard, goatee, crown, apron, long hair, hat, helmet), labelled
    "same in every scene" for Cast and "this plan only" for extras.
  - Camera: lens; placement or follow settings; camera marks ("Start a move
    at …", marks list, cue note); the cut ranges where it is on air; "Cut to
    this camera at …".
  - Image card / prop: image, size, marks (move, turn, unroll).
  - Set piece: piece count, offset, the shared-set note, Lock/Unlock.
  - Description tab: the Markdown description saved with each revision.
- **Bottom, timeline:** transport (start, frame back, play, frame forward,
  time and frame number), "Camera window follows: Cuts | Selected camera",
  then tracks: ruler; Cuts (one block per camera view, on-air block in red);
  one row per moving camera; Dialogue (speaker-colored blocks, a waveform mark
  when a recording exists); one row per Cast Member, extra and image card with
  diamond marks (filled when the mark has a cue note), walking bars and body
  labels. Clicking a mark selects its owner and moves the playhead.

### Motion rules (the same for UI, agent and recording)

- A **position** on a mark is an arrival: the figure walks from the previous
  position mark and arrives at this mark's frame. Walking animation appears by
  itself while moving; consecutive moves do not stop in between.
- **Body, torso, arms, turn-to, facing and look-at** are reached at their
  mark; the change blends in over the mark's blend time (default 0.6 s) just
  before it. (Changed 2026-11-07 after review: changes used to start at their
  mark, so an edit at the playhead was not visible there.)
- **Editing at the playhead.** At or before a figure's first mark an edit
  changes how it starts; on a later mark it edits that mark; anywhere else it
  adds a mark. "Make this the start" moves a later change into the start.
  Option-drag turns a figure or object toward the pointer, or aims a fixed
  camera there.
- **Look at** turns the head (and a little of the torso) toward a figure,
  prop or the camera, limited to a natural range; a Lean leans toward what the
  figure looks at. Seated lean half-rises from the chair.
- **Walking direction** faces the way of travel, unless a later turn mark
  overrides it.
- **Camera marks** are arrivals with eased travel between marks: position,
  aim point and lens. A following camera follows the midpoint of its subjects
  at a set distance, height, aim height and look-ahead.
- **Cuts** switch the recording camera at their frame. The first cut is at
  frame 0.
- **Image cards** unroll from one edge between their marks.

### Recording

Record shows: length and frame count, 1280×720 silent, number of cuts,
number of direction cues (mark notes + lines + camera views), the current
description, and that the revision keeps an exact copy of the staging,
including the shared set and stand-ins as they are now. Recording renders every
frame in order at exact frame times, writes an MP4 and saves revision N. The
Previs tab then shows it with its description and cues.

The agent records with `renku shot-plan staging record`. It starts Studio if
needed, opens Studio's recorder page in Chrome in the background, and prints
the new revision id for the media-producer handoff. If Chrome is not
installed, it fails with a message telling the agent to ask the user to press
Record in Studio.

### Live editing with the agent

The agent's writes appear in the open Staging tab through the existing Studio
resource events. The user's edits save immediately (debounced) and appear in
the agent's next `show`. Both carry the version they started from.

## Worked Examples (real data)

### First Patron staging (excerpt)

Times are frames at 24 fps; positions in metres. World axes: +x screen-right in
the master view, +y up, −z toward the icon wall (north). Converted from the
Blender scene (Blender +y forward becomes −z).

```json
{
  "frameRate": { "numerator": 24, "denominator": 1 },
  "frameCount": 720,
  "output": { "width": 1280, "height": 720 },
  "locationId": "<imperial-council-chamber location id>",
  "cast": [
    {
      "castMemberId": "<urban id>",
      "marks": [
        { "id": "urban-start", "frame": 0, "position": [-1.15, 0], "facing": -90,
          "body": "stand", "torso": "upright", "arms": "rest",
          "lookAt": { "kind": "dressing", "key": "bombard-drawing" } },
        { "id": "unroll", "frame": 6, "arms": "reach", "blendFrames": 12,
          "cue": "Urban stands upright and unrolls the cannon drawing across the table." },
        { "id": "lean-point", "frame": 48, "torso": "lean", "arms": "point", "blendFrames": 31,
          "cue": "Urban leans and points at the drawing as he starts to speak." }
      ]
    },
    {
      "castMemberId": "<loukas notaras id>",
      "marks": [
        { "id": "loukas-start", "frame": 0, "position": [1.25, 0.45], "facing": 90,
          "body": "sit", "lookAt": { "kind": "cast", "castMemberId": "<urban id>" } },
        { "id": "whisper-lean", "frame": 576, "torso": "lean", "blendFrames": 36,
          "lookAt": { "kind": "cast", "castMemberId": "<constantine id>" },
          "cue": "Loukas half rises and leans toward Constantine's ear." },
        { "id": "whisper-arrives", "frame": 612, "cue": "The inaudible whisper arrives and holds." }
      ]
    }
  ],
  "dressing": [
    { "key": "bombard-drawing", "label": "Bombard drawing",
      "imageCard": { "assetFileId": "<imported drawing asset file id>", "size": [1.38, 0.95],
                     "unrollFrom": "south" },
      "position": [0, 1.032, 0.475],
      "marks": [ { "id": "rolled", "frame": 6, "unroll": 0.07 },
                 { "id": "open", "frame": 48, "unroll": 1 } ] }
  ],
  "cameras": [
    { "key": "wide", "label": "Master wide", "lens": 32,
      "placement": { "kind": "fixed", "position": [0, 2.2, 5.6], "aim": [0, 1.3, -0.3] } },
    { "key": "insert", "label": "Drawing insert", "lens": 48,
      "placement": { "kind": "fixed", "position": [0, 2.55, 0.65], "aim": [0, 0.99, 0] } }
  ],
  "cuts": [
    { "id": "master-opening", "frame": 0, "camera": "wide", "label": "Symmetrical master — unroll and present" },
    { "id": "gun-insert", "frame": 100, "camera": "insert", "label": "Cannon drawing — It changes the mind" }
  ],
  "dialogue": [
    { "id": "urban-gun", "speaker": { "kind": "cast", "castMemberId": "<urban id>" },
      "startFrame": 48, "endFrame": 155,
      "text": "A gun this size does not defend a wall. It changes the mind of the man approaching it.",
      "audio": { "assetFileId": "asset_file_tj2c5gmn", "offsetSeconds": 1.6666666666666667 } }
  ],
  "description": "## Blocking & camera\n\nSymmetrical master of the council chamber…"
}
```

### Harbor walk (excerpt): before and after

Blender `scene.json` described Mara's walk as a shared path plus per-character
lateral and "ahead" offset tables:

```json
"walk": { "path": [[0,0,0],[4.9,0,6.2],[5.5,0,6.9],[6,0,7.1],[17,0,7.1]] },
"mara": { "lateral": [[0,-0.64],[6,-0.64],[8,-1.5],[17,-1.5]],
          "ahead":   [[0,0],[6,0],[8,2.4],[17,2.4]] }
```

Staging stores the same direction as arrival marks:

```json
{ "castMemberId": "<mara id>", "marks": [
  { "id": "mara-start", "frame": 0, "position": [-0.64, 0], "facing": 0, "body": "stand" },
  { "id": "nets", "frame": 7, "lookAt": { "kind": "extra", "key": "net-mender" } },
  { "id": "quay", "frame": 118, "position": [-0.64, -6.2] },
  { "id": "approach", "frame": 144, "position": [-0.64, -7.1],
    "lookAt": { "kind": "extra", "key": "blue-soldier" }, "cue": "Mara approaches the blue soldier." },
  { "id": "arrive-soldier", "frame": 192, "position": [-1.5, -9.5], "arms": "gesture",
    "turnTo": { "kind": "extra", "key": "blue-soldier" }, "cue": "Mara gestures to the blue soldier." },
  { "id": "turn-urban", "frame": 264, "turnTo": { "kind": "cast", "castMemberId": "<urban id>" },
    "arms": "rest", "blendFrames": 48, "cue": "Mara slowly turns to Urban." }
] }
```

The following camera:

```json
{ "key": "follow", "label": "Following camera", "lens": 35,
  "placement": { "kind": "follow",
                 "subjects": [ { "kind": "cast", "castMemberId": "<mara id>" },
                               { "kind": "cast", "castMemberId": "<urban id>" } ],
                 "distance": 9.08, "height": 3.4, "aimHeight": 1.05, "lookAhead": 0.65 } }
```

### Shared documents

Location set layout (Imperial Council Chamber, excerpt):

```json
{ "objects": [
  { "key": "council-table", "label": "Council table", "blocks": [
    { "shape": "box", "position": [0, 0.94, 0], "size": [1.8, 0.15, 5], "color": "#67503A" },
    { "shape": "box", "position": [-0.68, 0.45, -1.95], "size": [0.16, 0.9, 0.18], "color": "#4F3E2F" }
  ] },
  { "key": "windows", "label": "Windows", "blocks": [ "…" ] }
] }
```

Cast stand-in (Urban): `{ "height": 1.86, "color": "#DCA637", "details": ["beard", "apron"] }`.
Prop stand-in (Urban's Great Bombard): `{ "blocks": [ { "shape": "cylinder", … } ] }`.

### Derived direction timeline (written at recording)

From the First Patron excerpt, Core derives `playback.json`:

```json
{ "frameRate": { "numerator": 24, "denominator": 1 }, "frameCount": 720,
  "segments": [ { "id": "master-opening", "startFrame": 0, "label": "Symmetrical master — unroll and present" },
                { "id": "gun-insert", "startFrame": 100, "label": "Cannon drawing — It changes the mind" } ],
  "subjects": [ { "key": "urban", "label": "Urban", "color": "#DCA637" } ],
  "cues": [
    { "id": "unroll", "kind": "action", "startFrame": 6, "subject": "urban",
      "text": "Urban stands upright and unrolls the cannon drawing across the table." },
    { "id": "urban-gun", "kind": "dialogue", "startFrame": 48, "endFrame": 155, "speaker": "urban",
      "text": "A gun this size does not defend a wall. …",
      "audio": { "assetFileId": "asset_file_tj2c5gmn", "offsetSeconds": 1.6666666666666667 } }
  ] }
```

Subject keys are stable slugs Core derives from the Cast Member name or extra
key; colors come from the stand-in.

## Architecture Shape Gate

### Ownership

- **`packages/core`** owns the three document contracts (JSON Schemas, types),
  all validation (structure and references), storage, versions, resolution of
  a staging with its shared documents, playback derivation, recording
  registration, the staging-versus-Blender plan rule, and diagnostics.
- **`packages/studio`** owns the three.js scene, motion evaluation from frame to
  pose, the editing UI, frame-exact recording to MP4, and the recorder page.
  React code builds complete documents from user intent and sends them; it does
  not re-validate. Studio server routes stay thin.
- **`packages/cli`** owns command parsing and output for the new commands and a
  small Chrome driver for background recording. No staging rules in CLI.
- **`studio-skills`** owns the new agent workflow skill and routing changes.

Motion evaluation lives only in Studio because only rendering needs it; the CLI
records by running Studio's own page in Chrome, so there is one renderer.

### Core layout

```text
packages/core/src/client/
  set-blocks/               set-block-json-schema.ts, types.ts, index.ts (thin)
  shot-plan-staging/        staging-json-schema.ts, types.ts, resolved-staging.ts, index.ts (thin)
  location-set-layouts/     set-layout-json-schema.ts, types.ts, index.ts (thin)
  stand-ins/                stand-in-json-schemas.ts, types.ts, index.ts (thin)

packages/core/src/server/
  schema/shot-plan-staging.ts            table shot_plan_staging
  schema/locations.ts                    + set_layout column
  schema/cast-members.ts                 + stand_in column
  schema/props.ts                        + stand_in column
  shot-plan-staging/
    structure-validation.ts              AJV over the staging schema
    reference-validation.ts              ids, keys, frames, cut order, refs, image and audio AssetFiles
    commands.ts                          readShotPlanStaging, writeShotPlanStaging
    resolution.ts                        staging + set layout + stand-ins -> ResolvedStaging
    playback-derivation.ts               ResolvedStaging -> PrevisPlayback (validated with timeline.ts)
    recording.ts                         recordShotPlanStaging
    projection.ts                        ShotPlanStagingReport
  location-set-layouts/                  validation.ts, commands.ts, projection.ts
  stand-ins/                             validation.ts, cast-commands.ts, prop-commands.ts, projection.ts
  shot-plan-previs/
    revision-writer.ts                   extracted from registration.ts: snapshot a candidate + persist revision and video Asset
    registration.ts                      Blender path, now calls revision-writer.ts and refuses staging plans
```

### Studio layout

```text
packages/studio/server/routes/shot-plan-staging.ts     GET report, PUT document, POST recording
packages/studio/server/routes/location-set-layouts.ts  PUT
packages/studio/server/routes/stand-ins.ts             PUT cast / prop stand-in
packages/studio/server/http/shot-plan-staging-responses.ts

packages/studio/src/features/movie-studio/shot-plans/staging/
  staging-tab.tsx                    composition only
  use-staging.ts                     load report, versioned save, conflict reload, resource events
  staging-edits.ts                   pure: user intent -> next document (mark at frame, move, cut, camera mark)
  scene/
    stage-world.ts                   build and dispose meshes from ResolvedStaging
    set-blocks.ts                    block meshes and outlines
    stand-in-rig.ts                  jointed figure from a stand-in and the chosen look
    stand-in-poses.ts                pose vocabulary -> joint angles
    staging-evaluation.ts            frame -> figure, camera and image-card state
    camera-gizmos.ts                 camera bodies and view outlines (editor only)
    editor-overlays.ts               paths, mark rings, selection
  viewport/
    set-view.tsx                     orbit/top, picking, dragging -> intents
    orbit-control.ts
    camera-monitor.tsx
  outline/staging-outline.tsx
  inspector/
    figure-inspector.tsx  camera-inspector.tsx  image-card-inspector.tsx
    set-piece-inspector.tsx  description-editor.tsx
  timeline/
    staging-timeline.tsx  timeline-lanes.tsx  use-staging-transport.ts
  recording/
    record-dialog.tsx  frame-recorder.ts  use-staging-recording.ts

packages/studio/src/features/staging-recorder/
  staging-recorder-page.tsx          no app chrome; renders, encodes, uploads, reports completion
```

`frame-recorder.ts` is the only place that encodes video. The in-app Record
button and the recorder page both call it.

### CLI layout

```text
packages/cli/src/commands/
  shot-plan-staging-command-handlers.ts   schema, show, write, record
  staging-recording/chrome-recording.ts   start Studio if needed, drive Chrome, wait, report
  location-set-layout-command.ts
  stand-in-command-handlers.ts            cast and prop
```

Each handler registers in the existing command registry the same way other
Shot Plan subcommands do.

### Dispatch

- Pose vocabulary is a typed record in `stand-in-poses.ts` keyed by pose name.
  It is closed by the Core schema enum; adding a pose is a product decision.
- Inspector choice is a small typed map from selection kind (figure, camera,
  image card, set piece) to component. No growing switch.
- Reference validation iterates a typed table of reference kinds (cast, extra,
  prop, dressing, camera); each kind has one resolver.

### Forbidden shapes

- No per-plan code, scripts, or "custom motion" escape hatch in any package.
- No staging validation in Studio server routes, CLI handlers or React.
- No generic "patch arbitrary state" endpoint; writes are whole validated
  documents of one named kind.
- No parsing or interpretation of cue text, dialogue text or descriptions.
- No three.js or rendering code in Core or CLI.
- No model or provider knowledge anywhere in this feature.
- No raw HTML controls in Studio feature code; use `src/ui` primitives
  (Button, Select, Slider, ToggleGroup, Tabs, Input, Textarea, Dialog,
  Tooltip). Add a primitive in `src/ui` first if one is missing.
- `index.ts` files stay thin entrypoints.

### Stop conditions

Stop and restructure if `staging-evaluation.ts` or `set-view.tsx` passes about
400 lines, if one inspector starts handling several selection kinds, if
`reference-validation.ts` grows per-field special cases instead of the kind
table, or if any recording logic appears outside `frame-recorder.ts` and
`recording.ts`.

## Contracts

### Documents

- `ShotPlanStaging`: `frameRate`, `frameCount`, `output {width,height}`,
  `locationId | null`, `cast[] {castMemberId, marks[]}`,
  `extras[] {key, label, standIn: CastStandIn, marks[]}`,
  `props[] {propId, marks[]}`, `dressing[] {key, label, blocks[] | imageCard, position, marks[]}`,
  `cameras[] {key, label, lens, placement: fixed{position, aim} | follow{subjects, distance, height, aimHeight, lookAhead}, marks[]}`,
  `cuts[] {id, frame, camera, label?}`,
  `dialogue[] {id, speaker: FigureRef, startFrame, endFrame?, text, audio?}`,
  `description`.
- `StagingMark` (figures): `id`, `frame`, optional `position [x,z]`,
  `facing` (degrees) or `turnTo` (ref), `body`, `torso`, `arms`,
  `lookAt` (ref or null), `blendFrames`, `cue`.
- `CameraMark`: `id`, `frame`, optional `position`, `aim`, `lens`, `cue`.
- `ImageCardMark` / `PropMark`: `id`, `frame`, optional `position`, `yaw`,
  `unroll` (image cards only), `cue`.
- Refs: `{kind:'cast', castMemberId}`, `{kind:'extra', key}`,
  `{kind:'prop', propId}`, `{kind:'dressing', key}`, `{kind:'camera', key}`.
- `LocationSetLayout`: `objects[] {key, label, blocks[]}`.
- `SetBlock`: `shape` (`box | cylinder | sphere | wedge`), `position`, `size`,
  `yaw?`, `color` (#RRGGBB).
- `CastStandIn`: `height` (m), `color`, `details[]` (`beard | goatee | crown |
  apron | longHair | hat | helmet`).
- `PropStandIn`: `blocks[]`, optional `imageCard {assetFileId, size}`.
- `ResolvedStaging`: the staging plus the Location set layout, Cast and Prop
  stand-ins and AssetFile URLs it uses. This is the renderer input and the
  recorded `staging.json` snapshot.
- Every stored document has a `version` (integer, starts at 1).

Bounded sizes (fail fast, structured): at most 4,000 set blocks per layout,
2,000 marks per staging, 64 cameras, 256 cuts, 60 minutes of frames.

### Storage

- `shot_plan_staging(shot_plan_id PK FK, document_json, version, updated_at)`.
- `location.set_layout` (JSON `{version, layout}`), `cast_member.stand_in`
  (JSON `{version, standIn}`), `prop.stand_in` (JSON `{version, standIn}`).
- Recorded revision source directory contains exactly `staging.json`
  (resolved snapshot), `description.md`, `playback.json`.

### Core commands

`readShotPlanStaging`, `writeShotPlanStaging({expectedVersion, document})`,
`recordShotPlanStaging({stagingVersion, video})`,
`readLocationSetLayout` / `writeLocationSetLayout`,
`readCastStandIn` / `writeCastStandIn`, `readPropStandIn` / `writePropStandIn`.
Each write validates fully before any write, bumps `version`, and returns the
report with resource keys.

### CLI

```text
renku shot-plan staging schema
renku shot-plan staging show   --project <name> --shot-plan <id> [--json]
renku shot-plan staging write  --project <name> --shot-plan <id> --file <path> --expected-version <n|new>
renku shot-plan staging record --project <name> --shot-plan <id> [--json]
renku location set-layout schema | show --location <id> | write --location <id> --file <path> --expected-version <n|new>
renku cast stand-in schema | show --cast-member <id> | write --cast-member <id> --file <path> --expected-version <n|new>
renku prop stand-in schema | show --prop <id> | write --prop <id> --file <path> --expected-version <n|new>
```

All accept `--project`. `record` prints the new revision id, render path and
playback summary.

### Studio HTTP

```text
GET  /api/projects/:project/shot-plans/:shotPlan/staging
PUT  /api/projects/:project/shot-plans/:shotPlan/staging              { expectedVersion, document }
POST /api/projects/:project/shot-plans/:shotPlan/staging/recordings   video/mp4 body, header X-Renku-Staging-Version
PUT  /api/projects/:project/locations/:location/set-layout            { expectedVersion, layout }
PUT  /api/projects/:project/cast-members/:castMember/stand-in         { expectedVersion, standIn }
PUT  /api/projects/:project/props/:prop/stand-in                      { expectedVersion, standIn }
```

Recorder page: `/record/staging/:project/:shotPlan` (same origin, same token
bootstrap as the app).

### Diagnostics

```text
CORE_STAGING_INVALID                  structure errors (all issues, with JSON paths)
CORE_STAGING_REFERENCE_MISSING        unknown cast member, prop, location, AssetFile, key
CORE_STAGING_REFERENCE_KIND           AssetFile is not an image (cards) or audio (lines)
CORE_STAGING_FRAME_RANGE              frame outside 0..frameCount, end <= start
CORE_STAGING_CUTS_INVALID             first cut not at frame 0, not increasing, unknown camera
CORE_STAGING_KEY_DUPLICATE            duplicate mark id, extra key, camera key, cut id
CORE_STAGING_SIZE_LIMIT               bounded sizes exceeded
CORE_STAGING_VERSION_CONFLICT         expectedVersion is not current
CORE_STAGING_PLAN_NOT_PREVIS          plan type is not previs
CORE_STAGING_PLAN_HAS_SCRIPT_REVISIONS   plan already has Blender revisions
CORE_STAGING_RECORDING_STALE          recorded version is not current
CORE_STAGING_RECORDING_INVALID        not an MP4, wrong frame count, size or rate
CORE_PREVIS_STAGING_PLAN              Blender registration on a staging plan
CORE_SET_LAYOUT_INVALID / CORE_SET_LAYOUT_VERSION_CONFLICT
CORE_STAND_IN_INVALID / CORE_STAND_IN_VERSION_CONFLICT
CLI_STAGING_CHROME_MISSING            Chrome not found; ask the user to press Record in Studio
CLI_STAGING_RECORDING_TIMEOUT         recorder page did not finish
STUDIO_STAGING_ENCODER_UNSUPPORTED    browser cannot encode H.264 MP4
```

## Implementation Slices

1. **Recording spike (gate).** In a scratch page, render a three.js scene for
   720 frames, encode with WebCodecs H.264 and write MP4 with mediabunny;
   run it in headless Chrome via playwright-core `channel: 'chrome'`. Verify
   constant 24 fps, exact frame count with ffprobe. If H.264 is not available
   headless, stop and report to the user before building further.
2. **Core contracts.** Client schemas and types (`set-blocks`,
   `shot-plan-staging`, `location-set-layouts`, `stand-ins`), AJV validators,
   reference validation via the kind table, bounded sizes. Unit tests with
   fictional documents.
3. **Storage.** Drizzle schema changes, `drizzle-kit generate`, apply per
   `docs/architecture/drizzle-migrations.md`. Read/write commands with
   versions, projections, resource keys, project-data-service wiring.
4. **Plan rules and recording in Core.** Extract `revision-writer.ts` from
   `registration.ts`; Blender registration refuses staging plans; staging
   write refuses plans with Blender revisions; `resolution.ts`,
   `playback-derivation.ts` (validated by existing `validatePrevisPlayback`),
   `recording.ts` (version check, MP4 check: frame count, size, rate).
5. **CLI documents.** `schema/show/write` for staging, set layout, stand-ins.
   Help text and docs.
6. **Studio server routes.** Thin handlers for the six routes; structured
   errors through the existing error mapping.
7. **Studio scene engine.** `scene/` modules: blocks, rig (Blocks look), pose table, evaluation, gizmos,
   overlays. Pure tests for evaluation (arrival timing, walk continuity across
   marks, blend, look limits, follow camera, camera marks, cuts).
8. **Staging tab UI.** Tab registration (`ShotPlanDetailTab` + detail page),
   outline, set view with picking and dragging, camera window, inspectors,
   description editor, timeline with transport and dialogue audio (reuse the
   Previs tab's audition code), undo/redo of document states, versioned
   autosave and conflict reload, live resource refresh.
9. **Recording in Studio.** `frame-recorder.ts`, record dialog, upload,
   success state linking to the Previs tab. Recorder page for background use.
10. **Background recording from the CLI.** `chrome-recording.ts`: ensure
    Studio runs, launch Chrome headless, open the recorder page, wait for its
    completion signal, print the revision.
11. **Skill.** New `studio-skills/skills/previs-staging/` with SKILL.md and
    references: coordinates and documents, building a Location set from its
    spatial sheet, stand-ins from character sheets, directing loop (reuse the
    Blender skill's description rules), recording and media-producer handoff
    (same previs revision id contract). Update `movie-director` routing and
    `media-producer` shot-plan-video references to name both previs methods,
    with Staging as the default when no method is named.
12. **Urban Basilica proof.** With the skill: set layouts for Imperial Council
    Chamber and Harbor Quarter (from their spatial sheets and the Blender
    geometry), stand-ins for Urban, Mara, Loukas Notaras, Constantine XI,
    import the bombard drawing as an AssetFile of the new First Patron plan,
    create both staging plans from the Blender direction, record one revision
    each from Studio and one from the CLI, and compare with the Blender renders
    frame by frame at the event frames listed in their descriptions.

## Tests And Guardrails

- Core: schema validation (valid and each invalid class), reference
  validation, version conflicts, plan rules both ways, resolution snapshot,
  playback derivation for a cut-based and a continuous staging, recording
  rejects stale versions and wrong frame counts, failures write nothing.
- Studio: evaluation unit tests; `staging-edits.ts` unit tests; component
  tests for inspector intents and timeline selection; e2e: open a staging
  plan, drag a figure, see it saved, record, see the new revision in Previs.
  e2e recording runs in Chrome (`channel: 'chrome'`).
- CLI: handler tests for parsing and output; recording driver tested with a
  fake browser launcher; Chrome-missing error.
- Architecture: import-boundary tests that `scene/` does not import React,
  server or database modules; that Core and CLI do not import `three`; that
  Studio feature code does not import Core server modules. No tests that list
  helper names.
- Tests use fictional projects, cast and locations.

## Documentation

- ADR 0131 "Stage previs in Studio"
  (`docs/decisions/0131-stage-previs-in-studio.md`: documents, ownership, recording,
  coexistence with Blender, the separate-plan rule).
- `docs/architecture/reference/studio-skills.md`: the new skill and routing.
- CLI reference for the new commands.
- `docs/architecture/data-model-and-storage.md`: new table and columns.
- No edits to historical plans.

## Final Verification

```bash
pnpm build
pnpm test
pnpm lint
pnpm check
pnpm --filter @gorenku/studio test:e2e
```

Then:

- Run the Urban Basilica proof (slice 12) and attach frame comparisons for
  both scenes to the user summary.
- `git diff --stat`; read every new or heavily changed file; confirm
  `index.ts` files are thin; confirm no file exceeds the stop conditions;
  confirm no formatting churn in touched files.

## Completion Checklist

### Review Area

- [x] Open decisions 1–4 answered by the user and recorded in this plan.
- [x] Implementation keeps Core as the only validator and owner of documents.
- [x] Final module layout matches the Architecture Shape Gate.
- [x] No god file, broad dispatcher or catch-all helper added.
- [x] Previs tab, Blender registration for Blender plans and AI video handoff behave exactly as before.

### Architecture And Contracts

- [x] Client schemas for staging, set layout, stand-ins and set blocks are browser-safe and exported through thin index files.
- [x] Every JSON column validated on write and on read (json-storage-validation).
- [x] All diagnostics codes listed under Contracts exist and are structured.
- [x] Versions bump on every write; conflicts fail before writing.
- [x] Staging plans refuse Blender registration; Blender plans refuse staging writes.
- [x] Recorded revisions contain exactly `staging.json`, `description.md`, `playback.json` plus the MP4 Asset.
- [x] Playback derivation passes the existing playback validator.
- [x] Cue, dialogue and description text never parsed or changed.
- [x] No provider or model knowledge in this feature.

### Implementation Slices

- [x] Slice 1 recording spike passed (constant 24 fps, exact frame count, headless Chrome). Chrome 156 headless, H.264 High 1280×720, 720 frames, 30.000 s, about 9 s to encode.
- [x] Slice 2 Core contracts and validators.
- [x] Slice 3 storage, migration generated with drizzle-kit, commands with versions, resource keys.
- [x] Slice 4 revision writer extracted; plan rules; resolution; playback derivation; recording.
- [x] Slice 5 CLI schema/show/write commands for all four documents.
- [x] Slice 6 Studio server routes, thin.
- [x] Slice 7 scene engine modules with pure evaluation.
- [x] Slice 8 Staging tab: outline, set view, camera window, inspectors, description, timeline, audio, undo/redo, autosave, conflict reload, live refresh.
- [x] Slice 9 in-app recording and recorder page.
- [x] Slice 10 CLI background recording with Chrome, Chrome-missing error.
- [x] Slice 11 `previs-staging` skill; movie-director and media-producer references updated.
- [x] Slice 12 Urban Basilica proof for scene 02 and scene 03. Revision 1 of each real staging plan recorded with `renku shot-plan staging record` through Studio; compared frame by frame with the Blender renders.

### UI, CLI And Agent Surfaces

- [x] Staging UI uses only `src/ui` primitives; any missing primitive added there first.
- [x] UI copy matches the mockup; no raw ids or filenames on surfaces.
- [x] Set locked by default; unlock explains the shared effect.
- [x] Agent writes appear live in an open Staging tab.
- [x] `schema` commands print the current contracts.
- [x] `record` prints the revision id used by media-producer.

### Tests And Guardrails

- [x] Core, Studio, CLI behavior tests listed above.
- [x] Import-boundary tests for `scene/`, Core and CLI.
- [ ] e2e: edit, save, record, see revision in Previs. Not written; checked by hand in an isolated Studio.

### Documentation

- [x] ADR 0131 written and linked from this plan.
- [x] studio-skills reference, CLI reference and data model docs updated.

### Final Verification

- [x] `pnpm build`, `pnpm test`, `pnpm lint`, `pnpm check` pass. Studio e2e for staging not written (see Implementation Notes).
- [x] Urban Basilica proof shared with the user, with frame comparisons (recorded on an exact copy).
- [x] `git diff --stat` reviewed; large files inspected; index files thin; no formatting churn.
- [x] No checklist item satisfied by accepting unreviewable structure.
