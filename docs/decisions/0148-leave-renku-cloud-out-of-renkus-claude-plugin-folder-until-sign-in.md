# 0148 Leave Renku Cloud Out Of Renku's Claude Plugin Folder Until Sign-In

Date: 2026-12-07

Status: accepted

Implemented by [plan 0272](../../plans/active/0272-quiet-claude-and-move-earlier-installs.md).
Updates [ADR 0110](0110-manage-claude-marketplace-checkout.md) and
[ADR 0145](0145-one-renku-plugin.md).

## Context

The one Renku plugin (ADR 0145) names the `renku-cloud` connection for
Claude, and Claude starts every connection a plugin names. Checked with the
real `claude` on 2026-12-07:

- **With nothing switched off, Claude asks people who use only their computer
  to sign in.** A session starts with `plugin:renku:renku-cloud` waiting for a
  sign-in. Asked "Show me my Renku projects" about films on the computer, the
  agent told the person to sign in to Renku Cloud under `/mcp`. Claude's own
  instruction to the agent and the skill both say to stay quiet, and neither
  holds.
- **Claude has no per-connection switch that works for every project without
  editing a settings file.** The `/mcp` switch is recorded for one project
  only. `deniedMcpServers` hides a connection, but only from a Claude settings
  file.
- **Claude loads a plugin from a local-folder marketplace in place, at every
  session start.** A change to that folder is read by the next session, with
  no Claude command run (Claude Code docs, "In-place and copied plugins").
  With the `renku-cloud` entry taken out of the folder's connection file,
  Claude lists no Renku connection, the plugin stays enabled and
  `claude plugin validate` passes. With the entry put back, the connection is
  back.

Renku already owns the folder Claude's `renku` marketplace points at (ADR
0110).

## Decision

- **Two folders.** Renku keeps a clean clone of `GoRenku/renku-plugin` in
  `<install folder>/plugins/claude/source`, and builds
  `<install folder>/plugins/claude/renku`, the folder Claude reads, from it.
  Setup updates the clone and never edits it. The built folder holds the
  marketplace file and the plugin, equal to the published ones except for the
  connection file.
- **Renku Cloud stays out until sign-in.** The built folder's connection file
  has no `renku-cloud` entry until the person runs `renku cloud sign-in`, which
  puts the entry in before Claude's sign-in opens. `renku cloud sign-out`
  takes it out after Claude's sign-out. Setup keeps the entry in when the
  folder already has it, or when `claude mcp get plugin:renku:renku-cloud`
  reports it connected.
- **Renku never reads or writes a Claude settings file.** Claude's settings
  change only through Claude's own `claude plugin` and `claude mcp` commands.
- **Setup moves the earlier plugin source once.** Renku v0.1.37 pointed Codex
  and Renku's Claude folder at `GoRenku/studio-skills`. Setup moves exactly
  that source to `GoRenku/renku-plugin` in both apps, and says "Moved Renku's
  plugin to its new source." The address is named in one file,
  `distribution/earlier-plugin-source.mjs`. The earlier Claude clone is
  replaced only when it has no local changes and no commits of its own.
- **Setup takes over the published marketplace in Claude.** When Claude's
  `renku` marketplace points at `GoRenku/renku-plugin` on GitHub, because the
  person added Renku Cloud first, setup replaces it with Renku's folder
  through `claude plugin marketplace remove` and `add`. Any other source is
  refused and kept, as before.

## Alternatives Considered

- **A `deniedMcpServers` entry in the person's Claude settings file.** It
  hides the connection everywhere. Rejected by the maintainer: a mistake in
  that file could damage a person's Claude setup, and Renku does not edit an
  app's settings files.
- **Doing nothing.** Tested on 2026-12-07: the agent asks for a sign-in on
  ordinary questions about films on the computer.
- **Plugin options** (`userConfig` and `claude plugin configure`). They
  substitute values into a connection, but cannot remove one.

## Consequences

- People who use only Renku on their computer are never asked to sign in to
  Renku Cloud in Claude, as already in Codex.
- On a computer with Renku, the folder Claude reads differs from the
  published plugin by that one entry. Its name, version and skills are the
  same. It is still one plugin, `renku@renku`.
- A Claude session that is open when the folder changes keeps what it loaded;
  the next session reads the new folder. On Windows, an open session can stop
  setup from replacing the folder: setup then keeps the earlier folder and
  fails with `INSTALL013`, saying to close Claude and run
  `renku update skills`.
- A plugin added on claude.ai or on the Claude desktop app's Plugins page,
  with no Renku on the computer, carries the connection as published, so
  Connect keeps working there.
- Removing Renku from a computer includes removing both folders under
  `<install folder>/plugins/claude`, after removing the plugin and its
  marketplace in Claude.
