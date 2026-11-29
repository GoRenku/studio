# 0265 Announce FDX Export Changes Instead Of Polling Them

Status: complete 2026-11-17 (deployed as version bdb20a42 and measured on Renku Cloud)
Date: 2026-11-17

## Review Attention

- **Changes an accepted decision.** ADR 0093 says Studio checks the FDX
  handoff file "every three seconds after the preceding check finishes" while
  a Project is open and visible. This plan replaces that timer with change
  announcements; decision record 0142 records it and ADR 0093 gets a one-line
  pointer to it. The rest of ADR 0093 (stable reads, review, apply) is
  unchanged.
- **Why now (measured):** in the idle hour after plan 0264 shipped
  (2026-11-17 16:27–17:27 UTC), the check made 2,375 requests from three
  visible tabs and cost the ProjectObjects 322.6 s of active time and 484,224
  rows read; it is now Renku Cloud's largest idle cost, about as large per
  visible project tab as the removed coordination poll.
- **New resource key:** `screenplay:fdx-export`, announced over the existing
  Studio connection with `studio.projectResourcesChanged` whenever the
  handoff file or its accepted baseline may have changed.
- **Changed contract:** `FdxExportReplacement` gains `resourceKeys`, as other
  Core change reports have. The key is defined once as
  `STUDIO_FDX_EXPORT_RESOURCE_KEY` in Core's client contract, so the browser
  and the server share it.
- **New local-only behaviour:** the local Studio server checks the handoff
  file's size and modification time once a second for the Projects its
  connected tabs show, and announces a change. This is a file stat on the
  person's computer, not a request, and it is the only way to notice Final
  Draft (or the agent) saving straight into the project folder. The Cloud
  has no such check: every change there goes through Core.
- **Kept unchanged:** the four `fdx-update` routes and their answers, stable
  reads 750 ms apart, review, apply, the review fingerprint, the dialog, the
  upload and download in the Cloud, and `renku screenplay fdx update`'s
  output. The Codex panels' own 2 s polling is not part of this plan (it
  belongs to the operating-limits work).
- **Behaviour change the person can notice:** none intended. A change still
  appears in the open tab within about a second locally and at once in the
  Cloud; returning to a tab still checks.

## Summary

`useFdxUpdate` is mounted on every Movie Studio screen and, while the tab is
visible, asks `GET /screenplay/fdx-update` every 3 seconds. Each answer opens
the Project and reads and hashes the whole handoff file. Locally that is free;
in the Cloud each check is a front-door request, a ProjectObject wake and a
file read, around 1,200 an hour per visible project tab.

The outcome: Studio checks the handoff file only when something says it may
have changed, or when the person comes back to the tab. Everything that can
change it announces `screenplay:fdx-export` on the Studio connection.

## Context

- `docs/decisions/0093-review-detected-external-fdx-updates.md` and
  `docs/architecture/screenplay-fdx-import.md` (Detected External Exports).
- `plans/active/0264-push-studio-events-over-websockets.md` (complete): the
  Studio connection, presence and push this plan uses.
- Code: `packages/studio/src/features/movie-studio/screenplay/external-file/use-fdx-update.ts`
  (the 3 s loop), `packages/studio/server/routes/screenplay/fdx-updates.ts`,
  `packages/core/src/server/screenplay/fdx/external-file.ts`,
  `export-file-transfer.ts`, `report.ts`,
  `packages/cli/src/commands/screenplay/fdx-update.ts`,
  `packages/studio/src/hooks/use-studio-resource-refresh.ts`.

### Every way the handoff file or its status changes

