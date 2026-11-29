# 0268 Renku Cloud Plugin Connection Per App

Status: released and deployed (2026-11-21); the claude.ai notice is checked at
the next release
Date: 2026-11-21

## Review Attention

- **Why.** Plan 0267 put the version inside Claude Code's `headersHelper`
  command (`echo '{"Renku-Plugin-Version":"0.5.0"}'`). claude.ai then recorded
  `exec_surface_changed` on the v0.5.0 sync ("Executable files or settings in
  this version (such as scripts, hooks, MCP servers, …) differ … This version
  was not held for approval."). Since the command held the version, every
  release would do the same, and an organization that holds such changes for
  approval would hold every release.
- **What changes.** The built plugin gets one connection file per app instead
  of the shared `cloud.mcp.json`:
  - `claude.mcp.json`: the address and `headersHelper: cat
    renku-plugin-version.json`, the same in every release;
  - `codex.mcp.json`: the address and `http_headers` with the version;
  - `renku-plugin-version.json`: `{ "Renku-Plugin-Version": "X.Y.Z" }`.
  The two `-cloud` manifests point at their app's file. The source
  `cloud.mcp.json` stays the one place the address is written.
- **Changed contracts:** the built plugin's files (above); studio-skills
  `cloud-connection.mjs` exports `cloudConnectionFiles` and the three file
  names instead of `cloudConnection`. The `Renku-Plugin-Version` header and
  Renku Cloud are unchanged; no studio code changes.
- **One more notice, once.** Releasing this changes `claude.mcp.json` from the
  v0.5.0 form, so that release gets the notice too. Releases after it change
  only the manifests, the version file and `codex.mcp.json`.
- **Not known yet:** whether claude.ai counts a changed
  `renku-plugin-version.json` or `codex.mcp.json` as an executable setting.
  Past releases that changed only manifests and Markdown got no notice; no
  release has changed a data file alone. That is the open question below.
- **Kept unchanged:** the sign-in, the header, Renku Cloud, the release
  commands, every skill.

## Summary

Keep Claude Code's connection file identical across releases, so claude.ai
does not flag every release, while both apps still send the plugin version.

## Context

- Plan 0267 and ADR 0144 (the version header and the notices).
- studio-skills `scripts/cloud-connection.mjs`, `scripts/build-cloud-plugin.mjs`,
  `.claude-plugin-cloud/plugin.json`, `.codex-plugin-cloud/plugin.json`,
  `scripts/cloud-evals/cloud-plugin.mjs`, `docs/renku-plugins.md`.
- Claude Code MCP docs: a plugin's `headersHelper` runs in the plugin's
  folder, and folder trust gates helpers only for project `.mcp.json` and
  local-scope servers.

## Architecture Shape Gate

- **Owner:** studio-skills' build (`scripts/cloud-connection.mjs`), which
  already owns the built connection.
- **Public entrypoint:** `cloudConnectionFiles(source, version)`, a pure
  function returning each built file by name; constants
  `CLAUDE_CONNECTION_FILE`, `CODEX_CONNECTION_FILE`, `PLUGIN_VERSION_FILE`,
  `PLUGIN_VERSION_HEADER`.
- **Callers:** `build-cloud-plugin.mjs` writes each file;
  `cloud-evals/cloud-plugin.mjs` rewrites the address in both connection
  files; `cloud-plugin.test.mjs` checks each manifest names its app's file.
- **Forbidden:** the version inside `claude.mcp.json`; a per-OS or per-shell
  `headersHelper`; any change to Renku Cloud or the skills.
- **Stop if:** a check shows a header missing or a new sign-in in either app,
  or claude.ai still flags a release that changed only the version file.

## Contracts

| File (built plugin) | Read by | Contents |
|---|---|---|
| `claude.mcp.json` | Claude Code (`.claude-plugin/plugin.json` → `mcpServers`) | `{ "mcpServers": { "renku": { "type": "http", "url": "https://app.gorenku.com/mcp", "headersHelper": "cat renku-plugin-version.json" } } }` |
| `codex.mcp.json` | Codex (`.codex-plugin/plugin.json` → `mcpServers`) | the same server with `"http_headers": { "Renku-Plugin-Version": "X.Y.Z" }` |
| `renku-plugin-version.json` | Claude Code's `headersHelper` | `{ "Renku-Plugin-Version": "X.Y.Z" }` |

## Implementation Slices

1. **Build (done, 2026-11-21).** `cloud-connection.mjs`, its test, the build,
   both `-cloud` manifests, the eval copy, `cloud-plugin.test.mjs`, studio-skills
   `docs/renku-plugins.md`, ADR 0144.
2. **Local checks (done).** `pnpm test` (156 and 22 pass); the header test
   with the built plugin in both apps' own CLIs: 0.5.0 → 0.5.1 sent with the
   old token, one sign-in each; the helper also ran from `--plugin-dir` with
   the session started in another folder.
3. **Release and deploy (done, 2026-11-21).** studio-skills `ebab046`, then
   `pnpm release` → v0.5.1 (`c58147c`), published to
   `GoRenku/renku-cloud-plugin` (`c596c39`) with `claude.mcp.json`,
   `codex.mcp.json` and `renku-plugin-version.json` and without
   `cloud.mcp.json`. `pnpm deploy:cloud` → version `4c2a95a8`, bundle
   v0.5.1, nothing required.
4. **The claude.ai check (chosen: at the next release).** v0.5.1 itself
   changes Claude's connection file, so its sync on claude.ai is expected to
   carry the notice once more. Check for updates on claude.ai was skipped
   (the built-in browser was signed out). The next release after v0.5.1
   changes only the manifests, the version file and `codex.mcp.json`; Check
   for updates then shows whether the notice is gone.

## Completion Checklist

- [x] `claude.mcp.json` is the same for every version (tested).
- [x] Both apps send the version with the old sign-in (header test).
- [x] studio-skills tests pass; docs and ADR 0144 updated.
- [ ] claude.ai: the release after v0.5.1 gets no notice.
- [x] v0.5.1 released and deployed.
- [ ] The account copy sends 0.5.1 (after the next Check for updates).
- [x] `git diff --stat` reviewed in studio-skills; no formatting churn.
