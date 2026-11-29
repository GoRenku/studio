# 0264 Push Studio Events Over WebSockets

Status: complete 2026-11-17 (commit ab3c90ea, deployed and measured on Renku Cloud)
Date: 2026-11-17

## Review Attention

- **Beyond the literal request (necessary):** tab presence moves out of the
  Studio event log into one durable presence record per browser session,
  written only when a tab's project, selection or engagement changes.
  Without this, every tab still writes a heartbeat row every minute, and
  trimming the log can delete the record of which tab the person used last
  (see Presence: the slice 0 trim has exactly this flaw).
- **Wrong-project guard (necessary):** which tab counts as "current" must not
  change because of reconnects, deploys, hourly renewals or network blips.
  Engagement time survives reconnects, and a dropped connection keeps its
  tab live for the same 2 minutes as today. Parity scenario tests are
  written against today's code first and must pass unchanged afterwards.
- **Behavior changes (improvements, called out):** closing a tab ends its
  presence at once instead of after 2 minutes; a tab that loads in the
  background (browser restore, background reload) no longer claims
  "current" by reporting its focus on load.
- **New route:** `GET /studio-api/studio/connection` (WebSocket upgrade), in
  both editions.
- **Removed routes:** `GET /studio-api/studio/events` (the 2 s poll),
  `POST /studio-api/studio/events/browser-sessions/active` and
  `POST /studio-api/studio/events/focus-changes`. Their work moves onto the
  connection.
- **Changed contracts:** event types `studio.browserSessionActive` and
  `studio.focusChanged` are removed; `studio.focusRequestApplied` is added.
  `AccountStateStore` gains `studioBrowserSessions` (read-only presence).
  New Core client contract for connection messages.
- **New Cloud behavior:** the AccountObject accepts hibernating WebSockets,
  answers `ping` without waking, and runs an alarm every 10 minutes only
  while tabs are connected. It closes each connection at its own renewal
  time, a random 50 to 70 minutes after it opened, so the tab reconnects and
  sign-in and membership are checked again; it also closes silent sockets.
- **Deploys:** the plan relies on Cloudflare's default Durable Object code
  update strategy (`deferred`, `max_delay` 300 s, documented). A sleeping
  AccountObject adopts new code on its next event and keeps its WebSockets.
  Only an object still active 300 s after a deploy, a Cloudflare runtime
  update, or a deploy with `--durable-objects-code-update-mode immediate`
  drops its tabs. Deploys never pass `immediate`.
- **Reconnect spreading:** every reconnect after an unexpected close waits a
  random 0 to 10 s first, then backs off with full jitter up to 30 s, so a
  mass disconnect becomes a spread-out trickle.
- **Refusals as close codes, no extra check (changed after the operating
  limits analysis):** the front door answers a refused upgrade by
  accepting it and closing at once with a code that says why: `4401`
  signed out, `4403` not a member, `1013` membership check unavailable
  (WorkOS), `4429` too many connections. Studio needs no follow-up request,
  so a failed attempt never costs a second WorkOS call, and only `4401` and
  `4403` reload the page, so a WorkOS outage cannot turn into a reload
  storm.
- **Connection guards (added after the operating limits analysis, which
  found no per-account limits anywhere):** a client message larger than
  16 KiB, or more than 120 messages a minute on one connection, closes the
  connection with `1008`; a 51st connection for one account (Cloud) or one
  local server is refused with `4429`. Presence messages come from user
  actions, so real tabs stay far below these.
- **Destructive, one-way (approved 2026-11-17):** each account's Studio event log
  is emptied once at cutover (Cloud: table `studio_event` dropped, new table
  `studio_event_log`; local: `studio-events` file replaced by a new file).
  The log holds only short-lived coordination messages.
- **New dependency (approved 2026-11-17):** `ws` as a direct dependency of
  `packages/studio` for the local server's WebSocket endpoint (already in the
  lockfile at 8.21.0 as a transitive dependency of other tools;
  `@hono/node-server` 2.0.1 imports it for `upgradeWebSocket`).
- **No polling fallback (approved 2026-11-17):** a network that blocks WebSockets gets a clear
  Studio banner after repeated failures, not a second transport.
- **Browser-test repairs found while verifying (outside the plan, needed to
  run the checks):** the local Playwright fixtures created Projects without
  installing Core's host, which every local browser test has failed on since
  plan 0261; `e2e/fixtures/studio-e2e-test.ts` now installs the local host,
  and the fixture's cleanup no longer writes a fake tab event.
- **Kept unchanged:** `renku studio current` output, focus requests from the
  CLI, generation preview delivery rules, waiting previews, focus-failure
  and previews-shown reports (still HTTP), the Codex panels' own polling,
  the event log trimming from this plan's slice 0.
