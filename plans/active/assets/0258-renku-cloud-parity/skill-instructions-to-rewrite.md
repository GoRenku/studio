# Skill Instructions To Rewrite For Renku Cloud

Inventory for plan 0258, item W1. Each row is a place in studio-skills (branch `experimental-cloud`) whose instruction assumes the agent and Renku share one computer. Line numbers are from 2026-11-12 and may have moved.

Rewrite each one against [Renku Cloud Parity](../../../../docs/architecture/renku-cloud-parity.md). An earlier audit also suggested fixes; those are superseded by the design and are deliberately left out here.


### blender-shot-planner

| Place | What it tells the agent | Done |
|---|---|---|
| SKILL.md:39-44 (step list 34-48) | Write or adapt the plan's Python, build and render in Blender, review a small render, and save the source with each render | [ ] |
| references/blender-authoring.md:13-32 | Make build, render and encode separately runnable; preflight the Blender binary, its Python, FFmpeg and FFprobe; use `--python-exit-code 1`; handle Metal and sandbox failures | [ ] |
| references/blender-authoring.md:36-60, 64-71 | Inspect event boundaries, a contact sheet and cut-1/cut/cut+1 frames; profile renders | [ ] |
| references/directing-workflow.md:19-20; references/plan-files-and-generations.md:28-32 | Use `shot-plan previs show` for source paths, then adapt the prior revision's Python and `scene.json` | [ ] |
| SKILL.md:68-70; references/plan-files-and-generations.md:3-30, 63-65 | Keep retained source in the Shot Plan's `previs/source/`, and author `description.md` and `playback.json` there | [ ] |
| references/plan-files-and-generations.md:34-47 | Build a candidate folder under `tmp/` (source snapshot, built `.blend`, description, playback), then `previs register` it with the MP4 | [ ] |
| references/plan-files-and-generations.md:113-123 | Keep PNG sequences in `tmp/` for reuse; rebuild caches after cleanup | [ ] |
| references/directing-workflow.md:86-94, 106-107 | Compare initial, arrival, turn and final frames; verify frame count and rate; listen before claiming the audio is correct; audition recordings | [ ] |
| references/directing-workflow.md:44-48; references/plan-files-and-generations.md:90-93 | Place dialogue against the audio with `offsetSeconds`; catch a different speaker in the selected audio | [ ] |
| references/ai-handoff.md:14-17 | Media Producer registers extracted frames, previs clips and audio excerpts with `shot-plan reference import` | [ ] |
| references/ai-handoff.md:37-42 | Make a time-scaled derivative (17 s to 15 s) and record the time map | [ ] |
| references/ai-handoff.md:32-33 | Check the exact route's current limits early | [ ] |
| references/ai-handoff.md:8-12, 51 | `media import --previs-revision`, keeping the provider review and provenance unchanged | [ ] |
| references/ai-handoff.md:19-23 | Give media-producer the registered video, sheets and timing | [ ] |
| references/plan-files-and-generations.md:110 | Use the continuous and cut examples in `../samples/` | [ ] |
| SKILL.md:61; references/directing-workflow.md:26 | When a permission is denied, use the host permission flow | [ ] |

### casting-director

| Place | What it tells the agent | Done |
|---|---|---|
| SKILL.md:34; references/cast-authoring.md:6 | Use the host permission flow on a cache, output, config or local-network denial | [ ] |
| SKILL.md:51-52 | Keep external user sources outside the Project; put any copy in `tmp/scratch/` | [ ] |
| SKILL.md:92; references/cast-authoring.md:95-96; references/looks.md:47 | Read the complete screenplay with `screenplay show --project <p> --json` | [ ] |
| SKILL.md:93, 96-97 | `asset list ... --limit 200`, then follow `nextCursor` | [ ] |
| SKILL.md:99-104 | Find each supporting file under `projectFolder` and read it with the harness reader that fits | [ ] |
| SKILL.md:140-146, 148-169 | Attach an existing ElevenLabs sample with `castVoiceElevenLabsSampleAttachment` (the CLI fetches it); ask for network approval | [ ] |
| SKILL.md:140-142 | Attach a custom audio file the user provides | [ ] |
| SKILL.md:196-199; references/casting-rounds.md:32-33, 97-99, 163, 183-187 | Media Producer generates candidates in parallel, up to `maxConcurrentGenerations` | [ ] |
| SKILL.md:196-199; references/casting-rounds.md:183-192; references/cast-media-handoff.md:64-69 | Generate every candidate (for example 10 per round) and every costume's sheet round, importing each as it lands | [ ] |
| references/casting-rounds.md:189-192 | `media import ... --source <output> --provenance <provenancePath>` | [ ] |
| SKILL.md:220-229; references/casting-rounds.md:44-65, 94-108 | Open `casting.round.open` with `defaultModelList` set to the absolute path of `<this-skill-dir>/../media-producer/references/default-models.json` | [ ] |
| references/casting-rounds.md:72-79 | The panel prices every model whose provider has a key | [ ] |
| references/casting-rounds.md:81-87 | Research a price and save it with `generation price record` | [ ] |
| SKILL.md:233-234; references/casting-rounds.md:110-118 | Chat fallback: price each route with `generation estimate --provider --model --detail <level>` | [ ] |
| references/casting-rounds.md:78-79, 117-118 | Codex built-in images run on the ChatGPT plan | [ ] |
| references/casting-rounds.md:198-204, 211-219; references/cast-media-handoff.md:83-90 | Use `casting.board.open` and `casting.board.consume` to hide, compare, cast and pick | [ ] |
| references/wardrobe-plan.md:78-88; references/looks.md:82-93 | Use `casting.wardrobe.open` for the Looks or costume draft | [ ] |
| references/voice-casting.md:30-33 | A different voice sample for one request goes through the Codex configuration component | [ ] |
| references/cast-media-handoff.md:10 | Links `../../media-producer/references/model-guides/image/minimax-h3-image.md` | [ ] |
| references/cast-media-handoff.md:105-114 | A user-supplied portrait becomes an exact `asset-file` or `project-file` reference in the provider's native media field | [ ] |
| references/cast-media-handoff.md:125-129; references/cast-voice-attachments.md:37-39 | Media Producer returns exact provenance; include `sample.generationProvenance` | [ ] |
| references/voice-casting.md:3-7; references/cast-media-handoff.md:128 | Compare voices by ear; inspect a generated sample before attaching | [ ] |

### inspiration-analyzer

| Place | What it tells the agent | Done |
|---|---|---|
| SKILL.md:45-46 | Keep external sources outside the Project; put copies in `tmp/scratch/` | [ ] |
| SKILL.md:51 | Inspect stored bytes "with normal shell commands" | [ ] |
| SKILL.md:87 | Use `folder.absolutePath` as the filesystem location | [ ] |
| SKILL.md:93-98; references/inspiration-analysis-cli-workflow.md:36-41 | "Renku does not list individual image files. Use the filesystem": `cd` plus `find` | [ ] |
| SKILL.md:58, 100; references/cinematography-analysis-guidelines.md:25 | Inspect every supported image in the folder | [ ] |

### location-world-producer

