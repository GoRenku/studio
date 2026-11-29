# Renku Studio Coordination Events

Date: 2026-05-06

Status: current

Role: reference

## Purpose

Renku Studio needs local coordination between three interfaces:

- the browser Studio UI;
- the `renku` CLI used by people and AI agents;
- the shared project data services in `@gorenku/studio-core`.

Decision history:

- `../../decisions/0006-use-sqlite-for-project-data-and-studio-events-for-ui-coordination.md`
- `../../decisions/0007-use-core-owned-project-reference-validation-for-agent-coordination.md`
- `../../decisions/0008-use-url-owned-studio-routes.md`
- `../../decisions/0031-use-studio-server-owned-coordination-delivery.md`

The main v1 workflow is agent-assisted editing. An agent should be able to run
CLI commands that mutate project data, and a running Studio UI should react by
refreshing its data and moving focus to the relevant screen.

Example:

```bash
renku info set --title "The Siege" --logline "A young sultan gambles his empire on an impossible city."
```

After that command succeeds, a running Studio UI should:

1. read the changed project data;
2. switch to the Project Information screen;
3. show the new title and logline.

The reverse direction is also required. An agent needs a reliable command for
asking what the user is currently looking at:

```bash
renku studio current --json
```

That command should return the current Studio focus and enough domain context
for the agent to act on the same subject as the user.

## Scene, Beat, And Shot Plan Focus

Scene focus may include route-owned tab state. The scene selection shape is:

```ts
{
  type: 'scene';
  id: string;
  sceneTab?: 'narrative' | 'beats' | 'shotPlans';
  beatId?: string;
  shotPlanId?: string;
  shotId?: string;
}
```

Rules:

- absent `sceneTab` means `narrative` unless `beatId` is present;
- `beatId` requires `sceneTab: 'beats'`;
- `shotPlanId` requires `sceneTab: 'shotPlans'`;
- `shotId` requires `shotPlanId` and must belong to that plan;
- the focused Shot Plan must belong to the selected Scene;
- the Beats route is `?sceneTab=beats&beat=<beat-id>`;
- the collection route is `?sceneTab=shotPlans`;
- the detail route is
  `?sceneTab=shotPlans&shotPlan=<plan-id>&shot=<shot-id>`;
- Back to the collection keeps `sceneTab=shotPlans` and clears the nested ids.

`renku studio current --json` enriches scene focus with the active scene tab and,
when the focus is on `Beats`, the selected Beat summary. The Beat projection is
read from the active Scene Beats revision. Shot Plan focus is validated against the
current project database; the browser does not infer Scene or plan membership.

Example:

```json
{
  "selection": {
    "type": "scene",
    "id": "scene_djkfgf9p",
    "sceneTab": "beats",
    "beatId": "beat_003"
  },
  "context": {
    "kind": "scene",
    "sceneTab": { "id": "beats", "label": "Beats" },
    "beat": {
      "id": "beat_003",
      "label": "The warning lands"
    }
  }
}
```

## Current Contract

Studio coordination has two parts, each with one owner:

- an append-only Studio event log carries coordination messages: refresh
  requests, resource changes, focus requests and what became of them, and
  generation preview requests;
- Studio tab presence records what each open Studio tab shows now, as one
  `StudioBrowserSession` per tab, written only by the Studio server that
  holds the tab's connection (see [Studio Tab Presence](#studio-tab-presence)).

Do not add separate focus files, current-screen files, selected-project files,
or other duplicated state that must later be reconciled with these two.

Project SQLite databases remain the source of truth for durable project data.
The coordination event store does not replace project databases and must not
become a shadow project-data store.

The accepted decision is recorded in
`docs/decisions/0006-use-sqlite-for-project-data-and-studio-events-for-ui-coordination.md`.

The boundary is:

```text
project SQLite
  -> durable project metadata and relationships

Studio event log
  -> focus requests, applied and failed focus requests, project refresh
     requests, resource changes, generation preview requests

Studio tab presence
  -> what each Studio tab shows, whether it is live, and when the person
     last used it
```

The coordination projection must not collapse distinct concepts into one
ambiguous "current" value. It must be able to distinguish:

- the focus of the live Studio tab the person used last;
- the latest non-stale pending focus request;
- focus requests that failed or were rejected.

`renku studio current --json` reads focus only from live tabs. If no live
Studio tab can report what the user is looking at, the command returns
`selection: null` and `context: null` so agents ask the user for the missing
target instead of guessing.

## UI Coordination Boundary Rules

This event store is for local Studio UI coordination only. It is not a project
event log.

To keep that boundary from regressing:

- event types in this store should use the `studio.` namespace;
- event names should describe UI coordination facts or requests, such as
  `studio.focusRequested`, `studio.focusRequestApplied`, and
  `studio.projectRefreshRequested`;
- do not add `project.*`, `cast.*`, `clip.*`, or other domain-event namespaces to
  this store;
- do not use this event store to rebuild project metadata, generation history,
  pins, bindings, costs, assets, or relationships;
- do not store before/after project values in coordination events;
- project data services must not consume this event store as an input to domain
  reads or writes;
- adding a new event type must include a short explanation of why it is UI
  coordination state rather than durable project state.

`studio.generationPreviewsRequested` is a UI coordination event. Agents request
one or more ordinary previews from temporary review documents under
`tmp/operations/media-generation/`. The CLI asks Core to parse each document,
validate its safe Project-relative path, recursively project local-media markers
as browser-safe reference resources, and preserve command-line order. The
stored event carries the completed browser projections so the running browser
can open one Generation Preview Dialog at `1 / N`.

The review surface contains only the small Core-owned envelope: provider, model,
media kind, exact top-level prompt, opaque provider-native request, recursively
discovered references, and envelope diagnostics. Configuration presentation is
a read-only recursive view of the opaque request. It must not infer provider
schemas or validate creative contents.

Prompt Update writes only the top-level `prompt` in the temporary review
document. It does not search or rewrite prompt-like fields inside the opaque
request. References and configuration remain read-only. Update and Close emit
no generation intent and do not wake, resume, or correlate with an agent; the
user continues through the ordinary conversation and the agent rereads the
document before execution.

The event must not be consumed by project data services or used to reconstruct
generation history. Durable generation facts belong to Asset-level generation
provenance after focused attachment. The Studio server appends the event only
after receiving a live notification at:

```text
POST /studio-api/studio/events/generation-previews
```

The CLI command is:

```bash
renku generation preview show --file <media-generation-review-json> --json
renku generation preview show --file <first-review-json> --file <second-review-json> --json
```

Repeated inputs preserve command-line order. The array is a display request
only; each document remains independent temporary Project data.

Unlike resource refresh, generation previews do not have an offline backlog. If
Studio is not running, the command fails because the requested result is a
visible dialog. Preview references must be logical project references and must
not include browser URLs, provider upload URLs, secrets, or local absolute paths.
Studio resolves logical references through its protected Project reference-file
route only after the notification reaches the server.

