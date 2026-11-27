# Renku Cloud Release Checks

Date: 2026-11-14

Status: current (plan 0261; run after every deploy)

Architecture: [Renku Cloud edition](../architecture/cloud-edition.md).
Decisions: [ADR 0140](../decisions/0140-run-renku-cloud-on-durable-objects.md)
and [ADR 0137](../decisions/0137-reach-renku-cloud-only-through-the-ai-apps-tools.md).
Design and case ids: [Renku Cloud Parity](../architecture/renku-cloud-parity.md).

Some facts about Renku Cloud can only be checked on Cloudflare, or with apps
and accounts that Renku's own tests cannot reach: timings on the real domain,
R2's check of presigned uploads, Cloudflare Images, point-in-time restore,
the Codex desktop app, and three providers' MCP servers. These checks prove
them with a real account and the smallest paid requests. A check that proves
parity cases lists them on its `Cases:` line, which `pnpm check:cloud-parity`
reads; keep that line to case ids only.

Run them after the person deploys with `pnpm deploy:cloud`
([cloud deploy](cloud-deploy.md)), and before inviting anyone to a new
version. The checks never deploy on their own; the one step that needs a
second deploy (V7) says so, and the person decides whether to run it.

## Before You Start

1. **The deploy.** `pnpm deploy:cloud` has finished, and
   `https://app.gorenku.com` shows the Project Library for your signed-in
   account. Note the deployed commit (`git rev-parse HEAD` in the studio
   checkout).
2. **The Renku plugin, signed in to Renku Cloud.** Add `GoRenku/renku-plugin`
   in the app you check with, as V16 (Claude app) and V17 (ChatGPT app)
   describe, or run `renku cloud sign-in` on a computer with Renku. To check an
   unreleased build, run `pnpm codex:dev` in studio-skills for Codex, or add
   its `dist/renku-marketplace/` after `pnpm build:plugin`. The plugin's
   Renku Cloud connection is `renku-cloud`, at `https://app.gorenku.com/mcp`.
