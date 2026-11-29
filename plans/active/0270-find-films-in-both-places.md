# 0270 Find Films In Both Places

Status: built and checked (2026-11-29); release to Renku Cloud users waits for the go-ahead.
Date: 2026-11-29

## Review Attention

- **What changes for people.** With Renku on the computer and Renku Cloud in
  the same chat, the agent now lists the films in both places and asks which
  one, even for a quick question such as "Which film am I working on?". Claude
  app users on the newest plugin no longer hear that Renku Cloud "couldn't tell
  which version" they have.
- **Beyond the literal ask, and why:**
  - The film list needs a new command, `renku project list`. Core already lists
    the Project Library for Studio; the command is a thin CLI over it. Without
    it the agent can name only the current film in each place.
  - Every skill now names the plugin version it ships in. Claude's apps reach
    Renku Cloud through a claude.ai connector, which sends no plugin version
    (Claude's docs: a connector is its address, the sign-in, and fixed headers
    a person types in). The skill line is the only version the agent can see
    there.
- **Changed contracts:**
  - CLI: `renku project list` (new), `--json` prints Core's `ProjectLibrary`.
    It runs in Renku Cloud through `renku_command` against the account, like
    `project current`.
  - Renku Cloud MCP instructions: the both-places rule replaces "not on the
    computer you run on".
  - Renku Cloud's no-version notice (`unreported`): the agent compares the
    version a skill names; a skill that names none is older than the latest.
  - Skills: the Where Renku Runs section lists films with `project list` and
    ends with the version line; the release writes the version into it.
    "Do not invent `project list`" is removed everywhere.
- **Kept unchanged on purpose:** the version header and its notices for Codex
  and Claude Code's own plugin connection; required and available wording;
  `project current` and `project open`; the existing `project` subcommand
  chain (the new subcommand lives in its own file and the chain only hands it
  over).
- **Releases.** Renku Cloud users only: studio-skills v0.6.1 published to
  `GoRenku/renku-plugin`, not marked required, then a Renku Cloud deploy.
  On 2026-11-29 both repositories were merged into a local `main` (studio-skills
  `one-renku-plugin`, studio `experimental-cloud-version`) and nothing was
  pushed. GitHub's studio-skills `main` stays at v0.5.1 until the local
  release, because local installs read it as their marketplace, and there is
  no Studio runtime release, so local installs see nothing new. The
  maintainer's own `renku` (a link to this repository's build) gets the new
  command when the CLI is built.
- **No compatibility branch** for an older local `renku` without
  `project list`: local installs get the command and the skills that use it
  in the same local release.

## Summary

In a Claude desktop Code tab session with both places available, the agent
answered "Which Renku film am I working on?" from Renku Cloud alone and then
told the person to update a plugin that was already the latest. Two causes:

1. The both-places rule lives only in the skills, and a quick question opens no
   skill. Renku Cloud's own instructions, which the agent always sees, said the
   person's projects are "not on the computer you run on".
2. Renku Cloud's no-version notice assumed an old plugin. Claude's apps never
   send the version, so every Claude app session got it.

A third gap showed while checking: there is no command that lists films, so
the agent could only name each place's current film.

## Context

- ADR 0144 (plugin version header) and ADR 0145 (one Renku plugin); plan 0269.
- Claude docs read on 2026-11-29: Plugin structure and testing; Plugin
  feature support across platforms; Add a connector that isn't in the
  directory (request headers are fixed values a person enters, in beta);
  Claude Code MCP (connectors in the desktop app's local sessions are
  delivered in-process; plugin servers and connectors are matched by endpoint).
- The real session: "Renku film identification" (desktop Code tab, no
  folder). It used the claude.ai connector; `plugin:renku:renku-cloud` was not
  signed in. Renku Cloud's instructions began with the no-version notice.
- On the maintainer's Mac `renku project current --json` runs from any folder
  and answers big-fish in about a second.

## Architecture Shape Gate