| Place | What it tells the agent | Done |
|---|---|---|
| SKILL.md:48; references/workflow.md:7 | Host permission flow | [ ] |
| SKILL.md:56-57 | Keep the four source images under `tmp/media/location-world/<handle>/` | [ ] |
| SKILL.md:73-83 | Run `credentials status` and `studio server status`, start Studio, and open `/?settings=provider-credentials` so the user saves a World Labs key | [ ] |
| SKILL.md:98-102; references/workflow.md:165-176 | Crop four panels; normalize aspect and pixel size; verify dimensions, format, colour space and size with an image-identification tool | [ ] |
| SKILL.md:103-107; references/workflow.md:177-193 | Make and present one labelled QA montage of the four files | [ ] |
| SKILL.md:118; references/workflow.md:170, 175-176, 252 | Show file dimensions; inspect native crop sizes before resizing | [ ] |
| SKILL.md:113-116 | Copy `samples/location-world-generation.json` into `tmp/operations/` | [ ] |
| SKILL.md:126-132; references/workflow.md:273-276 | Run `location world generate --file ...` once | [ ] |
| SKILL.md:140-141; references/workflow.md:278-283 | Inspect the World in geometry and appearance passes | [ ] |
| references/workflow.md:262-263 | Tell the user Renku saves the full SPZ "locally" | [ ] |

### lookbook-designer

| Place | What it tells the agent | Done |
|---|---|---|
| SKILL.md:45-46 | Keep external sources outside the Project; put copies in `tmp/scratch/` | [ ] |
| SKILL.md:133-140, 177; references/using-inspiration-sources.md:13-18 | Use `folder.absolutePath` with `cd` and `find`; "use returned folder paths and shell commands" | [ ] |
| SKILL.md:76, 142 | Inspect raw Inspiration folder images | [ ] |
| SKILL.md:179-181 | Pass Inspiration image paths as `$file` references in a generation review | [ ] |
| references/lookbook-cli-workflow.md:66-73 | Use an accepted Lookbook image as a visible style reference through media-producer | [ ] |
| references/lookbook-cli-workflow.md:40, 76, 82 | Import example images "after files exist in the project" with `--source <project-relative-path>` | [ ] |

### media-producer: SKILL.md and core references

| Place | What it tells the agent | Done |
|---|---|---|
| SKILL.md:40-54 | Capture a long `generation context` briefing to `tmp/scratch/` on the first call, read it in ranges to EOF, and recover truncation from the file | [ ] |
| SKILL.md:60, 447; references/workflow.md:66-68, 117-121; references/image-output-review.md:44 | Respect lane concurrency limits; "tool-session polling continues the same process"; run independent requests together | [ ] |
| SKILL.md:62; references/workflow.md:123 | On a cache, output, config or local-network denial, use the host permission flow | [ ] |
| SKILL.md:64-68 | Carry provider-metadata-cache permission across schema retrieval, validation and execution | [ ] |
| SKILL.md:72-74 | Put generated or downloaded files under `tmp/media/` | [ ] |
| SKILL.md:121-131 | Inspect each chosen file and the appearance-authority Sheet before attaching | [ ] |
| SKILL.md:147-159 | `generation default-models link --file <this-skill-dir>/references/default-models.json`; pass that absolute path as `defaultModelList` to `generation.route.choose` and `casting.round.open`, and as `--file` to `route options` | [ ] |
| SKILL.md:147, 211-229 | Run `credentials status --json` before any prompt, schema or panel. If the key is missing, run `studio server status`, `studio start`, open `/?settings=provider-credentials`, and ask the user to save the key | [ ] |
| SKILL.md:190-195 | The lane provider is a "keyed" provider; Project menus offer keyed providers | [ ] |
| SKILL.md:201-206 | Route Pika, Comfy Router, Replicate, WaveSpeed and ElevenLabs to their provider skills | [ ] |
| SKILL.md:207-209, 468-469 | Codex: use built-in image generation when the harness exposes it | [ ] |
| SKILL.md:242-252 | `generation models list --route-index <provider-skill-dir>/references/supported-routes.json --json` | [ ] |
| SKILL.md:254-255 | Find Markdown under `references/model-guides/` by model or file name | [ ] |
| SKILL.md:257, 266-272, 308-311; references/workflow.md:25 | Prepare from the route's live or cached schema; read the live schema before video-reference continuity | [ ] |
| SKILL.md:261-264 | `generation models show ... --json` returns `personalGuidePath`; read it | [ ] |
| SKILL.md:274-288; references/workflow.md:166-171 | Inspect the live schema for prompt expansion; review a rewritten prompt "as receipt evidence" | [ ] |
| SKILL.md:315-321; references/image-output-review.md:15-16; references/image-operation-routing.md:109-112, 125-126 | Attach "with safe provenance"; preserve exact provenance | [ ] |
| SKILL.md:323-327; references/generation-review-routing.md:58-66 | Ask Before Generating off: validate and execute without review | [ ] |
| SKILL.md:333-353; references/generation-review-routing.md:83-92 | Codex Desktop uses the combined panel; Codex CLI, Claude and unknown hosts use Studio Preview, or text when Studio is not running | [ ] |
| SKILL.md:341-345; references/generation-review-routing.md:78-82 | Read `workflowPolicy.codexPluginInstalled` | [ ] |
| SKILL.md:355-367 | On approval need or ENGINE_METADATA_CACHE_UNWRITABLE, run `codex permissions status --json` | [ ] |
| SKILL.md:369-381 | Estimates from saved or API prices; on missingPrice, research, `generation price record`, refresh | [ ] |
| SKILL.md:385-411; references/workflow.md:152-155 | `request` uses `{"$file":"<project-relative-path>"}`; do not add uploads, absolute paths or signed URLs | [ ] |
| SKILL.md:413-443; references/workflow.md:200-225 | Studio Preview path: write the file and `generation prepare --file ... --json`; otherwise `generation validate`; keep `requestSha256` for Execute | [ ] |
| SKILL.md:436-442; references/workflow.md:227-255 | After Preview, Execute's hash check catches prompt edits made in Preview (CLI_GENERATION_REQUEST_CHANGED); reread the file | [ ] |
| SKILL.md:449-466; references/workflow.md:257-316 | `generation execute --file --output tmp/media/... --expected-request-sha256`; poll the session (`write_stdin`); on a lost handle, check the output path and `generation recover --request-id` | [ ] |
| SKILL.md:471-475; references/workflow.md:320-324 | In Codex, embed the returned local or absolute media path in commentary | [ ] |
| SKILL.md:476-482; references/workflow.md:326-330; references/image-output-review.md:14 | Inspect every output: sampled frames, audio-stream presence, spoken content | [ ] |
| SKILL.md:477-491; references/workflow.md:293-297, 332-349 | Pass Execute's `provenancePath` to `media import --provenance`; use Execute's artifact paths | [ ] |
| SKILL.md:500-505; references/workflow.md:337-341 | Grouped Storyboard and Cast Voice documents embed the same provenance | [ ] |
| references/workflow.md:351-353 | Asset Inspection reads saved provenance (Prompt, References, Configuration) | [ ] |
| references/workflow.md:355-364 | Provider drafts: keep previews with provenance; a later session reads `draft_id` from the receipt | [ ] |
| SKILL.md:532-536; references/generation-review-routing.md:43-56 | Casting rounds: validate each request, execute with its hash, import each as it finishes | [ ] |
| references/workflow.md:30-37 | Use the absolute Project folder as the working directory | [ ] |
| references/workflow.md:102-110 | Capture `asset list ... --json` once; print only the `selectedAssetFileId` comparison | [ ] |
| references/workflow.md:76-79, 366-418; references/image-edit-panels.md:128-130, 217-220, 238; references/image-operation-routing.md:94-100 | Codex built-in: parse the final request file and resolve `$file` to absolute paths for `referenced_image_paths`; copy the result under `tmp/media/` and import in one shell operation | [ ] |
| references/workflow.md:177-192 | Prepare frames, video excerpts and audio excerpts in `tmp/media/` by local extraction, then `shot-plan reference import` | [ ] |
| references/workflow.md:196-198 | Check the Preview reference availability before confirmation | [ ] |
| references/workflow.md:232-234; references/generation-review-routing.md:239-242 | If Studio is not running, review in text | [ ] |
| references/workflow.md:420-440 | Downloading into the Project does not register a file; stage it under `tmp/`, then `asset import` | [ ] |
| references/generation-review-routing.md:8-28; references/image-edit-panels.md:3-40; references/dialogue-direction-panels.md:9-32 | Dialogue direction, image chooser and image edit panels run only in trusted Codex Desktop | [ ] |
| references/generation-review-routing.md:110-118, 127-139; references/image-edit-panels.md:121-126; references/dialogue-direction-panels.md:121-129 | Build panel `controls` from `generation schema show`; validate before `generation.review` | [ ] |
| references/generation-review-routing.md:119-126; references/image-edit-panels.md:118-120; references/dialogue-direction-panels.md:117-120 | Take the route catalog, `label` and `providerLabel` from `generation models list`, respecting keyed availability | [ ] |
| references/generation-review-routing.md:140-155, 228-237 | Open `generation.review` with the validation hash; on missingPrice, research, record, refresh | [ ] |
| references/generation-review-routing.md:161-187, 191-219 | On Submit or reconfigure, validate the revised file, keep the new hash, execute; preserve recovery | [ ] |
| references/route-choice.md:16, 26-30, 39-41 | The default is "missing" when `credentials status` does not report the provider configured; a missing key stops preparation | [ ] |
| references/route-choice.md:55-64, 83-84 | `generation.route.choose` takes the absolute `defaultModelList`; on DEFAULT_MODELS003, pass the absolute path | [ ] |
| references/route-choice.md:96-110, 139-142 | `generation route options ... --file <this-skill-dir>/references/default-models.json`; `available: false` means no key, so offer none; leave Codex out in Claude Code | [ ] |
| references/image-edit-panels.md:186-188; references/image-operation-routing.md:74-75; references/dialogue-direction-panels.md:138-143, 218-222 | Base, style and reference images, and voice samples, as `$file` markers | [ ] |
| references/image-edit-panels.md:206-216, 228-236; references/dialogue-direction-panels.md:227-252 | `generation validate`, `execute --expected-request-sha256`, `media import --provenance <provenancePath>`, report | [ ] |
| references/image-output-review.md:13, 49-51 | "Author, save, review and execute one exact request"; an unchanged retry uses the recovery path | [ ] |
| references/previs-video-chooser.md:109-119 | "Show me in Studio first": `project select` opens each candidate in Studio | [ ] |
| SKILL.md:377; references/generation-review-routing.md:149, 235 | Links `../model-researcher/...` and `../../model-researcher/references/price-research.md` | [ ] |
| references/default-models.json:7, 24 | Image and Image Editing lanes include the Codex route `chatgpt-images-2.5` | [ ] |
| references/default-models.json:46-47, 50, 52-53 | Veo 3.1 and 3.1 Fast (no fal route), `elevenlabs-speech` and `-music` (ElevenLabs only), `minimax-speech-2.8-hd` (Replicate only) | [ ] |

