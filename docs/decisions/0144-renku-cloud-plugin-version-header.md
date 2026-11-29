# 0144 Renku Cloud Plugin Version Header

Date: 2026-11-20

Status: accepted

Updated by [ADR 0145](0145-one-renku-plugin.md): the version header now comes from the one Renku plugin.
Updated by [plan 0270](../../plans/active/0270-find-films-in-both-places.md): without a version, the agent compares the version the skills name.

Implemented by plan 0267; the connection files split per app by plan 0268.
Applies [ADR 0140](0140-run-renku-cloud-on-durable-objects.md) to the Renku
Cloud plugin's updates.

## Context

People with the `renku-cloud` plugin were not told when a new release was
out. Each AI app keeps its own copy of the plugin's marketplace, and a release
reaches a person only after they act in their app: Check for updates on
claude.ai, or quitting and reopening the ChatGPT app. Some Renku Cloud changes
also stop older skills from working, such as a renamed command or a changed
answer the skills read; people on those plugins need to update before they go
on.

Renku Cloud could not tell which plugin a session came from. A test on
2026-11-19 (plan 0267, Header Test) showed what a connection file can carry
across a release without a new sign-in:

- a fixed `headers` value makes Claude Code ask for a new sign-in after each
  release, and Codex never reads `headers`;
- a changed address makes both apps ask for a new sign-in;
- `http_headers` (read only by Codex) and `headersHelper` (read only by
  Claude Code) both keep the saved sign-in.

## Decision

- **The plugin sends its version.** studio-skills' build writes one
  connection file per app from the source `cloud.mcp.json`: Codex's
  `codex.mcp.json` carries the version in `http_headers`, and Claude Code's
  `claude.mcp.json` has `headersHelper: cat renku-plugin-version.json`, which
  prints a version file the build writes in the plugin's folder. Every
  request to `/mcp` carries `Renku-Plugin-Version: X.Y.Z`. The address does
  not change, and `claude.mcp.json` is the same in every release: claude.ai
  records an "executable files or settings changed" notice (and an
  organization may hold the release for approval) whenever a release changes
  a plugin's MCP settings.
- **Two notices, first in the instructions.** `packages/cloud` compares the
  header with the latest release and the required release, and the MCP
  server's instructions start with the notice:
  - older than the required release: a strong notice; the agent says Renku
    may fail or give wrong results, gives the update steps, and asks before
    any Renku work. Every `renku_command` result carries it in
    `pluginUpdate`. Commands keep running: a Claude update can take up to
    about 80 minutes to arrive, and a wrong mark must cost a warning, not an
    outage;
  - older than the latest release: a short notice the agent mentions once;
  - no version: the agent checks the version itself. Claude's apps reach
    Renku Cloud through a claude.ai connector, which carries only its address,
    the sign-in and fixed headers a person types in, so it never sends the
    version. Every skill's Where Renku Runs section ends with the plugin
    version it ships in, written by the release. Once the agent has read a
    skill, it compares that version with the required and latest releases
    and says what the notices above say; a skill that names no version is
    older than the latest. Before it has read a skill, it says nothing;
  - otherwise nothing.
- **Steps for the session's app.** The notice carries the update steps for
  core's `RenkuAiApp` of the session (`codex` or `other`) and the website's
  `#update` link. The steps are written in `mcp-server-info.ts` and on the
  website, and change together. A Codex notice stays within the first 512
  characters of the instructions, which Codex's docs ask to keep
  self-contained.
- **Required releases are marked, not read from version numbers.**
  `pnpm release:<bump> -- --required` writes the new tag into studio-skills'
  `cloud-plugin-required-release.json`: the oldest release that still works
  with the Renku Cloud running now. Whether old skills still work does not
  follow from a version number's size. Before 1.0 most releases are minors, so
  reading the minor would make most releases look required; reading the major
  would miss every break that did not cost a major.
- **Renku Cloud learns both releases from its bundle.** Core's
  `SKILLS_RELEASE.json` record gains `latestRelease` (the newest release
  merged into the bundled commit) and `requiredRelease`; core validates both.
  The bundle fails with `CLOUD_PRODUCT_FILES_REQUIRED_RELEASE_INVALID` when
  the required release is not a release merged into that commit. Renku Cloud
  is deployed after each skills release.
- **The header never refuses a request.** An unreadable value is logged as
  `CLOUD_PLUGIN_VERSION_UNREADABLE` and counts as no version. Each new MCP
  session writes one log line with the version, the app and the notice, and
  no account or person.

## Consequences

- People on 0.5.0 and later hear about a newer plugin in their next session,
  and hear plainly when an update is required.
- Claude app sessions, and an install whose `headersHelper` prints nothing,
  connect without the header; the agent learns the version from the skills. Claude Code runs it in Git Bash, or in
  PowerShell without it; the single-quoted `echo` prints the same in both.
- A required release is cut with `--required` before the Renku Cloud change
  that needs it is deployed.
- The update steps exist in two places that must change together.
