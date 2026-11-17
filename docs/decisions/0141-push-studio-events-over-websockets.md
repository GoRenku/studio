# 0141 Push Studio Events Over WebSockets

Date: 2026-11-17

Status: accepted (built by plan 0264 and checked in Wrangler's local runtime;
the idle-cost measurement on Cloudflare runs after the deploy)

Implemented by plan 0264. Details:
[Studio coordination events](../architecture/reference/studio-coordination-events.md)
and [cloud edition](../architecture/cloud-edition.md).

## Context

Every open Studio tab asked its server for new events every 2 seconds and
posted a heartbeat every 60 seconds, whether or not anything happened. In
Renku Cloud each poll was a Worker request plus an AccountObject request, and
each heartbeat also wrote a row: about 1.34 million requests and 43,200 row
writes a month for one tab left open, about $0.70 (estimated from Cloudflare's
published prices). Measured on 16 November, one person's tab produced 31,710
Worker requests and 22,898 AccountObject requests in a day, while the
AccountObject was active for only 188 seconds.

Tab presence lived in the event log as heartbeat rows, so the log grew by
about 1,440 rows per tab per day, every read of the current tab replayed the
log, and trimming the log could drop the record of which tab the person used
last.

## Decision

- **One WebSocket per tab.** A Studio tab opens
  `/studio-api/studio/connection` with its Studio API token and browser
  session, sends `studio.connection.open` with its cursor and presence, and
  receives `studio.connection.events`: the catch-up after its cursor, then
  each event as it is appended. Both editions use the same protocol, client
  and Core handler. The poll route and the presence routes are removed.
- **Presence is state, not events.** One `StudioBrowserSession` per tab, read
  through `AccountStateStore.studioBrowserSessions`, written only when the tab
  reports a change or its connection opens or closes. The event types
  `studio.browserSessionActive` and `studio.focusChanged` are removed;
  `studio.focusRequestApplied` marks a focus request applied. The current-tab
  rule is unchanged (engaged above visible above hidden, then the last
  engagement); reconnects never move engagement, a lost connection stays live
  for 2 minutes, a goodbye on page hide ends presence at once, and a page that
  loads in the background is not engagement.
- **Cloud: hibernating Durable Object WebSockets.** The front door checks the
  upgrade, origin, session and membership and hands the connection to the
  account's AccountObject, which accepts it with `ctx.acceptWebSocket`. The
  runtime answers `ping` while the object sleeps. Appended events are pushed
  to the open sockets. An alarm every 10 minutes while tabs are connected
  renews each connection 50 to 70 minutes after it opened, so sign-in and
  membership are checked again, and closes silent ones.
- **Local: the same connection on the Studio server's port**, through `ws`,
  with presence in `studio-browser-sessions.json` for the CLI to read and the
  event log followed once a second while a tab is connected.
- **Refusals are close codes.** A browser cannot read a refused upgrade, so
  the server accepts it and closes at once: `4401` signed out, `4403` not a
  member, `1013` membership check unavailable, `4429` too many connections.
  Only `4401` and `4403` reload the page.
- **Guards.** A message over 16 KiB or more than 120 messages a minute closes
  the connection with `1008`; an account or local server accepts at most 50
  connections.
- **Reconnects are spread.** The first attempt after an unexpected close waits
  a random 0 to 10 seconds, later attempts back off with full jitter to 30
  seconds, and a banner appears after 5 failures. There is no polling
  fallback.
- **One clean start.** The event log is emptied once: the Cloud drops
  `studio_event` for `studio_event_log`, and local Studio starts a new
  `studio-event-log.jsonl`.

## Consequences

- A tab left open costs less than a cent a month in the Cloud (estimated):
  pings are free and the object sleeps between events. Changes reach tabs as
  they happen instead of up to 2 seconds later.
- WorkOS membership checks happen per connection and renewal instead of per
  poll cache miss, and a mass disconnect becomes a spread-out trickle.
- Anything that keeps the AccountObject awake would bill it continuously
  (about $4 per account a month, estimated); timers outside command runs are
  not allowed there.
- Deploys rely on Cloudflare's default deferred Durable Object code update:
  a sleeping AccountObject adopts new code and keeps its tabs connected.