### media-producer: purpose references and shot-plan-video

| Place | What it tells the agent | Done |
|---|---|---|
| references/cast-casting-candidate.md:15-16, 84-85 | Run up to `maxConcurrentGenerations` candidates and start the next when one finishes | [ ] |
| references/cast-casting-candidate.md:63-64 | Check the provider key for every route before writing requests | [ ] |
| references/cast-casting-candidate.md:68-71 | The Codex casting round panel, or a chat reply, confirms the round | [ ] |
| references/cast-casting-candidate.md:73-76 | `generation validate` each request; keep `requestSha256` for Execute | [ ] |
| references/cast-casting-candidate.md:80 | Host command approval as SKILL.md describes | [ ] |
| references/cast-casting-candidate.md:86-88 | Each Execute is one candidate; track sessions; never resubmit an interrupted run | [ ] |
| references/cast-casting-candidate.md:89-90 | Codex built-in routes run on the ChatGPT plan | [ ] |
| references/cast-casting-candidate.md:94-104 | Import as soon as Execute finishes: `--source <output> --provenance <provenancePath>` | [ ] |
| references/cast-casting-candidate.md:92-95 | Per-candidate import so the board fills live | [ ] |
| references/cast-casting-candidate.md:114-122 | QA: readable face; height scale matches the known height | [ ] |
| references/cast-character-sheets.md:35-36 | Run the round at up to `maxConcurrentGenerations` | [ ] |
| references/cast-character-sheets.md:72-74, 93-100 | Inspect ruler mark spacing; no unreadable required region | [ ] |
| references/cast-character-sheets.md:104-119 | Import each sheet with `--provenance` | [ ] |
| references/cast-profile.md:14-16 | Put the Character Sheet's local-file marker in the native media field | [ ] |
| references/cast-profile.md:32-33, 36, 39-40 | Codex or provider generation; import with `--provenance` | [ ] |
| references/character-images.md:6-7 | Stage a user or external image inside the Project | [ ] |
| references/character-images.md:11-14 | Source and reference local-file markers in native fields | [ ] |
| references/cast-voice-sample.md:13-15, 30-31 | Show controls exposed by the live Fal schema; read current native fields | [ ] |
| references/cast-voice-sample.md:24-26 | Panel review: Validate, then Submit or consume, then Execute with the hash | [ ] |
| references/cast-voice-sample.md:25 | "Studio Preview uses Prepare" | [ ] |
| references/cast-voice-sample.md:16-18, 69-72 | ElevenLabs sample retrieval and durable `voiceId` | [ ] |
| references/cast-voice-sample.md:57-59 | Inspect or play the output | [ ] |
| references/cast-voice-sample.md:60-63 | Keep `provenancePath` and hand it to casting-director | [ ] |
| references/cast-voice-sample.md:74-76 | Discover routes with `generation models list` | [ ] |
| references/location-sheet-board-design.md:130-132 | Judge whether a panel is too small or soft for World Labs crops | [ ] |
| references/location-sheet.md:3-6 | Capture sheet context once to `tmp/scratch/`; inspect in bounded parts | [ ] |
| references/location-sheet.md:27-29 | Location Sheet marker in a field from the adapter and live schema | [ ] |
| references/location-sheet.md:58-66 | World-ready sheet for sharp temporary crops; hand to location-world-producer | [ ] |
| references/location-sheet.md:73-85 | Import Sheet, Storyboard variant and Hero with `--provenance` | [ ] |
| references/lookbook-image.md:27-29 | Send the anchor to a provider image field, or for Codex through `referenced_image_paths` | [ ] |
| references/lookbook-image.md:27-28 | Route the exact file to a native image field as a marker | [ ] |
| references/lookbook-image.md:44-50 | Panel Submit or consume with validation; non-Codex hosts use Studio Preview or text | [ ] |
| references/lookbook-image.md:51-53, 58, 65-66 | Import with exact safe provenance, Codex included | [ ] |
| references/lookbook-sheets.md:40-45 | Import the video or storyboard sheet with `--provenance` | [ ] |
| references/project-cover.md:20-23, 47-49 | Attach the Lookbook Sheet; references in native media fields | [ ] |
| references/project-cover.md:66-77 | Import with `--provenance` | [ ] |
| references/prop-sheet.md:24-29 | Attach each chosen file with a narrow role | [ ] |
| references/prop-sheet.md:43-45 | Import sheet, variant and hero with `--provenance` | [ ] |
| references/reference-face-masks.md:10-11, 44-48 | Copy the sheet to `tmp/media/` and paint white ovals "with your own image tool" | [ ] |
| references/reference-face-masks.md:49-50 | Check every small face is fully white | [ ] |
| references/reference-face-masks.md:54; references/voice-over-profile-image.md:69 | `face-mask import --file tmp/media/<painted-file>` / `--source tmp/media/<file>.png` | [ ] |
| references/reference-face-masks.md:64-67 | Masked copy's path in the `$file` marker | [ ] |
| references/scene-storyboard-sheet.md:108-111, 280-288 | Read the provider's native operation facts; pick a supported `image_size`; recheck constraints | [ ] |
| references/scene-storyboard-sheet.md:112-117 | Validate; panel Submit or Studio Preview or text; reread; execute | [ ] |
| references/scene-storyboard-sheet.md:118-126, 228-229, 361-362 | Crop each Beat panel from the composite and inspect every crop | [ ] |
| references/scene-storyboard-sheet.md:147-149 | Inspect a candidate's pixels and its generation request or provenance | [ ] |
| references/scene-storyboard-sheet.md:254-278 | Codex review document with `$file: tmp/scratch/storyboard-lookbook.png`; local images to the built-in tool | [ ] |
| references/scene-storyboard-sheet.md:275-277, 342-352, 358-359 | Check actual composite dimensions and crop aspect ratios | [ ] |
| references/scene-storyboard-sheet.md:364-394 | Import document listing `tmp/media/...` crop sources | [ ] |
| references/shot-image.md:5 | Use the shared complete-read procedure (capture, ranged reads) | [ ] |
| references/shot-image.md:19-23 | If Codex is selected without built-in image generation, ask | [ ] |
| references/shot-image.md:25-29 | Panel Submit, or Studio Preview or text outside Codex | [ ] |
| references/shot-image.md:29-43 | After execution, inspect and import with `--provenance` | [ ] |
| references/shot-plan-dialogue-audio.md:29-32 | Dialogue direction panel in Codex Desktop; other hosts continue below | [ ] |
| references/shot-plan-dialogue-audio.md:44-48, 52 | Controls from the live schema | [ ] |
| references/shot-plan-dialogue-audio.md:56-60 | ElevenLabs voice ids; Eleven v4 Dialogue through the ElevenLabs skill | [ ] |
| references/shot-plan-dialogue-audio.md:64-69 | Local audio markers in `audio_urls` (Fal, Pika) or `audios` (WaveSpeed) | [ ] |
| references/shot-plan-dialogue-audio.md:81-85 | Listen before retiming Previs; ASR; otherwise a user audition | [ ] |
| references/shot-plan-dialogue-audio.md:87-97 | Panel or Preview, execute, then import with `--provenance <provenancePath>` | [ ] |
| references/video-reference-continuity.md:3-5, 12-14 | Live schema for audio-reference count and duration limits | [ ] |
| references/video-reference-continuity.md:7-8 | Always send the face-masked copy of sheets in video requests | [ ] |
| references/video-reference-continuity.md:23-25, 45-52 | Excerpt the assigned intervals of selected Takes | [ ] |
| references/video-reference-continuity.md:33-36 | Each selected Take is one exact reference URL | [ ] |
| references/shot-plan-video/index.md:3, 17-18, 22 | Read `../previs-video-chooser.md` and `../model-guides/...` | [ ] |
| references/shot-plan-video/index.md:15 | "Read `workflow.md`" (meaning shot-plan-video/workflow.md) | [ ] |
| references/shot-plan-video/index.md:19-23 | Route via `generation models list`; use the selected schema | [ ] |
| references/shot-plan-video/index.md:36-39 | Local-file markers directly in native fields | [ ] |
| references/shot-plan-video/workflow.md:12, 14, 18, 24 | `../` links to sibling references | [ ] |
| references/shot-plan-video/workflow.md:13-15 | One complete briefing read through EOF per `../workflow.md` | [ ] |
| references/shot-plan-video/workflow.md:17 | Inspect every relevant candidate file | [ ] |
| references/shot-plan-video/workflow.md:19-23 | Map the family to a route with `models list` | [ ] |
| references/shot-plan-video/workflow.md:24-26, 32-36 | Panel with estimate and Validate; otherwise Studio Preview or text | [ ] |
| references/shot-plan-video/workflow.md:37-39 | Execute with Validate's `requestSha256` | [ ] |
| references/shot-plan-video/workflow.md:40-42 | Recover a known provider request id instead of resubmitting | [ ] |
| references/shot-plan-video/workflow.md:43-49, 61-62 | Attach with `provenancePath`; keep provenance unchanged | [ ] |
| references/shot-plan-video/director-handoff.md:13 | `../previs-video-chooser.md` | [ ] |
| references/shot-plan-video/director-handoff.md:29-30 | Keep Preview approval and provider provenance unchanged | [ ] |
| references/shot-plan-video/blender-previs.md:4-7 | After Preview and approval, import with `--provenance <safe-provenance.json>` | [ ] |
| references/shot-plan-video/blender-previs.md:17-20 | Register extracted frames, Previs clips and audio excerpts before Preview | [ ] |
| references/shot-plan-video/blender-previs.md:18, 25, 38, 64, 84-87 | `../workflow.md`, `../video-reference-continuity.md`, `../model-guides/...`; bare "`workflow.md`" at :25 | [ ] |
| references/shot-plan-video/blender-previs.md:52-54 | Inspect featured props and close-ups at screen scale | [ ] |
| references/shot-plan-video/blender-previs.md:56-59 | Send the previs video, or an excerpt, as a native video reference via `$file` | [ ] |
| references/shot-plan-video/blender-previs.md:89-94 | Check route schema for input counts, duration, bytes and dimensions | [ ] |
| references/shot-plan-video/blender-previs.md:110-116 | Make a sped-up derivative (17 s to 15 s) and record the time map | [ ] |
| references/shot-plan-video/blender-previs.md:132-136, 140-145 | Excerpt the coverage video; trim each line; flag edges inside a word | [ ] |
| references/shot-plan-video/blender-previs.md:159-170, 183-189 | Existing Preview, execute, recover and attach workflow; request and receipt files in `tmp/` | [ ] |
| references/shot-plan-video/blender-previs.md:172-179 | Inspect motion, final frame and every cut; listen; compare arrival timing | [ ] |
| references/shot-plan-video/scene-segmentation.md:15-16 | Read the route's live durations and reference budgets | [ ] |
| references/shot-plan-video/scene-segmentation.md:23-28 | Keep a working coverage table in `tmp/operations/media-generation/` | [ ] |
| references/shot-plan-video/scene-segmentation.md:30-38, 40-46, 48-55, 73-75, 85-92, 147-150 | Extract audio excerpts, final-frame continuation images and Previs excerpts; rebuild audio for the next request | [ ] |
| references/shot-plan-video/scene-segmentation.md:59-71 | Inspect the whole clip (speaker, mouth sync, duration); ASR; user audition fallback | [ ] |
| references/shot-plan-video/scene-segmentation.md:99-104 | Import a user's externally edited output as a new candidate | [ ] |
| references/shot-plan-video/scene-segmentation.md:59, 106-110, 133-136, 150 | Execute once; provenance-bearing import; keep inputs in request provenance | [ ] |