- **Cloudflare plan:** the account is on Workers Paid (the deployed
  `renku-front-door` runs with `cpu_ms: 30000`; the Free plan caps CPU at
  10 ms). Cloudflare documents WebSockets as supported on all plans and
  hibernating Durable Object WebSockets need no upgrade. Checked 2026-11-17.
- **Assumption that drives cost:** Cloudflare bills no duration while a
  hibernating object sleeps and does not charge for `setWebSocketAutoResponse`
  replies (documented on the Durable Objects pricing page, 2026-11-17).
  Slice 6 measures it after deploy.

## Summary

Every open Studio tab polls `GET /studio-api/studio/events` every 2 seconds
and posts a heartbeat every 60 seconds, whether or not anything happened and
whether or not anyone is looking. In the Cloud each poll is a Worker request
plus an AccountObject request, and each heartbeat also writes a row. One tab
left open costs about $0.70 a month (estimate, from Cloudflare's published
prices: 1.34M Worker requests, 1.34M Durable Object requests, 43,200 row
writes).

The outcome: each tab holds one WebSocket to its server. The server pushes
events the moment they are appended and learns tab presence from the
connection. A connected tab that nobody touches sends only `ping` frames that
the Durable Object runtime answers while the object sleeps; the estimated
cost of a forgotten tab drops below $0.01 a month.

Slices 0 and 0a (built 2026-11-17, uncommitted): the Cloud event log trims
itself when an append takes it past 2,500 events, and trimming in both
editions keeps what the current-tab rule reads (Core
`selectRetainedStudioEvents`); see Presence.

## Context

- `docs/architecture/reference/studio-coordination-events.md`: the event
  store, presence rules, delivery and the Current Studio command.
- `docs/architecture/cloud-edition.md`: AccountObject, account state, front
  door.
- `docs/decisions/0140-run-renku-cloud-on-durable-objects.md`.
- `plans/active/0261-renku-cloud-without-containers.md` (built; not edited).
- Code today: `packages/studio/src/app/use-studio-coordination.ts` (poll and
  heartbeat), `packages/studio/server/routes/studio-events.ts`,
  `packages/core/src/server/studio-coordination/` (`current-projection.ts`,
  `browser-session-activity.ts`, `generation-preview-requests.ts`,
  `service.ts`, `events.ts`), `packages/cloud/src/account-object/`,
  `packages/cloud/src/account-state/`, `packages/cloud/src/routes/`.