| Change | Edition | Announced by (after this plan) |
|---|---|---|
| Studio upload (`PUT …/fdx-update/file`) | both, used in the Cloud | the route, from Core's report |
| `renku screenplay fdx update --source` (the agent's way in the Cloud) | both | the CLI command, from Core's report |
| First FDX import, re-import, apply of a reviewed update (the accepted baseline moves) | both | the existing import/apply announcements, whose keys now include `screenplay:fdx-export` |
| Final Draft or the agent saves into `<project>/screenplay/edit/script.fdx` on disk | local | the local server's file check |
| The file is deleted or replaced on disk | local | the local server's file check |
| A Project rewind on the Cloud history page | Cloud | not announced, like every other resource after a rewind; the tab checks when the person returns to it |
| The tab was disconnected and its catch-up started from the end of the log | both | not announced; the tab checks when it reconnects with `resetCursor` (see Client) |

## Design

### Core

- `STUDIO_FDX_EXPORT_RESOURCE_KEY = 'screenplay:fdx-export'` in
  `client/screenplay/fdx-updates.ts`; `studioScreenplayFdxExportResourceKey()`
  in `studio-coordination/resource-keys.ts` returns it, exported like the
  others.
- `screenplayFdxResourceKeys()` (`screenplay/fdx/report.ts`) adds it, so every
  import, refresh and apply announcement carries it.
- `replaceFdxExportFile` returns `resourceKeys: [studioScreenplayFdxExportResourceKey()]`;
  `FdxExportReplacement` gains the field (it has no schema).
- A source-only acceptance (refresh) reports the export key with the asset
  key: the screenplay is unchanged, but the accepted baseline moved.
- `readFdxExportLocation(input: FdxUpdateProjectInput): Promise<{ exportPath: string }>`
  in `screenplay/fdx/external-file.ts`: where the handoff file is, or would
  be, for any Project. Used by the local server only; it opens no file.
  Answering for Projects without an import keeps the local check from
  re-opening their database each second to learn when an import arrives; a
  change announced for such a Project costs one status check answering
  `notApplicable`.

### Announcers

- Studio route `PUT /screenplay/fdx-update/file`: after Core answers, appends
  `studio.projectResourcesChanged` with the report's keys, as the apply route
  already does.
- CLI `screenplay fdx update`: calls `appendStudioResourceChangedEvent` with
  the report, as other changing commands do.
- Local server `server/fdx-export-check.ts`:
  `attachFdxExportCheck({ store, homeDir?, log })` runs once a second while
  any connected tab shows a Project:
  1. takes the Projects named by live presence rows
     (`LocalStudioBrowserSessionStore.shownProjects()`, new);
  2. resolves each Project's handoff location once with
     `readFdxExportLocation` (again only if that failed, logging the failure
     once);
  3. `fs.stat`s the file and compares `size` and `mtimeMs` (or "absent") with
     the last value it saw for that Project;
  4. on a difference after the first observation, appends
     `studio.projectResourcesChanged` with `screenplay:fdx-export`; the
     existing log follower pushes it to the tabs.
  It stops checking a Project when no tab shows it. Errors from `stat` other
  than "not found" are logged once per Project and checked again next second.

### Client

`useFdxUpdate` keeps its state machine, dialog and actions, and changes only
when it checks:

- **Checks:** on mount and Project change; when the window gains focus or the
  tab becomes visible; on `online`; when a `screenplay:fdx-export` change
  arrives (through `useStudioResourceRefresh`, the one place resource events
  are subscribed); after upload, apply and dismiss (as now); and when the
  Studio connection reconnects with `resetCursor` (the coordination hook
  dispatches the existing `renku:studio-resource-changed` event with
  `screenplay:fdx-export` for the open Project, so this needs no new event).
- **Settling:** when a check answers `settling`, the hook checks again after
  1 s, at most 30 times in a row; any other answer ends it.
- **Open review:** while the review dialog shows a review, any resource change
  of the open Project re-verifies its fingerprint (today this runs every
  3 s), so a change to Scenes, Beats, Shot Plans or takes still marks the
  review stale.
- **Removed:** the 3 s timer and its rescheduling.

### Cost (measured before, estimated after)

| One visible project tab, one hour | Before (measured 2026-11-17) | After |
|---|---|---|
| `GET …/fdx-update` | about 1,000–1,200 | one per focus, return, or announced change |
| ProjectObject active time | about 100 s per tab | a few hundred ms per change |

## Architecture Shape Gate

- **Core** owns the key, the report field and the location helper; no
  transport or timer code.
- **Studio server (local)** owns only the file check in
  `server/fdx-export-check.ts`, wired beside `attachStudioConnections` in
  `runtime.ts` and `vite.config.ts`; `local-browser-session-store.ts` gains
  `shownProjects()`. The route change is two lines in
  `routes/screenplay/fdx-updates.ts`.
- **Cloud**: no change beyond what Core's announcements already do in the
  ProjectObject.
- **Client**: `use-fdx-update.ts` loses its timer and gains a
  `useStudioResourceRefresh` subscription; `use-studio-coordination.ts`
  dispatches the reset announcement.
- **Forbidden:** any new timer in the client that asks the server on a
  schedule; FDX knowledge in the Studio connection or the presence store;
  stat logic in Core; a Cloud-side watcher.
- **Stop and revise** if the file check grows beyond stat-and-announce, or if
  a second subscription to resource events appears outside the shared hook.

## Contracts

- Resource key `screenplay:fdx-export` (`studioScreenplayFdxExportResourceKey`).
- `FdxExportReplacement.resourceKeys: string[]` (schema updated).
- Core `readFdxExportLocation`.
- `LocalStudioBrowserSessionStore.shownProjects(): StudioProjectRef[]`.
- `attachFdxExportCheck({ store, projectData, homeDir?, log? }): { check(), close() }`
  in `packages/studio/server/fdx-export-check.ts`.
- Decision record `docs/decisions/0142-announce-fdx-export-changes.md`.

## Implementation Slices

1. **Core:** key, report keys, `FdxExportReplacement.resourceKeys`,
   `readFdxExportLocation`; tests.
2. **Announcers:** Studio upload route, CLI `screenplay fdx update`, local
   `fdx-export-check.ts` with `shownProjects()`, wiring in `runtime.ts` and
   `vite.config.ts`; tests.
3. **Client:** `use-fdx-update.ts` without the timer; reset announcement in
   `use-studio-coordination.ts`; tests.
4. **Docs:** decision record 0142, ADR 0093 pointer,
   `screenplay-fdx-import.md` (Detected External Exports),
   `studio-coordination-events.md` (resource keys).
5. **Deploy and measure (needs the go-ahead):** one visible tab on a Project
   for an hour; expect no `fdx-update` requests without a focus or change.

   Results, 2026-11-17 (version bdb20a42, deployed with `pnpm deploy:cloud`):
   - The Studio tab in the Claude browser pane opened Basilica at 19:30:59 UTC
     and made one status check; the old code would have made five in the
     first 15 s.
   - Idle hour 19:31–20:31 UTC (Cloudflare GraphQL Analytics):
     - `GET …/screenplay/fdx-update`: 3, all from the pane at 19:46–19:47
       when it regained focus (2,375 in the hour measured before, from three
       tabs; about 1,000–1,200 per visible tab).
     - ProjectObject: 3 requests, 0.47 s active, 0.14 s CPU, 3,777 rows read
       (before: 2,348 requests, 322.6 s active, 12.9 s CPU, 484,224 rows).
     - AccountObject: 26 requests, 0.60 s active, 0.15 s CPU; 2 WebSocket
       messages sent, 0 counted in, at most 2 connections open.
     - Front door: 919 requests, 0 errors. All but a handful came from
       scanners probing paths such as `/.env` and following the 302 to
       `/cloud/sign-in`; Studio's own requests were the 3 checks above and 3
       start-up reads from a Chrome tab.
   - After the hour the pane's connection was still live (no live-updates
     banner).