### media-producer: model-guides (paths relative to references/model-guides/; identical instructions consolidated)

| Place | What it tells the agent | Done |
|---|---|---|
| audio/elevenlabs-music.md:11-14; audio/elevenlabs-speech.md:41-45, 144-145; audio/seed-audio-1.0.md:17-20, 141, 151-157; image/flux-3-image.md:7-9, 126, 149; image/flux-kontext-pro.md:6-7, 55-56; image/gpt-image-2.5.md:87-88; image/gpt-image-2.md:9-13; image/grok-imagine-image.md:7-8; image/minimax-h3-image.md:84; image/muse-image.md:42; image/nano-banana-2.1.md:12-15, 57-58; image/nano-banana.md:11-12; image/seedream-5.0-pro.md:5-6, 94-96, 100-101; image/z-image-turbo.md:3-5, 52; research/kling.md:12-13, 21-22, 29; shared/audio-and-voice.md:23-24, 30-31; shared/reference-inputs.md:81-83, 138-141, 175-178; shared/prompt-input-visibility.md:173; video/flux-3-max.md:19-20, 82-83, 119-120; video/flux-3.md:89, 101-102, 109-110; video/gemini-omni-flash-1.1/index.md:5-6, 51-52, 67-69, 80-81; video/gemini-omni-flash-1.1/image-to-video.md:4-5, 61; video/kling-4.0.md:4-6, 43-44, 49-50, 56; video/kling-4.0-flash.md:4-5, 31; video/minimax-h3-max.md:53-60; video/minimax-h3/index.md:6-7, 27, 40-42; video/minimax-h3/image-to-video.md:54; video/seedance-2.0/index.md:6-7, 54-55; video/seedance-2.0/operation-selection.md:3-5; video/seedance-2.0/storyboard-reference-to-video.md:347-348; video/seedance-2.5/index.md:6-7; video/seedance-2.5/reference-to-video.md:73-75; video/veo-3.1.md:32-33, 63-64, 79-81; video/veo-3.1-fast.md:47-49, 53-56, 67-71; video/wan-3.0-prime/index.md:6, 38-39, 48-51, 68-69; video/wan-3.0-prime/reference-to-video.md:77, 85-86 | Confirm fields, limits, defaults, resolutions and reference counts in the route's live or current schema | [ ] |
| image/minimax-h3-image.md:94-95; shared/image-prompting.md:52-53; shared/prompt-input-visibility.md:67-80, 82-84; shared/video-quality-checklist.md:15-16, 94-95; video/gemini-omni-flash-1.1/reference-to-video.md:7-9, 20, 49-50, 53; video/minimax-h3/reference-to-video.md:6-7, 9-11, 69-70; video/seedance-2.0/storyboard-reference-to-video.md:35-39; video/seedance-2.5/draft-mode.md:3-5, 35-37, 58-59; video/wan-3.0-prime/reference-to-video.md:46-47 | Validate, run `generation prepare`, and use the prepared or reviewed native request as the source of truth (mention order, inputs sent) | [ ] |
| audio/seed-audio-1.0.md:133-141; image/flux-3-image.md:130-144; image/gpt-image-2.5.md:91-101; image/minimax-h3-image.md:6-7, 78-84, 117; image/muse-image.md:44-66; image/nano-banana-2.1.md:40-66; image/nano-banana.md:59-84; image/seedream-5.0-pro.md:65-96; shared/audio-and-voice.md:28-31; shared/image-prompting.md:30-31; shared/prompt-input-visibility.md:64-65; shared/video-quality-checklist.md:13-14; video/flux-3-max.md:77-83, 96-98; video/flux-3.md:67-77; video/gemini-omni-flash-1.1/reference-to-video.md:3-4, 13-20; video/gemini-omni-flash-1.1/video-edit.md:3-5, 50-51, 60; video/minimax-h3-max.md:29-35, 46-49; video/seedance-2.0/first-last-frame-to-video.md:3-5; video/seedance-2.0/image-to-video.md:3-6; video/seedance-2.0/native-audio.md:3-5, 16-17, 46; video/seedance-2.0/reference-to-video.md:15-17, 40; video/seedance-2.0/storyboard-reference-to-video.md:277-280; video/seedance-2.5/image-to-video.md:5, 60-61; video/seedance-2.5/native-audio.md:3-6, 27-30; video/seedance-2.5/reference-to-video.md:7-8, 53-65; video/wan-3.0-prime/image-to-video.md:4-5; video/wan-3.0-prime/reference-to-video.md:3-9, 19-21, 34-35 | Put images, video, audio, keyframes or previs clips in native fields as `$file` markers (`image_urls`, `audio_urls`, `keyframes[].image_url` and others) | [ ] |
| audio/elevenlabs-music.md:3; audio/elevenlabs-speech.md:3-7, 47-58; audio/elevenlabs-voice-sample.md:3-6; audio/minimax-speech-2.8-hd.md:3-8; video/kling-4.0.md:3, 17-31, 137-138; video/flux-3.md:107-108; video/veo-3.1.md:3-7, 79-82, 92-96; video/veo-3.1-fast.md:3-6; non-fal provider lists inside image/gpt-image-2.5.md:91-101, image/muse-image.md:44-66, image/nano-banana-2.1.md:40-66, image/seedream-5.0-pro.md:65-96 | Use ElevenLabs (speech, dialogue, music, voice-sample preview), Replicate-only MiniMax Speech 2.8 HD, Veo 3.1 and 3.1 Fast (no fal route), Kling 4.0 WaveSpeed edit and extend, Replicate `base_video`, and Pika, Replicate, WaveSpeed or Comfy variants | [ ] |
| audio/elevenlabs-speech.md:99-156; audio/seed-audio-1.0.md:55-131; image/flux-3-image.md:101-144; image/gpt-image-2.5.md:63-101; image/minimax-h3-image.md:97-116; image/muse-image.md:44-66; image/nano-banana-2.1.md:40-66; image/nano-banana.md:59-84; image/seedream-5.0-pro.md:65-96; image/chatgpt-images-2.5.md:51-80 | Codex panel blocks (dialogue direction, image edit, region edit) and how to map the consumed draft | [ ] |
| image/chatgpt-images-2.5.md:3-8, 51-80 | Use Codex built-in image generation; record `chatgpt-images-2.5` provenance; `referenced_image_paths` markers | [ ] |
| image/gpt-image-2.5-sunburst.md:9-11, 27-28; image/nano-banana-2.1.md:11-13, 37-38; image/nano-banana.md:54-57; image/seedream-5.0-pro.md:23-24; image/z-image-turbo.md:21; video/gemini-omni-flash-1.1/text-to-video.md:65-67; shared/video-quality-checklist.md:45; video/seedance-2.0/operation-selection.md:14-15; video/seedance-2.0/storyboard-reference-to-video.md:40-41, 75-92, 361-363; video/gemini-omni-flash-1.1/video-edit.md:41-43 | Check lettering, fine detail, dense storyboard panels and motion artifacts visually | [ ] |
| audio/seed-audio-1.0.md:17-18; video/kling-4.0-flash.md:26-29, 84-85; shared/video-quality-checklist.md:75-81; video/seedance-2.0/operation-selection.md:23-24; video/seedance-2.5/draft-mode.md:107-112, 129-131; video/seedance-2.5/index.md:57-58; video/seedance-2.5/reference-to-video.md:73-75; video/seedance-2.5/text-to-video.md:22-24; video/wan-3.0-prime/reference-to-video.md:17-18 | Measure reference durations (30 s or 20 s caps); review sound, voice, mouth sync and timing | [ ] |
| video/seedance-2.5/draft-mode.md:19-24 | Execute and Recover keep `draft_id` in the receipt; import with `provenancePath`; do not rebuild the receipt, title-tag the id or ask the user to keep it | [ ] |
| video/seedance-2.5/draft-mode.md:41-57, 82-83 | Finish a saved draft later by reading `generationProvenance` from paged `asset list --json` | [ ] |
| video/seedance-2.5/draft-mode.md:26-31, 64-68 | Completion has its own estimate | [ ] |
| video/seedance-2.5/draft-mode.md:33-34, 62-63 | A draft id works only for the original caller and fal account | [ ] |
| video/seedance-2.5/draft-mode.md:69-80 | Import the completed output with its own exact provenance | [ ] |
| video/flux-3.md:98-103 | Draft Enhance: the returned `draft_cache` is the enhancement input | [ ] |
| video/wan-3.0-prime/index.md:35-42; video/wan-3.0-prime/image-to-video.md:80-81; video/wan-3.0-prime/reference-to-video.md:69-70; video/wan-3.0-prime/text-to-video.md:91-93 | Review the returned `actual_prompt` as receipt evidence | [ ] |
| shared/reference-inputs.md:27-29, 69-71, 145-147; shared/prompt-input-visibility.md:40-42; shared/video-quality-checklist.md:3-4 | Stored provenance and history (`generationProvenance`); attach with exact provenance; use before recovery | [ ] |
| shared/reference-inputs.md:66-71 | `asset list ... --json`, "save the result, and inspect ... locally"; follow `nextCursor` | [ ] |
| shared/reference-inputs.md:41-43 | For programmatic JSON use, resolve `assetFileId` through `assetFiles` | [ ] |
| shared/image-prompting.md:12-14 | Read the current `generation context` report | [ ] |
| shared/image-prompting.md:15-16 | Choose the model with `generation models list` | [ ] |
| shared/image-prompting.md:17-19; shared/reference-inputs.md:79-81 | Read personal model notes (`personalGuidePath`) | [ ] |
| shared/image-prompting.md:46; shared/reference-inputs.md:16-18, 168-171 | One exact prompt string through Preview and execution; the provider sees the native order Preview shows | [ ] |
| image/flux-3-image.md:94-96 | Finish at 2K or 4K; 4K can take minutes | [ ] |
| image/gpt-image-2.5.md:52-53 | Composite the approved edit when an area must stay pixel-identical | [ ] |
| audio/seed-audio-1.0.md:137-140; image/flux-3-image.md:131; image/gpt-image-2.5.md:103-108; image/muse-image.md:67-69; image/nano-banana-2.1.md:68-71; image/nano-banana.md:83; video/kling-4.0-flash.md:22-23; video/seedance-2.5/draft-mode.md:133-134; video/seedance-2.0/storyboard-reference-to-video.md:22-24 (`../../../../samples/...`) | Relative links into provider adapters and media-producer samples | [ ] |

