# 0266 One Casting Path For Every Character

Status: proposed
Date: 2026-11-18

Updates [ADR 0127](../../docs/decisions/0127-cast-looks-costumes-and-casting-rounds.md)
and [ADR 0136](../../docs/decisions/0136-accept-media-without-a-generation-record.md).
Applies [ADR 0041](../../docs/decisions/0041-keep-ai-artifacts-and-prompts-opaque.md)
and [ADR 0114](../../docs/decisions/0114-describe-models-as-skill-data-in-codex-panels.md).

The user-facing review page is a separate private Artifact. This file is the
execution plan.

## Summary

Casting (plans 0242–0248) made a Look "cast" only when one of its own
casting candidates is selected, and made character sheets only inside a
costume's sheet round, whose first round needs the Look cast. Projects built
before casting have portraits and character sheets attached straight to the
Cast Member, with no Look cast and no sheet in any round. Adding a costume to
such a character fails with `CASTING_ROUND_LOOK_NOT_CAST`, and Studio's
Casting tab shows the character as not cast while the Assets tab, director
readiness and Cast Design context all treat it as done.

The fix makes casting the only path and makes every project match it:

1. Every casting candidate and character sheet belongs to a round. Image
   edits of either join their source's round instead of landing outside.
2. A round can hold images that came from outside a confirmed route
   ("Added"), so earlier work moves into rounds truthfully.
3. `media import --select` casts a candidate or picks a sheet in the same
   write, so an agent can run casting end to end without the board.
4. Readiness, Cast Design context, profile references and Studio request copy
   read casting state.
5. Casting Director gains an automatic mode: one confirmation for the whole
   cast, one image per Look and per costume by default, the agent casts and
   picks, portraits follow.
6. A one-time local conversion moves Urban Basilica, the published sample,
   Sintel and Big Fish's two stray images into the casting model, then the
   sample is republished.

## Findings

Live data, 2026-11-18, active (not discarded) files:

| Project | Character sheets | In a round | Looks cast | Cast Members with no Look |
|---|---|---|---|---|
| Urban Basilica | 14 | 0 | 0 of 7 | Urban, Narrator (voice-over) |
| sample-project (v1.1.0) | 12 | 0 | 0 of 7 | Urban, Narrator |
| Sintel | 23 | 0 | 0 of 4 | 10 creatures and groups |
| Big Fish | 9 | 8 | 7 of 7 with rounds | — |

