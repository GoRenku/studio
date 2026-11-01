# 0130 Read The Skill Default Model List In Place

Date: 2026-10-31

Status: accepted

Replaces [ADR 0116](0116-publish-the-skill-default-model-list-to-the-renku-state-directory.md)'s
copied list. Applies [ADR 0114](0114-describe-models-as-skill-data-in-codex-panels.md).
Implemented by plan 0250.

## Context

ADR 0116 had the agent copy the Skill's `default-models.json` into the Renku
state directory with `renku generation default-models sync`, because Studio
cannot locate the installed Skills. Only `media-producer` ran the copy step.
The casting flow opens `casting.round.open` from `casting-director`, so the
Casting Round panel showed a copy from before four image models were added.
Two places held the list, and nothing kept them in step.

The same audit tested Claude Desktop chat on 2026-10-31: it runs `renku` MCP
tools through its remote bridge but never reads a `ui://` resource, and
Anthropic's own example MCP App did not render either. Claude Desktop chat
cannot show Renku panels or run the `renku` CLI, so the Claude surface is
Claude Code.

## Decision

- **One list, read in place.** Renku keeps no copy. The Renku state directory
  holds only `default-model-list-source.json`, `{ formatVersion: 1, file }`,
  naming the absolute path of the Skill's list. Core's
  `linkDefaultModelList` parses the file before writing the pointer;
  `readDefaultModelList` parses the linked file on every read
  (`notLinked` or `linked`). A missing or unreadable linked file fails with
  `DEFAULT_MODELS003`; there is no fallback to an older copy.
  Ordinary reads reject a malformed pointer; an explicit link replaces it
  only after validating the supplied list.
- **The agent links, panels read the path they are handed.**
  `renku generation default-models link --file <path>` replaces `sync`.
  `generation.route.choose` and `casting.round.open` take a required
  `defaultModelList` path and link it as they open, so a panel always lists
  the Skill's current models.
- **Studio Settings is unchanged.** It reads the linked list through
  `GET /studio-api/default-models`; `notLinked` looks as `notSynced` did.
- **Route choice options belong to Core.** `describeRouteChoice` builds one
  lane's providers, key status and preselected route. The Codex Route
  Chooser and the read-only `renku generation route options` command both
  call it.
- **Claude Code asks with its own question box.** When a generation needs a
  model choice, `media-producer` reads `renku generation route options` for
  that lane and asks one `AskUserQuestion` with the model (preselected
  first, then models on providers with saved keys) and the same save choices
  as the Route Chooser. A save answer runs `renku settings generation set`.
  No all-lanes defaults list is shown in chat; Studio Settings shows those.
- **Casting strength notes are removed.** The Skill's strength table, the
  `notes` input of `casting.round.open` and the panel line under each model
  are deleted; they were hand-kept and not accurate.

## Consequences

- Adding a model is one edit to the Skill's list. Panels show it the next
  time they open; Studio Settings shows it on reload.
- If a plugin update moves the Skill folder, Studio Settings reports the
  missing file until the agent next links or opens a panel.
- The old copy `default-models.json` in the state directory is no longer
  read; it is left on disk.