## Tests And Guardrails

- Core: key in import/apply/refresh reports; `replaceFdxExportFile` report
  keys; `readFdxExportLocation` gives the Project folder's handoff path with
  or without an import.
- CLI: `screenplay fdx update` announces `screenplay:fdx-export`.
- Studio route: upload appends the announcement.
- Local check (real files, fake clock): a save into the handoff file is
  announced within one tick; a delete is announced; nothing is checked when
  no tab shows the Project; the first observation is not announced.
- Client (fake timers): no status request in 10 minutes without a trigger;
  one per focus, visibility, `online`, announcement and reset; settling
  re-checks every second and stops after 30; an open review re-verifies on a
  Project resource change.
- Architecture: the existing check that resource events are subscribed only
  in `use-studio-resource-refresh.ts` stays green.
- End to end (local browser regression suite): an FDX saved into the project
  folder opens the review dialog without a reload.

## Documentation

- New `docs/decisions/0142-announce-fdx-export-changes.md`; ADR 0093 gains
  "Detection timing superseded by ADR 0142."
- `docs/architecture/screenplay-fdx-import.md`: how changes are detected.
- `docs/architecture/reference/studio-coordination-events.md`: the key.

## Final Verification

- `pnpm check`; focused Core, CLI, Studio and Cloud tests; local browser
  smoke and regression suites.
- `git diff --stat`; `use-fdx-update.ts` and `fdx-export-check.ts` stay small
  and single-purpose.
- After deploy: the idle-hour measurement in slice 5.

## Completion Checklist

### Review Area

- [x] No client timer asks the server on a schedule.
- [x] Only the local server stats files; Core and the Cloud do not.
- [x] Module shape matches the Architecture Shape Gate.

### Architecture And Contracts

- [x] `screenplay:fdx-export` defined once in Core and announced by every
      writer in the table.
- [x] `FdxExportReplacement.resourceKeys` in the type (it has no schema).
- [x] `readFdxExportLocation` added.

### Implementation Slices

- [x] Slice 1: Core.
- [x] Slice 2: announcers and the local file check.
- [x] Slice 3: client.
- [x] Slice 4: docs and decision record.
- [x] Slice 5: deploy (after approval) and measurement.

### Tests And Guardrails

- [x] Core, CLI, route, local check and client tests above.
- [x] Local browser test: a saved FDX opens the review without a reload
      (the existing `screenplay-fdx-update` regression spec, now passing
      through the file check; smoke suite passes too).

### Documentation

- [x] Decision record 0142 and the ADR 0093 pointer.
- [x] `screenplay-fdx-import.md` and `studio-coordination-events.md`.

### Final Verification

- [x] Root check and browser suites pass.
- [x] `git diff --stat` and file-size review.
- [x] Idle hour on Renku Cloud shows no unprompted `fdx-update` requests.
- [x] Only then mark the plan complete.