Tests should reinforce this boundary:

- coordination projections should be computable without treating event payloads
  as project records;
- project data reads should still come from project SQLite;
- malformed coordination events should not corrupt or modify project data;
- CLI commands that mutate SQLite and notify Studio should have tests for live
  notification failure so the durable mutation and UI refresh request are not
  confused.

## Why An Event Store

The coordination system must support both directions:

- CLI and agents can request UI changes after data mutations.
- Studio can record whether it applied each request, and each tab reports
  what it shows as presence.

An append-only event store keeps those facts honest.

All events in this store are UI coordination events. They may mention that
project data should be refreshed because a command already changed SQLite, but
they are not project-history events and must not be used as the durable record of
what changed. Durable project metadata, relationships, generation records, pins,
and other project facts belong in project SQLite or project-owned files.

For example, a CLI command can request focus:

```json
{
  "type": "studio.focusRequested",
  "projectRef": {
    "name": "constantinople",
    "id": "project_01HT...",
    "storageRoot": "/Users/me/Movies/Renku"
  },
  "focus": {
    "screen": "movieStudio",
    "selection": { "type": "projectInformation" }
  }
}
```

But that does not mean the UI actually moved. The running Studio UI records the
applied result separately:

```json
{
  "type": "studio.focusRequestApplied",
  "requestEventId": "studio_event_01HU...",
  "browserSessionId": "studio_browser_01HX...",
  "projectRef": {
    "name": "constantinople",
    "id": "project_01HT...",
    "storageRoot": "/Users/me/Movies/Renku"
  },
  "focus": {
    "screen": "movieStudio",
    "selection": { "type": "projectInformation" }
  }
}
```

This distinction matters because `renku studio current --json` should report
what a live Studio tab shows, not only the latest requested focus.

What a tab shows is its presence, not an event. A tab that applied a focus
request reports its new presence with the id of the request it applied, and its
Studio server appends `studio.focusRequestApplied`. A selection the person
changes directly is reported as presence only.

## Non-Goals

This architecture does not introduce:

- a compatibility layer for old command names;
- a remote collaboration protocol;
- multi-user conflict resolution;
- browser access to local files;
- long-term project history;
- a replacement for project SQLite;
- a full event-sourced project data model.

Renku Studio is local pre-customer software. If command names or event contracts
need to change while the product is still being shaped, update callers directly.
Do not keep aliases or shims for obsolete event names.

## Location

In the local edition the event store lives under the Core-resolved Renku state
directory:

```text
macOS:   $HOME/.local/state/renku/studio-event-log.jsonl
Windows: %LOCALAPPDATA%\Renku\Studio\State\studio-event-log.jsonl
Linux:   ${XDG_STATE_HOME:-$HOME/.local/state}/renku/studio-event-log.jsonl
```

Each line is one JSON event.

Tab presence is `studio-browser-sessions.json` in the same directory: the
running Studio server's `serverInstanceId`, when it last wrote the file, and
its `StudioBrowserSession` list. The server replaces the file whole on every
change (it writes a file beside it and renames it over), so the CLI reads it
from another process and never sees a partial file.

The cloud edition keeps both in the account's AccountObject, in the
`studio_event_log` and `studio_browser_session` tables (see
`../cloud-edition.md`).

Both paths are owned by `@gorenku/studio-core/server` so the CLI, Studio
server, and tests use one implementation.

The global config uses the same directory:

```text
<Renku config directory>/config.yaml
```

Do not put Studio focus or current UI selection inside `config.yaml`.

## Runtime Locking

Renku Studio should allow one and only one local Studio server at a time.

This singleton rule is operational, not a source of coordination truth. A lock
or runtime descriptor may exist to prevent duplicate servers, but it must not
store current project, current selection, or current focus.

Allowed operational state:

- process id;
- host;
- port;
- server URL;
- started timestamp;
- heartbeat timestamp.
- limited CLI notification token.

Forbidden semantic state in the lock or runtime descriptor:

- selected project;
- selected screen;
- selected cast member, sequence, scene, or clip;
- pending focus request;
- current project information.

What each tab shows lives in tab presence, and requests live in the event log.
The runtime descriptor only helps local tools discover a fresh running Studio
server and authenticate limited notification requests.

The singleton server rule does not imply one visible Studio UI. Multiple browser
tabs or windows may connect to the same local server. Each tab has a browser
session identity so the projection can distinguish "the server is running" from
"this specific tab is the current one."

Each Studio tab creates a `browserSessionId` once and keeps it in
`sessionStorage`, so a reload keeps it, and names it when it opens its Studio
connection. The local server also has a `serverInstanceId` in its operational
runtime descriptor. These identifiers are local coordination identifiers only;
they are not durable project IDs.

## Studio Tab Presence

Tab presence is state, not events. The Studio server that holds a tab's
connection keeps one `StudioBrowserSession` per tab. Core owns the record and
its rules in `packages/core/src/server/studio-coordination/browser-sessions.ts`:

```ts
export interface StudioBrowserPresence {
  projectRef?: StudioProjectRef;
  focus: StudioFocus;
  engagement: StudioBrowserEngagement; // 'focused' | 'visible' | 'hidden'
}

export interface StudioBrowserSession extends StudioBrowserPresence {
  browserSessionId: string;
  engagedAt: string | null;
  lastActivityAt: string;
  connection: 'open' | 'lost' | 'ended';
  closedAt: string | null;
}
```

`StudioBrowserPresence` is what a tab reports about itself. `engagement` says
how the tab is shown: its window has focus, it is shown without focus, or it is
hidden. `engagedAt` is the last time the person used the tab. `connection` is
`lost` when the connection went away without a goodbye and `ended` when the tab
said goodbye.

A session is written only when its tab reports a change, when its connection
opens or closes, or when its server finds the connection gone or silent; never
on a ping. Readers use `AccountStateStore.studioBrowserSessions`, whose only
method is `list()`; only the server that holds the connections writes them.
Sessions closed more than 24 hours ago are forgotten.

The rules:

- **Live.** A session is live while its connection is open, and for 2 minutes
  after its connection was lost (`STUDIO_BROWSER_SESSION_GRACE_MS`), so a
  short network drop never moves the current tab. A session whose tab said
  goodbye is not live.
- **Current tab.** Among live sessions, one that was ever engaged ranks above
  one that never was. Engaged sessions rank by `engagedAt`; a session never
  engaged ranks by how it is shown now, `focused` or `visible` above `hidden`.
  Ties go to the latest `lastActivityAt`.
- **Engaging.** A tab is engaged when its window gains focus, when it becomes
  visible in a focused window, when the person changes its project or
  selection while its window has focus, or when it applies an agent's focus
  request.
- **Reconnects never move engagement.** `studio.connection.open` restores the
  session by `browserSessionId` and keeps its `engagedAt`. Only the first open
  after the page loaded in a focused window engages the tab, and an engagement
  the tab reported while it was disconnected travels with its next open.
  Deploys, connection renewals, network drops and laptop wake therefore do not
  reorder tabs.