### model-researcher

| Place | What it tells the agent | Done |
|---|---|---|
| SKILL.md:33-37; references/bundled-authoring.md:11-14 | Bundled additions edit the user's studio-skills checkout | [ ] |
| SKILL.md:62-67 | Record a price once from the public pricing page | [ ] |
| SKILL.md:69-73 | Engines owns schemas, auth, uploads, execution | [ ] |
| references/workflow.md:3-5 | If the runtime lacks `generation models`, update the runtime | [ ] |
| references/workflow.md:9-11 | Repeat `--route-index <absolute-supported-routes.json>` | [ ] |
| references/workflow.md:12-14 | Write route JSON to `tmp/scratch/`, or else a temporary working folder | [ ] |
| references/workflow.md:20-28; references/source-research.md:43-45, 102-104 | Read existing personal notes; create the folder; save advice at `personalGuidePath` | [ ] |
| references/workflow.md:31-34 | Stale lock: check writers, recover the lock path by hand | [ ] |
| references/price-research.md:5-6, 20-22 | Fal, Pika, WaveSpeed and Comfy prices come from APIs; report a missingPrice instead of researching | [ ] |
| references/price-research.md:14-17 | Use the estimate attached by `generation prepare` | [ ] |
| references/price-research.md:25-28 | `generation price show` | [ ] |
| references/price-research.md:53-54 | Take pointers from the route's live schema | [ ] |
| references/price-research.md:61-76, 82-86 | Write price JSON, `price record`, refresh the panel or `preview show` | [ ] |
| references/source-research.md:92-95 | Inspect the schema with `generation schema show` | [ ] |
| references/bundled-authoring.md:98 | Run `pnpm test` in the repo | [ ] |
| references/bundled-authoring.md:105-110 | Walk through request preparation with the live schema | [ ] |
| references/bundled-authoring.md:58-63, 112-118 | Panel blocks are guide data; additions ship in a plugin release | [ ] |