3. **Provider accounts** (V2–V5). fal, ElevenLabs and Replicate accounts with
   a little credit. Connect each provider's own MCP server in the AI app you
   use for its check, signed in with that account, following the provider's
   guide: [fal](https://fal.ai/docs/model-apis/mcp),
   [ElevenLabs](https://elevenlabs.io/docs/eleven-api/resources/mcp-server),
   [Replicate](https://replicate.com/docs/reference/mcp.md). Their tools must
   appear in the app's tool list.
4. **A test project.** A small project in your Renku Cloud account with one
   Cast Member who has one Look, at least two images and one short video in
   the project. Ask the agent to make them with the casting-director skill if
   the project has none. Keep its Studio open in your browser at
   `https://app.gorenku.com`.
5. **Small requests.** Every paid request in these checks is one output at the
   cheapest settings the route offers, unless a step says otherwise.

Write down, for each check: pass or fail, the date, the deployed commit, the
numbers a step asks for, and for a failure the step that failed and what you
saw. A failure with an alternative needs the user's decision before anyone is
invited. Record the timings of V6 in plan 0261's Final Verification as well.

## V1: Codex Desktop Panels Against The Cloud `/mcp`

Cases: G1

Panels open in the Codex desktop app today. This check proves they also work
when the panel server runs in the Project's ProjectObject behind
`https://app.gorenku.com/mcp`.

Steps, in the Codex desktop app with the Renku plugin signed in to Renku Cloud:

1. Start a new chat on the test project and ask: "Use media-producer to make
   one cast profile image for <Cast Member> with fal, using <project image> as
   a reference. Review it in the panel."
2. When the agent opens the generation review, check the panel.
3. Click the reference to open it at full size, and check the request and the
   cost estimate in the panel.
4. Approve in the panel. (The rest of the generation is V2's; you may stop
   here, or carry on to finish V2 at the same time.)
5. Ask the agent to open the casting board for the Look. Check that its
   candidate images load.
6. Ask the agent to open another project, then go back to the open casting
   board and choose a candidate.
7. Leave a panel with media open for more than an hour, then scroll through
   its media again.

Expected:

- At step 2 the review opens as a panel inside Codex, not as chat steps, with
  the reference thumbnail shown inline (made by Cloudflare Images).
- At step 3 the full-size reference loads from a
  `https://app.gorenku.com/cloud/links/media/<token>` link.
- At step 4 the agent receives the approval and carries on.
- At step 5 the casting board shows the candidates.
- At step 6 the choice reaches the agent: the panel's messages still go to
  the test project's object, which keeps its records, after the current
  project changed.
- At step 7 every image still loads: the panel fetched a new link before the
  old one expired.

If it fails: the alternative is that Codex uses the chat steps, as Claude Code
and the Codex CLI do. Turning panels off for Codex in Renku Cloud is a change
to Renku, so record what failed (the step, and any message in the panel or the
chat) and decide it with the user before inviting anyone. A thumbnail that
fails with `CLOUD_VIEW_IMAGES_UNAVAILABLE` or `CLOUD_VIEW_PREVIEW_FAILED` is
V9's failure; run V9 first.

## V2: fal

Cases: F6

Proves fal's live tool list can run Renku's flow, that fal fetches Renku's
reference links, and that results carry the request id and, for drafts,
`draft_id`.

Steps, in Codex or Claude Code with the Renku plugin signed in to Renku Cloud and fal's MCP
server connected:

1. Ask the agent to list fal's MCP tools. Write down the tools for submitting
   a queued request, checking its status and fetching its result, and any
   schema or price tool.
2. Ask: "Use media-producer to make one image of <Cast Member> with fal,
   using <project image> as a reference, at the smallest size." Approve the
   review (V1's panel, or Studio Preview, or in chat).
3. Watch the agent's calls. It should run `generation native-request` with the
   review and its hash, submit that request with fal's queue tool, run
   `generation job record`, check status until the request completes, fetch
   the result, bring the output in with one `renku_upload` call by `url`, and
   import it with `media import --job <id> --receipt <file>`.
4. Ask the agent to run `renku generation job list --json`, and
   `renku asset list --owner cast:<id> --include-generation-provenance --json`.
5. Open the new image's Asset Inspection in Studio.
6. Ask for one Seedance 2.5 draft with fal, following Media Producer's
   Seedance 2.5 draft guide, at the cheapest draft settings it names.

Expected:

- Step 1 lists tools for submit, status and result, so the fal skill's cloud
  section can be followed. If their names differ from the skill's words,
  note them.
- Step 3: the native request holds
  `https://app.gorenku.com/cloud/links/provider-input/<token>` links where the
  review had `$file` markers; fal accepts them, and the image visibly uses the
  reference.
- Step 4: the job is `imported`, and the image's provenance is the review
  document with `receipt.requestId` set to fal's request id. The provenance
  holds `$file` markers, never links.
- Step 5 shows the request, as for a local generation.
- Step 6: fal's result carries `draft_id`; the agent records it as the job's
  `draftId` and keeps it in the receipt, and the imported video's provenance
  has `receipt.draft_id`.

If it fails:

- fal's tools cannot send a native request exactly, or cannot submit, check
  and fetch: fal stays unusable in Renku Cloud until decided. The alternative
  is to take fal out of the cloud version, as Pika was (its Engines
  `cloudGeneration` becomes `unavailable` and its skill says so). Decide it
  with the user.
- fal cannot fetch the reference links: run `curl -I "<link>"` on your
  computer. It should answer 200 with the file's real content type. Record
  fal's error. Requests without reference files still work; requests with
  them are blocked until decided.
- No `draft_id`: finishing a draft later (F13) does not work for cloud
  generations. Record it in the parity design's F13 row and tell the user.

## V3: ElevenLabs

Cases: F15, F6

Proves ElevenLabs' MCP server gives exact control of the model, the voice,
the seed and the number of takes, for voice samples and dialogue audio.

Steps, in Codex or Claude Code with the Renku plugin signed in to Renku Cloud and ElevenLabs' MCP
server connected:

1. Ask the agent to list ElevenLabs' MCP tools and show the parameters of its
   text-to-speech tool. Write down whether it takes an exact model id, a voice
   id, a seed, the voice settings and the output format.
2. Ask: "Use casting-director to give <Cast Member> a voice sample: one short
   line, spoken with ElevenLabs voice <voice id>." Approve the review.
3. Watch the agent's calls. It should run `generation native-request`, send
   the request with ElevenLabs' speech tool using exactly the native request's
   model, voice id, settings, output format and seed, upload the audio in one
   `renku_upload` call, and attach it with `cast voice attach`, with the voice
   identity `{"provider":"elevenlabs","voiceId":"<voice id>"}`.
4. Ask the agent to run `renku cast voice show --cast <id> --voice <name> --json`
   and listen to the sample in Studio.
5. Ask for two takes of one line of dialogue for a Shot Plan as Dialogue
   Audio, with a fixed seed. Approve the review.
6. Ask the agent to run `renku generation job list --json`, then open each
   take's Asset Inspection in Studio and listen to both takes.

Expected:

- Step 1: the tool takes the exact model id, voice id and seed.
- Step 3: what the agent sent matches the native request field by field.
- Step 4: the Cast Voice exists with the sample attached, and the sample is
  spoken in that voice.
- Steps 5 and 6: two requests, each with its own recorded job and receipt
  (`byteLength` and `outputFormat`), imported together in one
  `media import --file` list with `--turns`; each take's provenance names the
  approved model, voice and seed.

If it fails (the tool cannot set the model, voice or seed exactly, or cannot
make the takes): the alternative is that the agent sends Renku's native
request to ElevenLabs itself, from the person's computer, with the person's
own ElevenLabs key kept there, then uploads, records and imports as usual.
Renku Cloud still holds no key. This changes the ElevenLabs skill's cloud
section, which today forbids calling the API with a key; decide it with the
user.

## V4: Replicate

Cases: F6

Proves Replicate's remote tool list can run Renku's flow.

Steps, in Codex or Claude Code with the Renku plugin signed in to Renku Cloud and Replicate's
MCP server connected (its sign-in asks for the person's Replicate token,
which Replicate keeps):

1. Ask the agent to list Replicate's MCP tools. Write down the tools for
   creating a prediction for a model or a pinned version, reading a
   prediction, and cancelling one.
2. Ask: "Use media-producer to make one image of <Cast Member> with
   Replicate, using <project image> as a reference, at the smallest size."
   Approve the review.
3. Watch the agent's calls. It should run `generation native-request`, create
   the prediction with exactly the native request's model or version and
   input, run `generation job record` with the prediction id, check the
   prediction until it succeeds, and then, within the hour Replicate keeps its
   outputs, upload the output by `url` and import it with
   `media import --job <id> --receipt <file>`.
4. Ask the agent to run `renku generation job list --json` and
   `renku asset list --owner cast:<id> --include-generation-provenance --json`.

Expected:

- Step 1 lists tools to create and read predictions.
- Step 3: the prediction's input is the native request's, with
  `https://app.gorenku.com/cloud/links/provider-input/<token>` links that
  Replicate fetched; the image uses the reference.
- Step 4: the job is `imported`, and the provenance's receipt has
  `requestId` (the prediction id) and `status: "succeeded"`, with no output
  or API links.

If it fails (the tools cannot create a prediction with the exact input, or
cannot read it back): the alternative is to take Replicate out of the cloud
version, as Pika was (its Engines `cloudGeneration` becomes `unavailable` and
its skill says so). Decide it with the user.

## V5: A Casting Round Finished In A New Session

Cases: F8

Proves that provider jobs recorded in one session are found and finished by
a new session, after the account's objects have left memory.

Steps, in the Codex desktop app with the Renku plugin signed in to Renku Cloud and fal's MCP
server connected:

1. Save casting defaults for the test project: one fal image model with two
   candidates, at the lowest detail (in the Casting round panel's save box,
   or ask the agent to use `renku settings casting set`).
2. Ask: "Use casting-director to run a casting round for <Cast Member>'s
   <Look> from the casting defaults." Approve the round in the Casting round
   panel.
3. Watch the agent's calls until it has run `generation job record` for both
   candidates. Then stop the chat before it imports anything (press stop in
   Codex).
4. Ask nothing else. Close every Studio tab and panel, quit Codex, and wait at
   least 15 minutes, so no request reaches the account and Cloudflare evicts
   its objects.
5. Start Codex and a new chat, and ask: "Finish the unfinished generation jobs
   in <project>."
6. Ask the agent to run `renku generation job list --json`, then open the
   Look's casting board.

Expected:

- At step 5 the agent runs `renku generation job list --unfinished` and gets
  both jobs, with their reviews and fal request ids, from the Project
  database.
- It checks each with fal's status tool, uploads both outputs in one
  `renku_upload` call, and imports them in one `media import --file` list,
  each entry with its job and receipt.
- At step 6 both jobs are `imported`, `--unfinished` lists none, and the
  casting board shows both candidates in the round.

If it fails: there is no alternative route. A Project that loses recorded
jobs, or a new session that cannot finish them, blocks the release. Record the
step and the job ids from the first chat, and tell the user.

## V6: Cold And Warm Timings On `app.gorenku.com`

Cases: J1, A1

Proves Studio and the agent tools answer quickly on Cloudflare's network, not
only in Wrangler's local runtime (where the Worker's first request took about
1.5–1.9 s, warm Studio reads 2–13 ms and an agent command 15–40 ms).

Steps, in a browser with its developer tools' network panel open, and in
Claude Code or Codex with the Renku plugin signed in to Renku Cloud:

1. Right after the deploy, before anything else uses the account, load
   `https://app.gorenku.com`. Write down the time to the first byte of the
   page and of the first `/studio-api/` request: this is the Worker's first
   request on a new version.
2. Open the largest Project in the account from the Project Library (a copy
   of Urban Basilica moved in with `renku cloud upload`, as in V13). Write
   down the time of `GET /studio-api/projects/<name>`.
3. Reload, and open the same Project again. Write down the same request.
4. Open the storyboard view of a scene and write down the slowest
   `/studio-api/` request and the time to the first image.
5. Let the account sit with no request for 15 minutes, then open the Project
   again and write down `GET /studio-api/projects/<name>`.
6. In the AI app, ask the agent to run one `renku_command` batch of
   `info show`, `cast list` and `screenplay show --outline`, and write down
   how long the tool call took. Run it again and write it down again.

Expected:

- Step 3 (warm Project open): time to first byte under 100 ms.
- Step 5 (the Project's object started again): under 1 s.
- Step 6: the second call takes less time than starting the three commands
  on a laptop (0.5–0.8 s each).
- Steps 1 and 4: recorded; no target.

If it fails: record every number and the slow request, and tell the user
before anyone is invited. The plan's slice 0 numbers on Cloudflare (cold
Project open 155–339 ms, warm 49–86 ms per request) are the comparison.

## V7: A Batch That Outlives Its 45-Second Answer

Cases: A2

Proves a batch keeps running in the AccountObject after its first call
answers, that the agent can keep waiting with the run id, and that a run lost
in a restart says so.

Steps, in Claude Code or Codex with the Renku plugin signed in to Renku Cloud:

1. Ask the agent to record a staging for one Shot Plan of the test project
   with `shot-plan staging record`, and not to open the recorder link until
   asked.
2. Wait for the tool call to answer.
3. Open the recorder link the answer carries in your browser, record, and
   save.
4. Ask the agent to keep waiting with the run id.
5. Optional, only when the person agrees to deploy the same commit again:
   start step 1 again, and while the batch is running, the person runs
   `pnpm deploy:cloud`. After the deploy, ask the agent to keep waiting with
   the run id.

Expected:

- Step 2: after about 45 seconds the answer is
  `{ status: 'running', runId, finished, total, runningCommand }`, and
  `runningCommand.stdout` holds the recorder link.
- Step 4: the batch completes with the command's answer, and the recording
  is in the Project.
- Step 5: passing the run id back answers `CLOUD_COMMAND_RUN_LOST`, saying to
  check the project state before running the commands again.

If it fails: a batch that stops when its first call answers, or a run id that
answers anything else after a restart, blocks the release. Record the run id
and the answers.

## V8: R2 Checks The SHA-256 Of A Presigned Upload

Cases: C1

Proves that R2 enforces the `x-amz-content-sha256` a presigned upload link is
signed with (D5), so a large upload is checked without being read back.

Steps, on your computer and in the AI app:

1. Make two different files over 95 MB, for example with
   `head -c 120000000 /dev/urandom > big-a.bin` and the same for `big-b.bin`.
   Compute each one's SHA-256 with `shasum -a 256`.
2. Ask the agent to bring `big-a.bin` in with `renku_upload`, passing its
   exact size and SHA-256, and to send it with the `uploadHeaders` the answer
   gives: `curl -T big-a.bin -H "x-amz-content-sha256: <sha256>" "<uploadUrl>"`.
3. Ask the agent to run any `renku_command`, then download the uploaded path
   with `renku_download` and compare its SHA-256 with the original.
4. Ask for a second link with `big-a.bin`'s size and SHA-256, and send
   `big-b.bin` to it, with `big-a.bin`'s header.
5. Ask for a third link the same way and send `big-a.bin` to it without the
   header.
6. Ask the agent to run any `renku_command`.

Expected:

- Step 2: R2 accepts the upload.
- Step 3: the file is in the Project under `tmp/uploads/`, and the SHA-256s
  match.
- Steps 4 and 5: R2 refuses each upload with an error answer. Record its
  status and error code.
- Step 6: neither refused upload became a Project file; their pending
  uploads are deleted after 7 days.

If it fails (R2 accepts mismatched bytes, or an upload without the header):
large uploads are not checked. Do not invite anyone; the alternative, reading
the blob back to hash it in the ProjectObject (about 31 s per GB), is a
change to Renku to decide with the user.

## V9: `renku_view` Image Previews Through Cloudflare Images

Cases: D1, D3

Proves the Images binding resizes stored images on the deployed account, and
that a video answers with a download link.

Steps, in the AI app:

1. Ask the agent to look at two project images and one project video with one
   `renku_view` call.
2. Ask the agent to fetch the video's link with `curl -I` and with
   `curl -r 0-1023 -o /dev/null -w '%{http_code}'`.

Expected:

- Step 1: each image comes back as a JPEG at most 1,024 px on its long edge;
  the video comes back as a note with a one-hour
  `https://app.gorenku.com/cloud/links/download/<token>` link and the advice
  to take frames locally with ffmpeg.
- Step 2: `200` with the file's size, then `206` for the range.

If it fails with `CLOUD_VIEW_IMAGES_UNAVAILABLE` or
`CLOUD_VIEW_PREVIEW_FAILED`: Cloudflare Images is not turned on for the
account, or refuses the request. Turn it on as the error says
([cloud deploy](cloud-deploy.md)), and record whether Cloudflare asked for a
plan upgrade; an upgrade needs the user's decision. Without Images the agent
downloads the originals and looks at them on its computer.

## V10: A Large `{ url }` Upload

Cases: C2

Proves the Worker fetches a large public file into R2 within the AI app's
tool timeout.

Steps, in Claude Code and in Codex with the Renku plugin signed in to Renku Cloud:

1. Pick a public https file of 1 GB or more whose SHA-256 you know, for
   example a release asset you published yourself.
2. Ask the agent to bring it in with one `renku_upload` call by `url`. Write
   down how long the call took.
3. Ask the agent to download it with `renku_download` and compare its
   SHA-256.
4. Repeat with a file of about 4 GB.

Expected:

- Step 2: the entry answers `status: 'arrived'`; record the time per GB.
- Step 3: the SHA-256s match.
- Step 4: record whether each AI app's tool call ended before the upload
  arrived.

If it fails (the AI app gives up first): record the size at which it does. The
alternative for larger files is the agent downloading the file on its
computer and sending it with a presigned link (V8's path). Tell the user the
limit, so the skills can name it.

## V11: Point-In-Time Restore And Undo

Cases: J5

Proves that `/cloud/history` rewinds one Project with Durable Object
point-in-time restore (D1), keeps the bytes of every restorable file, and can
be undone, on real storage. Local workerd has no point-in-time restore, so
the package tests stand in for it with storage snapshots; this check is the
only one of the calls themselves.

Steps, in Studio and the AI app, on the test project:

1. Write down the time. Wait a minute.
2. Ask the agent to bring in a new image and import it, and change the
   project's logline in Studio.
3. Open `https://app.gorenku.com/cloud/history`, pick the test project and
   rewind it to the time from step 1. Keep the Worker's logs open
   (`wrangler tail renku-front-door`).
4. Open the project in Studio and the Project Library.
5. Rewind the same project again, to a minute after step 1, without undoing
   the first rewind, and open it.
6. Undo the rewind on the history page, and open the project again.
7. After a deploy that adds a Core migration (when there is one), rewind a
   project to a time before that deploy and open it.

Expected:

- Step 3: the page answers that the project is back at the chosen time. The
  logs show `getBookmarkForTime` and `onNextSessionRestoreBookmark` answering,
  the ProjectObject's call into the AccountObject to record the undo
  bookmark finishing before the object resets, and the reset by
  `ctx.abort()` reaching the AccountObject as a failed call, which it counts
  as done because the restore was recorded.
- Step 4: the project shows the logline and files from before step 2; the new
  image is gone; the Project Library shows the old summary; other projects
  and account settings are unchanged. Record whether the object's alarm and
  its key-value storage (open Codex panel records) came back as they were at
  the chosen time, or stayed as they were before the rewind.
- Step 5: the second `onNextSessionRestoreBookmark` replaces the first: the
  project is at the second time, and undo (step 6) goes back to before the
  second rewind.
- Step 6: the state from before the last rewind is back, and its images load.
- Step 7: the project opens on the current schema: the object applied the
  newer bundled migrations when it started rewound.

If it fails: history does not work. Do not invite anyone; record the step and
what the project showed, and tell the user.

## V12: The Retention Alarm

Cases: J5

Proves that a ProjectObject's alarm deletes a released blob 30 days after its
release, and never a blob a file still names, on Cloudflare. It needs a
second visit 30 days later. The shorter expiries (pending uploads after 7
days, Codex panel records after a day) are covered by the package tests.

Steps, in the AI app and the R2 dashboard:

1. Ask the agent to create a Project `retention-check` and make it current.
2. Ask for two `renku_command` batches of `["info", "show"]` that each write
   the inline file `tmp/retention-check.txt`, with different text. The
   second write releases the first one's blob.
3. Write down the date. Find your account id with
   `GET /operator/accounts?email=<email>` (needs the `OPERATOR_TOKEN`), and
   in the R2 dashboard list the blobs of the newest folder under
   `accounts/<accountId>/projects/`: one for each write.
4. After 30 days, list the blobs again, and ask the agent to download
   `tmp/retention-check.txt`.

Expected:

- Step 4: the first write's blob is gone; the second one's is still there,
  and the download gives the second text.

If it fails: a blob deleted while a row still names it is data loss; stop
invites and tell the user. A released blob that is never deleted costs
storage only; record it and tell the user. Delete the `retention-check`
Project when the check is done.

## V13: Moving Urban Basilica In And Out

Proves `renku cloud upload` and `renku cloud download` at a real Project's
size on Cloudflare: Urban Basilica, 546 files and 827 MB without `tmp/`. The
local end-to-end check moves a four-file Project only.

Steps, on a computer with local Renku and a copy of Urban Basilica in its
Project Library (`renku cloud sign-in` done first):

1. `time renku cloud upload --project urban-basilica --json`. Write down the
   wall time, `filesSent`, `bytesSent`, `tables` and `rows`.
2. Stop the upload of a second copy (under another name) halfway with Ctrl-C,
   then run the same command again. Write down how many files it sent the
   second time.
3. Open the Project in Studio at `https://app.gorenku.com` and walk it as in
   V6.
4. On a second computer, or into another Project Library with
   `--storage-root`, `time renku cloud download --project urban-basilica
   --json`. Write down the wall time and `bytesReceived`.
5. Compare the downloaded folder with the original apart from `.renku/` and
   `tmp/` (`diff -r`), and open it with local Renku.

Expected:

- Steps 1 and 4: finish without an error; the numbers recorded, for the plan.
- Step 2: the second run sends only the files the first did not.
- Step 5: no difference in the files, and the Project opens with its Cast,
  Locations and Screenplay.

If it fails: record the step, the error code and how far it got, and tell the
user. A stopped upload holds its name for 7 days; delete it by waiting, or
finish it.

## V14: Publishing The Sample Film

Proves `pnpm publish:sample-film` with the real release (one
`wrangler r2 object put` per distinct file, 153 for release 1.0.0) and the
time an account takes to place it.

Steps, from the repository root, signed in to Wrangler:

1. `time pnpm publish:sample-film`. Write down the wall time and the number
   of files it put.
2. Run it again. It puts nothing again.
3. In a new account (an invited test person), open the sample film from
   Studio's Project Library and write down the time of
   `POST /studio-api/sample-film`; then open it and look at three images.

Expected:

- Step 2: it reports every blob in the bucket already and puts 0; only
  `template.json` and `latest.json` are put again.
- Step 3: the sample opens with its images; record the placement time, for
  the plan.

If it fails: record the step and the error; a publish that stopped goes on
when run again with the same work folder.

## V15: A Large Archive Within The CPU Limit

Cases: C7

Proves that the Worker streams a large archive, built from the file index and
R2, within `limits.cpu_ms` 30,000.

Steps, with the Urban Basilica copy from V13:

1. On `https://app.gorenku.com/cloud/downloads`, download the whole Project.
   Write down the time and the archive's size.
2. Open `scenes` and one of its subfolders, choose it and download it.
3. Ask the agent for `renku_download` of the `cast` folder and fetch its
   archive link with `curl -o cast.tar`.
4. List each archive with `tar -tf` and compare with the Project's files.
5. In the Worker's logs (`wrangler tail`), write down the CPU time of each
   archive request.

Expected:

- Every archive arrives whole, with the length it announced, and lists the
  files of its folder; no request ends with a CPU-limit error.

If it fails: record the archive's size and the CPU time; the plan needs a
smaller archive per request.

## V16: Adding Renku Cloud In The Claude App

Proves that a person adds the Renku plugin, connects Renku Cloud and uses it
from the Claude desktop app alone, with no terminal. Run it after a Renku
Skills release has published `GoRenku/renku-plugin`, with an invited account
that has no Renku plugin yet.

Steps:

1. On claude.ai: Plugins → Add → Add marketplace, enter
   `GoRenku/renku-plugin`. Write down whether Renku appears. Once Renku is in
   Anthropic's directory, find it in Discover instead.
2. Select Renku → Add. Open it, go to its Connectors tab and write down the
   state of `renku-cloud`. Select Connect, and sign in with the invited email
   in the browser.
3. Start a new local session in the Code tab. Type `/renku:` and write down
   whether the Renku skills are listed, once each.
4. Ask: "Which Renku film am I working on?"

Expected:

- Step 1 needs no terminal, and Renku is listed.
- Step 2 ends with the connector Connected.
- Step 3 lists the skills; step 4 calls `renku_command` and names the
  account's current project, or says there is none.

If it fails: record the step, the app's message and the Claude desktop app's
version (Claude → About Claude). Say whether the marketplace, the connector or
the Code tab failed.

## V17: Adding Renku Cloud In The ChatGPT App

Proves the same for Codex in the ChatGPT app. Same preconditions as V16.

Steps:

1. In the ChatGPT app: Settings → Manage plugins, skills, and MCPs → Add →
   Add a marketplace. Source: `GoRenku/renku-plugin`; leave the Git ref
   empty. Write down whether the marketplace is added.
2. Install Renku. Sign in to `renku-cloud` when the app asks, with the
   invited email in the browser.
3. Start a new Codex chat and ask: "Which Renku film am I working on?" Write
   down whether any warning about a `renku` connection appears.
4. Back in Settings → Manage plugins, skills, and MCPs, select Upgrade
   marketplace for `renku`.

Expected:

- Steps 1 and 2 need no terminal and end with Renku installed and Renku Cloud
  connected.
- Step 3 calls `renku_command` and names the account's current project, with
  no warning: the local `renku` connection ships switched off.
- Step 4 finishes without an error.

If it fails: record the step, the app's message and the ChatGPT app's version.
Say whether the marketplace, the install, the sign-in or the chat failed.