- **Loading is not engaging.** A tab that loads hidden or in an unfocused
  window (browser restore, background reload) does not become engaged by
  connecting.
- **Goodbye ends presence at once.** On `pagehide` the tab sends
  `studio.connection.close`; its session becomes `ended` and is no longer
  live. A reload keeps the `browserSessionId`, so the reloaded tab reconnects
  and its session comes back with its `engagedAt`.
- **Duplicated tabs.** A duplicated tab carries the same `browserSessionId`,
  so one session can have several connections. It is lost or ended only when
  its last connection goes.
- **Silent connections.** A server closes a connection that has not pinged
  for 3 minutes (`STUDIO_CONNECTION_SILENT_AFTER_MS`), and its session is lost
  from then.

Presence decides `renku studio current --json` (including `studio.running`),
whether a generation preview is `delivered` or `waiting`, and, in the cloud
edition, which Project's object answers
`GET /studio-api/studio/events/current`. Agent commands that work on a Project
use the account's current Project or `--project`, never a tab.

Where presence lives:

- **Local edition.** The Studio server keeps the sessions in memory
  (`packages/studio/server/local-browser-session-store.ts`) and writes them to
  `studio-browser-sessions.json` under its `serverInstanceId`. A server that
  starts has no sessions. When the file's server is no longer running,
  readers treat its open sessions as lost: from the server's last heartbeat
  when its runtime descriptor went stale, or from the file's last write when
  the descriptor is gone or names another server.
- **Cloud edition.** Rows of the AccountObject's `studio_browser_session`
  table. Listing checks each open row against the object's WebSockets; a
  ProjectObject reads presence over RPC (`listStudioBrowserSessions`) through
  `AccountStateClient`.

This is not a hard guarantee that the OS user is visually looking at that exact
pixel at the moment the command runs. It is a local product rule: the best
available current Studio target is the live tab the person used last. If no tab
is live, `renku studio current --json` returns no actionable selection.

## Layering

The first implementation should use this layering:

```text
renku CLI
  -> @gorenku/studio-core/server project services
    -> project SQLite
  -> @gorenku/studio-core/server coordination services (focus requests)
    -> studio-event-log.jsonl
  -> running Studio server notification endpoint
    -> @gorenku/studio-core/server coordination services
      -> studio-event-log.jsonl

browser Studio UI
  -> Studio server HTTP adapter
    -> @gorenku/studio-core/server project services
      -> project SQLite
    -> @gorenku/studio-core/server coordination services
      -> studio-event-log.jsonl
  -> Studio connection (WebSocket) on the Studio server
    -> @gorenku/studio-core/server connection handler
      -> studio-event-log.jsonl, studio-browser-sessions.json
```

The CLI should mutate project data through core services directly. It should not
call Studio server endpoints for domain mutations.

After successful durable mutations, the CLI may call the running Studio server
only for live UI notification. If no fresh Studio runtime is available,
resource-refresh notification is skipped.

The Studio server remains a thin adapter:

- validate and parse HTTP requests;
- call core services;
- serialize project responses and structured errors;
- hold each tab's Studio connection and pass its messages to Core's
  connection handler, which sends the tab its events and saves its presence;
- append `studio.focusRequestFailed` and `studio.generationPreviewsShown` when
  the browser reports them over HTTP.

The Studio server must not own project mutation rules or duplicate data-layer
logic.

## Coordination Service

The node-only coordination service in `@gorenku/studio-core/server` exposes this
current public shape:

```ts
export interface StudioCoordinationService {
  appendStudioEvent(input: AppendStudioEventInput): Promise<StudioEvent>;
  readStudioEvents(input?: ReadStudioEventsInput): Promise<StudioEventReadResult>;
  readStudioCurrent(): Promise<StudioCurrent>;
  readStudioFocusedProject(): Promise<StudioProjectRef | null>;
  requestGenerationPreviews(input: RequestStudioGenerationPreviewsInput): Promise<StudioGenerationPreviewsRequestResult>;
  readWaitingGenerationPreviews(projectId: string): Promise<StudioWaitingGenerationPreviews>;
}
```

Callers should not write JSONL lines by hand.

The service owns:

- event id generation;
- event timestamps;
- append-order cursor generation or cursor calculation;
- schema validation;
- atomic append behavior;
- event reading;
- projection of current focus;
- projection of pending focus requests;
- request/application correlation;
- failed or rejected focus request projection;
- the current tab and preview delivery, read from tab presence;
- enrichment of current context from project data where appropriate.

Use structured diagnostics for invalid event records, unreadable stores, and
unsupported selection values at package boundaries.

Suggested code prefixes:

- `STUDIO_COORDINATION001...` for event store, projection, and runtime
  coordination failures;
- `STUDIO_CONNECTION001...` for Studio connection messages that are not
  valid;
- existing `CLI001...` for CLI argument failures;
- existing `STUDIO_SERVER001...` for HTTP adapter failures.

## Event Envelope

Every event uses a common envelope.

```ts
export interface StudioEventBase {
  id: string;
  version: '0.1.0';
  createdAt: string;
  type: StudioEventType;
  source: StudioEventSource;
  operationId?: string;
}

export type StudioEventSource =
  | { kind: 'cli'; command: string }
  | {
      kind: 'studio';
      serverInstanceId?: string;
      browserSessionId?: string;
    }
  | { kind: 'agent'; name?: string };
```

The event id should be stable and unique enough for local processing. It does
not need to be meaningful to users.

`createdAt` is an ISO timestamp.

`operationId` groups events produced by the same user, CLI, or agent operation.
For example, a successful `renku info set` should use one operation id for the
SQLite mutation result event and the related Studio focus request. It is for
diagnostics and projection clarity; it is not a transaction guarantee.

The event store is append-only. Do not update old events to acknowledge,
consume, or correct them. Append a new event for any new fact.

### Event Ordering And Cursors

Event ids are identities, not ordering guarantees.

The coordination service must expose an append-order cursor for event reads and
Studio connections. The local edition uses a byte-offset cursor owned by the
JSONL reader; the cloud edition uses the row sequence of the last event read.

Do not sort by `createdAt` or by random event id. Wall clocks can move backward,
and event ids may not be lexicographically meaningful.

Whichever cursor strategy is chosen must be used consistently by:

- `readStudioEvents`;
- the Studio connection's catch-up and pushed events;
- `readStudioCurrent`;
- tests that simulate concurrent appends.

### Project References

Events that target a project must carry a project reference, not only a project
name.

```ts
export interface StudioProjectRef {
  name: string;
  id: string;
  storageRoot: string;
}
```

`name` is the human-facing project folder name used by CLI flags.
`id` is the durable project id from project SQLite.
`storageRoot` identifies which configured project library the event was written
for.

This avoids ambiguous global events when a project is deleted and recreated with
the same name, or when a user changes their configured storage root. Projection
must verify that a project reference still resolves to the same project before
enriching current context from project data. If the reference cannot be
resolved, report a structured diagnostic and do not pretend the focus was
successfully applied to the new or wrong project.