- Renku Cloud operating limits analysis, 2026-11-17
  (https://claude.ai/artifact/2Cy5i4b34UockwEEpQqznQ). Measured on
  2026-11-16: the AccountObject answered 22,898 requests and was active for
  188 s, which confirms that an idle, hibernation-eligible object is not
  billed between requests. This plan follows it on three points: refusals as
  close codes, the connection guards, and no extra WorkOS call per failed
  attempt. Its other findings (per-account rate limits, WorkOS caching,
  Codex panel polling, storage growth) belong to a separate plan.
- Cloudflare docs read 2026-11-17: Durable Objects pricing (20:1 incoming
  message ratio, outgoing free, auto-responses free, no duration while
  hibernatable), Durable Objects WebSocket best practices (hibernation API,
  attachments up to 16 KiB), Workers limits, Network WebSockets (all plans;
  idle connections are closed, client heartbeat recommended).

### Terms

| Term | Meaning |
|---|---|
| Studio connection | The one WebSocket a Studio tab keeps open to its Studio server (local server or the account's AccountObject). |
| Browser session | A Studio tab, identified by `browserSessionId` (kept in `sessionStorage`), as today. |
| Presence | What the server knows about a connected browser session now: project, focus, engagement and when it was last engaged. State, not history. |
| Engagement | `focused` (window has focus), `visible` (shown, not focused) or `hidden`. |
| Hibernation | The Durable Object is evicted from memory while its WebSockets stay open; the next message, close or alarm recreates it. |

## Design

### Connection protocol (both editions)

1. Studio opens
   `GET /studio-api/studio/connection?token=<Studio API token>&browserSessionId=<id>`
   as a WebSocket; the browser session tags the connection, and a
   connection without one is closed with `1008`. Browsers cannot set headers on a WebSocket, so the token
   that POSTs send as `X-Renku-Studio-Token` goes in the query. Both
   editions check it. In the Cloud the front door first checks the session
   cookie, membership and `Origin` (required, and equal to the page's
   origin) before the AccountObject sees the upgrade.
2. Studio sends `studio.connection.open`:
   `{ type, after?: cursor, engaged, presence: { projectRef?, focus, engagement } }`.
   An open without `after` (a new page) gets an empty catch-up with
   `resetCursor: true`: the tab starts from the end of the log.
3. The server, in one uninterrupted step, reads the events after `after`,
   sends them as `studio.connection.events`
   `{ type, events, nextCursor, resetCursor, warnings }`, saves the
   presence and from then on sends each appended event as another
   `studio.connection.events` message with one event. Local and Cloud both
   serialize this step (Node event loop; Durable Object input gate), so no
   event falls between catch-up and live delivery.
4. Studio sends `studio.connection.presence`
   `{ type, presence, engaged, appliedRequestId? }` when its selection,
   project, window focus or visibility changes; `engaged` is true when the
   change is an engagement under the Presence rules. With
   `appliedRequestId` the server also appends `studio.focusRequestApplied`.
   On `pagehide` Studio sends `studio.connection.close` before the socket
   closes.
5. Every 30 s Studio sends the text frame `ping`; the server answers `pong`.
   Cloud answers through `setWebSocketAutoResponse` without waking the
   object. Browsers slow timers in background tabs to about once a minute,
   which stays inside Cloudflare's idle timeout.
6. Close codes. A browser cannot read the HTTP status of a refused
   handshake, so every refusal Studio must act on is sent as a close code:
   the server accepts the upgrade and closes it at once.

   | Code | Sent when | Studio does |
   |---|---|---|
   | `4401` | No valid session cookie or Studio API token, or the session ended | reloads the page (sign-in, or a fresh token, as for `STUDIO_SERVER021` today) |
   | `4403` | Signed in but not a member (`FRONT_DOOR_NOT_INVITED`) | reloads the page, which shows the existing "not a member" page |
   | `4408` | Connection renewal (see Cloud mechanics) | reconnects at once |
   | `4429` | The account (Cloud) or local server already has 50 connections | waits a random 4 to 6 minutes, then tries again |
   | `1013` | The membership check could not get an answer (`FRONT_DOOR_MEMBERSHIP_CHECK_FAILED`) | backs off on the schedule below |
   | `1008` | The tab broke the message limits | backs off on the schedule below |

   A mismatched `Origin` or a missing `Upgrade: websocket` header gets a
   plain HTTP 403 or 426: a real Studio tab never sends those.
7. Reconnect schedule after any close not handled above (deploy reset,
   network loss, `1013`, `1008`, server error). Attempt 1 waits a random
   time between 0 and 10 s. Attempt n > 1 waits a random time between 0 and
   min(30 s, 2^n s) ("full jitter"). A `4408` renewal reconnects at once,
   because only that one tab is renewing. The browser's `online` event or
   the tab becoming visible starts one attempt early, but only when the
   last attempt was more than 10 s ago. Each attempt sends the cursor.
   After 5 failed attempts in a row Studio shows the banner "Studio can't
   get live updates on this network. Reload to try again." and keeps
   trying at the 30 s cap.
   Why this matters: after a mass disconnect, every tab of every account
   reconnects through the front door. Each account's tabs reach only their
   own AccountObject, but the front door's membership check calls WorkOS
   whenever its per-isolate five-minute cache is empty, as it is after a
   Worker deploy. The 0 to 10 s spread turns N tabs into about N/10
   connects and WorkOS calls per second instead of N at once. (Today's
   polling already makes that burst after every deploy, within 2 s.)

### Presence

What depends on it. Most agent commands work on the account's current
Project (`renku project open/select`, or `--project`), never on a tab.
Presence decides only: `renku studio current` (skills read it to learn what
the person is looking at), whether a generation preview is `delivered` or
`waiting`, which Project object answers `studio/events/current`, and
`studio.running` in the Cloud. Those answers must not change.

Today's rule, kept exactly (`current-projection.ts`): among live tabs, a tab
that has ever been engaged ranks above one that was only visible, which
ranks above one that was only hidden; engaged tabs are ordered by when they
were last engaged; ties go to the latest activity. A tab is engaged when its
window gains focus, when it becomes visible in a focused window, when the
person changes its project or selection, or when it applies an agent's
focus request. A tab is live for 2 minutes after its last sign of life.

The presence record. One row per browser session,
`StudioBrowserSession { browserSessionId, projectRef?, focus, engagement,
engagedAt | null, lastActivityAt, connection: 'open' | 'lost' | 'ended',
closedAt | null }` (`lost`: the connection went away without a goodbye;
`ended`: the tab said goodbye), written only when the tab reports a change, when its
connection opens or closes, or when the server finds it dead. Never on a
ping.

- **Reconnects never move engagement.** `studio.connection.open` restores the
  row by `browserSessionId` and keeps `engagedAt` unless the open says
  `engaged`. The client says `engaged` only on the first open after the page
  loaded in a focused window, or when the person used the tab while it was
  disconnected (that report travels with the open); a reconnect alone never
  does. Deploys, hourly
  renewals, Wi-Fi drops and laptop wake therefore cannot reorder tabs.
- **Grace window, as today.** A tab whose connection closed without saying
  goodbye stays live for 2 minutes from `closedAt`. The server sets
  `closedAt` in its close handler, or, for a socket that vanished without one
  (forced update), when it first finds the socket missing. A socket that is
  still open but has not pinged for 3 minutes is closed and gets the same
  grace window.
- **Goodbye ends presence at once.** On `pagehide` the tab sends
  `studio.connection.close` (best effort). The row becomes not live
  immediately. A reload is the same browser session (`sessionStorage`), so it
  reconnects and the row comes back with its `engagedAt`.
- **Loading is not engaging.** A tab that opens while hidden or unfocused
  (browser restore, background reload) keeps `engagedAt` null or its
  restored value. Today such a tab reports its focus on load and is ranked
  as freshly engaged.
- **Rows are cleaned up** 24 hours after `closedAt`, by the Cloud alarm and
  at local server start.

Where it lives.

- Local: the Studio server keeps the rows in memory and writes them whole
  into `studio-browser-sessions.json` in the Renku state folder on every
  change, with its `serverInstanceId`, so the CLI process reads them. A file
  of its own, not a field of `studio-runtime.json`, so presence writes never
  race the runtime descriptor's heartbeat. When the runtime descriptor of
  that server instance is no longer usable (or another server took its
  place), the reader counts its open rows as lost from the last heartbeat.
- Cloud: table `studio_browser_session` in the AccountObject's SQLite. Each
  WebSocket is tagged with its `browserSessionId`, so the live check is
  `getWebSockets(id)` plus `getWebSocketAutoResponseTimestamp`, with no wake
  needed for pings. A ProjectObject reads presence over RPC through
  `AccountStateClient`.

Parity. Before any presence code changes, `current-projection` scenario
tests are written against today's event-replay code (slice 1a). The same
scenarios, expressed as presence changes, must give the same answers after
the change, except the two improvements listed in Review Attention, which
get their own tests:

| Scenario | Expected current tab |
|---|---|
| Two tabs in one window, person switches from A (Project X) to B (Project Y) | B |
| Two windows side by side, person clicked B last, then moved to Codex | B |
| A is current; both tabs reconnect after a deploy, B first | A |
| A is current; A's network drops for 40 s | A, during and after |
| A is current; A's network drops for 3 minutes | B after 2 minutes, A again once A reconnects |
| A is current; A runs its hourly renewal | A |
| A is current; person closes A | B at once (today: after 2 minutes) |
| A is current; B reloads in the background | A (today: B) |
| Browser restores A and B after a restart; person looks at B | B |
| A last engaged on the Project Library, B on Project Y | none (Project Library is current), as today |
| Agent focus request: every tab moves to it, as today | the requested Project |

Slice 0a retention (built). Until presence moves out of the log, trimming
keeps what the current-tab rule reads: Core `selectRetainedStudioEvents` in
`packages/core/src/server/studio-coordination/event-retention.ts` keeps the
newest 2,000 events plus, for every browser session active within 24 hours,
the report its focus comes from and its latest activity, plus every
generation preview request not yet shown. Both `compact()` implementations
(local file and Cloud table) delete only what it does not keep. The focus
and activity rules it reads live in `browser-session-activity.ts`, shared
with `current-projection.ts`. When presence leaves the log in slice 1, the
presence part of the rule goes with it.

- **Duplicated tabs** share one browser session (`sessionStorage` is copied);
  the session's presence ends or is lost only when its last connection
  closes.
- **Presence reports are throttled** in the client to one every 500 ms, the
  latest state winning; a report that applies a focus request goes at once.

### Event log after cutover

Holds only messages: `studio.projectRefreshRequested`,
`studio.projectResourcesChanged`, `studio.focusRequested`,
`studio.focusRequestApplied`, `studio.focusRequestFailed`,
`studio.generationPreviewsRequested`, `studio.generationPreviewsShown`.
Trimming stays (local at server start, Cloud on append). Growth drops from
about 1,440 rows per tab per day to a few rows per agent action.

### Cloud mechanics

- Front door: `routes/studio-api.ts` gives an upgrade request on
  `/studio-api/studio/connection` to `routes/studio-connection.ts`, which
  requires `Upgrade: websocket` and a matching `Origin`, then forwards to
  the AccountObject. Each connect is one Worker request.
- AccountObject: `fetch` hands the upgrade to
  `account-object/studio-connections.ts`, which creates a `WebSocketPair`,
  calls `ctx.acceptWebSocket(server, [browserSessionId])` and stores
  `{ browserSessionId, connectedAt, renewAt, state }` as the socket's attachment, `state` being Core's connection state (opened, and the message count of the current minute)
  (presence itself is in `studio_browser_session`). `opened` turns true
  when the open message has been answered with catch-up; pushes go only to
  opened sockets, so an event appended between accept and open reaches the
  tab once, through catch-up. Its constructor calls
  `ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))`.
  `webSocketMessage`, `webSocketClose` and `webSocketError` delegate to the
  same module, which delegates protocol handling to Core.
- Push: `AccountObjectStudioEventLog` takes an `onAppended(event, cursor)`
  callback; the AccountObject passes one that sends to every socket.
  Outgoing messages are free.
- Renewal: each socket's attachment holds `renewAt`, a random time 50 to
  70 minutes after it opened. Randomizing it matters: tabs that reconnected
  together after a deploy would otherwise all renew in the same minute,
  every hour. When the first socket opens and no alarm is set, set one 10
  minutes later. `alarm()` closes sockets past their `renewAt` with `4408`,
  then reads presence, which closes sockets whose last ping is older than 3
  minutes with `1001` and sets `closedAt` on presence rows whose socket is
  gone, deletes rows closed more than 24 hours
  ago, and sets the next alarm 10 minutes later only if sockets remain.
  Membership removal therefore takes effect on the connection within about
  80 minutes (HTTP requests keep today's five-minute check; the connection
  carries only event notices).
- Deploys: no `code_update_strategy` is set, so Cloudflare's default
  `deferred` with `max_delay` 300 s applies (documented). An AccountObject
  that hibernates within 300 s of a deploy adopts the new code on its next
  event and its WebSockets stay connected (documented). One still active at
  300 s resets and its tabs reconnect on the schedule above.
- Nothing else in the AccountObject may keep it awake while idle: no
  `setTimeout`/`setInterval` outside a running command batch (true today:
  only `command-runs.ts` waits).

### Local mechanics

- `packages/studio/server/studio-connections.ts` attaches a `ws`
  `WebSocketServer` to the runtime's `http.Server` `upgrade` event and to the
  Vite dev server's `httpServer` (`pnpm dev:studio`, browser tests).
- Push: every event, whether the Studio server or renku on this computer
  wrote it, is sent by reading the log after each tab's cursor once a second
  while the tab is connected. This is a local file read, not network
  traffic, and one path instead of two.

### Cost (estimates from Cloudflare's published prices)

| One tab, one month | Polling today | WebSocket |
|---|---|---|
| Worker requests | 1,339,200 ($0.40) | ~1,500 reconnects ($0.0005) |
| Durable Object requests | 1,339,200 ($0.20) | ~1,500 + focus messages ÷ 20 + 4,320 alarms per account ($0.001) |
| Rows written | 43,200 ($0.04) | a few per agent action |
| Active time | ~840 GB-s ($0.01) | wakes only (~$0.0001) |
| **Total** | **≈ $0.70** | **< $0.01** |

The main cost risk is the AccountObject failing to hibernate. An always-awake
AccountObject bills about 324,000 GB-s a month (≈ $4 per account). Slice 6
measures it.

## Architecture Shape Gate

- **Core owns** the protocol and presence rules:
  - `packages/core/src/client/studio-connection.ts`: message types, close
    codes and `parseStudioConnectionClientMessage` (structured diagnostics,
    code prefix `STUDIO_CONNECTION`).
  - `packages/core/src/server/studio-coordination/browser-sessions.ts`
    (replaces `browser-session-activity.ts`): `StudioBrowserSession`,
    liveness and "most recently engaged" rules.
  - `packages/core/src/server/studio-coordination/connection-handler.ts`:
    `handleStudioConnectionOpen`, `handleStudioConnectionMessage`,
    `handleStudioConnectionClose`, written against a
    `StudioConnectionHost` interface
    (`send(message)`, `close(code)`, `savePresence(session)`,
    `removePresence()`). Edition-neutral; no WebSocket APIs.
  - `current-projection.ts` and `generation-preview-requests.ts` take
    presence as input instead of replaying presence events.
  - `account-state-store.ts`: `AccountStateStore.studioBrowserSessions:
    StudioBrowserSessions` with `list(): Promise<StudioBrowserSession[]>`.
- **Studio server (local edition)** owns only the Node transport:
  `server/studio-connections.ts` (accept, token check, ping time, file
  follow), `server/local-browser-session-store.ts` (presence in memory plus
  `studio-browser-sessions.json` through Core's writer).
  `routes/studio-events.ts` loses the poll and
  presence routes and stays a thin route file.
- **Cloud** owns only the Durable Object transport:
  `routes/studio-connection.ts` (front door), 
  `account-object/studio-connections.ts` (accept, handlers, alarm),
  `account-state/account-object-browser-sessions.ts` (the
  `studio_browser_session` table plus the socket live check), RPC
  `listStudioBrowserSessions` on the AccountObject and
  `AccountStateClient`.
- **Retention rule** (slice 0a, built): Core
  `studio-coordination/event-retention.ts`, used by both `compact()`
  implementations; the stores keep only the deletion mechanics.
- **Studio client**: `src/services/studio-connection.ts` (socket, ping,
  backoff, message parse via Core); `src/app/use-studio-coordination.ts`
  keeps applying events but loses its timers, cursor polling and presence
  POSTs; the banner is a small component under `src/app/` using local
  shadcn primitives.
- `index.ts` files only gain exports of the new public names.
- **Forbidden:** WebSocket APIs in Core; presence rules in the Studio
  server, Cloud or React; a polling path kept beside the connection; Hono's
  Cloudflare `upgradeWebSocket` in the AccountObject (it calls
  `accept()`, which prevents hibernation); timers in the AccountObject
  outside command runs; one module handling transport, protocol and
  presence together.
- **Stop and revise** if the connection handler starts branching on
  edition, or if `studio-connections.ts` in either edition grows protocol
  logic.

## Contracts

- Route added: `GET /studio-api/studio/connection` (WebSocket).
- Routes removed: `GET /studio-api/studio/events`,
  `POST /studio-api/studio/events/browser-sessions/active`,
  `POST /studio-api/studio/events/focus-changes`.
- Routes kept: `GET /studio-api/studio/events/current`,
  `GET /studio-api/studio/events/generation-previews/waiting`,
  `POST /studio-api/studio/events/generation-previews/shown`,
  `POST /studio-api/studio/events/focus-failures`,
  `POST /studio-api/studio/events/focus-requests/validate`, local
  notification routes.
- Event types removed: `studio.browserSessionActive`, `studio.focusChanged`.
  Added: `studio.focusRequestApplied`
  `{ requestEventId, browserSessionId, projectRef?, focus }`.
- Client contract: `StudioConnectionClientMessage`
  (`studio.connection.open`, `studio.connection.presence`,
  `studio.connection.close`),
  `StudioConnectionServerMessage` (`studio.connection.events`),
  `STUDIO_CONNECTION_CLOSE_CODES` (`signedOut: 4401`, `notMember: 4403`,
  `connectionAged: 4408`, `tooManyConnections: 4429`, plus the standard
  `policyViolation: 1008` and `tryAgainLater: 1013`), and the guard limits
  `STUDIO_CONNECTION_MAX_MESSAGE_BYTES` (16 KiB),
  `STUDIO_CONNECTION_MAX_MESSAGES_PER_MINUTE` (120) and
  `STUDIO_CONNECTION_MAX_CONNECTIONS` (50).
- Core: `StudioBrowserSession`
  `{ browserSessionId, projectRef?, focus, engagement, engagedAt | null,
  lastActivityAt, connection, closedAt | null }`,
  `StudioBrowserPresence { projectRef?, focus, engagement }` (what a tab
  reports), `StudioBrowserSessions`,
  `StudioConnectionHost`, `selectRetainedStudioEvents` (built in 0a).
- Local presence file `studio-browser-sessions.json`
  (`LocalStudioBrowserSessionsFile { version, serverInstanceId, updatedAt,
  sessions }`), written by `writeLocalStudioBrowserSessions`; error
  `STUDIO_COORDINATION046` when it cannot be read.
- Cloud storage: table `studio_event_log` (same columns as today's
  `studio_event`); `studio_event` dropped once. Table
  `studio_browser_session` (`browser_session_id TEXT PRIMARY KEY`,
  `session_json TEXT NOT NULL`, `updated_ms INTEGER NOT NULL`).
- Local storage: new event log file name; the old file is deleted once at
  server start.
- Diagnostics: `STUDIO_CONNECTION001` malformed client message,
  `STUDIO_CONNECTION002` message before `open`.
- Decision record: `docs/decisions/0141-push-studio-events-over-websockets.md`.

## Implementation Slices

0. **Built.** Cloud event log trims on append
   (`account-object-studio-event-log.ts`, contract and Cloud tests,
   `cloud-edition.md`).
   0a. **Built.** Retention rule `event-retention.ts` in Core; both
   `compact()` implementations delete only what it does not keep; tests for
   a tab whose last focus report is older than the newest 2,000 events, in
   both editions.
1. **Parity tests first (1a)**, against today's event-replay projection,
   for every scenario in the Presence table. Then **Core protocol and
   presence.** Client contract, `browser-sessions.ts`,
   `connection-handler.ts`, event type changes, projections reading
   presence, `AccountStateStore.studioBrowserSessions` with the local
   implementation reading `studio-browser-sessions.json`. Tests first.
2. **Local server transport.** Add `ws` (approved; install with `sfw`),
   `studio-connections.ts`, `local-browser-session-store.ts`, Vite dev wiring,
   remove the three routes, event log file cutover.
3. **Studio client.** `services/studio-connection.ts`, rewrite
   `use-studio-coordination.ts`, banner, update `studio-current-contracts.ts`,
   delete `readStudioEvents`, `reportBrowserSessionActive`,
   `reportStudioFocusChanged`.
4. **Cloud transport.** Front door route, AccountObject accept, handlers,
   auto-response, alarm, `onAppended` push, presence from sockets, RPC for
   ProjectObjects, table cutover.
5. **Docs.** Decision record 0141, `studio-coordination-events.md`
   (Event Types, Studio Event Delivery, Applying Events, File Growth),
   `cloud-edition.md` (account state, AccountObject).
6. **Deploy and measure (needs the user's go-ahead to deploy).** Keep a
   tab open across a second, no-op deploy and confirm it stays connected
   (deferred update). With one
   tab left open for an hour, read the AccountObject namespace's request
   count and active time from Cloudflare's GraphQL Analytics API
   (`durableObjectsInvocationsAdaptiveGroups`,
   `durableObjectsPeriodicGroups`); if the token lacks analytics read, read
   the same numbers in the Cloudflare dashboard. Expected: requests from
   reconnects and alarms only, active time near zero.

   Results, 2026-11-17 (commit ab3c90ea; versions fa5b49a2, then the no-op
   b1301879):
   - Deployed with `pnpm deploy:cloud`. In a signed-in Studio tab on
     app.gorenku.com the connection delivered its catch-up (Studio then made
     its startup `studio/events/current` call) and no `studio/events?after=`
     poll was made. With the tab on Basilica, `renku studio current` (agent,
     through `renku_command`) named Basilica and Project information.
   - A passive probe connection opened from the same page (hidden, never
     engaged) got an empty catch-up with `resetCursor: true` and its `ping`
     was answered. It stayed connected through the no-op deploy (finished
     16:26:29 UTC) with no close event, its ping was answered after it, and a
     presence message woke the AccountObject on the new code without a
     disconnect. The probe did not take "current" from the engaged tab.
   - Idle hour 16:27–17:27 UTC (Cloudflare GraphQL Analytics, measured), the
     Studio tab in the Claude browser pane open on Basilica:
     - WebSocket traffic: 3 messages sent to tabs, 0 counted in (pings
       answered by the runtime), at most 3 connections open.
     - Front door: 4,205 requests, all accounted for by two other sources:
       1,802 `GET /studio-api/studio/events` and 58 heartbeat POSTs, all 404,
       from a Safari tab opened before the deploy and still running the old
       code; and 2,375 `GET …/screenplay/fdx-update` from the Final Draft
       update check, which polls every 3 s in each visible project tab (Safari
       1,070, Claude pane 1,029, Chrome 276). None came from the connections.
     - AccountObject: 2,402 requests (1,860 of them the stale Safari tab's
       404s), 8.0 s active, 2.0 s CPU. ProjectObject: 2,348 requests (the
       Final Draft check), 322.6 s active, 12.9 s CPU, 484,224 rows read.
     - The probe, which never pinged on its own, was closed with `1001` "The
       tab stopped pinging." at 16:39:35, as designed. After the hour the
       pane's own connection was still live and `renku studio current` still
       named Basilica.
   - Findings outside this plan: a tab opened before a deploy keeps its old
     code until reloaded (here, polling the removed route); and the Final
     Draft update check is now the largest idle cost, about as large per
     visible project tab as the removed coordination poll was.

## Tests And Guardrails

- Core: protocol parse (valid, malformed, message before open); catch-up
  then live with no gap; every Presence parity scenario, first against
  today's projection, then against presence; reconnect keeps `engagedAt`;
  grace window after a silent close; goodbye ends presence at once; a
  background load does not engage; `studio current` and preview delivery
  from presence; `focusRequestApplied` resolves a pending request.
- Retention (0a): after trimming, a tab focused more than 2,000 events ago
  is still current; an unshown preview request survives.
- Account state contract: `studioBrowserSessions.list()` for local and
  Cloud stores.
- Local server: a `ws` client connects with the token, gets catch-up,
  receives a pushed event, receives a CLI-appended event within ~1 s,
  presence appears in `studio-browser-sessions.json`, wrong token is refused.
- Cloud (in-process Durable Object test doubles): upgrade refused without
  `Upgrade` or with a foreign `Origin`; accept uses `acceptWebSocket` with
  the session tag; auto-response set in the constructor; alarm closes aged
  and silent sockets and stops when none remain; appended event reaches
  every socket; ProjectObject reads presence over RPC.
- Studio client: reconnect with cursor after close; `4401` reloads;
  `4408` reconnects at once; attempt 1 waits within 0 to 10 s and later
  attempts within 0 to min(30 s, 2^n s) (fake timers, seeded randomness);
  `online` starts at most one early attempt per 10 s; `4403` reloads; `1013` and `1008` back off; `4429` waits 4 to 6
  minutes; no follow-up HTTP request after a failed attempt; banner after
  5 failures; no
  `setInterval` except the ping.
- Cloud alarm: renewal times fall within 50 to 70 minutes of opening; the
  alarm closes only sockets past their own `renewAt`.
- Architecture: Core imports no WebSocket or `ws` module; React feature code
  imports no WebSocket transport except through
  `services/studio-connection.ts` (import-boundary checks, no helper names).
- End to end: `pnpm --filter @gorenku/studio-cloud test:end-to-end` with two
  tabs on two Projects: agent change appears in both; `renku studio current`
  names the tab used last; it still does after both reconnect in the other
  order; closing that tab moves current to the other one.

## Documentation

- New `docs/decisions/0141-push-studio-events-over-websockets.md`.
- `docs/architecture/reference/studio-coordination-events.md`: remove the
  removed event types and the heartbeat, add `studio.focusRequestApplied`,
  the connection, presence and close codes.
- `docs/architecture/cloud-edition.md`: AccountObject WebSockets,
  hibernation, alarm, presence, `studio_event_log`.

## Final Verification

- `pnpm build:core`, `pnpm test`, `pnpm lint`, `pnpm check`.
- `pnpm --filter @gorenku/studio-cloud test:end-to-end`.
- Local: `pnpm dev:studio`, open two tabs, run an agent command, watch both
  update; close one; check `renku studio current`.
- Network tab of an idle tab for 5 minutes: only `ping`/`pong` frames.
- `git diff --stat`; inspect `use-studio-coordination.ts`,
  `connection-handler.ts`, both `studio-connections.ts`,
  `account-object.ts`; no god file, no edition branches in Core, thin
  `index.ts` files.
- After deploy: slice 6 measurement.

## Completion Checklist

### Review Area

- [x] Presence rules live only in Core; editions only move bytes and store
      presence.
- [x] No polling path remains for Studio events in either edition.
- [x] Module shape matches the Architecture Shape Gate.
- [x] No broad dispatcher or god file added.

### Architecture And Contracts

- [x] `studio.connection.*` messages and close codes defined once in Core.
- [x] Removed routes and event types deleted, callers updated, no aliases.
- [x] `studio.focusRequestApplied` added and validated.
- [x] `AccountStateStore.studioBrowserSessions` in both stores.
- [x] Structured `STUDIO_CONNECTION` diagnostics.

### Implementation Slices

- [x] Slice 0: Cloud event log trims on append.
- [x] Slice 0a: Core retention rule keeps each tab's latest focus report.
- [x] Slice 1a: parity scenario tests pass against today's code.
- [x] Slice 1: Core protocol and presence; parity tests still pass.
- [x] Slice 2: local server transport (`ws` approved 2026-11-17).
- [x] Slice 3: Studio client and banner.
- [x] Slice 4: Cloud transport, alarm, push, presence RPC.
- [x] Event log cutover in both editions (approved 2026-11-17).
- [x] Slice 5: docs and decision record.
- [x] Slice 6: deploy (after approval) and measurement.

### Tests And Guardrails

- [x] Core protocol, presence and projection tests.
- [x] Account state contract tests for presence.
- [x] Local server connection tests, including CLI-appended events.
- [x] Cloud upgrade, hibernation, alarm and push tests.
- [x] Studio client reconnect, close-code and banner tests.
- [x] Import-boundary checks.
- [x] Two-tab end-to-end check (in-process Cloud through the front door; one-tab check in Wrangler's local runtime).

### Documentation

- [x] Decision record 0141.
- [x] `studio-coordination-events.md` updated.
- [x] `cloud-edition.md` updated.

### Final Verification

- [x] Root build, tests, lint, check.
- [x] Idle tab sends only pings for 5 minutes.
- [x] `git diff --stat` and large-file review.
- [x] AccountObject active time near zero with an idle tab connected.
- [x] Only then mark the plan complete.
