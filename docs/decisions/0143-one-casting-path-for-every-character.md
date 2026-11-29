# 0143 One Casting Path For Every Character

Date: 2026-11-19

Status: accepted

Updates [ADR 0127](0127-cast-looks-costumes-and-casting-rounds.md) and
[ADR 0136](0136-accept-media-without-a-generation-record.md). Applies
[ADR 0041](0041-keep-ai-artifacts-and-prompts-opaque.md). Implemented by plan
0266.

## Context

Casting (ADR 0127) made a Look cast only when one of its own casting
candidates is selected, and made character sheets only in a costume's sheet
round, whose first round needs the Look cast. Projects made before casting
(Urban Basilica, the published sample film, Sintel) had portraits and
character sheets attached straight to the Cast Member, with no Look cast and
no sheet in any round, so a new costume's sheet round failed with
`CASTING_ROUND_LOOK_NOT_CAST`. Image edits of a candidate or sheet also saved
the result outside any round, and director readiness, the Cast Design context
and Studio's request copy still treated "has any sheet" as done. Users also
wanted the old "make the cast images and sheets" request to keep working
without reviewing each round.

## Decision

- **Casting is the only path.** A visible Cast Member's identity picture is
  each Look's cast candidate and its sheets are each costume's picked sheet.
  `cast.profile` stays the square portrait and is made from the cast picture:
  its generation context suggests the Looks' cast pictures (`cast-identity`,
  the first workflow-selected), then the costumes' picked sheets
  (`cast-continuity`).
- **Every casting candidate and character sheet belongs to a round.** Core
  refuses to save one without a round (`CASTING_IMAGE_ROUND_REQUIRED`). An
  image edit of either joins its source's round as a new, unchosen image; an
  edit of an image that is in no round fails with the same code. Removing a
  costume still releases its sheets into the Cast Member's Assets, outside
  casting.
- **Rounds can hold images no route generated.** `casting_candidate.model_key`
  is nullable: null marks an edited or added image, shown as "Edited" or
  "Added" in Studio and the Codex board. An outside image without a generation
  record imports into a round without `--casting-model`; with a record,
  `--casting-model` stays required. A stored round may list no routes when
  every image in it was added; `castingRoundCreate` still requires routes.
- **`media import --select` casts or picks.** For a round image the selection
  target is the round's subject: the Look for a candidate, the costume for a
  sheet, written in the same transaction after the image joins its round.
- **Readiness reads casting.** Director cast readiness reports
  `castMembersMissingCasting` and `everyCastMemberIsCast`; an on-screen Cast
  Member is cast when it has a Look, every Look is cast and has a costume, and
  every costume has a picked sheet. Cast Design context reports the same
  `casting` readiness, or null for a voice-over Cast Member.
- **Automatic casting is a Casting Director workflow**, not a command or
  panel. The agent writes missing Looks and costumes, confirms the whole
  batch in one chat message in every agent and host (one candidate per Look
  and one sheet per costume by default), then casts, picks and makes
  portraits itself with `--select`. The interactive round flow is unchanged.
- **Existing projects are converted once, locally.** Urban Basilica, the
  sample film, Sintel and Big Fish's stray images were moved into rounds by a
  one-time data conversion, not a product command. A converted Look's cast
  picture is a copy of its picked sheet. The sample film is republished as a
  new release; copies installed earlier are removed and installed again.

## Consequences

- Studio and agents see one casting state; a costume added to a converted
  character gets sheet rounds immediately.
- Studio never decides round membership; Core rejects roundless writes.
- Runtime code has no branch for sheets attached straight to a Cast Member.