### movie-director

| Place | What it tells the agent | Done |
|---|---|---|
| SKILL.md:3, 63-71 | Stop Studio with `studio stop`, confirm with `studio server status`, ask for loopback permission; the description triggers on "stop the local Studio server" | [ ] |
| SKILL.md:36; references/workflow-playbooks.md:17 | Host permission flow on denial | [ ] |
| SKILL.md:123-129; references/workflow-playbooks.md:11 | Ask for sandbox or network permission before mutations because the CLI notifies `localhost:5173`; `codex permissions status`; ENGINE_METADATA_CACHE_UNWRITABLE; CLI026 needs local network permission | [ ] |
| SKILL.md:185-187, 205-207; references/specialist-handoff-checklists.md:19-20, 272-274 | Codex external generation; lane settings include Codex built-in; pass the Project image-path setting | [ ] |
| references/specialist-handoff-checklists.md:19-20 | Pass the Project concurrency setting with generation handoffs | [ ] |
| SKILL.md:185-187; references/cli-coverage-and-gaps.md:56-57; references/specialist-handoff-checklists.md:279-286 | Media Producer does provider-native request review and execution | [ ] |
| references/cli-coverage-and-gaps.md:78 | `media import --purpose shot-plan.dialogue-audio ... --source <path> --provenance <path>` | [ ] |
| references/specialist-handoff-checklists.md:292-294 | Dialogue Audio: one ElevenLabs request, file and Take per turn | [ ] |
| references/specialist-handoff-checklists.md:336-341 | Follow Preview and confirmation policy; re-show Preview after changes | [ ] |
| references/specialist-handoff-checklists.md:342 | Inspect generated media before importing | [ ] |
| references/workflow-playbooks.md:56-60; references/specialist-handoff-checklists.md:53-54 | Give screenplay-drafter the absolute `.fdx` path | [ ] |
| references/workflow-playbooks.md:22-23, 37; references/specialist-handoff-checklists.md:84-85 | Send supplied source files by absolute path to the supporting-material importer | [ ] |
| references/workflow-playbooks.md:163-171; references/specialist-handoff-checklists.md:352-360 | The person exports Final Draft to `<projectFolder>/screenplay/edit/script.fdx`; Studio detects the change | [ ] |
| references/workflow-playbooks.md:73-84 | Enabled stages: continuity images per subject, Beats per Scene, storyboards per Scene | [ ] |
| SKILL.md:28; references/workflow-playbooks.md:3; references/department-map.md:3, 29-30 | Route Previs to "review/record the revision"; route to blender-shot-planner on request | [ ] |
| references/specialist-handoff-checklists.md:92-96 | `asset list ... --limit 200 --json` with cursor paging | [ ] |