## Initial Event Types

The first event set should stay small and focused.

The log holds only messages: `studio.projectRefreshRequested`,
`studio.projectResourcesChanged`, `studio.focusRequested`,
`studio.focusRequestApplied`, `studio.focusRequestFailed`,
`studio.generationPreviewsRequested` and `studio.generationPreviewsShown`.
What a tab shows, and whether it is live, is tab presence, not an event.

### `studio.projectRefreshRequested`

ADR 0017 adds scoped resource invalidation for Studio UI resource caches. ADR
0030 requires one unified resource-refresh implementation across core, CLI,
Studio server routes, and browser surfaces. New resource-aware project mutations
should prefer `studio.projectResourcesChanged` with deterministic resource keys.
Keep `studio.projectRefreshRequested` for the narrower project information and
project library refresh behavior that already exists.

Written after a successful project mutation when Studio should refresh its
project-facing UI data.

This event is a UI refresh request. It is not a durable project history event.
The authoritative mutation already happened in project SQLite before this event
is appended.

```ts
export interface StudioProjectRefreshRequestedEvent extends StudioEventBase {
  type: 'studio.projectRefreshRequested';
  projectRef: StudioProjectRef;
  surface: StudioProjectRefreshSurface;
  changedFields?: ProjectInformationRefreshField[];
}

export type StudioProjectRefreshSurface =
  | 'projectInformation'
  | 'projectLibrary';

export type ProjectInformationRefreshField =
  | 'title'
  | 'aspectRatio'
  | 'logline'
  | 'summary'
  | 'languages';
```

Example:

```json
{
  "id": "studio_event_01HT...",
  "version": "0.1.0",
  "createdAt": "2026-05-06T10:31:02.000Z",
  "type": "studio.projectRefreshRequested",
  "projectRef": {
    "name": "constantinople",
    "id": "project_01HT...",
    "storageRoot": "/Users/me/Movies/Renku"
  },
  "surface": "projectInformation",
  "changedFields": ["title", "logline"],
  "source": {
    "kind": "cli",
    "command": "renku info set"
  }
}
```

`changedFields` is an optimization hint for UI refresh and display decisions. It
must not be treated as the durable audit record of the mutation.

### `studio.projectResourcesChanged`

Written after a successful project SQLite mutation when Studio should invalidate
specific browser-side UI resources and refresh visible matching resources.
For CLI mutations, the CLI notifies the running Studio server and the server
appends this event. If Studio is not running, no offline resource-refresh event
is written.

This event is a UI coordination signal only. It is not a durable domain event
and must not store before/after project data. If the same operation should also
move the UI, append a separate `studio.focusRequested` event with the same
`operationId`.

```ts
export interface StudioProjectResourcesChangedEvent extends StudioEventBase {
  type: 'studio.projectResourcesChanged';
  projectRef: StudioProjectRef;
  resourceKeys: string[];
}
```

Resource keys are owned by the Studio coordination boundary and cataloged in
core, not assembled ad hoc in feature components. Browser surfaces should consume
these events through the shared Studio resource-refresh hook or module rather
than direct `window` listeners. Current examples include:

- `project-shell`;
- `project-information`;
- `project-settings`;
- `screenplay:fdx-export` (the FDX handoff file or its accepted baseline may
  have changed; [ADR 0142](../../decisions/0142-announce-fdx-export-changes.md));
- `navigation:cast`;
- `navigation:locations`;
- `navigation:props`;
- `surface:castMember:<castMemberId>`;
- `surface:location:<locationId>`;
- `surface:prop:<propId>`;
- `surface:visual-language:lookbook:<lookbookId>`;
- `surface:scene:<sceneId>:beats`;
- `surface:shotPlan:<shotPlanId>:dialogue-audio`;
- `surface:shotPlan:<shotPlanId>:image-assets`.

Durable media attachments invalidate their current owner surface:

| Attachment workflow | Resource key |
| --- | --- |
| Lookbook image, Video Lookbook Sheet, or Storyboard Lookbook Sheet | `surface:visual-language:lookbook:<lookbookId>` |
| Cast Character Sheet, Profile, Voice sample, or accepted image edit | `surface:castMember:<castMemberId>` |
| Location Sheet, Hero, or accepted image edit | `surface:location:<locationId>` |
| Prop Sheet, Hero, or accepted image edit | `surface:prop:<propId>` |
| Scene Beat storyboard image | `surface:scene:<sceneId>:beats` |
| Shot Plan Dialogue Audio | `surface:shotPlan:<shotPlanId>:dialogue-audio` |
| Shot Plan first/last/storyboard/reference image, including `image.create` or same-role edit | `surface:shotPlan:<shotPlanId>:image-assets` |

There are no generic `assets:*` keys. Cast and Location Assets tabs are part of
their owner surfaces, and Studio has no generic project, Sequence, or Scene
Assets projection. `image.create` refreshes its exact Shot Plan Assets
projection. `image.edit` refreshes the exact source-derived same-place surface;
neither command emits a generic Project Asset refresh.

For CLI mutations, Core returns the durable project identity and resource keys
in the successful mutation report. The CLI forwards that report once to the
running Studio server, the server appends `studio.projectResourcesChanged`, and
each tab receives it over its Studio connection and publishes it locally. The
mounted panel matches the key through the shared resource-refresh hook and
reloads its authoritative API projection. Studio server mutation routes
likewise serialize Core reports unchanged; adapters do not reconstruct
attachment keys.

Project Settings replacement follows the same boundary. Core returns the
complete committed settings resource with the `project-settings` key; the CLI
forwards that report exactly once, and the mounted Settings tab reloads only
when its current draft is clean. Project Settings use a scoped resource change,
not the broad Project Information refresh event.

Use ADR 0017 for the authoritative project shell, lazy resource loading,
pagination, and scoped invalidation rules. Use ADR 0030 for the required
unified resource-refresh components and the rule against feature-local refresh
systems. Use ADR 0054 for the accepted string-key vocabulary and projection
ownership rules.

### `studio.focusRequested`

Written when a CLI command, agent, or other integration asks Studio to show a
specific screen or selected subject.

```ts
export interface StudioFocusRequestedEvent extends StudioEventBase {
  type: 'studio.focusRequested';
  projectRef?: StudioProjectRef;
  focus: StudioFocusRequest;
  refresh?: StudioRefreshRequest;
}

export type StudioFocusRequest =
  | { screen: 'projectLibrary' }
  | { screen: 'movieStudio'; selection: StudioSelection };

export interface StudioRefreshRequest {
  project?: boolean;
  library?: boolean;
}
```

Example:

```json
{
  "id": "studio_event_01HU...",
  "version": "0.1.0",
  "createdAt": "2026-05-06T10:31:02.050Z",
  "type": "studio.focusRequested",
  "projectRef": {
    "name": "constantinople",
    "id": "project_01HT...",
    "storageRoot": "/Users/me/Movies/Renku"
  },
  "focus": {
    "screen": "movieStudio",
    "selection": { "type": "projectInformation" }
  },
  "refresh": {
    "project": true
  },
  "source": {
    "kind": "cli",
    "command": "renku info set"
  }
}
```

### `studio.focusRequestApplied`

Written by the Studio server when a tab applied a focus request: the tab's
`studio.connection.presence` message carries the request id as
`appliedRequestId`, and the server saves the tab's presence and appends this
event.

It resolves the request for the pending-request projection. What the tab shows
afterwards is its presence, not this event.

```ts
export interface StudioFocusRequestAppliedEvent extends StudioEventBase {
  type: 'studio.focusRequestApplied';
  requestEventId: string;
  browserSessionId: string;
  projectRef?: StudioProjectRef;
  focus: StudioFocus;
}

export type StudioFocus =
  | { screen: 'projectLibrary' }
  | { screen: 'movieStudio'; selection: StudioSelection };
```

Example:

```json
{
  "id": "studio_event_01HV...",
  "version": "0.1.0",
  "createdAt": "2026-05-06T10:31:03.000Z",
  "type": "studio.focusRequestApplied",
  "requestEventId": "studio_event_01HU...",
  "browserSessionId": "studio_browser_01HX...",
  "projectRef": {
    "name": "constantinople",
    "id": "project_01HT...",
    "storageRoot": "/Users/me/Movies/Renku"
  },
  "focus": {
    "screen": "movieStudio",
    "selection": { "type": "projectInformation" }
  },
  "source": {
    "kind": "studio",
    "browserSessionId": "studio_browser_01HX..."
  }
}
```

### `studio.focusRequestFailed`

Written when Studio receives a focus request but cannot apply it.

This keeps unresolved requests from sitting as ambiguous pending work until the
TTL expires, and it gives agents a direct explanation.

```ts
export interface StudioFocusRequestFailedEvent extends StudioEventBase {
  type: 'studio.focusRequestFailed';
  requestEventId: string;
  reason:
    | 'projectNotFound'
    | 'projectRefMismatch'
    | 'selectionNotFound'
    | 'unsupportedSelection';
  diagnostics: DiagnosticIssue[];
}
```

Example:

```json
{
  "id": "studio_event_01HY...",
  "version": "0.1.0",
  "createdAt": "2026-05-06T10:31:04.000Z",
  "type": "studio.focusRequestFailed",
  "requestEventId": "studio_event_01HU...",
  "reason": "selectionNotFound",
  "diagnostics": [
    {
      "code": "STUDIO_COORDINATION010",
      "severity": "error",
      "message": "Clip clip_missing was not found in project constantinople.",
      "location": {
        "path": ["focus", "selection", "id"],
        "context": "studio focus request"
      },
      "suggestion": "Refresh current Studio context before targeting a clip."
    }
  ],
  "source": {
    "kind": "studio",
    "serverInstanceId": "studio_server_01HW...",
    "browserSessionId": "studio_browser_01HX..."
  }
}
```

## Movie Studio Selection

The v1 selection contract should match the current browser selection model.

```ts
export type StudioSelection =
  | { type: 'projectInformation' }
  | { type: 'inspiration'; folderId?: string }
  | { type: 'lookbook'; kind: 'production' | 'storyboard' }
  | { type: 'trash' }
  | { type: 'cast' }
  | { type: 'castMember'; id: string }
  | { type: 'locations' }
  | { type: 'location'; id: string }
  | { type: 'props' }
  | { type: 'prop'; id: string }
  | { type: 'storyArc' }
  | { type: 'act'; id: string }
  | { type: 'sequence'; id: string }
  | {
      type: 'scene';
      id: string;
      sceneTab?: 'narrative' | 'beats' | 'shotPlans';
      beatId?: string;
      shotPlanId?: string;
      shotId?: string;
    };
```

Scene selections open the current scene design surface. Clip selections are not
part of the active movie-only Studio contract.

Selection is ephemeral UI state. Do not store it in the project database unless
a future product decision deliberately turns a particular selection into a
durable project relationship.

Use the data-model vocabulary:

- use **Cast Member** for a durable project subject;
- use **selection** for the current UI target;
- use **focus** for the full screen/selection location Studio should show.

## Project Information CLI Flow

`renku info` becomes the project information command namespace.

The existing package metadata command should move to:

```bash
renku about
```

No compatibility alias is required.

### Show

```bash
renku info show [--project <project-name>] [--json]
```

Reads project information from project SQLite through
`@gorenku/studio-core/server`.

It may append a focus request if the command is intended to navigate the UI.
For v1, read-only `show` should not move focus unless a future flag explicitly
asks for that.

### Set Scalar Fields

```bash
renku info set [--project <project-name>] \
  [--title <title>] \
  [--aspect-ratio <ratio>] \
  [--logline <text>] \
  [--summary <text>] \
  [--json]
```

This command supports partial updates. It must not require callers to provide
the full project information object.

After success, append:

1. `studio.projectRefreshRequested` for Project Information;
2. `studio.focusRequested` for Project Information with `refresh.project = true`.

The command should print a clear human success message to stdout by default and
machine-readable JSON to stdout when `--json` is passed.

### Clear Optional Fields

```bash
renku info clear [--project <project-name>] \
  [--aspect-ratio] \
  [--logline] \
  [--summary] \
  [--json]
```

Clearing optional fields is explicit. Empty strings in `renku info set` should
not be the primary clearing mechanism because shell quoting and agent behavior
can make that ambiguous.

After success, append the same events as `set`.

### Language Commands

Project Information language editing deliberately has different surface depth.
Studio shows one `Project language` selector that changes only the base locale.
The CLI retains the complete Core-owned multi-locale operation set for import,
Asset, localization, and future post-production workflows.

```bash
renku info language add <locale-tag> \
  [--project <project-name>] \
  [--display-name <name>] \
  [--base] \
  [--audio] \
  [--subtitles] \
  [--json]

renku info language update <locale-tag> \
  [--project <project-name>] \
  [--display-name <name>] \
  [--base] \
  [--audio | --no-audio] \
  [--subtitles | --no-subtitles] \
  [--json]

renku info language remove <locale-tag> \
  [--project <project-name>] \
  [--json]

renku info language set-base <locale-tag> \
  [--project <project-name>] \
  [--json]
```

Language updates are partial at the command level, but core validates the final
project information state.

For example:

- removing the only base language fails;
- setting a language as base clears the previous base language in the same
  operation;
- adding a duplicate locale tag fails;
- unsupported locale tags fail with structured diagnostics;
- final state must contain exactly one base language.

Default behavior for `language add`:

- `isBase` defaults to `false` unless `--base` is passed;
- `supportsAudio` defaults to `true`;
- `supportsSubtitles` defaults to `true`;
- `displayName` is optional.

These defaults should be described in command help.

## Partial Update Contract

