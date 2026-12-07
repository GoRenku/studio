# 0271 Story Arc From Scene Turns, A Story Line And Audience Questions

Status: proposed
Date: 2026-12-06

Adds [ADR 0147](../../docs/decisions/0147-read-the-story-arc-from-turns-story-line-and-questions.md)
and amends [ADR 0072](../../docs/decisions/0072-use-hierarchy-independent-screenplay-analysis.md)
(the scoring part only). Replaces the chart built by plans 0031 and 0169.
Applies [ADR 0041](../../docs/decisions/0041-keep-ai-artifacts-and-prompts-opaque.md)
and [ADR 0073](../../docs/decisions/0073-keep-screenplay-derived-artifacts-weak.md).

The user-facing review page is a separate private Artifact. This file is the
execution plan. The user picked design **B, Both at a glance** on 2026-12-06
from the options page
(https://claude.ai/artifact/Y5by6dto1r7QmEWC9QaY3Y, round 4).

## Review Attention

- **Destructive, needs the user's yes.** Migration 0104 deletes every saved
  Screenplay Analysis in every Project it opens. Old analyses hold 0–100
  scores and none of the new judgments, so they can't be converted. This
  affects local Projects, installs of the released app, and Renku Cloud
  Projects. Character Arcs are stored separately and stay. Where a copy
  survives:
  - **Locally:** the existing pre-migration backup file.
  - **Renku Cloud:** no backup file; it relies on Durable Object
    point-in-time restore.
- **Added beyond the literal request, each needed to draw B honestly:**
  - Core measures each Scene's share of the film from its text in standard
    script layout. Renku has no pages or durations, and B's x-axis needs a
    position.
  - Core computes the notes, the beat placement and the question counts.
    Studio only draws (AGENTS.md: business rules live in Core).
  - Defined behavior when Scenes were added or removed after the analysis.
    Today's panel already shows "Needs refresh"; the timeline needs a rule
    for what to draw meanwhile.
- **Changed contracts:**
  - the Screenplay Analysis JSON (D1);
  - `StoryArcResource` gains `timeline` (D4);
  - `ScreenplayAnalysisContextReport` drops `defaultCriteria`;
  - project store schema generation 83 → 84;
  - the screenplay-analyst skill's contract and guidance.
- **Kept unchanged:**
  - Character Arcs (data, tab, and their own evenly spaced timeline);
  - the `renku screenplay analyze` command set;
  - analysis history and `set-active`;
  - eligibility (flat or exactly three source Acts);
  - act segments, key beats, scene groups, critiques and suggested Scenes, minus their scores;
  - the HTTP route;
  - the empty state's request copy.
- **Assumptions that change numbers:**
  - Layout widths: action 61 characters, dialogue 35, parenthetical 25, dual dialogue 28/20.
  - 55 lines per page, one page ≈ one minute.
  - Beat ranges from Save the Cat and Syd Field, ±2.5%.
- **User-only steps after the build:**
  - approve migration 0104;
  - release the plugin (local app and Renku Cloud together);
  - deploy Renku Cloud;
  - publish the next sample-project version.

## Summary

Today's Story Arc chart draws three 0–100 scores per Scene (Dramatic Energy,
Stakes, Character Agency) against a hard-coded "expected" curve of 27 numbers
with no source. Scenes are spaced evenly. The scores move together, can't be
compared between films, and don't say what to fix. Character Agency doesn't
say whose agency it means. Beat timing is shown only against fixed default
positions.

The new chart (design B) reads from three things the analyst records, plus
one thing Core measures:

1. **Scene turns** (McKee). For each Scene the analyst records the value at
   stake for whoever drives the Scene, whether it is positive or negative
   before and after, and why. A Scene whose charge doesn't change is a
   "nonevent" and draws hatched.
2. **The story line.** One central value for the main character, with four
   named levels (Good, Bad, Worse, Worst; McKee's positive, contrary,
   contradictory and negation of the negation), a start level, and the level
   after every Scene.
3. **Audience questions** (Noël Carroll). Each question the screenplay makes
   the audience ask, the Scene that raises it, the Scene that answers it (or
   none), the answer, and which ones are the main questions.
4. **Screenplay length** (Core). Each Scene's share of the film comes from its
   text laid out in standard script format. Minutes are shown as an
   estimate.

Core turns these into a timeline:
- every Scene's position and width;
- each beat against its usual range, with the distance in minutes;
- the open-question count over time;
- the notes ("Places worth a look").

Studio draws B:
- **Shared top:** notes, acts and beats.
- **Middle:** the story line at full size, with a slim open-questions strip
  under it and a "Show the N questions" fold-out of question bars.
- **Shared bottom:** scene blocks and the position axis.
- **Below the chart:** the hover detail and the notes list.

## Findings

- Analysis shape:
  - `packages/core/src/client/screenplay-analysis/model.ts` has
    `criteria`, a `scoreByCriterion` on act segments, key beats, scene groups
    and scene analyses, and `expectedCriterionChanges` on suggested Scenes.
  - `DEFAULT_SCREENPLAY_ANALYSIS_CRITERIA` is required by
    `validation.ts:100-106` and emitted by `context.ts:96`.
