# 0145 One Renku Plugin

Date: 2026-11-27

Status: accepted

Updated by [ADR 0148](0148-leave-renku-cloud-out-of-renkus-claude-plugin-folder-until-sign-in.md): on a computer with Renku, Claude's `renku-cloud` connection stays out of the folder Claude reads until `renku cloud sign-in`.

Implemented by [plan 0269](../../plans/active/0269-one-renku-plugin.md).
Updates [ADR 0078](0078-use-independent-releases-and-codex-marketplace.md),
[ADR 0106](0106-install-codex-plugin-and-route-generation-review.md),
[ADR 0110](0110-manage-claude-marketplace-checkout.md) and
[ADR 0144](0144-renku-cloud-plugin-version-header.md).

## Context

Renku shipped two plugins with the same skills: `renku` for Renku on the
computer and `renku-cloud` for Renku Cloud. With both installed, every skill
showed twice, so moving between the computer and Renku Cloud meant removing one
plugin and adding the other, and nobody could work with both. Each had its own
marketplace (`GoRenku/studio-skills` and `GoRenku/renku-cloud-plugin`) and its
own skill names (`/renku:` and `/renku-cloud:`).

Checked on 2026-11-27:

- **Claude.** A plugin's skills load whether or not its connector is
  connected. The same plugin name from two origins loads once. Claude Code
  names a connection that needs sign-in once.
- **Codex.**
  - Two plugins with the same skills list them twice.
  - Codex warns at every new thread about a connection that is switched on
    but can't start, or that nobody signed in to.
  - A plugin connection shipped with `"enabled": false` stays off.
    `[plugins."<plugin>@<marketplace>".mcp_servers.<server>] enabled`,
    written through Codex's own `config/value/write` request, turns it on.
    A running Codex picks that up at its next thread.

## Decision

- **One plugin, `renku@renku`, from one marketplace, `GoRenku/renku-plugin`**
  (the generated repository, renamed from `GoRenku/renku-cloud-plugin`).
  Renku's setup, claude.ai, the ChatGPT app and both terminals add the same
  plugin. `GoRenku/studio-skills` is only the source.
- **Connections.** Both apps get `renku-cloud`, the Renku Cloud address, with
  the version header of ADR 0144. Codex also gets `renku`, which runs `renku
  studio mcp` for the review panels and ships switched off. Claude gets no
  local connection.
- **The skills decide where Renku runs.** Renku Cloud is available when its
  tools are present, and the computer when `renku` runs. With both, the agent
  lists the films in each place with `renku project list` and works where the
  film the person names lives, and otherwise asks which film. Renku Cloud's
  MCP instructions carry the same rule, so a question that opens no skill
  still checks both places (plan 0270). While working on the computer, the
  agent doesn't bring up Renku Cloud unless the person asks for it.
- **Codex stays quiet.** Renku's setup switches `renku` on, and switches
  `renku-cloud` off unless Codex already holds a Renku Cloud sign-in. It
  writes only switches that aren't set yet, through Codex's own settings
  request. Claude's connection stays on: Claude Code names it once, and
  switching it off would break Connect on claude.ai.
- **`renku cloud sign-in` and `sign-out` reach the AI apps.** They hand off
  to the installed product's `distribution/renku-cloud-connection.mjs`. On
  sign-in it switches `renku-cloud` on in Codex and opens Codex's and Claude
  Code's sign-in. On sign-out it signs both apps out and switches the
  connection off.
- **Renku goes into Anthropic's directory,** so Claude users find it without
  adding a marketplace and get new versions automatically. Codex stays on its
  Git marketplace: OpenAI's directory takes one connected server per public
  plugin, and local servers only from allowlisted partners.

## Consequences

- People never install or remove a plugin to switch between the computer and
  Renku Cloud, or to use both.
- A person who uses only Renku on the computer sees Claude Code's sign-in
  notice for `renku-cloud` once, and nothing in Codex.
- Today's Renku Cloud invitees move once: add Renku, remove Renku Cloud and
  sign in again. The release is marked required, so Renku Cloud's version
  notice tells them; no runtime code recognizes the old plugin.
- Setup writes to the person's Codex settings through Codex itself. Removing
  Renku from a computer includes deleting the local connection's switch.