The core project data service should support partial project information
updates directly.

Do not force CLI or server callers to construct a full editable information
object before calling core.

Suggested shape:

```ts
export interface ProjectInformationPatch {
  title?: string;
  aspectRatio?: string | null;
  logline?: string | null;
  summary?: string | null;
  languages?: ProjectLanguagePatchOperation[];
}
```

Core owns the merge:

1. read current project information;
2. apply the patch;
3. validate the final complete state;
4. write the final complete state transactionally;
5. return the updated project.

This keeps behavior consistent across CLI and Studio HTTP routes.

Studio sends the Core-owned patch envelope directly. Its Project Information
feature derives a minimal patch from the last persisted resource and current
draft. The server validates only the HTTP envelope and delegates the patch to
Core; it does not read current state, merge fields, or convert a full-form
replacement.

Project Details shows one base Project Language selector. Selecting an already
configured locale sends `setBase`; selecting a supported locale that is not yet
configured sends `add` with `isBase: true`. Hidden non-base locales remain
unchanged. Add/remove controls and audio/subtitle capability editing remain CLI
and Core concerns rather than Project Details UI concerns.

Do not add fallback branches for obsolete request shapes.

## Default Project Resolution

Most v1 use will involve one active project at a time. Commands should work
well in that common case while still failing clearly when state is ambiguous.

Project-mutating commands should accept:

```bash
--project <project-name>
```

When omitted, the CLI uses the account's current Project. It never resolves the
project from Studio tab presence or the event log.

Resolution order:

1. explicit `--project`;
2. the account's current Project, set by `renku project open <project-name>`;
3. fail with a structured CLI error.

Do not silently choose a project by scanning the storage root or from what a
Studio tab shows. If no current project is known, say what the caller should do.

Example failure:

```text
[CLI###] No current project is selected.
Suggestion: Run `renku project select <project-name>` or pass `--project <project-name>`.
```

## Project Selection Commands

Add project session commands:

```bash
renku project current [--json]
renku project select <project-name> [--json]
```

`renku project select <project-name>` should:

1. validate that the project exists through core project data services;
2. append a `studio.focusRequested` event for Movie Studio;
3. use the default selection `{ type: 'storyArc' }`;
4. request project and library refreshes.

If Studio is running, it should switch to that project.

If Studio is not running, the event remains in the store but is only a request.
`renku studio current --json` should return no actionable current selection, but
may show the non-stale pending request separately.

## Current Studio Command

Add:

```bash
renku studio current --json
```

This command reads Studio tab presence and the event log projection, and
enriches the result with project data where appropriate.

It should be useful for an agent that needs to understand what the user is
currently looking at.