### previs-staging

| Place | What it tells the agent | Done |
|---|---|---|
| SKILL.md:45-48; references/recording-and-handoff.md:3-10; references/staging-documents.md:20 | Record with `shot-plan staging record` | [ ] |
| references/recording-and-handoff.md:24-34 | On CHROME_MISSING, ask the director to press Record; on timeout, record again | [ ] |
| SKILL.md:45-46, 73-76; references/directing-workflow.md:72-78 | Extract frames at start, arrivals, cuts, turns and the end into `tmp/qa/`; check coverage video starts and ends | [ ] |
| references/directing-workflow.md:3-6; references/sets-and-stand-ins.md:20-21, 52-53 | Inspect the plan sheet, hero image and character sheet for geography and heights | [ ] |
| references/directing-workflow.md:38-41; references/staging-documents.md:164-170 | Catch a conflicting speaker; set `audio.offsetSeconds` where the line starts | [ ] |
| references/staging-documents.md:21, 82-84 | `shot-plan reference import --source <project-relative-image>` | [ ] |
| references/staging-documents.md:51 | `samples/staging-cuts.json` is a complete example | [ ] |
| references/recording-and-handoff.md:64-76 | Hand the revision to media-producer's blender-previs handoff | [ ] |

### production-designer

| Place | What it tells the agent | Done |
|---|---|---|
| SKILL.md:34; references/location-authoring.md:6 | Host permission flow | [ ] |
| SKILL.md:51-52 | External sources outside the Project; copies in `tmp/scratch/` | [ ] |
| SKILL.md:92 | `screenplay show --project <p> --json` (complete screenplay) | [ ] |
| SKILL.md:93, 96-97 | `asset list --limit 200` with manual paging | [ ] |
| SKILL.md:99-105 | Read supporting material from `projectFolder` with the harness reader | [ ] |
| SKILL.md:127-131; references/media-and-scene-beats-handoff.md:62-74 | Hand a four-image World request to location-world-producer | [ ] |

### provider skills: rows shared by fal-ai, replicate, wavespeed, pika, comfy-router and elevenlabs (SKILL.md line numbers per skill)

| Place | What it tells the agent | Done |
|---|---|---|
| fal 30; replicate 30; wavespeed 30; pika 30; comfy 30; elevenlabs 30 | Cache and output writes need host permission; Preview needs local network access; use the permission flow | [ ] |
| fal 57-59; replicate 38-40; wavespeed 38-40; pika 38-40; comfy 38-40; elevenlabs 38-40 | Execute and Recover save provenance and return `provenancePath`; generated media goes in `tmp/media/` | [ ] |
| fal 63-65; replicate 48; wavespeed 48; pika 45; comfy 53; elevenlabs 45 | `generation models list --provider <p> --route-index <absolute-path-to-references/supported-routes.json> --json` | [ ] |
| fal 70, 72; replicate 54-55; wavespeed 54-55; pika 51-52; comfy 59-60 | Find model advice by name under media-producer's `model-guides/`; relative adapter and guide links | [ ] |
| fal 81-84; replicate 58-61; wavespeed 58-61; pika 55-58; comfy 63-66; elevenlabs 55-58 | Read `personalGuidePath` from `generation models show` | [ ] |
| fal 85, 91-93; replicate 62, 66-70; wavespeed 62, 66-70; pika 59, 63-73; comfy 67, 71-80; elevenlabs 68-72 | Prepare from the live or cached schema; `generation schema show --provider <p> --model <id> --json` | [ ] |
| fal 117-119; replicate 85-87; wavespeed 82-84; pika 95-97; comfy 107-109; elevenlabs 113-115 | Estimates come from cached prices; a missing price goes to model-researcher | [ ] |
| fal 113-115; replicate 80-83; wavespeed 72-80; pika 91-93; comfy 102-105; elevenlabs 110-111 | Never call the provider SDK or API directly | [ ] |

### fal-ai-media-provider (specific rows)

| Place | What it tells the agent | Done |
|---|---|---|
| SKILL.md:38-40 | Cloud step 1: prepare and review "exactly as Media Producer describes", with `renku generation preview` and the panel or Studio Preview | [ ] |
| SKILL.md:41-42 | Cloud step 2: call fal's MCP with the approved `apiId` and native fields | [ ] |
| SKILL.md:43-44 | Cloud step 3: bring the result in with one `renku_upload {fromUrl}` | [ ] |
| SKILL.md:45-46 | Cloud step 4: generic `media import --purpose --target --source` | [ ] |
| SKILL.md:48-49 | Attach without provenance; never write one | [ ] |
| SKILL.md:71-77 | Seedance 2.5 drafts: Execute and Recover keep `draft_id` in the receipt; finish from the saved receipt | [ ] |
| SKILL.md:95-99; references/adapters/seed-audio.md:14-27 | Use `$file` markers; "Do not upload media yourself" (example `assets/cast/.../example.mp3`) | [ ] |
| SKILL.md:101-103 | Seed Audio: local voice-sample markers in `audio_urls` | [ ] |
| SKILL.md:105-111 | Validate, execute once, recover with a known request id, return provenance | [ ] |
| references/adapters/reference-inputs.md:3, 30-31, 37-40, 45-46, 65-66, 76-77 | The live schema is final; read it just before authoring; recheck live limits | [ ] |
| references/adapters/reference-inputs.md:9, 39; references/adapters/seed-audio.md:30 | `../media-producer/...` and `../../../media-producer/...` links | [ ] |
| references/adapters/seed-audio.md:29-31 | Dialogue direction panel block | [ ] |

### replicate-media-provider (specific rows)

| Place | What it tells the agent | Done |
|---|---|---|
| SKILL.md:25-26 (shared note) | Follow fal's cloud section | [ ] |
| SKILL.md:72-78 | `$file` markers; Engines uploads, submits, polls, retries, downloads, returns provenance | [ ] |
| references/adapters/reference-inputs.md:3, 7 | Live schema and metadata; markers in native fields | [ ] |
| references/adapters/reference-inputs.md:23 | Relative link to the Kling guide | [ ] |

### wavespeed-media-provider (specific rows)

| Place | What it tells the agent | Done |
|---|---|---|
| SKILL.md:25-26 | Follow fal's cloud section | [ ] |
| SKILL.md:72-80 | Markers; Engines uploads, submits, polls, downloads; review routing | [ ] |
| references/adapters/reference-inputs.md:3-4, 8, 26 | Live schema; relative links | [ ] |
| references/adapters/seed-audio.md:5-6 | `$file` markers only in fields confirmed by the live schema | [ ] |
| references/adapters/seed-audio.md:11-13 | Dialogue direction panel | [ ] |

### pika-media-provider (specific rows)

| Place | What it tells the agent | Done |
|---|---|---|
| SKILL.md:25-26 | Follow fal's cloud section | [ ] |
| SKILL.md:75-80 | Markers; "Do not upload media yourself" | [ ] |
| SKILL.md:82-89 | Validate; execute once; recover with a Pika request id | [ ] |
| references/adapters/reference-inputs.md:3, 7-8 | Exact live schema fields | [ ] |
| references/adapters/seed-audio.md:3, 7-12 | Live schema; local clip markers in `audio_urls` | [ ] |
| references/adapters/seed-audio.md:14-16 | Dialogue direction panel | [ ] |

