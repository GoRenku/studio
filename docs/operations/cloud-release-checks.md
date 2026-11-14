# Renku Cloud Release Checks

Date: 2026-11-13

Status: current (written by plan 0258; run after every deploy)

Architecture: [Renku Cloud edition](../architecture/cloud-edition.md).
Decision: [ADR 0137](../decisions/0137-reach-renku-cloud-only-through-the-ai-apps-tools.md).
Design and case ids: [Renku Cloud Parity](../architecture/renku-cloud-parity.md).

Five facts about Renku Cloud depend on apps and accounts that Renku's own
tests cannot reach: the Codex desktop app, three providers' MCP servers, and a
real sandbox sleep. These checks prove them with real accounts and the
smallest paid requests. Each check lists the parity cases it proves on its
`Cases:` line, which `pnpm check:cloud-parity` reads; keep that line to case
ids only.

Run them after the person deploys with `pnpm deploy:cloud`
([cloud deploy](cloud-deploy.md)), and before inviting anyone to a new
version. Never deploy as part of running them.

## Before You Start

1. **The deploy.** `pnpm deploy:cloud` has finished, and
   `https://app.gorenku.com/cloud/status` answers for your signed-in account.
   Note the deployed commit (`git rev-parse HEAD` in the studio checkout).
2. **The Renku Cloud plugin.** In studio-skills, run `pnpm build:cloud-plugin`
   and install `renku-cloud` from `dist/renku-cloud-marketplace/` in the
   Codex desktop app (`pnpm codex:cloud` does this for Codex) and in Claude
   Code. Only one Renku plugin can be installed at a time, so remove the local
   `renku` plugin first. Start a new chat and sign in when the app asks; the
   plugin's MCP server is `https://app.gorenku.com/mcp`.
3. **Provider accounts.** fal, ElevenLabs and Replicate accounts with a little
   credit. Connect each provider's own MCP server in the AI app you use for
   its check, signed in with that account, following the provider's guide:
   [fal](https://fal.ai/docs/model-apis/mcp),
   [ElevenLabs](https://elevenlabs.io/docs/eleven-api/resources/mcp-server),
   [Replicate](https://replicate.com/docs/reference/mcp.md). Their tools must
   appear in the app's tool list.
4. **A test project.** A small project in your Renku Cloud account with one
   Cast Member who has one Look, and at least one image in the project to use
   as a reference. Ask the agent to make them with the casting-director skill
   if the project has none. Keep its Studio open in your browser at
   `https://app.gorenku.com`.
5. **Small requests.** Every paid request in these checks is one output at the
   cheapest settings the route offers, unless a step says otherwise.

Write down, for each check: pass or fail, the date, the deployed commit, and
for a failure the step that failed and what you saw. A failure with an
alternative needs the user's decision before anyone is invited.

## V1: Codex Desktop Panels Over The Remote Connection

Cases: G1

Panels open in the Codex desktop app today. This check proves they also work
when Renku runs in the cloud.

Steps, in the Codex desktop app with the Renku Cloud plugin:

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
6. Leave a panel with media open for more than an hour, then scroll through
   its media again.

Expected:

- At step 2 the review opens as a panel inside Codex, not as chat steps, with
  the reference thumbnail shown inline.
- At step 3 the full-size reference loads from a
  `https://app.gorenku.com/cloud/links/media/<token>` link.
- At step 4 the agent receives the approval and carries on.
- At step 5 the casting board shows the candidates.
- At step 6 every image still loads: the panel fetched a new link before the
  old one expired.

If it fails: the alternative is that Codex uses the chat steps, as Claude Code
and the Codex CLI do. Turning panels off for Codex in Renku Cloud is a change
to Renku, so record what failed (the step, and any message in the panel or the
chat) and decide it with the user before inviting anyone.

## V2: fal

Cases: F6

Proves fal's live tool list can run Renku's flow, that fal fetches Renku's
reference links, and that results carry the request id and, for drafts,
`draft_id`.

Steps, in Codex or Claude Code with the Renku Cloud plugin and fal's MCP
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

Steps, in Codex or Claude Code with the Renku Cloud plugin and ElevenLabs' MCP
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

Steps, in Codex or Claude Code with the Renku Cloud plugin and Replicate's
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

## V5: A Casting Round Across A Sandbox Sleep

Cases: F8

Proves that provider jobs recorded before a real sandbox sleep are found and
finished by a new session after it.

Steps, in the Codex desktop app with the Renku Cloud plugin and fal's MCP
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
4. Ask nothing else. Close every Studio tab and panel, and wait at least 15
   minutes, until `https://app.gorenku.com/cloud/status` shows the sandbox
   asleep. (To force it sooner, an operator can send
   `POST https://app.gorenku.com/operator/sandboxes/<accountId>/sleep` with the
   production operator token, after finding the account id with
   `GET /operator/accounts?email=<email>`; see
   [cloud deploy](cloud-deploy.md).)
5. Start a new chat in Codex and ask: "Finish the unfinished generation jobs
   in <project>."
6. Ask the agent to run `renku generation job list --json`, then open the
   Look's casting board.

Expected:

- At step 5 the first call wakes the sandbox. The agent runs
  `renku generation job list --unfinished` and gets both jobs, with their
  reviews and fal request ids.
- It checks each with fal's status tool, uploads both outputs in one
  `renku_upload` call, and imports them in one `media import --file` list,
  each entry with its job and receipt.
- At step 6 both jobs are `imported`, `--unfinished` lists none, and the
  casting board shows both candidates in the round.

If it fails: there is no alternative route. A sandbox that loses recorded
jobs, or a new session that cannot finish them, blocks the release. Record the
step, the job ids from the first chat and what `/cloud/status` showed, and
tell the user.

## Files On Demand

Plan 0260 ([ADR 0139](../decisions/0139-load-cloud-project-files-on-demand.md))
was measured locally only in an emulated container. These targets need the
real network. Use an account that holds the sample film and a copy of Urban
Basilica sent with `renku cloud upload`.

1. Let the sandbox sleep, then load `https://app.gorenku.com`. Time from the
   page load until Studio shows the Project Library. **Target: 15 s or less.**
2. Open Urban Basilica's storyboard view with images never opened this wake.
   **Target: one image within 1 s; a page of 30 within 5 s.**
3. Play a 30-second shot video never opened this wake, then seek to its end.
   **Target: it starts within 2 s and seeks without waiting for the whole
   file.**
4. In a new account, open the sample film from the empty Project Library.
   **Target: it opens within 15 s.**
5. Ask the agent for a 20-command `renku_command` batch on the sample (for
   example `cast list`, `location list`, and `info show` repeated). **Target:
   within 1.5 times the same batch on a laptop.**

If 1 misses: find the slow step in the sandbox's start log; if the mounts are
the cost, plan 0255 is the alternative. If 2 or 3 miss: Studio's cloud edition
sends saved images and videos straight from storage (plan 0260, decision D1).
If 5 misses: test kernel overlayfs in the container, else plan 0255. Record
the numbers in plan 0260's Build Notes.