Big Fish also has one casting candidate outside any round
(`asset_file_azvdkmz2`, an image edit of `asset_file_7ggkcybg`) and one sheet
outside any round (`asset_file_3qnbkadr`, Karl, "Brown workwear and river
farewell").

Places that still treat a sheet on the Cast Member as the finished state:

- `image-edit-attachments/subject-continuations.ts` sends an edited
  `character_sheet` to `cast.characterSheet` with no round; a
  `casting_candidate` edit also lands outside its round (the Big Fish stray).
- `production-readiness/cast.ts` counts any `character_sheet` or
  `cast_profile` as a visual reference.
- `commands/cast-commands.ts` `castGenerationReadiness` reports
  `characterSheet: true` and the note "Costume-variant media and voice media
  do not have first-class generation targets yet."
- `media-generation-context/purposes/cast.ts` (`cast.profile`) suggests every
  sheet of the Cast Member, unaware of Looks and picks.
- Studio `agent-request-copy.ts`: `castMemberMediaRequest` ("Make a portrait
  and a character sheet for X"), `castWithPortraitsRequest` and
  `makeCastAndSetVisualsRequest`.
- `media import --select` on a round purpose throws
  `CORE_ASSET_SELECTION_UNSUPPORTED`, so automation needs a second command per
  image.

Skills already describe only the round path for sheets (studio-skills
`casting-director/references/casting-rounds.md`,
`media-producer/references/cast-character-sheets.md`).

## Decisions

### D1 Casting is the only path to a character's identity picture and sheets

A visible Cast Member's identity picture is the cast candidate of each Look,
and its sheets are the picked sheet of each costume. `cast.profile` stays the
square navigation portrait; it is made from the cast picture, not instead of
it.

### D2 Every casting candidate and character sheet belongs to a round

Core refuses to write an Asset file of type `casting_candidate` or
`character_sheet` without a `casting_candidate` row naming its round. The
check sits in `persistGeneratedMediaAttachment` (the one writer both
generated imports and image edits use), before any file is moved. Diagnostic:
`CASTING_IMAGE_ROUND_REQUIRED`. Removing a costume still releases its sheets
into the Cast Member's Assets (ADR 0127); an edit of such a sheet fails with
the same code.

### D3 Image edits join the source's round

Editing a casting candidate or a character sheet adds the result to the
source's round with status `candidate`, unselected, `modelKey: null`. The
Studio tile reads "Edited". The source keeps its status and selection.

### D4 A round can hold added images

- `casting_candidate.model_key` becomes nullable (Drizzle schema change,
  generated with drizzle-kit). `CastingCandidate.modelKey: string | null`;
  null means the image was edited or added, not made by one of the round's
  routes.
- A stored round may have `routes: []` when every image in it was added.
  `castingRoundCreate` still requires at least one route
  (`CASTING_ROUND_ROUTES_EMPTY`), because a created round is a confirmed
  generation.
- `media import --purpose cast.casting-candidate|cast.character-sheet`
  accepts no `--casting-model` when there is no generation record (outside
  media, ADR 0136); with a record, `--casting-model` stays required.
- Round view candidates carry `model: GenerationTypeModel | null` and
  `isEdit: boolean`. A tile with no model reads "Edited" or "Added"
  (`casting-views/candidate-origin.ts`, shared by the Casting tab and the
  Codex board); the Codex board's routes line reads "Added" for a round with
  no routes.

### D5 `media import --select` casts or picks

For `cast.casting-candidate` the selection target is `castLook` of the
round's Look; for `cast.character-sheet` it is `castCostume` of the round's
costume. The attachment destination resolver returns the selection target, so
`attachments.ts` no longer derives it from the owner for round purposes. The
same applies to `media import list` entries.

### D6 Readiness and context read casting state

- Director cast readiness: a visible Cast Member is ready when every Look is
  cast and every costume has a picked sheet. The report replaces
  `visualReferenceCount`/`missingVisualReferenceCastMemberIds` with
  `castMembersMissingCasting: Array<{ castMemberId; uncastLookIds;
  unpickedCostumeIds; hasNoLook }>` and `everyCastMemberIsCast`.
- Cast Design context `generationReadiness` drops the obsolete note and
  `characterSheet` boolean; it reports `{ looks: n, castLooks: n, costumes: n,
  pickedCostumes: n, profile: boolean }` for visible Cast Members.
- `cast.profile` generation context suggests, in order, each Look's cast
  picture, then each costume's picked sheet. Other sheets are not suggested.

### D7 Automatic casting is a Casting Director mode

Skill workflow only, no new command or panel. Triggered when the user asks to
cast several characters or make their images and sheets without reviewing
each round ("cast everyone", "make cast images and sheets for the cast").

1. Write Looks and wardrobe plans for each character that lacks them with the
   existing commands (default: one Look "Main" and one costume per Look unless
   the screenplay shows an age or physique change or a costume change).
2. One confirmation in chat for the whole batch, the same in every agent and
   host (no panel is used, so Claude Code, Codex and Renku Cloud behave alike): per character
   its Looks and costumes, one model, one candidate per Look and one sheet per
   costume (or the counts the user named), detail levels from casting
   settings, and the total estimate from `renku generation estimate`.
3. On "go": create every Look round, generate, import with `--select`. With
   one image the import casts it; with more, the agent inspects them, casts
   the best and says why in one line each.
4. Create every costume round with the cast picture as identity reference,
   generate, import with `--select` the same way.
5. Make each visible character's portrait from its first Look's cast picture
   (`cast.profile --select`) when it has none.
6. Report what landed, what failed (never retried automatically), and point
   to the Casting tab to change any cast or pick; every image stays in its
   round.

The interactive round flow is unchanged.

### D8 One-time conversion of existing projects

A local, project-specific data conversion, not a product command, following
plan 0242's Big Fish procedure: back up, convert a copy, verify, then
replace. Applied to Urban Basilica, `~/renku-movies/sample-project`, Sintel
and Big Fish. Per visible Cast Member with sheets:

1. Ensure a Look: keep existing; create "Main" when there is none.
2. Ensure costumes: keep existing; create "Main" under a Look with none.
   Rename slug costume names to readable names (`main-imperial-court` →
   "Main imperial court").
3. Place every active sheet in a costume: one "Round 1" per costume with no
   routes and every sheet `modelKey: null` ("Added"). Generation records stay
   on the Assets; no route is reconstructed from them.
   The sheet-to-costume mapping is decided by inspecting the images and
   titles, and shown to the user before writing.
4. Pick one sheet per costume: the newest sheet in the current universal
   layout (written height, gray backdrop) when there is one.
5. Cast each Look: copy its first costume's picked sheet to a new
   `casting_candidate` file (same bytes, same generation record, origin
   unchanged) in a Look "Round 1" with no routes and `modelKey: null`, and
   select it for the Look. (Q1)
6. Leave profiles, voices, scene beats and shot plans unchanged; costume and
   Look scene lists are filled for Urban Basilica and the sample with the
   normal `cast looks write` / `cast wardrobe write` commands from the
   screenplay, reviewed with the user.

Big Fish: put `asset_file_azvdkmz2` into the round of `asset_file_7ggkcybg`
(`modelKey: null`, status `candidate`). `asset_file_3qnbkadr` (Karl, "Brown
workwear and river farewell") matches none of Karl's current costumes and was
released when a costume was removed; it stays outside casting.

The reviewed mapping lives in the session scratchpad as
`conversion/mapping.json` (sheet ids per costume, picks, proposed scenes).

The sample is committed in `GoRenku/sample-project`, tagged `v1.2.0`, and
released with `sample-project-1.2.0.tar.gz` (ADR 0122) after the user
approves publishing. Copies installed before v1.2.0 are not upgraded in
place. (Q2)

## Decisions Taken (user, 2026-11-19)

The user accepted every recommendation and asked that automatic casting work
the same in every agent (Claude Code, Codex, Claude Desktop, Renku Cloud).

- **Q1** A converted Look's cast picture is a copy of its picked sheet.
- **Q2** Publish sample v1.2.0; earlier installs remove the sample folder and
  install again. No upgrade-on-open.
- **Q3** The automatic batch is confirmed by one chat message in every agent
  and host. No new panel; nothing in the mode depends on panel support.
- **Q4** Automatic mode makes one candidate per Look and one sheet per
  costume unless the user names other counts.

## Worked Examples

### Urban Basilica · Mara (one Look, one costume, three sheets)

Before: Look "Main", 0 scenes, costume `foundry-apprentice-main`, 3 sheets on
the Cast Member, no rounds, profile selected.

After:

```text
Look "Main" — cast: copy of "Mara — Foundry Apprentice Character Sheet (160 cm)"
  Round 1 · 1 candidate · Added
Costume "Foundry apprentice" — picked: "Mara — Foundry Apprentice Character Sheet (160 cm)"
  Round 1 · 3 sheets:
    Mara - Foundry Apprentice Character Sheet            Added
    Mara — Foundry Apprentice Character Sheet (160 cm)   Added   ← picked
    Mara — Foundry continuity, 160 cm                    Added
```

### Urban Basilica · Mehmed II (two costumes)

```text
Costume "Court and command"      Round 1: Palace Main sheet (Added) ← picked
Costume "Battlefield armor 1453" Round 1: Armored Siege (Added), Helmeted Battlefield (Added) ← picked (the costume's wardrobe names the gilded helmet)
Look "Main" cast from the copy of the Palace Main sheet
```

### Urban Basilica · Urban (no Look)

Creates Look "Main" and costume "Main"; both sheets go to its Round 1; the
170 cm production sheet is picked and copied as the cast picture.

### Constantine XI · costume with no sheet

"Wall repair fatigue" gets no round. After conversion the Look is cast, so
"Run a character sheet round for Constantine XI Palaiologos's Wall repair
fatigue." now works: the bug the user hit.

### Automatic mode confirmation (Claude Code)

```text
Cast everyone · Big Fish (characters with no casting yet)
Each Look: 1 candidate · Each costume: 1 sheet · Nano Banana 2.0 on Fal.ai
- Jenny Hill · Main · 1 costume
- Amos Calloway · Main · 1 costume
- … one line per remaining character
N candidates (Lowest) + N sheets (Highest) + N portraits
Estimated $<total from renku generation estimate>
Reply "go", or change models, counts or characters.
```

## Architecture Shape Gate

### Ownership

- `packages/core` owns D2–D6: the round rule, edit continuation, added
  images, `--select` targets, readiness and context.
- `packages/cli` parses the relaxed `--casting-model` and passes `--select`
  through; no casting logic.
- `packages/studio` only changes copy and the round/tile labels for null
  models and empty routes.
- `studio-skills` owns D7.
- The conversion (D8) is a one-off script kept in the session scratchpad, not
  committed to any package.

### Files

- `core/src/server/image-edit-attachments/casting-continuations.ts` (new):
  resolves an edited `casting_candidate` or `character_sheet` to its source's
  round and destination; registered in `continuation-registry.ts`. The two
  cases are removed from `subject-continuations.ts`.
- `core/src/server/casting/rounds/round-images.ts` (new):
  `assertCastingImageHasRound` and `castingImageSelectionTarget(round)`.
- `core/src/server/generation/attachment-destinations.ts`: round resolvers
  return `selectionTarget`; no new branches elsewhere.
- `core/src/server/generation/attachments.ts`: uses the destination's
  selection target when present; owner-derived target otherwise.
- `core/src/server/production-readiness/cast.ts`: reads Looks, costumes and
  selections through the casting resource reader.
- `core/src/server/casting/readiness.ts` (new):
  `readCastMemberCastingReadiness` and `readCastDesignGenerationReadiness`;
  `commands/cast-commands.ts` calls the latter.
- `core/src/server/casting/choices.ts` (new): each Look's cast picture and
  each costume's picked sheet, used by readiness and profile suggestions.
- `core/src/server/media-generation-context/purposes/cast.ts`: profile
  suggestions from casting state.
- Drizzle schema for `casting_candidate.model_key` and a generated migration.
- Studio `cast/casting/casting-rounds.tsx` and the round summary helper;
  `agent-request-copy.ts`.

### Forbidden

- No branch that recognizes roundless sheets as a legacy shape at runtime.
- No conversion command, route, or startup repair in any package.
- No Studio or CLI check of round membership; Core rejects.
- No model id or provider name in the new code.

Stop and revise if `attachments.ts` or `attachment-destinations.ts` grows a
casting-specific `if` chain, or if readiness needs to read casting tables
directly instead of the casting resource reader.

## Contracts

- `CastingCandidate.modelKey: string | null`.
- `CastingRound.routes: CastingRoute[]` may be empty for stored rounds;
  `CastingRoundCreateDocument.routes` still non-empty.
- `renku media import --purpose cast.casting-candidate|cast.character-sheet
  --target casting-round:<id> [--casting-model <key>] [--select]`:
  `--casting-model` required only with `--provenance`/`--job`; `--select`
  casts or picks.
- `DirectorCastReadiness` fields replaced as in D6; director next step
  `design-cast` becomes `cast-the-cast` (casting-director).
- `CastMemberCastingReadiness { castMemberId, hasLook, uncastLookIds,
  lookIdsWithoutCostume, unpickedCostumeIds, isCast }`.
- `CastDesignContextReport['generationReadiness']` shape as in D6.
- New diagnostic `CASTING_IMAGE_ROUND_REQUIRED`.
- Studio copy: `castMemberMediaRequest` → "Cast {name}." (reuse
  `castLooksRequest`, delete `castMemberMediaRequest`);
  `castWithPortraitsRequest` → `castEveryoneRequest`, "Cast every character
  and make their character sheets."; `makeCastAndSetVisualsRequest` → "Cast every character, and make
  sheets for every location and prop."

## Implementation Slices

1. **Round rule and edits (core).** `round-images.ts`,
   `casting-continuations.ts`, registry entry, persistence check, tests.
2. **Added images (core, schema).** Drizzle schema change and generated
   migration; nullable model key through record access, projection and round
   views; CLI `--casting-model` rule.
3. **`--select` for rounds (core, CLI).** Destination selection target,
   `media import list` support, tests.
4. **Readiness, context, profile suggestions (core).**
5. **Studio.** Labels for null models and empty routes; request copy;
   tests with fictional routes.
6. **Skills (studio-skills).** Casting Director automatic mode section and
   eval case; casting-rounds `--select` lines; cast-profile identity source;
   movie-director playbook routing; media-producer image-edit note that edits
   join the round. Commit locally.
7. **ADR 0143** "One casting path for every character"; update ADR 0127
   consequences and architecture docs.
8. **Conversion.** Back up each database; write the mapping per project;
   show it to the user; convert copies; verify (below); replace originals.
9. **Sample release.** Commit in `sample-project`, tag `v1.2.0`, build the
   archive, publish the GitHub release after explicit user approval.

## Tests And Guardrails

- Core: writing a `character_sheet` or `casting_candidate` without a round
  fails with `CASTING_IMAGE_ROUND_REQUIRED` before any file move.
- Core: editing a sheet adds it to the source's round, unselected,
  `modelKey: null`; editing a candidate likewise.
- Core: importing an outside image into a round without `--casting-model`
  succeeds; with a record and no `--casting-model` fails.
- Core: `--select` on a candidate import casts the Look; on a sheet import
  picks the costume; selection still refuses a candidate of another Look.
- Core: readiness reports uncast Looks and unpicked costumes; a project
  with all Looks cast and costumes picked is ready.
- Core: `cast.profile` context suggests cast pictures, then picked sheets.
- Studio: tiles show "Added" and "Edited"; round summary with no routes.
- Skills: casting-director eval "cast everyone" produces one confirmation and
  imports with `--select`.

## Documentation

- ADR 0143 (new), ADR 0127 consequence update, ADR 0136 note on round images.
- `docs/architecture/data-model-and-storage.md` casting section.
- studio-skills: `casting-director/SKILL.md`, `references/casting-rounds.md`,
  `references/cast-media-handoff.md`, `media-producer/references/cast-profile.md`,
  `media-producer/references/cast-character-sheets.md`,
  `movie-director/references/workflow-playbooks.md`.

## Final Verification

- `pnpm build`, `pnpm test`, `pnpm lint`, `pnpm check`; studio-skills
  `pnpm test`.
- Conversion verification per project, on the copy: `PRAGMA
  integrity_check`; every active `character_sheet` and `casting_candidate`
  has a round; every Look of a visible Cast Member with sheets is cast; every
  costume with sheets has a pick; file count on disk equals Asset rows; open
  in Studio and check the Casting tab for Mara, Mehmed II, Urban and Sintel.
- Reproduce the reported bug on converted Urban Basilica: open a sheet round
  for Constantine XI's second costume; it no longer fails.
- `git diff --stat`; inspect `attachments.ts`, `attachment-destinations.ts`,
  `production-readiness/cast.ts` for growth; no formatting churn.

## Completion Checklist

### Review
- [x] User answered Q1–Q4 on the review page.
- [x] User approved each project's sheet-to-costume and cast-picture mapping.
- [ ] User approved publishing sample v1.2.0.

### Core
- [x] `round-images.ts` with the round rule and selection target.
- [x] `casting-continuations.ts` registered; casting cases removed from
      `subject-continuations.ts`.
- [x] Persistence refuses roundless casting images before file moves.
- [x] Drizzle schema: nullable `casting_candidate.model_key`; migration
      generated with drizzle-kit.
- [x] Client types: `CastingCandidate.modelKey` nullable; stored rounds may
      have no routes; create still requires routes.
- [x] `media import --select` casts/picks; `media import list` too.
- [x] `casting/readiness.ts`; director readiness and Cast Design context use
      it; obsolete note removed.
- [x] `cast.profile` suggestions from casting state.

### CLI
- [x] `--casting-model` required only with a generation record.
- [x] Help text for `--select` on round purposes.

### Studio
- [x] "Added" / "Edited" tile labels; empty-route round summary.
- [x] Request copy updated; `castMemberMediaRequest` deleted.

### Skills
- [x] Casting Director automatic mode and eval.
- [x] `--select` in casting-rounds and sheet attachment lines.
- [x] Profile from cast picture; edit-joins-round note; playbook routing.
- [x] Committed locally in studio-skills (not pushed).

### Docs
- [x] ADR 0143; ADR 0127 and 0136 updates; data model doc.

### Conversion
- [x] Backups of Urban Basilica, sample, Sintel, Big Fish.
- [x] Mapping files reviewed.
- [x] Copies converted and verified; originals replaced.
- [x] Reported bug reproduced as fixed on Urban Basilica.
- [ ] Sample committed and tagged v1.2.0 locally; release waits for the user's yes.

### Final architecture shape
- [ ] `git diff --stat` and full diff inspected; no formatting churn.
- [ ] Large or heavily modified files inspected; no casting `if` chains in
      generic attachment code.
- [x] `index.ts` files remain thin entrypoints.
- [x] No runtime code mentions roundless or legacy sheets.