### comfy-router-media-provider (specific rows)

| Place | What it tells the agent | Done |
|---|---|---|
| SKILL.md:25-26 | Follow fal's cloud section | [ ] |
| SKILL.md:82-87; references/adapters/reference-inputs.md:16-21 | Markers; Renku sends each marked file inline (bare base64 or a data URI) at execute; body size cap | [ ] |
| SKILL.md:89-96 | Validate, execute, recover | [ ] |
| SKILL.md:98-100 | `insufficient_credits` means add credits | [ ] |
| references/adapters/reference-inputs.md:3, 7-15 | Exact live-schema fields, with dated examples | [ ] |

### elevenlabs-media-provider (specific rows)

| Place | What it tells the agent | Done |
|---|---|---|
| SKILL.md:25-26 | Follow fal's cloud section | [ ] |
| SKILL.md:85-94 | Dialogue input: Engines rejects more than 10 voices, sends `eleven_v4` and records the route in provenance | [ ] |
| SKILL.md:96-100 | `voice-sample-audio`: Engines owns the authenticated sample download | [ ] |
| SKILL.md:102-108 | Engines owns the SDK call, retry, stream collection, output file and provenance | [ ] |

### scene-beat-designer

| Place | What it tells the agent | Done |
|---|---|---|
| SKILL.md:38; references/scene-beats-cli-workflow.md:6 | Host permission flow | [ ] |
| SKILL.md:42-56 | Workspace rules (downloads to `tmp/media/`, external sources outside the Project) | [ ] |
| SKILL.md:79-82 | For whole-screenplay coverage, repeat context, list, show and create for every Scene | [ ] |
| SKILL.md:154-155 | Use `samples/scene-beats.json` and `samples/scene-beats-operations.json` | [ ] |

### screenplay-analyst

| Place | What it tells the agent | Done |
|---|---|---|
| SKILL.md:30-46 | Workspace rules | [ ] |
| SKILL.md:98-102; references/screenplay-analysis-cli-workflow.md:23-31; references/character-arc-cli-workflow.md:16-25; references/screenplay-analysis-json-contract.md:95-96 | Read `screenplay analyze context --json` (whole screenplay plus `analysisMethod`, `sourceActMode`, scene order) | [ ] |
| SKILL.md:114-118; references/screenplay-analysis-cli-workflow.md:54-60 | Validate separately with `analyze validate` | [ ] |
| SKILL.md:126-130; references/screenplay-analysis-cli-workflow.md:74-88 | Read back with `analyze show --active` or `--analysis <id>` | [ ] |
| SKILL.md:73, 112; references/screenplay-analysis-json-contract.md:91-93 | Write one complete analysis with one `sceneAnalyses` entry per Scene | [ ] |
| SKILL.md:137, 140; references/character-arc-cli-workflow.md:52-53 | Use `samples/three-act-analysis.json` and `samples/character-arcs.json` | [ ] |

### screenplay-drafter

| Place | What it tells the agent | Done |
|---|---|---|
| SKILL.md:34; references/screenplay-json-workflow.md:9 | Host permission flow | [ ] |
| SKILL.md:38-52 (46-47, 51-52) | Downloads to `tmp/media/`; source files stay outside the Project; copies in `tmp/scratch/` | [ ] |
| SKILL.md:96-118 | List supporting-material Assets and read each at Project folder plus path with the harness reader | [ ] |
| SKILL.md:210-211, 225-229; references/screenplay-json-workflow.md:70-74 | `screenplay import-fdx --file /absolute/path/to/script.fdx` | [ ] |
| SKILL.md:247-255; references/screenplay-json-workflow.md:79-86 | Read `screenplay show --json`; if too large, save it under `tmp/scratch/` and read it in parts | [ ] |
| SKILL.md:347-351; references/screenplay-json-workflow.md:140-144, 167-180 | Read `screenplay show` or `screenplay structure` for durable ids before a revision | [ ] |
| SKILL.md:219-221 | `screenplay revision list`, `show` and `restore` | [ ] |
| SKILL.md:325-341; references/screenplay-json-workflow.md:125-133 | Build one complete Screenplay JSON, then `screenplay create --file` | [ ] |
| SKILL.md:420-426; references/screenplay-json-workflow.md:189-197 | For a detected update, the person exports to `<projectFolder>/screenplay/edit/script.fdx` and reviews in Studio | [ ] |

### screenplay-pdf-to-fdx

| Place | What it tells the agent | Done |
|---|---|---|
| SKILL.md:45-60; references/conversion-manifest.md:3-4 | Keep the manifest in `tmp/operations/`, rendered pages in `tmp/qa/` and downloads in `tmp/scratch/` of the current Project | [ ] |
| SKILL.md:56-58 | Downloads go in `tmp/scratch/`; keep the source unchanged | [ ] |
| SKILL.md:61-63 | Write the `.fdx` to the requested location or beside the source | [ ] |
| SKILL.md:67-69 | OCR may be used for scanned PDFs | [ ] |
| SKILL.md:70-71 | Run `scripts/extract_pdf_layout.py` (needs Poppler `pdftotext` and `pdftoppm`) | [ ] |
| SKILL.md:72-74, 124 | Inspect every rendered page | [ ] |
| SKILL.md:79-84 | Run `scripts/reconcile_text.py` | [ ] |
| SKILL.md:85-87 | Run `scripts/build_fdx.py`; never hand-write XML | [ ] |
| SKILL.md:88-89 | Run `scripts/validate_fdx.py --manifest ...` | [ ] |
| SKILL.md:90-94 | Open the FDX in Beat or Final Draft and compare page by page | [ ] |
| SKILL.md:99-101 | Then import with screenplay-drafter | [ ] |
| SKILL.md:120-132 | Quality gate: every page rendered, exact reconciliation, zero validator errors | [ ] |

### screenplay-supporting-material-importer

| Place | What it tells the agent | Done |
|---|---|---|
| SKILL.md:36; references/workflow.md:7 | Host permission flow | [ ] |
| SKILL.md:40-54 | Workspace rules | [ ] |
| SKILL.md:68-74; references/workflow.md:11-15 | Import each file by its absolute path | [ ] |
| SKILL.md:76-77, 94-95 | Never reject by size; never rename or copy a source before import | [ ] |
| SKILL.md:79-83 | People can "open the containing folder on the server computer" from Studio | [ ] |
| references/workflow.md:38-45 | Join Project folder and `projectRelativePath`, then read with a text, PDF or image/OCR reader | [ ] |
| references/workflow.md:51 | Read the complete screenplay with `screenplay show --json` | [ ] |

### shot-planner

| Place | What it tells the agent | Done |
|---|---|---|
| SKILL.md:36; references/shot-plan-cli-workflow.md:7 | Host permission flow | [ ] |
| SKILL.md:105-108 | Copy the closest file from `samples/` | [ ] |
| SKILL.md:121-127 | Exact provenance lets Core place the accepted file | [ ] |
| references/selected-image-workflow.md:15-21 | Save the native request, show Preview, execute through the selected path ("Codex execution has no separate approval stop"), inspect | [ ] |
| references/selected-image-workflow.md:25-31 | `media import --source <project-relative-output> --select` | [ ] |