- **Core** owns listing: `createProjectDataService().listLibrary()` (already
  public, already used by Studio's projects route). No Core change.
- **CLI** `packages/cli/src/commands/project-list-command.ts` (new) exports
  `runProjectListCommand({ storageRoot, json, io, homeDir })`: calls Core,
  prints JSON or one line per film. `project-selection-command.ts` hands
  `list` to it in one line and its usage text names it. `arguments.ts` help
  gains one line. No listing logic in the selection file.
- **Renku Cloud** needs no routing change: `commandWorkplace` already sends
  every `project` subcommand except `open`, `migrate` and `select` to the
  account, whose Core host lists the account's Projects.
- **Renku Cloud text** stays in `packages/cloud/src/agent-tools/mcp-server-info.ts`:
  the guidance constant and the `unreported` case of `pluginUpdateNoticeText`.
  No per-app or per-version branch is added; the Codex 512-character limit
  still holds.
- **studio-skills**: the version line is part of the identical Where Renku
  Runs section. `release-contract.mjs` `writePluginVersion` also rewrites that
  line in every skill; `readPluginVersion` is unchanged. `build-plugin.mjs`
  copies skills as they are.
- Forbidden: a second listing path in the CLI or Cloud; Cloud code that reads
  skill text or plugin names; runtime text that names an old plugin; a
  fallback for a `renku` without `project list`.

## Contracts

- `renku project list [--json]`. JSON: `{ "storageRoot": string, "projects":
  ProjectSummary[] }` sorted by title, as Core returns it. Text: `<title>
  (<projectName>)` per film, or `No projects in <storageRoot>.`
- Renku Cloud guidance (no notice): Renku Cloud holds the person's Renku Cloud
  films; if the agent can run commands and `renku project list --json` runs,
  list both places' films labelled Renku Cloud and This computer and ask which
  one unless a film was named; if it doesn't run, work in Renku Cloud without
  mentioning the computer.
- `unreported` notice: after reading a Renku skill, compare the version its
  Where Renku Runs section names; none means older than the latest; older than
  the required release gets the plain warning and the question; older than the
  latest gets one mention; otherwise nothing. The app's update steps and the
  website link follow.
- Skill line, last in Where Renku Runs: `These skills come from version X.Y.Z
  of the Renku plugin.`

## Implementation Slices

1. CLI `project list` with tests; CLI docs and help.
2. Renku Cloud guidance and `unreported` notice with tests; a Cloud test that
   `project list` lists the account's films through `renku_command`.
3. studio-skills: Where Renku Runs text and version line in all skills;
   `writePluginVersion` writes it; tests; remove "Do not invent `project
   list`"; docs.
4. ADR 0144 and ADR 0145 updates.
5. Release (after the maintainer's go-ahead): v0.6.1 to `GoRenku/renku-plugin`,
   Renku Cloud deploy, check a session's instructions.

## Tests And Guardrails

- CLI: `project list --json` prints Core's library; text output; usage names
  `list`.
- Cloud: `renku_command ["project","list","--json"]` returns the account's
  Projects; the `unreported` notice tells the agent to compare the skill's
  version and keeps the steps and the link; every Codex notice stays within
  512 characters; the guidance names the both-places rule and no plugin.
- studio-skills: W1 (identical Where Renku Runs), a new check that every
  skill's version line equals the manifests' version, and a release-contract
  test that `writePluginVersion` rewrites the line.

## Documentation

- `docs/cli/commands.md`: `renku project list`; remove "There is no
  `project list`".
- ADR 0144: the no-version notice compares the skill's version. ADR 0145: the
  skills list films with `project list`.
- studio-skills `docs/renku-plugins.md`: Where Renku Runs description.

## Final Verification

- `pnpm test:cli`, Cloud tests, `pnpm lint`, `pnpm check` in studio;
  `pnpm test` in studio-skills.
- `git diff --stat` and the full diff in both repositories; no formatting
  churn; `index.ts` files untouched.
- After release: a new Claude Code tab session's Renku Cloud instructions show
  the new guidance, and `project list` answers in both places.

## Completion Checklist

### Review
- [x] Review Attention matches what was built.

### CLI
- [x] `project-list-command.ts` calls Core's `listLibrary` and prints it.
- [x] `project-selection-command.ts` only hands `list` over; usage names it.
- [x] `arguments.ts` help names `project list`.
- [x] CLI tests pass.

### Renku Cloud
- [x] Guidance carries the both-places rule; no "not on the computer".
- [x] `unreported` notice compares the skill's version; steps and link kept.
- [x] Codex notices stay within 512 characters.
- [x] `project list` works through `renku_command`; test added.

### studio-skills
- [x] Where Renku Runs lists films with `project list` in all skills.
- [x] Version line in all skills; `writePluginVersion` writes it; tests.
- [x] "Do not invent `project list`" removed from skills, references, evals.
- [x] `docs/renku-plugins.md` updated.

### Documentation
- [x] `docs/cli/commands.md` updated.
- [x] ADR 0144 and ADR 0145 updated.

### Final verification
- [x] Checks pass in both repositories.
- [x] Diffs inspected: no churn, no large or tangled files, thin `index.ts`.
- [ ] Release and deploy done after the go-ahead, and checked in a session.
