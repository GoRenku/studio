# 0142 Announce FDX Export Changes Instead Of Polling Them

Date: 2026-11-17

Status: accepted

Implemented by plan 0265. Supersedes only the detection timing of
[ADR 0093](0093-review-detected-external-fdx-updates.md); its stable reads,
review and apply stand. Details:
[Screenplay FDX import](../architecture/screenplay-fdx-import.md#detected-external-exports).

## Context

ADR 0093 had every open, visible Project tab ask for the FDX update status
every three seconds. Each answer opens the Project and reads and hashes the
whole handoff file. Locally that cost nothing; on Renku Cloud each check is a
request, a ProjectObject wake and a file read. In the idle hour measured on
2026-11-17, after plan 0264 moved Studio events to WebSockets, the check made
2,375 requests from three tabs and kept the ProjectObjects active for 322.6 s:
Renku Cloud's largest idle cost.

Studio tabs now hold a live connection that pushes
`studio.projectResourcesChanged` events (ADR 0141), so Studio can be told when
the handoff file may have changed instead of asking.

## Decision

- The resource key `screenplay:fdx-export` (`STUDIO_FDX_EXPORT_RESOURCE_KEY`
  in Core's client contract) means the handoff file or its accepted baseline
  may have changed.
- Every writer announces it:
  - Core's FDX import, refresh and apply reports include it, so their existing
    announcements carry it;
  - `replaceFdxExportFile` reports it; Studio's upload route and
    `renku screenplay fdx update` announce that report;
  - the local Studio server stats the handoff file of each Project a live tab
    shows, once a second, and announces a change in size or modification time.
    This is the only way to notice Final Draft or the agent saving straight into
    the Project folder. Renku Cloud has no such check: every change there goes
    through Core.
- Studio checks the status on opening a Project, when the window gains focus or
  the tab becomes visible, on `online`, on an announced `screenplay:fdx-export`
  change, after its own upload, apply and dismiss, and when its connection
  resumes from the end of the event log (the tab announces the key to itself,
  since missed events are not replayed).
- While the status answers `settling`, Studio asks again every second, at most
  30 times in a row.
- While a review is open, any announced change to the Project re-verifies its
  fingerprint, so changed Scenes, Beats or Shot Plans still mark it stale.
- No client timer asks the server on a schedule. Core does not stat files and
  holds no timer.

## Consequences

- An idle Project tab makes no FDX requests. A change appears at once on Renku
  Cloud and within about a second locally.
- A Project rewound on the Cloud history page is not announced, like every other
  resource after a rewind; the tab checks when the person returns to it.
- The local file check reads only file metadata, for shown Projects only.
