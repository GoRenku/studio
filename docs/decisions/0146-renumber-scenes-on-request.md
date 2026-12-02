# 0146 Renumber Scenes On Request

Date: 2026-12-02

Status: accepted

Updates [ADR 0060](0060-use-stable-production-scene-numbers.md) and
[ADR 0075](0075-use-stable-production-numbering-and-scene-beats.md).

## Context

Renku-authored Scenes keep their production numbers for good: a deleted Scene's
number is never handed out again, and new Scenes go after the highest number
ever used. That protects a script the crew already works from, but it also
applies to an early draft. Rewriting a draft from scratch left its new Scenes
numbered 11 to 24 because Scenes 1 to 10 had once existed, though nothing
depended on those numbers.

When renumbering is safe is a judgement call: it depends on whether anyone or
anything outside Renku uses the numbers yet. An agent or a person can reason
about that; Core cannot reliably.

## Decision

`renku screenplay scene-number renumber` numbers every Scene 1 to N in
screenplay order and releases every earlier number reservation.

- Core reports each Scene whose number would change.
- Renumbering is all or nothing. If any Scene that would change already has
  Scene Beats or an active Shot Plan, Core changes nothing and returns
  `applied: false` with one `SCREENPLAY_SCENE_RENUMBER_HAS_PRODUCTION_WORK`
  warning that lists those Scenes. Running the command again with `--force`
  renumbers every Scene. Beats and Shot Plans follow the Scene by id, so they
  stay attached; only the number people see changes.
- `--force` is the user's decision. Skills show the user the warning and ask
  before forcing.
- A renumber writes a normal Screenplay revision. Restoring the revision saved
  before it puts the old numbers back: a restored revision keeps the numbers it
  was saved with, and the reservations follow them.
- FDX-backed Screenplays stay read-only, as before; their numbers belong to the
  FDX file.

Outside this command, ADR 0060 and ADR 0075 still apply: edits never reuse a
released number on their own.
