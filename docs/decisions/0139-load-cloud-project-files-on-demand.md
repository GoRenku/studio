# 0139 Load Cloud Project Files On Demand

Date: 2026-11-13

Status: accepted (built by plan 0260; wake time, first image view and video
start are measured on app.gorenku.com after deploy)

Updates [ADR 0134](0134-run-the-cloud-edition-as-one-sandbox-per-person.md).
Implemented by plan 0260. Details:
[cloud edition](../architecture/cloud-edition.md#project-folders) and
[cloud release checks](../operations/cloud-release-checks.md).

## Context

The first Renku Cloud sandbox restored every file of every project at each
wake, and opening the sample film downloaded its 433 MB archive into the
sandbox and uploaded the unpacked 437 MB back to storage. With only the sample
in an account, a wake took minutes on 13 November, every later wake repeated
the download, and no account could hold more than the sandbox's 8 GB disk.

## Decision

- **Files load when they are opened.** A wake restores the account's settings
  and each project's database only. Every other project file is listed at once
  and fetched from storage the first time something opens it, then read from
  the sandbox disk until the sandbox sleeps.
- **Renku's file code does not change.** The project folder is two layers put
  together in the sandbox image: a read-only view of the saves (`s3fs` reading
  the front door's file view, which serves stored files by path) and a local
  change layer on top (`fuse-overlayfs`). Core, Studio, the CLI and the MCP
  server keep using Node's `fs`.
- **The view is pinned per wake.** The Durable Object fixes the saves the
  folder shows when it starts the container and gives the same pin to the
  container and the file view, so the folder never changes under the change
  layer.
- **Saves come from the change layer.** The Saver applies the change layer to
  the pinned file list and reads only files created or changed.
- **The sample film is placed, not downloaded.** Each release is published
  once into a reserved sample-library account. An account without the sample
  sees it in its pin; opening it copies the release into the account inside
  storage and writes its database.
- **Local projects move in from local Renku.** `renku cloud sign-in` signs a
  computer in the way an AI app does; `renku cloud upload --project <name>`
  sends a project straight to storage as a new project, resumable by
  fingerprint. A project already in the account is never replaced from a
  laptop.

## Consequences

- Wake time and save time no longer grow with project size, and the sandbox
  disk no longer caps it: it holds only files opened this wake and changes.
- The first open of a file after a wake waits for its download, and changing
  or moving a file that was never opened downloads it first.
- The container starts as root to mount, then runs everything as `renku`.
- The front door gains the file view, the sample library and project uploads;
  its downloads API and Core's sample film mirror setting are gone, and the
  operator import script is replaced by `renku cloud upload`.
- If the layered folder failed in the real container, the fallback is plan
  0255: a file store in Core that fetches missing files itself.
