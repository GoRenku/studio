# 0136 Accept Media Without A Generation Record

Date: 2026-11-11

Status: accepted

Replaces the "required-provenance purposes" consequence of
[ADR 0086](0086-use-skill-directed-provider-engines-and-asset-generation-provenance.md)
and lifts the attachment limit noted in
[ADR 0134](0134-run-the-cloud-edition-as-one-sandbox-per-person.md).
Implemented by plan 0257.

Updated by [ADR 0137](0137-reach-renku-cloud-only-through-the-ai-apps-tools.md):
media from a provider job recorded with `generation job record` imports with
`--job` and the provider's receipt, and Renku writes its provenance.

Updated by [ADR 0143](0143-one-casting-path-for-every-character.md): an
outside casting candidate or character sheet joins its round without a model
key and shows as "Added".

## Context

ADR 0086 gave each generated Asset one exact generation record
(`generationProvenance`) and let some purposes refuse files without one. Eight
purposes did: Shot Plan videos used as clip takes, their first and last frames,
video storyboards and video references, `image.create`, `image.edit`,
`video.edit` and `shot-plan.dialogue-audio`.

That blocked ordinary work. A video made on a provider's website, real footage,
an image retouched by hand or a recorded line could not fill those slots. In
Renku Cloud, where generation runs through the provider's own MCP server and no
record is written, none of the eight could be filled at all. In Urban Basilica
one supplied clip video had been given a made-up record (provider `external`,
model `user-supplied-video`) to get past the rule.

## Decision

- **Every purpose accepts media without a generation record.** Core stores it
  with `origin: 'external'` and no record. Studio shows no "Inspect request"
  for it.
- **A record, when given, is unchanged.** It is validated and kept as today and
  the Asset's origin is `generated`. Edit records must still describe the right
  media kind and name the edited source file.
- **Edits take their source from the target Asset**, with or without a record;
  the new version goes where a generated edit would go and is left unselected.
- **Dialogue audio takes** keep their turn range and selection rules. A take
  without a record has no route: Studio's card leaves the model line empty and
  says "Added" instead of "Generated", and Codex's dialogue direction panel
  treats it as not from its route.
- **Diagnostics.** `CORE_MEDIA_GENERATION_PROVENANCE_REQUIRED` is retired.
  Missing targets for edits and dialogue audio report
  `CORE_GENERATION_ATTACHMENT_TARGET_INVALID`. Inspecting a file without a
  record reports `CORE_MEDIA_GENERATION_PROVENANCE_MISSING`.
- **Agents never write records themselves.** A record comes only from Renku's
  own generation. Outside media is attached without `--provenance`.

## Consequences

- Outside media and provider-MCP results attach the same way in the local and
  cloud editions.
- Files without a record do not count as Renku generations in usage
  statistics, which already count only `origin: 'generated'`.
- Writing a truthful record for cloud generations made with Renku's approved
  request is a possible later addition, not part of this decision.
