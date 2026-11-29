# 0262 Publish The Renku Cloud Plugin

Status: in progress (slices 1–7 done 2026-11-16; slice 8's V16 and V17 open)
Date: 2026-11-15

## Review Attention

- **New public repository.** `GoRenku/renku-cloud-plugin` holds the built
  `renku-cloud` plugin. It is generated: every Renku Skills release replaces
  its contents, and nobody edits it. Its README, its GitHub description and
  every commit message say so.
- **Only the release can update it.** A GitHub ruleset on the repository
  refuses every push, branch or tag change except from one deploy key, which
  only the release script uses. Added because the user asked that the
  repository be updated only by the script; the ruleset is what enforces it.
- **New release step, new setting, new error codes.** `pnpm release` (and
  `pnpm release:publish`) gains one step after the existing ones: build the
  plugin and push it to the mirror. It reads the deploy key's path from
  `RENKU_CLOUD_PLUGIN_DEPLOY_KEY` in studio-skills' git-ignored `.env`, as
  studio's release reads its `.env` (`node --env-file-if-exists=.env`). It
  checks the key before anything is pushed anywhere, and reports
  `SKILLS_RELEASE020` to `SKILLS_RELEASE024`. A committed `.env.example`
  names the setting.
- **Changed manifest fields.** In `.claude-plugin-cloud/plugin.json`
  (the Codex manifest has neither field), `repository` becomes
  `https://github.com/GoRenku/renku-cloud-plugin` and `homepage` becomes
  `https://gorenku.com/renku-plugins/`. These are what plugin directories
  show.
- **Hard to undo, each needing your go-ahead when it happens:**
  - merging studio-skills `experimental-cloud` into `main` and pushing it,
    which makes the Renku Cloud skill sections public;
  - creating the public repository, its deploy key and its ruleset;
  - the first release, which publishes the GitHub Release, the `beta` branch
    and the first mirror commit.
- **Kept unchanged:** the local `renku` plugin and how Renku's installer adds
  it; `pnpm build:cloud-plugin` and its output; `pnpm codex:cloud`; the cloud
  evals; the skills.
- **Assumptions:**
  - Both desktop apps add a public GitHub marketplace without a terminal. This
    is confirmed by the Claude docs and by the labels in the installed apps
    (Claude desktop app, ChatGPT app 26.1111.21308), but not yet done end to
    end.
  - A GitHub ruleset can name a deploy key as its only bypass. To confirm
    during setup; if GitHub refuses, setup stops and you decide.
- **Your decisions in this plan:**
  - the repository name `GoRenku/renku-cloud-plugin`;
  - the two manifest fields above;
  - keeping the marketplace owner shown as "Kerem Karatal";
  - whether I run the one-time setup commands with `gh` (each one confirmed
    first) or you do.
- **Not in this plan:** submitting the plugin to the Claude and Codex
  directories. You do that later, from this repository.

## Summary

The Renku Cloud plugin (`renku-cloud`) exists only as `pnpm build:cloud-plugin`
output on a maintainer's computer, so no invited person can install it. This
plan publishes it as a generated GitHub repository that the Renku Skills
release keeps in step with studio-skills. People then add it from inside the
Claude desktop app or the ChatGPT app, with no terminal.

For the maintainer nothing changes: edit `skills/` in studio-skills, commit,
run `pnpm release`. The release updates both plugins.

## Context

- studio-skills `docs/renku-plugins.md`: the two plugins, the four cases
  (two plugins, two apps), the files each uses, and how the cloud plugin is
  built.
- studio `docs/operations/distribution-and-release.md`, "Studio Skills Release":
  `pnpm release` runs `scripts/release/prepare.mjs` (versions, commit, annotated
  tag) and `scripts/release/publish.mjs` (push `main` and the tag, GitHub
  Release, fast-forward `beta`).
- Plan 0261 and ADR 0140: Renku Cloud at `https://app.gorenku.com`, deployed.
- Claude docs, Plugins (`claude.com/docs/plugins/overview`): Customize →
  Plugins → Add → Add marketplace takes `owner/repo`; a plugin's connectors are
  added and connected from its Connectors tab; account plugins reach Claude
  Code as synced plugins.
- ChatGPT app 26.1111.21308 (Codex): Settings → "Manage plugins, skills, and
  MCPs" → Add → "Add a marketplace", a dialog titled "Add plugin marketplace"
  ("Add from a GitHub repo, Git URL, or local folder") with a Source field and
  a Git ref field.
- 2026-11-15 throwaway-profile installs of the built plugin with
  `codex-cli 0.167.0` and Claude Code 2.1.317 (studio-skills
  `docs/renku-plugins.md`, "What Has Been Tried").

## Design

### The generated repository

`GoRenku/renku-cloud-plugin`, public, default branch `main`. After each release
its `main` holds exactly:

```text
README.md                          generated: what this is, how to install, "generated, do not edit"
LICENSE                            studio-skills' LICENSE
.claude-plugin/marketplace.json    marketplace "renku-cloud": plugin renku-cloud in ./renku-cloud
.agents/plugins/marketplace.json   marketplace "renku-cloud" for Codex: the same plugin
renku-cloud/                       the plugin, exactly as pnpm build:cloud-plugin builds it
```

Each release adds one commit to `main`, titled `Renku Skills vX.Y.Z`, with the
body `Generated from GoRenku/studio-skills at <source commit>.`, and an
annotated tag `vX.Y.Z` on it. The mirror never gets other branches, and is
never force-pushed.

It is marked as generated in three places:

- the first lines of `README.md`;
- the GitHub description, "Generated from GoRenku/studio-skills by its release.
  Do not edit.";
- every commit message.

### Only the release can update it

- **Deploy key:** `renku-cloud-plugin release`, with write access. Its private
  key lives on the releasing computer; `RENKU_CLOUD_PLUGIN_DEPLOY_KEY` in
  studio-skills' `.env` names its file (a leading `~/` means the home folder).
  The release passes it to Git with
  `GIT_SSH_COMMAND="ssh -i <key> -o IdentitiesOnly=yes"`.
- **Rulesets:** GitHub keeps branch and tag rules apart, so there are two,
  "Updated only by the Renku Skills release (branches)" on all branches and
  "Updated only by the Renku Skills release (tags)" on all tags. Each turns on
  Restrict creations, Restrict updates, Restrict deletions and Block force
  pushes, and lists deploy keys as its only bypass, mode always. Your own
  GitHub account cannot push.

### What the release does

`pnpm release` runs as today, then publishes the mirror:

1. `prepare.mjs`, unchanged: sets one version in all four manifests, commits
   `release: vX.Y.Z`, tags.
2. `publish.mjs`, with these steps:
   1. **New, before anything is pushed:** check that the deploy key file
      exists and reaches the mirror (`git ls-remote`).
      Otherwise stop: `SKILLS_RELEASE020` or `SKILLS_RELEASE021`.
   2. Unchanged: push `main` and the tag, create the GitHub Release, and
      fast-forward `beta`.
   3. **New:** publish the mirror.
      1. Run `scripts/build-cloud-plugin.mjs`. The working tree is clean at
         the release commit, so the built skills are the released ones.
      2. Clone the mirror into a temporary folder.
      3. If the mirror already has tag `vX.Y.Z`: when its files equal the
         build, report "already published" and stop; when they differ, fail
         with `SKILLS_RELEASE022`.
      4. If the mirror's `main` isn't the commit of its latest release tag,
         someone changed it outside the release: fail with
         `SKILLS_RELEASE023`.
      5. Replace every file except `.git` with the build, `README.md` and
         `LICENSE`. Commit, tag, and push `main` (never forced) and the tag.
      6. Check that the mirror's `main` is the new commit. Otherwise fail
         with `SKILLS_RELEASE024`.

If a step fails, `pnpm release:publish -- --tag vX.Y.Z` runs it again. The
pushes that already happened change nothing the second time, and the mirror
step resumes.

`pnpm release -- --dry-run` also runs the step-2.1 check.

### What a person does

**Claude desktop app** (or claude.ai in a browser):

1. Customize → Plugins → Add → Add marketplace, then enter
   `GoRenku/renku-cloud-plugin`.
2. Select Renku Cloud → Add.
3. Open it → Connectors tab → Add → Connect, then sign in with the invited
   email.
4. Start a new local session in the Code tab.

**ChatGPT app (Codex):**

1. Settings → Manage plugins, skills, and MCPs → Add → Add a marketplace, then
   set Source to `GoRenku/renku-cloud-plugin`.
2. Install Renku Cloud.
3. Connect when asked, and sign in with the invited email.
4. Start a new chat.

**Terminal, for people who prefer it:**

```bash
claude plugin marketplace add GoRenku/renku-cloud-plugin
```

```bash
claude plugin install renku-cloud@renku-cloud
```

```bash
codex plugin marketplace add GoRenku/renku-cloud-plugin
```

```bash
codex plugin add renku-cloud@renku-cloud
```

The terminal sign-in is `claude mcp login plugin:renku-cloud:renku` or
`codex mcp login renku`.

**Updates.** Claude account plugins update from their source by themselves,
and Check for updates pulls the latest. In Codex, the person refreshes the
marketplace in the app.

Only one Renku plugin should be installed at a time. A person who has Renku on
the computer removes `renku` before adding `renku-cloud`, as the website page
says.

### One-time setup

Each step changes GitHub publicly and is confirmed by you first. You run it,
or I do with `gh`.

1. **Repository:**
   `gh repo create GoRenku/renku-cloud-plugin --public --description "Generated from GoRenku/studio-skills by its release. Do not edit."`
   Done by you on 2026-11-16.
2. **Allow deploy keys in GoRenku.** New organizations block them, and GoRenku
   did (`deploy_keys_enabled_for_repositories: false`): adding the key said
   "Deploy keys are disabled for this repository". An owner turns them on at
   Organization → Settings → Access → Member privileges → Deploy keys →
   Enabled → Save. This lets repository admins add deploy keys in every
   GoRenku repository; none has any today.
3. **Deploy key:** make a key with
   `ssh-keygen -t ed25519 -N "" -f ~/.ssh/renku-cloud-plugin-release`, then add
   it with
   `gh repo deploy-key add ~/.ssh/renku-cloud-plugin-release.pub --repo GoRenku/renku-cloud-plugin --allow-write --title "renku-cloud-plugin release"`.
4. **Rulesets:** the two rulesets in the Design, created with
   `gh api -X POST repos/GoRenku/renku-cloud-plugin/rulesets` (bypass actor
   `{"actor_type": "DeployKey", "actor_id": null, "bypass_mode": "always"}`;
   rules `creation`, `update`, `deletion`, `non_fast_forward`; target `branch`
   or `tag` with `ref_name.include: ["~ALL"]`), or in the repository's
   Settings → Rules → Rulesets. Done 2026-11-16: rulesets 27371361 (branches)
   and 27371466 (tags), both active; the deploy key "renku-cloud-plugin
   release" (write) is added and reaches the repository.
5. **studio-skills' `.env`:** the line
   `RENKU_CLOUD_PLUGIN_DEPLOY_KEY=~/.ssh/renku-cloud-plugin-release`. The file
   is git-ignored (`.gitignore` has `.env` and `.env.*`, except
   `.env.example`).

## Architecture Shape Gate

Owner: studio-skills `scripts/release/`. No Studio package code changes.

- **New `scripts/release/cloud-plugin-mirror.mjs`** owns publishing to the
  mirror. Public functions:
  - `assertCloudPluginMirrorReachable({ remote, deployKeyPath })`, for step 2.1;
  - `publishCloudPluginMirror({ tag, sourceCommit, remote, deployKeyPath })`,
    for step 2.3.

  Internal, small functions:
  - `cloneMirror`
  - `mirrorState`: the tag check and whether `main` moved
  - `replaceMirrorTree`
  - `commitAndTagMirror`
  - `pushMirror`
  - `verifyMirrorMain`

  `remote` and `deployKeyPath` default to `GoRenku/renku-cloud-plugin` over SSH
  and `RENKU_CLOUD_PLUGIN_DEPLOY_KEY`, and tests pass a local bare repository
  instead.
- **`package.json`:** the `release`, `release:minor`, `release:major`,
  `release:prepare` and `release:publish` scripts start Node with
  `--env-file-if-exists=.env`, so the setting reaches `ship.mjs` and the
  `publish.mjs` it starts. No script reads `.env` itself.
- **New `scripts/release/cloud-plugin-mirror-files.mjs`**, with only pure
  functions:
  - `mirrorReadme({ version, sourceCommit })`
  - `mirrorCommitMessage({ version, sourceCommit })`
  - `mirrorPushRefspecs(tag)`, which never forces
- **`publish.mjs`** gains two calls: the reachability check before the first
  push, and the mirror publish after `beta`. Nothing else.
- **`ship.mjs`** gains the reachability check before it prepares anything,
  in a dry run too, so a missing key never leaves an unpushed release commit.
- **`release-contract.mjs`, `prepare.mjs` and `scripts/build-cloud-plugin.mjs`**
  are unchanged.

Forbidden:

- Git, network or file-writing code for the mirror in `publish.mjs` or
  `ship.mjs`;
- any force push;
- any mirror write outside `publishCloudPluginMirror`;
- a second build of the plugin with its own copy rules: the mirror's plugin
  is exactly `build-cloud-plugin.mjs` output.

Stop and revise if `cloud-plugin-mirror.mjs` starts handling version bumps,
GitHub Releases or the `beta` branch.

## Contracts

- **Repository:** `GoRenku/renku-cloud-plugin`, layout as above. Marketplace
  `renku-cloud`, plugin `renku-cloud`, install id `renku-cloud@renku-cloud`.
- **Setting:** `RENKU_CLOUD_PLUGIN_DEPLOY_KEY` in studio-skills' `.env`, the
  path to the deploy key's private key file; `.env.example` (committed) holds
  the line with an empty value and one comment.
- **Error codes:**
  - `SKILLS_RELEASE020`: the deploy key setting is missing, or its file
    doesn't exist.
  - `SKILLS_RELEASE021`: the mirror can't be reached with the key.
  - `SKILLS_RELEASE022`: the mirror's tag `vX.Y.Z` holds different files.
  - `SKILLS_RELEASE023`: the mirror's `main` was changed outside the release.
  - `SKILLS_RELEASE024`: after the push, the mirror's `main` isn't the new
    commit.
- **Manifest fields:** `repository` and `homepage` in both `-cloud` manifests,
  values as above.

## Implementation Slices

1. **Publish the cloud skill work** (your go-ahead): fast-forward studio-skills
   `main` to `experimental-cloud` (16 commits, 0 behind) and push `main`.
2. **Mirror module and tests:**
   - `scripts/release/cloud-plugin-mirror-files.mjs`
   - `scripts/release/cloud-plugin-mirror.mjs`
   - `scripts/release/cloud-plugin-mirror.test.mjs`, against a temporary bare
     repository
3. **Release wiring:**
   - `publish.mjs`
   - `ship.mjs`
   - `package.json` release scripts with `--env-file-if-exists=.env`
   - `.env.example`
   - the existing release test that keeps the tooling away from the Studio
     repository extended to the new files
4. **Manifests:** `repository` and `homepage` in `.claude-plugin-cloud/plugin.json`.
   `.codex-plugin-cloud/plugin.json` has neither field (nor does the local
   Codex manifest), so it is unchanged.
5. **Docs:**
   - studio-skills `docs/renku-plugins.md`: the cloud cases published from the
     mirror, the in-app steps, the release step and the setup;
   - studio-skills `README.md`: the Renku Cloud install steps;
   - studio `docs/operations/distribution-and-release.md`, Studio Skills
     Release: the mirror step, the setup and the variable;
   - studio `docs/operations/cloud-release-checks.md`: Before You Start
     installs from the mirror in the apps; new checks V16 (Claude desktop app)
     and V17 (ChatGPT app) for install, sign-in and a first Renku call;
   - studio website `/renku-plugins/`: the in-app steps first and the terminal
     second. The page is not deployed.
6. **One-time setup** (each step confirmed): the repository, the deploy key,
   the rulesets, and the `.env` line.
7. **First release** (you run it): `pnpm release minor`, giving `v0.2.0`.
   It publishes the Renku Skills release and the first mirror commit.
8. **Install checks:**
   - I install from GitHub in throwaway Codex and Claude profiles.
   - You run V16 and V17 in the desktop apps.

## Tests And Guardrails

`scripts/release/cloud-plugin-mirror.test.mjs` uses a temporary bare Git
repository as the remote and a temporary build folder. It checks that:

- the first publish leaves exactly `README.md`, `LICENSE`, the two marketplace
  files and `renku-cloud/`, with one commit and one annotated tag;
- publishing the same tag again changes nothing and reports "already
  published";
- the same tag with different files fails with `SKILLS_RELEASE022` before any
  push;
- a commit added to the mirror outside the release makes the next publish fail
  with `SKILLS_RELEASE023`;
- a missing setting or key file fails with `SKILLS_RELEASE020`, naming
  studio-skills' `.env`, before any Git command;
- a `~/` path in the setting resolves to the home folder.

In the release tests, the `package.json` release scripts start Node with
`--env-file-if-exists=.env`.

In `release-contract.test.mjs`:

- `mirrorPushRefspecs` never forces;
- the README names the source repository and commit;
- no release script writes to or names the Studio repository (the existing
  test, now covering the new files).

Run `node --test scripts/release/*.test.mjs` with `pnpm test`, as today.

## Documentation

- studio-skills: `docs/renku-plugins.md` and `README.md`.
- studio: `docs/operations/distribution-and-release.md`,
  `docs/operations/cloud-release-checks.md`, and website
  `packages/website/src/pages/renku-plugins.astro`.
- The generated `README.md` in the mirror.

## Final Verification

- studio-skills `pnpm test`, and `pnpm release -- --dry-run` on a clean `main`
  equal to `origin/main`.
- studio website `pnpm --filter @gorenku/website check`, and the page in the
  browser pane.
- After the first release:
  - the mirror's `main`, its tag and its README;
  - a push from your own account refused by the ruleset;
  - throwaway-profile installs of `renku-cloud@renku-cloud` from
    `GoRenku/renku-cloud-plugin` with both CLIs;
  - V16 and V17.
- Architecture-shape review: `git diff --stat`; `publish.mjs` and `ship.mjs`
  stay thin; the mirror code stays in its two modules; nothing forces a push.

## Completion Checklist

### Review Area

- [ ] Repository name, manifest fields and marketplace owner confirmed by you.
- [x] The mirror is written only by `publishCloudPluginMirror`, and only with
      the deploy key.
- [x] `publish.mjs` and `ship.mjs` only call the mirror module.

### Architecture And Contracts

- [x] `scripts/release/cloud-plugin-mirror.mjs` and
      `scripts/release/cloud-plugin-mirror-files.mjs` as named in the Gate.
- [x] `SKILLS_RELEASE020`–`024` raised where the Design says.
- [x] `RENKU_CLOUD_PLUGIN_DEPLOY_KEY` is checked before the first push.
- [x] No force push anywhere in the release tooling.

### Implementation Slices

- [x] Slice 1: studio-skills `main` includes `experimental-cloud` and is pushed
      (`3d3d906`, 2026-11-16).
- [x] Slice 2: the mirror modules and their tests.
- [x] Slice 3: the release wiring.
- [x] Slice 4: the manifest fields.
- [x] Slice 5: every document in Documentation.
- [x] Slice 6: the repository, deploy key, rulesets and `.env` set up.
- [x] Slice 7: the first release published, mirror at `v0.2.0` (8999d3b). The
      release's own mirror push was refused: SSH offered the agent's personal
      key, so GitHub saw the user. Fixed in studio-skills by pushing with only
      the deploy key and checking GitHub's "Hi GoRenku/renku-cloud-plugin!"
      before any push; v0.2.0's mirror step was then run with the fixed code.
- [ ] Slice 8: the CLI installs from GitHub (done 2026-11-16: Codex 0.167.0
      and Claude Code 2.1.317 install `renku-cloud@renku-cloud` 0.2.0 from
      `GoRenku/renku-cloud-plugin`), V16 and V17 (open).

### Tests And Guardrails

- [x] Every case in Tests And Guardrails passes.
- [x] `pnpm test` passes in studio-skills.

### Documentation

- [ ] The in-app steps on the website page match the apps' own labels.
- [x] The release checks list V16 and V17.

### Final Verification

- [x] Dry run passes before the first release (`pnpm release:minor -- --dry-run`:
      next tag v0.2.0).
- [x] A push from your own account to the mirror is refused (GH013,
      "Cannot create ref due to creations being restricted", 2026-11-16).
- [x] `git diff --stat` reviewed; no large or mixed-responsibility file added.
- [ ] Plan marked complete with the results recorded.