- The shape is a hand-written JSON Schema
  (`client/screenplay-analysis/schemas.ts`) compiled to a standalone Ajv
  validator (`packages/core/json-validators/screenplay-analysis.js`,
  registered at `server/json-validation/validator-definitions.ts:262-268`),
  then semantic checks in `server/screenplay-analysis/validation.ts:90-170`.
  Every issue uses `PROJECT_DATA330`.
- Storage: table `screenplay_analysis.document` (JSON text) plus
  `screenplay_analysis_state.active_analysis_id`. The latest migration is
  0103, at generation 83.
- `readStoryArcResource` (`server/screenplay-analysis/story-arc-resource.ts`)
  returns the whole stored analysis. Studio computes everything in
  `story-arc-chart-model.ts` (521 lines; `DEFAULT_BEAT_POSITIONS`,
  `EXPECTED_LEVELS`) and `story-arc-chart.tsx` (835 lines, about 15 private
  sub-components).
- No page, line or runtime estimation exists anywhere. Scene text is
  `Scene.blocks` (`client/screenplay/blocks.ts`): text blocks of nine types,
  `dialogue` (cue, extensions, speech and parenthetical parts), and
  `dualDialogue` (left and right turns).
- `Project.openQuestions` already exists (the writer's own open questions).
  The new concept is therefore named **Audience Question**, so the two never
  collide.
- Character Arcs read only `actSegments` and `keyBeats` key and sceneId
  (`server/character-arcs/story-structure.ts`). Nothing else they read
  changes.
- Saved analyses (read-only check, 2026-12-06):

  | Project | Analyses | Scenes | Arcs |
  |---|---|---|---|
  | big-fish | 1 | 202 | 4 |
  | caesar-and-the-pirates | 3 | 14 | 4 |
  | urban-basilica | 1 | 10 | 0 |
  | sintel | 1 | 14 | 2 |
  | sample-project | 1 (copy of Urban Basilica's) | | |

  All use only the three default criteria.
- The release upgrade rehearsal (`scripts/release/upgrades/preservation.mjs`)
  compares every table row by row before and after upgrade. Any table a
  migration clears needs an explicit preservation rule.
  `authored-documents.mjs` authors its analysis through the old released
  product's SDK, so it correctly keeps the old shape.
- studio-skills: `skills/screenplay-analyst/` (SKILL.md, three
  references, a sample, evals) defines criteria and scores.
  `SKILL.md:205` forbids inventing timings, and stays. Local `main` is
  five commits ahead of GitHub. Pushing it is the local release (memory, plan
  0269), so nothing is pushed.
- Renku Cloud has no analysis-specific code. Agents run the same CLI through
  `renku_command`. The skills are bundled by
  `packages/cloud/scripts/generate-product-files.mjs`. Cloud hosts the same
  Studio server, so the route is shared.

## Decisions

### D1 The analysis records turns, a story line and audience questions

New `ScreenplayAnalysis`:

```ts
export type StoryLineLevel = 'good' | 'bad' | 'worse' | 'worst';
export type SceneValueCharge = 'positive' | 'negative';

export interface ScreenplayAnalysis {
  structureModel: 'threeAct';
  title: string;
  summary: string;
  storyLine: ScreenplayStoryLine;
  actSegments: ScreenplayAnalysisActSegment[];   // { role, title, synopsis, sceneIds, critique }
  keyBeats: ScreenplayAnalysisKeyBeat[];         // { key, label, sceneId?, synopsis, critique }
  sceneGroups?: ScreenplayAnalysisSceneGroup[];  // { title, synopsis, sceneIds, beatRole?, critique }
  sceneAnalyses: ScreenplaySceneAnalysis[];
  audienceQuestions: AudienceQuestion[];
  suggestedScenes: SuggestedScene[];             // { placement, title, purpose, synopsis, rationale }
}

export interface ScreenplayStoryLine {
  castMemberId: string;               // whose story line
  centralValue: string;               // "Will knowing his father"
  levelNames: Record<StoryLineLevel, string>;
  startLevel: StoryLineLevel;
}

export interface ScreenplaySceneAnalysis {
  sceneId: string;
  synopsis: string;
  beatRole?: ScreenplayAnalysisBeatRole;
  turn: SceneTurn;
  storyLineLevel: StoryLineLevel;     // after this Scene
  conflict?: string;                  // who is in conflict, when anyone is
  critique: ScreenplayAnalysisCritique;
}

export interface SceneTurn {
  valueAtStake: string;               // "hope of recovery"
  before: SceneValueCharge;
  after: SceneValueCharge;
  reason: string;
}

export interface AudienceQuestion {
  key: string;                        // "q1", unique in the document
  question: string;
  isMain: boolean;
  raisedInSceneId: string;
  answeredInSceneId?: string;
  answer?: string;
}
```

Removed: `criteria`, `ScreenplayAnalysisCriterion`, every `scoreByCriterion`,
`ScreenplayAnalysisScoreMap`, `expectedCriterionChanges`,
`SuggestedCriterionChange`, `DEFAULT_SCREENPLAY_ANALYSIS_CRITERIA`,
`DefaultScreenplayAnalysisCriterionKey`, and
`ScreenplayAnalysisContextReport.defaultCriteria`.

The level keys use plain words (`good`…`worst`) because the UI shows those
words. The skill guidance maps them to McKee's terms once.

### D2 Validation rules (Core, `PROJECT_DATA330`, all issues collected)

The shape check covers closed objects, enums, non-empty strings and at
least one audience question. The semantic checks are:

1. `storyLine.castMemberId` names an existing Cast Member. Validation now
   receives the cast id set next to the screenplay.
2. Every `sceneAnalyses[i]` has `turn` and `storyLineLevel`. Order and coverage
   rules are unchanged.
3. Audience question keys are unique.
4. At least one audience question has `isMain: true`.
5. `raisedInSceneId` and `answeredInSceneId` name current Scenes.
6. `answeredInSceneId` is not earlier than `raisedInSceneId` in screenplay
   order. The same Scene is allowed.
7. `answer` is present exactly when `answeredInSceneId` is.
8. The existing act, beat, group, evidence and suggestion-anchor rules stay,
   without their score checks.

Core never reads question, value or reason text for meaning (ADR 0041).
`limitScreenplayAnalysisToScenes` (`show --scenes`) keeps `storyLine` and
`audienceQuestions` whole, as it already does for key beats.

### D3 Core measures screenplay length in standard layout

`measureScreenplayLength(scenes)` counts the lines each Scene would take in
standard script layout:

| Element | Lines |
|---|---|
| Scene heading | 2 (heading + blank) |
| `action`, `shot`, `specialHeading`, `titleCard`, `super`, `castList` | wrapped at 61 characters, + 1 blank |
| `transition` | 1 + 1 blank |
| `lyrics` | wrapped at 35, + 1 blank |
| `dialogue` | 1 cue + speech wrapped at 35 + parentheticals wrapped at 25, + 1 blank |
| `dualDialogue` | 1 cue line + the longer side (speech 28, parenthetical 20), + 1 blank |
| `note` | 0 (not printed) |

Wrapping is greedy on whitespace. A word longer than the width is split at
the width. Empty paragraphs count 0 and every non-empty text block at least 1.
Opening elements before the first Scene are not counted: they belong to no
Scene.

Each Scene's share is its lines divided by the total. Estimated minutes are
total lines / 55, because one page of 55 lines plays for about one minute.
That estimate is accurate only to within about 20% (Stephen Follows, 2,520
scripts), and the UI labels it as an estimate. Check against the mockup: Big
Fish comes to 118.2 minutes against a 125-minute release; Caesar to 19.4.

### D4 Core builds the Story Arc timeline

`readStoryArcResource` adds `timeline: StoryArcTimeline | null`, which is null
when there is no active analysis. All positions are percent of the film
(0–100, floats).

```ts
export interface StoryArcTimeline {
  estimatedMinutes: number;
  storyLine: ScreenplayStoryLine & { castMemberName: string };
  scenes: StoryArcTimelineScene[];          // current screenplay order
  acts: Array<{ role: ScreenplayAnalysisActRole; title: string; startPercent: number; endPercent: number }>;
  beats: StoryArcTimelineBeat[];            // all nine, in role order
  questions: StoryArcTimelineQuestion[];
  openQuestionCounts: Array<{ startPercent: number; endPercent: number; count: number }>;
  peakOpenQuestionCount: number;
  notes: StoryArcNote[];                    // in display order
}

export interface StoryArcTimelineScene {
  sceneId: string;
  startPercent: number;
  widthPercent: number;
  analysis: { turns: boolean; storyLineLevel: StoryLineLevel } | null; // null: added after the analysis
}

export interface StoryArcTimelineBeat {
  key: ScreenplayAnalysisBeatRole;
  label: string;
  sceneId: string | null;                   // null: no scene chosen, or its Scene was removed
  positionPercent: number | null;
  usualRange: { startPercent: number; endPercent: number; source: string };
  offsetMinutes: number;                    // 0 inside the range (1-point tolerance); negative = early
}

export interface StoryArcTimelineQuestion {
  key: string;
  startPercent: number;                     // start of the raising Scene
  endPercent: number;                       // end of the answering Scene, or 100
  answered: boolean;
}
```

Rules:

- **Scene placement.** Scenes come from the current screenplay, in current
  order, with widths from D3. Analysis entries for removed Scenes are not
  drawn. A Scene with no analysis entry has `analysis: null`. It draws as
  "not analysed" and the story line holds through it.
- **Beat ranges** come from `STORY_BEAT_RANGES` (Core constant, with source
  text):

  | Beat | Usual range (%) |
  |---|---|
  | hook | 0–10 |
  | incitingIncident | 7–14 |
  | firstPlotPoint | 14–28 |
  | firstPinchPoint | 35–40 |
  | midpoint | 47–53 |
  | secondPinchPoint | 60–65 |
  | secondPlotPoint | 64–83 |
  | climax | 77–99 |
  | resolution | 97–100 |

  A beat's position is the start of its Scene. A beat within 1 percentage
  point of its range counts as inside.
- **Questions.** A question whose raising or answering Scene was removed is
  left out of the bars and the counts, and counted in the
  `questionsNeedReanalysis` note.
- **Open-question count.** Between consecutive question events, it counts the
  questions open at the midpoint.

Notes (`StoryArcNote`, a discriminated union on `kind`). Each note carries
`tone: 'worthALook' | 'passes' | 'forInformation'`, and an optional
`span: { startPercent, endPercent }` for the ones that have a place on the
chart:

| `kind` | When | Tone |
|---|---|---|
| `actProportions` | always, with the three shares and the middle act span | worth a look if the middle act is more than 10 points from 50 |
| `beatOutsideRange` | the 3 beats furthest outside their range | worth a look |
| `beatsSlightlyOutside` | the remaining outside beats, grouped | for information |
| `beatsAllInRange` | no beat outside | passes |
| `storyLineHold` | the longest stretch with no level change | worth a look if longer than 25% of the film |
| `storyLineReachesWorst` | the first Scene at `worst` | passes |
| `storyLineNeverReachesWorst` | never reaches `worst`; carries the lowest level | worth a look |
| `questionNeverAnswered` | one per unanswered question | worth a look |
| `mainQuestionAnswered` | one per answered main question; carries the climax Scene id | passes if answered in the climax Scene, otherwise for information |
| `questionSilence` | the longest stretch with no question raised or answered | worth a look if longer than 12% of the film |
| `scenesWithoutChange` | the 2 longest runs of Scenes that don't turn, if at least 0.5 minutes | worth a look if longer than 4% of the film |
| `questionsNeedReanalysis` | questions left out by the removed-Scene rule | for information |

The order is: notes with a span, by span midpoint, then the rest. Core
returns numbers and ids only. Studio owns the sentences.

### D5 Studio draws design B

Layout, top to bottom, in the existing Story Arc panel:

1. notes markers (numbered, tone-coloured);
2. acts;
3. the nine beats, each with its usual-range box, the Scene dot, and a red
   distance label when outside;
4. the story line: four levels named "Good / understanding his father" and so
   on, moving only across the Scene that changes it;
5. the open-questions strip ("up to N open"), with a red tick where a
   question is raised and never answered;
6. a "Show the N questions" / "Hide the questions" fold-out
   (`Collapsible`). Each question bar is a tinted band from its raising Scene
   to its answering Scene, with a red arrow if never answered. The label sits
   inside the band when it fits, otherwise beside it, prefixed "Main
   question:" for main ones;
7. scene blocks (blue: something changes; hatched: nothing changes; grey: not
   analysed);
8. the position axis (0–100% with "about N min" under each tick);
9. the legend;
10. the hover detail;
11. "Places worth a look", the numbered notes list.

Interaction:

- **Pointing at any position** draws a cursor line through every lane. The
  hover detail shows the Scene: heading, position, what changes (or "nothing
  changes"), the reason, the conflict, the story line after it, the
  questions it raises and answers, and "The audience is waiting to find out
  (N)" with the questions open at that point.
- **Pointing at a beat row or a question bar** shows its detail instead.
- **Clicking a Scene block** opens the Scene analysis dialog, as today.
- **Clicking a note** highlights its span on every lane and shows its detail.
  A note about one question opens the fold-out.

Differences from the approved mockup:
- The mockup's film switch is gone (Studio shows the open Project).
- Colours come from Studio theme tokens.
- Scenes added after the analysis show grey.
- Big Fish gets one `mainQuestionAnswered` note per main question, so two,
  where the mockup showed one.

### D6 The Scene analysis dialog shows the turn instead of scores

The dialog removes the Scores block and adds:
- **What changes:** the value at stake goes from positive to negative, or
  "nothing changes", with the reason;
- **Conflict**, when there is one;
- **Story line after this Scene:** the level and its name;
- **Raises** and **Answers**, the questions raised and answered here.

Synopsis, critique, evidence and suggested Scenes stay.

### D7 One-way data step: migration 0104 clears saved analyses

Drizzle Kit custom migration `0104_clear_scored_screenplay_analyses.sql`:

```sql
UPDATE `screenplay_analysis_state` SET `active_analysis_id` = NULL;
DELETE FROM `screenplay_analysis`;
UPDATE `project_store_schema` SET `generation` = 84;
```

Old documents can't satisfy D1, so current reads would fail with
`PROJECT_DATA330`. Projects open with no analysis and show the existing
empty state, which asks the agent to analyse the screenplay. No runtime code
recognises the old shape.

Where the old analyses survive:
- **Local:** the pre-migration backup file (`project-database-backups/`).
- **Renku Cloud:** no backup file (`durable-project-database-host.ts`
  returns `preMigrationBackup: null`). Its code relies on Durable Object
  point-in-time restore instead.

### D8 Re-analysis of the real Projects

After the build, on this machine:

1. Open each Project so it migrates: Big Fish, Caesar and the Pirates, Urban
   Basilica, Sintel and `~/renku-movies/sample-project`.
2. Write a new analysis for each one with the rewritten screenplay-analyst
   skill, through `renku screenplay analyze validate` and `write`.
   - For Big Fish and Caesar, the spot-checked marks from the options study
     are the starting draft:
     `/private/tmp/claude-501/s/377502069170/scratchpad/round2/{big-fish,caesar}-marks.json`
     and `corrections.json`, if they still exist. Otherwise they are
     re-authored.
   - The existing act segments, beats and critiques are carried over from
     the backup copy.
3. Character Arcs are not rewritten. They stay valid.

The sample's new analysis ships in the next sample-project version. The user
approves that publish.

### D9 Skill and release

studio-skills `skills/screenplay-analyst` is rewritten for D1 and committed to
local `main`. The new guidance:

- how to choose the central value and name its four levels;
- how to mark a turn;
- how to set the level after each Scene;
- what counts as an audience question, and how to pick the main ones.

It removes criteria, the 0–100 scores and the "expected cadence" text. The
no-timings rule stays, because Core measures position.

The plugin release that carries the new skill is cut as a required release:
the user runs `pnpm release:minor -- --required` in studio-skills, which writes
`studio-skills/cloud-plugin-required-release.json`. Renku Cloud then tells
older plugins to update before an old skill writes the old shape. (Corrected
during the build: there is no `packages/cloud` copy of this file, and only the
release script writes it.)

The Studio app, the plugin and Renku Cloud are released together by the user.
An old skill against new Core fails validation with clear `PROJECT_DATA330`
issues, and nothing is half-written.

## Worked Examples

Big Fish scene 176, `int. hospital hallway - NIGHT`.

**Before** (stored today):

```json
{ "sceneId": "scene_f10f1a5135695ed64b5bc94e",
  "synopsis": "Josephine tells Will that Edward had a stroke and won't recover.",
  "beatRole": "secondPinchPoint",
  "scoreByCriterion": { "dramaticEnergy": 65, "stakes": 90, "characterAgency": 30 },
  "critique": { "summary": "The death clock tightens just as Will opens up.", "evidence": [...], "suggestions": ["Keep as written."] } }
```

**After:**

```json
{ "sceneId": "scene_f10f1a5135695ed64b5bc94e",
  "synopsis": "Josephine tells Will that Edward had a stroke and won't recover.",
  "beatRole": "secondPinchPoint",
  "turn": { "valueAtStake": "hope of recovery", "before": "positive", "after": "negative",
            "reason": "Josephine tells Will that Edward has had a stroke and will not come back to how he was; the talk Will wanted may never happen." },
  "storyLineLevel": "worst",
  "critique": { "summary": "The death clock tightens just as Will opens up.", "evidence": [...], "suggestions": ["Keep as written."] } }
```

Story line: Will Bloom, "Will knowing his father", with the levels
`good` "understanding his father", `bad` "weary distance", `worse`
"estrangement" and `worst` "losing him a stranger". The start is `good`.

On the timeline:
- Scene 176 starts at 87.9% and is 0.6% wide (about minute 104, for about 0.7 minutes).
- It turns.
- It is the first `worst` Scene, which gives the `storyLineReachesWorst` note.

Big Fish notes, in order:

1. scenes 68–71 don't turn (39–43%, 5.1 minutes);
2. the story line holds from 19% to 65% (scenes 32–117, 55 minutes);
3. acts 19 / 73 / 8%;
4. midpoint at 65%, 15 minutes late;
5. second pinch point at 88%, 27 minutes late;
6. reaches Worst in scene 176;
7. no question raised or answered from 85% to 97%;
8. second plot point at 92%, 10 minutes late;
9. scenes 182–192 don't turn;
10. and 11. both main questions are answered in the climax, scene 193.

Caesar and the Pirates (19.4 minutes, 14 Scenes):
- 13 notes;
- two questions never answered: "Is the story true, or did Caesar invent
  it?" and "Will defying the governor cost Caesar in Rome?";
- two main questions:
  - "Will Caesar come back and kill the pirates as promised?" is answered in
    the climax, scene 13 (passes);
  - "Will Caesar survive his capture?" is answered in scene 8, before the
    climax (for information).

## Architecture Shape Gate

### Ownership

- `packages/core` owns D1–D4 and D7: the contract, validation, length
  measurement, timeline, notes and migration.
- `packages/studio` owns D5–D6, drawing only. No position, range, count or
  note rule lives in Studio.
- `packages/cli` changes no code. Its command set is unchanged, and its tests
  and docs follow the contract.
- `studio-skills` owns D9's guidance and sample.
- `packages/cloud` changes only the required plugin release.

### Files (Core)

- `client/screenplay-analysis/model.ts`: D1 types; criteria types removed.
- `client/screenplay-analysis/schemas.ts`: D1 JSON Schema; the
  `screenplay-analysis` validator regenerated.
- `client/screenplay-analysis/story-arc-timeline.ts` (new): the D4 public
  types, exported through `client/index.ts` (an intentional public entrypoint).
- `client/resources.ts`: `StoryArcResource.timeline`.
- `server/screenplay-analysis/validation.ts`: score checks removed; the
  semantic checks split into focused files under
  `server/screenplay-analysis/validation/`:
  - `structure-rules.ts` (acts, beats, groups, order);
  - `story-line-rules.ts`;
  - `audience-question-rules.ts`;
  - `reference-rules.ts` (evidence, suggestion anchors).

  `validation.ts` keeps parse, assert, serialize and the ordered rule list.
- `server/screenplay-analysis/context.ts`: drops `defaultCriteria`.
- `server/screenplay/length/` (new):
  - `screenplay-line-layout.ts` (layout widths, 55 lines per page, greedy
    wrap);
  - `scene-lines.ts` (a `Record<ScreenplayBlock['type'], (block) => number>`
    table, one entry per block type: a bounded registry, closed by the type
    union);
  - `screenplay-length.ts` (`measureScreenplayLength`).
- `server/screenplay-analysis/story-arc-timeline/` (new):
  - `beat-ranges.ts` (`STORY_BEAT_RANGES`);
  - `timeline-scenes.ts`;
  - `timeline-beats.ts`;
  - `timeline-questions.ts` (spans, counts, peak);
  - `notes/`: one file per note family:
    - `act-notes.ts`, `beat-notes.ts`, `story-line-notes.ts`,
      `question-notes.ts`, `scene-turn-notes.ts`;
    - `note-order.ts`;
    - `story-arc-notes.ts`, which runs the ordered list of note finders;
  - `story-arc-timeline.ts` (`buildStoryArcTimeline`).
- `server/screenplay-analysis/story-arc-resource.ts`: calls
  `buildStoryArcTimeline`.
- `server/screenplay-analysis/scene-range.ts`: unchanged behavior, new type.
- `drizzle/0104_clear_scored_screenplay_analyses.sql` (Drizzle Kit
  `generate --custom`).

### Files (Studio, `src/features/movie-studio/story-arc/`)

- **Deleted:** `story-arc-chart-model.ts`, `story-arc-chart-model.test.ts`.
- **Rewritten:** `story-arc-chart.tsx`, the container. It owns the focus,
  fold-out and hover state, measures its width, and composes the lanes.
- **New:**
  - `use-story-arc-width.ts`;
  - `story-arc-scale.ts` (percent → x);
  - one lane component per file:
    - `story-arc-notes-lane.tsx`;
    - `story-arc-acts-lane.tsx`;
    - `story-arc-beats-lane.tsx`;
    - `story-arc-story-line-lane.tsx`;
    - `story-arc-question-count-lane.tsx`;
    - `story-arc-question-bars-lane.tsx`;
    - `story-arc-scenes-lane.tsx` (Scene blocks are `Button`s positioned by
      percent, as today's rail);
    - `story-arc-position-axis.tsx`;
  - `story-arc-legend.tsx`;
  - `story-arc-hover-detail.tsx`;
  - `story-arc-notes-list.tsx`;
  - `story-arc-note-copy.ts` (a `Record<StoryArcNote['kind'], …>` of sentence
    builders, exhaustive by type).
- **Updated:**
  - `story-structure-labels.ts`: adds a plain description per beat;
  - `story-arc-scene-analysis-dialog.tsx` (D6);
  - `story-arc-preview.tsx`: the decorative empty-state drawing becomes a
    step line and a strip;
  - `story-arc-test-fixtures.ts`.

### Forbidden

- No Studio computation of positions, minutes, ranges, offsets, counts or
  which notes appear.
- No raw `<button>`, `<input>` or `<details>`. Use `Button`, `Collapsible`
  and `Tooltip`.
- No hard-coded hex colours. Use theme tokens.
- No reading of question, value, reason or conflict text for meaning in Core.
- No branch that recognises a scored analysis, `criteria` or
  `scoreByCriterion` anywhere in runtime code. Only migration 0104 and the
  release-rehearsal fixture mention the old shape.
- No new CLI command and no Cloud-specific analysis code.
- No god file. `story-arc-chart.tsx` stays a container under about 250 lines,
  and no Core timeline file holds more than one concern.

Stop and revise if the notes module grows a `switch` over kinds that also
computes, if `story-arc-chart.tsx` starts drawing lanes inline, or if
validation regrows into one function.

## Contracts

- `ScreenplayAnalysis` and its parts as in D1. Removed exports as in D1.
- `ScreenplayAnalysisContextReport` without `defaultCriteria`.
- `StoryArcResource.timeline: StoryArcTimeline | null`, and the D4 types,
  including `StoryArcNote`. Each kind:

  | `kind` | Fields |
  |---|---|
  | `actProportions` | `shares: [n, n, n]`, `middleAct: { startPercent, endPercent }` |
  | `beatOutsideRange` | `beat`, `positionPercent`, `usualRange`, `offsetMinutes` |
  | `beatsSlightlyOutside` | `beats: { beat, offsetMinutes }[]` |
  | `beatsAllInRange` | — |
  | `storyLineHold` | `startPercent`, `endPercent`, `minutes`, `firstSceneId?`, `lastSceneId?` |
  | `storyLineReachesWorst` | `sceneId`, `positionPercent` |
  | `storyLineNeverReachesWorst` | `lowestLevel` |
  | `questionNeverAnswered` | `questionKey`, `raisedPercent` |
  | `mainQuestionAnswered` | `questionKey`, `sceneId`, `positionPercent`, `climaxSceneId: string \| null` |
  | `questionSilence` | `startPercent`, `endPercent`, `minutes` |
  | `scenesWithoutChange` | `firstSceneId`, `lastSceneId`, `startPercent`, `endPercent`, `minutes` |
  | `questionsNeedReanalysis` | `questionKeys` |

  Every kind also has `tone` and an optional `span`.
- `measureScreenplayLength(scenes: Scene[]): { totalLines; estimatedMinutes;
  scenes: { sceneId; lines; startShare; share }[] }` (server-internal).
- `buildStoryArcTimeline(input: { analysis; scenes; castMembers }): StoryArcTimeline`
  (server-internal).
- `STORY_BEAT_RANGES: Record<ScreenplayAnalysisBeatRole, { startPercent; endPercent; source }>`.
- Validation issues stay `PROJECT_DATA330`. The new messages name the rule
  and the path, for example
  `audienceQuestions/3/answeredInSceneId: Answered before it is raised.`
- Schema generation 84. Migration 0104.
- The next plugin release is cut with `--required` (the user's release step).

## Implementation Slices

1. **Contract and validation.** Update the model and schema, regenerate
   the validator, split the semantic rules, and drop `defaultCriteria`. Update
   the core and CLI tests and fixtures. Boundary: Core only.
2. **Screenplay length.** Add the `server/screenplay/length/` modules with
   unit tests. Boundary: Core, no callers yet.
3. **Story Arc timeline.** Add `story-arc-timeline/` and the client types,
   and wire `readStoryArcResource`. Update the Studio fake service and the
   route test.
4. **Migration 0104.** Generate the custom migration, add a migration test,
   update `drizzle-migrations.md`, and add a preservation rule in
   `scripts/release/upgrades/preservation.mjs` (both analysis tables are
   expected empty after upgrade).
5. **Studio chart.** Delete the old model, add the lanes, container, note
   copy, legend, hover detail and notes list, and update the dialog, preview,
   fixtures and tests.
6. **Skill.** Rewrite screenplay-analyst `SKILL.md`, the three references
   and the sample. Add the eval `evals/story-line-and-questions.md` (Big Fish:
   Will's story line, two main questions, scene 176 turns). Commit to local
   studio-skills `main`. No push.
7. **Docs.** ADR 0147; an "Amended by 0147" line in ADR 0072;
   `data-model-and-storage.md`; `domain-vocabulary.md` (Story Line, Scene
   Turn, Audience Question, Screenplay Length, Usual Beat Range);
   `docs/cli/commands.md` (JSON skeleton and rules);
   `docs/ui/studio-screenplay.md`; `docs/architecture/reference/studio-skills.md`.
8. **Data (D8).** Migrate and re-analyse the five Projects, then check each
   one in Studio.
9. **Cloud.** Bump the required plugin release. The deploy is the user's step.

## Tests And Guardrails

- **Core length:**
  - one test per block type;
  - wrap edges: exactly 61 characters, a 62-character word, empty
    paragraphs;
  - dual dialogue takes the longer side;
  - notes count 0;
  - shares sum to 1.
- **Core validation.** Every D2 rule fails before any write, with every issue
  collected in one report, and a valid document writes.
- **Core timeline:**
  - beat inside, inside by tolerance, early and late;
  - open counts at a shared boundary;
  - each note kind's trigger and tone threshold;
  - note order;
  - a Scene added and a Scene removed after the analysis, including a
    question on a removed Scene.
- **Migration 0104.** A database with scored analyses opens with none, the
  active pointer null, and generation 84.
- **CLI integration.** `analyze validate` and `write` accept D1, reject a
  scored document with `PROJECT_DATA330`, and `context` has no
  `defaultCriteria`.
- **Server.** The story-arc route returns `timeline: null` without an
  analysis, and the timeline with one.
- **Studio:**
  - the panel renders every lane from a fixture;
  - the fold-out toggles and shows the count;
  - a question note opens the fold-out;
  - hover detail lists the open questions;
  - a grey Scene shows for `analysis: null`;
  - the dialog shows the turn and no scores;
  - `story-arc-note-copy.ts` covers every kind (type-level exhaustiveness);
  - the empty state is unchanged.
- **Guardrails:**
  - the existing import-boundary checks keep Studio feature code free of
    Core server imports;
  - the closed D1 schema rejects any field it doesn't define, so a scored
    document can never be written;
  - no source-text scan for the retired field names, because AGENTS.md
    forbids compatibility sentinels.

## Documentation

- ADR 0147 (new):
  - Story Arc reads Scene turns, a story line and audience questions;
  - Core measures screenplay length in standard layout;
  - Core owns the beat ranges and the notes;
  - the 0–100 criteria are removed.
- ADR 0072: an "Amended by ADR 0147 (scores and criteria removed)" line.
- `docs/architecture/data-model-and-storage.md`: the analysis document
  contents, and migration 0104.
- `docs/architecture/reference/domain-vocabulary.md`: the new terms. Remove
  criteria wording from the Screenplay Analysis entry.
- `docs/architecture/reference/drizzle-migrations.md`: the 0104 entry.
- `docs/cli/commands.md` §`renku screenplay analyze`: the JSON skeleton and
  validation rules.
- `docs/ui/studio-screenplay.md`: what the Story Arc shows.
- `docs/architecture/reference/studio-skills.md`: the screenplay-analyst
  summary.
- studio-skills: SKILL.md, `references/screenplay-analysis-json-contract.md`,
  `references/screenplay-analysis-guidance.md`,
  `references/screenplay-analysis-cli-workflow.md` (context fields),
  `samples/three-act-analysis.json`, `evals/`.

## Final Verification

```bash
pnpm build:core
pnpm --filter @gorenku/studio-core test
pnpm test:cli
pnpm --filter @gorenku/studio test
pnpm lint
pnpm check
```

- Release rehearsal for upgrades (`scripts/release/upgrades`) passes with the
  0104 preservation rule.
- Open Big Fish and Caesar in Studio through the preview tools:
  - the chart matches design B;
  - the notes match the worked examples;
  - hovering scene 176 lists the open questions;
  - the fold-out works;
  - the Scene dialog shows the turn.
- Urban Basilica, Sintel and the sample render with their new analyses.
- `git diff --stat`. Inspect `story-arc-chart.tsx`, `validation.ts` and the
  timeline folder for size and shape. Confirm `client/index.ts` only
  re-exports.

## Completion Checklist

### Review

- [ ] The user approved migration 0104 deleting saved analyses.
- [ ] Core owns every rule; Studio only draws; the CLI is unchanged in code.
- [ ] The final file shape matches the Architecture Shape Gate.
- [ ] No god file, catch-all helper or broad dispatcher was added.

### Core

- [ ] D1 types in `model.ts`; criteria types and the default criteria deleted.
- [ ] D1 JSON Schema; the validator regenerated and its snapshot test updated.
- [ ] D2 rules split into `validation/` files; all issues collected; cast ids
      passed in.
- [ ] `context.ts` drops `defaultCriteria`.
- [ ] `scene-range.ts` keeps `storyLine` and `audienceQuestions` whole.
- [ ] `screenplay/length/` with the D3 table.
- [ ] `story-arc-timeline/` with scenes, beats, questions, counts, ranges and
      notes, one note family per file.
- [ ] `StoryArcResource.timeline` wired; null without an analysis.
- [ ] Removed and added Scene rules per D4.

### Migration

- [ ] `0104_clear_scored_screenplay_analyses.sql` via
      `drizzle-kit generate --custom`; generation 84.
- [ ] Migration test.
- [ ] `drizzle-migrations.md` entry.
- [ ] `preservation.mjs` rule for both analysis tables.
- [ ] `authored-documents.mjs` left in the old released shape on purpose.

### Studio

- [ ] Old chart model and its test deleted.
- [ ] Container plus one file per lane, scale, width hook, legend, hover
      detail, notes list and note copy.
- [ ] Fold-out uses `Collapsible`; controls use `Button`; colours use tokens.
- [ ] Scene analysis dialog per D6.
- [ ] Empty-state preview redrawn; request copy unchanged.
- [ ] Fixtures and tests updated; the Character Arc tab untouched.

### CLI

- [ ] Integration tests and fixtures on D1.
- [ ] `docs/cli/commands.md` updated.

### Skills

- [ ] screenplay-analyst SKILL.md, references, sample and eval rewritten.
- [ ] Committed to local studio-skills `main`; not pushed.

### Cloud

- [ ] The user cuts the plugin release with `pnpm release:minor -- --required`
      in studio-skills (the release writes
      `cloud-plugin-required-release.json`).

### Docs

- [ ] ADR 0147; ADR 0072 amended line.
- [ ] Data model, vocabulary, UI and skills reference docs.

### Data

- [ ] Big Fish, Caesar, Urban Basilica, Sintel and the sample migrated and
      re-analysed through the CLI.
- [ ] Character Arcs unchanged.
- [ ] Each Project checked in Studio.

### Final architecture shape

- [ ] `git diff --stat` reviewed; large files inspected.
- [ ] `index.ts` files remain thin entrypoints.
- [ ] No checklist item satisfied by accepting unreviewable code.
- [ ] Focused and root checks pass; release rehearsal passes.