The actionable current focus is the presence of the live tab the person used
last, by the rules in [Studio Tab Presence](#studio-tab-presence). A session
that is no longer live is never current, even though it stays in tab presence
for a day after it closed.

`studio.running` is true when the local Studio server's runtime descriptor is
fresh or any tab is live. When no tab is live, the user is not actively using
Studio and Renku cannot know what the user is looking at. In that state,
`renku studio current --json` must return `project: null`, `selection: null`,
and `context: null`. The same holds when the current tab shows the Project
Library rather than a Project. This keeps agent commands from guessing a target
such as a cast member, clip, or character sheet.

The projection should therefore expose these concepts separately:

- the focus of the live tab the person used last;
- latest non-stale pending request;
- latest request failure when it is useful for agents.

Context enrichment is intentionally product-evolutionary. Different agent
features may need different context depth. The stable contract is the selection
discriminant and nullable top-level fields; each selection-specific `context`
shape may grow as the product learns what agents need.

Example for Project Information:

```json
{
  "studio": {
    "running": true
  },
  "project": {
    "name": "constantinople",
    "id": "project_01HT...",
    "title": "Fall of Constantinople"
  },
  "selection": {
    "type": "projectInformation"
  },
  "context": {
    "kind": "projectInformation",
    "title": "Fall of Constantinople",
    "aspectRatio": "16:9",
    "logline": "A young sultan gambles his empire on an impossible city.",
    "summary": "..."
  },
  "pendingRequest": null
}
```

Example for a cast member:

```json
{
  "studio": {
    "running": true
  },
  "project": {
    "name": "constantinople",
    "id": "project_01HT...",
    "title": "Fall of Constantinople"
  },
  "selection": {
    "type": "cast",
    "id": "cast_mehmed"
  },
  "context": {
    "kind": "castMember",
    "id": "cast_mehmed",
    "name": "Mehmed II",
    "role": "Sultan",
    "shortDescription": "Young conqueror of Constantinople."
  },
  "pendingRequest": null
}
```

Example when Studio is not running but a focus request is pending:

```json
{
  "studio": {
    "running": false
  },
  "project": null,
  "selection": null,
  "context": null,
  "pendingRequest": {
    "projectRef": {
      "name": "constantinople",
      "id": "project_01HT...",
      "storageRoot": "/Users/me/Movies/Renku"
    },
    "focus": {
      "screen": "movieStudio",
      "selection": { "type": "projectInformation" }
    }
  }
}
```

The JSON shape may grow as more Studio surfaces are added, but existing top-level
fields and selection discriminants should remain stable once implemented. Agents
should be able to rely on nullable fields being present even when their value is
`null`.

## Studio Event Delivery

The browser cannot read local files directly. Each Studio tab keeps one
WebSocket, the Studio connection, to its Studio server: the local Studio server,
or the account's AccountObject in the cloud edition. The server pushes events
over it and learns the tab's presence from it. There is no polling route for
events and no second transport.

```text
browser tab
  -> WebSocket /studio-api/studio/connection?token=<token>&browserSessionId=<id>
  -> studio.connection.open        (cursor, presence)
  <- studio.connection.events      (catch-up, then each new event)
  -> studio.connection.presence    (when what the tab shows changes)
  -> ping / <- pong                (every 30 s)
  -> studio.connection.close       (on pagehide)
```

Core owns the protocol and the presence rules: the client contract in
`packages/core/src/client/studio-connection.ts` (path, query names, ping,
close codes, limits), message parsing in
`studio-coordination/connection-protocol.ts`, and message handling in
`studio-coordination/connection-handler.ts`, written against a
`StudioConnectionHost` that each edition implements. The editions only accept
connections, move bytes and store presence. Core imports no WebSocket API.

Do not make the CLI depend on the Studio connection or on the Studio HTTP routes
for domain mutation.

### Opening A Connection

The path is `STUDIO_CONNECTION_PATH`, `/studio-api/studio/connection`.
Browsers cannot set headers on a WebSocket, so the tab passes its Studio API
token as the `token` query parameter, and its `browserSessionId` as the
`browserSessionId` query parameter, which tags the connection. The server
checks the page's `Origin`, then the token. In the cloud edition the front door
first checks the session cookie and membership.

A tab connects once it knows what it shows, and keeps the connection for the
life of the page; route changes inside Studio keep it open.

### Messages

Client messages (`StudioConnectionClientMessage`) are JSON text:

| Message | Fields | Sent when |
| --- | --- | --- |
| `studio.connection.open` | `after?` (cursor), `engaged`, `presence` | First, on every connection |
| `studio.connection.presence` | `engaged`, `presence`, `appliedRequestId?` | The tab's project, selection, window focus or visibility changed, or it applied a focus request |
| `studio.connection.close` | none | `pagehide` |

The server sends one message type (`StudioConnectionServerMessage`):
`studio.connection.events` `{ type, events, nextCursor, resetCursor, warnings }`.

- **Catch-up, then live.** On `open` the server saves the tab's presence, reads
  the events after `after`, sends them as one `studio.connection.events`
  message, and from then on sends each appended event. Marking the connection
  opened and sending the catch-up happen in one step, so an event appended
  meanwhile reaches the tab once, through one or the other.
- **No history for a new page.** A tab without a cursor, the first connection
  after a page load, gets an empty catch-up with `resetCursor: true` and the
  log's end as `nextCursor`. It then reads
  `GET /studio-api/studio/events/current` once for a pending focus request, and
  `GET /studio-api/studio/events/generation-previews/waiting` for previews
  waiting on its Project. A reconnect sends its cursor and gets what it missed;
  a cursor past the log's end also gets `resetCursor: true`, and the tab checks
  waiting previews again.
- **Engagement.** `engaged` says whether the message is the person using the
  tab (see [Studio Tab Presence](#studio-tab-presence)). On `open` it is true
  only for the first connection after the page loaded in a focused window, or
  when the tab reported an engagement while it was disconnected.
- **Applied requests.** With `appliedRequestId` the server also appends
  `studio.focusRequestApplied`.
- **Pacing.** A tab sends presence reports at most every 500 ms and the latest
  report wins; a report with `appliedRequestId` is sent at once.
- **Protocol errors.** A message that is not valid is `STUDIO_CONNECTION001`;
  `presence` before `open` (`STUDIO_CONNECTION002`) and a second `open`
  (`STUDIO_CONNECTION003`) are refused too. Each closes the connection with
  `1008`, with the code in the close reason.

### Ping

Every 30 s (`STUDIO_CONNECTION_PING_INTERVAL_MS`) the tab sends the text frame
`ping`, and the server answers `pong`. Pings are not messages: they do not count
toward the message limit and write nothing. A server closes a connection that
has not pinged for 3 minutes, and the tab's session is lost from then.

### Guards

- A binary message, a client message larger than 16 KiB
  (`STUDIO_CONNECTION_MAX_MESSAGE_BYTES`), or more than 120 messages in one
  minute on one connection (`STUDIO_CONNECTION_MAX_MESSAGES_PER_MINUTE`) closes
  the connection with `1008`.
- A connection beyond 50 (`STUDIO_CONNECTION_MAX_CONNECTIONS`) for one local
  server, or for one account in the cloud edition, is closed with `4429`.
- A connection that names no browser session is closed with `1008`.

Presence reports come from user actions, so real tabs stay far below these.

### Close Codes

A browser cannot read the HTTP status of a refused upgrade, so every refusal
Studio acts on is an accepted connection closed at once with a code from
`STUDIO_CONNECTION_CLOSE_CODES`:

| Code | Sent when | Studio does |
| --- | --- | --- |
| `1000` | The tab said goodbye, or the local server is stopping | Nothing after its own goodbye; reconnects on the schedule below otherwise |
| `1001` | The cloud edition closed a connection that stopped pinging | Reconnects on the schedule below |
| `1008` | The tab broke the message limits or the protocol, or named no browser session | Reconnects on the schedule below |
| `1011` | The server failed while handling the connection | Reconnects on the schedule below |
| `1013` | The cloud membership check could not get an answer | Reconnects on the schedule below |
| `4401` | No valid session cookie or Studio API token | Reloads the page |
| `4403` | Signed in, but not a member of Renku Cloud | Reloads the page, which shows the "not a member" page |
| `4408` | The connection reached its renewal time (cloud edition) | Reconnects at once |
| `4429` | The local server or the account already has 50 connections | Waits a random 4 to 6 minutes, then tries again |

A missing or foreign `Origin` gets a plain HTTP 403, and in the cloud edition a
request without `Upgrade: websocket` gets 426; a real Studio tab never sends
those. A failed attempt makes no follow-up HTTP request to learn why.

### Reconnecting

After any close that the table does not handle otherwise, attempt 1 waits a
random time between 0 and 10 s, and attempt n > 1 waits a random time between 0
and min(30 s, 2^n s). The spread turns a mass disconnect, such as after a
deploy, into a trickle of reconnects. The browser's `online` event, or the tab
becoming visible, starts one attempt early, but only when the last attempt was
more than 10 s ago. Each attempt sends the tab's cursor.

After 5 failed attempts in a row Studio shows the banner "Studio can't get live
updates on this network. Reload to try again." and keeps trying at the 30 s cap.
The banner goes away once a connection opens.

### Local Edition

`packages/studio/server/studio-connections.ts` attaches a `ws`
`WebSocketServer` to the upgrade event of the runtime's `http.Server`, and of
the Vite dev server in `pnpm dev:studio` and browser tests. It checks the
`Origin` and the token, answers pings, runs Core's handler for every message,
and checks for silent connections every minute.

Every second, for each opened connection, it reads the log after that
connection's cursor and sends what is new. This one path delivers both the
events the Studio server appends and the ones `renku` appends straight into
`studio-event-log.jsonl`, such as `renku project select` focus requests. It is
a local file read, not network traffic.

### Cloud Edition

The front door hands the upgrade to the account's AccountObject, which holds
the connections with Cloudflare's WebSocket hibernation API, answers pings
while asleep, pushes each event as it is appended, and renews each connection
50 to 70 minutes after it opened (`4408`). See `../cloud-edition.md`.

### Local HTTP Trust Boundary

The Studio event routes and the Studio connection are local, but they are still
HTTP. A random web page open in the user's browser must not be able to drive
Studio coordination by issuing requests to `127.0.0.1`.

The local trust mechanism is:

- generate a per-server runtime token and keep it in server memory;
- expose that token only to the served Studio app through same-origin bootstrap
  data;
- require the token on mutating Studio API routes, including the route that
  reports `studio.focusRequestFailed`, and on the Studio connection, which
  takes it from its `token` query parameter;
- reject unexpected `Origin` headers on mutating routes and on the Studio
  connection;
- keep `GET` routes non-mutating.

Browser API tokens have no time-based or inactivity expiration. They remain
valid for the server lifetime. An open tab recovers from a server restart through
`GET /studio-api/bootstrap`, which returns uncached bootstrap JSON and requires
the `X-Renku-Studio-Bootstrap: 1` header, rejects unexpected origins, and grants
no CORS access. The shared browser API transport refreshes missing tokens and
retries once after `STUDIO_SERVER021`, which is emitted before the route handler
runs. Concurrent requests share bootstrap retrieval. Other failures are not
retried, and recovery does not reload the page or discard unsaved edits. The
Studio connection does not refresh its token: a connection closed with `4401`
reloads the page.

CLI notification uses a separate `cliNotificationToken` in the runtime
descriptor. That token authorizes only local notification endpoints such as
`POST /studio-api/studio/events/project-resources-changed`. It does not
authorize project mutations. Runtime descriptors containing this token are
written with user-only permissions.

## Applying Events In The Browser

The browser Studio app should process `studio.focusRequested` events.

When receiving a focus request:

1. If the focus request targets `projectLibrary`, route the browser to `/`.
2. If the focus request targets `movieStudio` and has a non-stale `projectRef`,
   route the browser to `/projects/:projectName` when that project is not
   already open.
3. Load the project through `GET /studio-api/projects/:projectName`; do not use
   a hidden current-project endpoint or project-selection endpoint.
4. If the loaded project does not match `projectRef`, report
   `studio.focusRequestFailed` with `projectRefMismatch`.
5. If `refresh.project` is true, read the latest project data for the already
   open project.
6. If `refresh.library` is true and the project library is visible or needed,
   refresh the library.
7. Apply the requested focus inside the already-open screen.
8. Report the new presence over the Studio connection with `appliedRequestId`;
   the Studio server appends `studio.focusRequestApplied`.
9. If the focus cannot be applied, report it through
   `POST /studio-api/studio/events/focus-failures`, which appends
   `studio.focusRequestFailed`.

Browser route ownership is recorded in
`docs/decisions/0008-use-url-owned-studio-routes.md`. Coordination events may
drive Studio navigation, but they must do it through canonical browser routes,
not through hidden current-project state.

For `renku info set`, this produces:

```text
CLI updates SQLite.
CLI notifies the running Studio server.
Studio server appends studio.projectRefreshRequested.
Studio server appends studio.focusRequested.
Browser receives focus request over its Studio connection.
Browser refreshes the project.
Browser selects Project Information.
Browser reports its new presence with the applied request id.
Studio server appends studio.focusRequestApplied.
```

If a user changes the Studio selection in the UI, the tab reports its new
presence, engaged when its window has focus. This makes
`renku studio current --json` useful even when the latest focus was created by
direct UI interaction rather than a CLI command.

## Pending Requests

A pending focus request is a `studio.focusRequested` event that has not been
followed by either:

- a `studio.focusRequestApplied` event with `requestEventId` equal to the
  request id;
- a `studio.focusRequestFailed` event with `requestEventId` equal to the request
  id.

The projection should expose the latest pending request separately from the
latest applied live focus.

Do not overwrite or delete pending requests. If a newer request supersedes an
older one, the projection can report only the newest relevant pending request.
Older unresolved focus requests are historical events, not still-actionable UI
intent. A later `studio.focusRequested` event supersedes earlier focus requests
even when those earlier requests were never acknowledged.

Stale focus requests should not force surprising UI jumps long after they were
created.

Recommended v1 behavior:

- treat only the newest `studio.focusRequested` event as eligible to become the
  current pending request;
- when a tab receives a `studio.connection.events` message with multiple focus
  requests, apply only the newest focus request in that message;
- ignore pending focus requests older than five minutes when a tab loads and
  reads the pending request;
- keep old events in the log until compaction removes them;
- make the staleness rule part of the coordination service projection so the CLI,
  Studio server, and browser agree.

The TTL is a UI-application rule. It does not require deleting events.

Stale requests are never actionable current intent. Whether
`renku studio current --json` should also expose stale-request warnings for agent
explanation is tracked in the active implementation plan.

## Concurrency

Multiple agents or commands may update the same project close together.

V1 does not need complex conflict resolution. It does need to avoid corrupting
project data or coordination events.

Rules:

- project mutations must be short SQLite transactions;
- event appends must be atomic;
- multi-event CLI operations should use one `operationId`;
- final project validation happens after applying each patch;
- last writer wins for ordinary scalar field conflicts;
- a tab's presence is actionable current focus only while its session is live
  and it is the tab the person used last;
- newer focus requests may supersede older pending requests in projections.

This is enough for local agent-assisted v1 workflows.

SQLite mutations and live Studio notifications are not one database transaction.
The implementation must define partial failure behavior before shipping CLI
mutations that also request UI notification.

Minimum v1 behavior:

- if project validation fails, append no coordination event;
- if the SQLite mutation fails, append no success event;
- if the SQLite mutation succeeds and no fresh Studio runtime exists, skip
  resource-refresh notification without warning;
- if the SQLite mutation succeeds, Studio appears to be running, and live
  notification fails, report a structured warning that says the SQLite mutation
  committed but the running Studio app could not be notified;
- if one live event in a multi-event operation appends and the next append
  fails, the command reports the partial coordination failure with the shared
  `operationId`.

If a later product requirement needs stricter conflict detection, add explicit
version or compare-and-set behavior then. Do not add speculative locking around
every field now.

## File Growth And Retention

The event store is append-only, but its events are short-lived coordination
messages, not permanent project history. Tab presence is not in the log, so the
log grows only with agent and Studio actions, a few events per action.

Compaction runs once the log holds more than 2,500 events: at local Studio
server start, and in the cloud edition on the append that passes the limit.
Core's `selectRetainedStudioEvents`
(`packages/core/src/server/studio-coordination/event-retention.ts`) decides
what it keeps; each store only deletes the rest. It keeps:

- the newest 2,000 events;
- every `studio.generationPreviewsRequested` no tab has shown yet.

Do not implement ad hoc truncation that can break `renku studio current`.

The retention rule must preserve enough information to recompute:

- latest non-stale pending request;
- latest request failure relevant to agent feedback;
- delivery cursors or enough cursor state for browsers to recover cleanly.

Local cursors are byte offsets, so a tab that reconnects after a compaction
with a cursor past the new end gets `resetCursor: true` and continues from the
end. Cloud cursors are row sequences and stay valid across compaction.

## Validation And Failure Behavior

The coordination system should fail fast with structured errors.

Examples:

- invalid JSONL event line;
- unsupported event version;
- unsupported focus screen;
- missing project for a Movie Studio focus request that requires a project;
- selection id that cannot be resolved when enriching current context;
- event store path cannot be created or appended.

When reading projections, invalid historical events should be reported through a
structured diagnostic result.

Recommended v1 behavior:

- appending an invalid event fails fast;
- reading a malformed historical JSONL line records a structured warning and
  skips that line;
- unsupported current-version event shapes are structured warnings and skipped;
- unsupported future event versions are structured warnings and skipped unless a
  future compatibility decision says otherwise;
- projection should continue to later valid events whenever possible, because the
  coordination store is not the durable project data source.

This behavior must be tested. A single malformed historical line should not make
`renku studio current --json` permanently unusable.

For CLI JSON output:

- success writes result JSON to stdout;
- structured errors write diagnostic JSON to stderr;
- stdout remains empty on failure.
