# Renku Cloud Parity

Date: 2026-11-15

Status: built by plan [0258](../../plans/active/0258-renku-cloud-parity.md) (2026-11-13) and carried onto Durable Objects by plan [0261](../../plans/active/0261-renku-cloud-without-containers.md) (2026-11-15); decisions in [ADR 0137](../decisions/0137-reach-renku-cloud-only-through-the-ai-apps-tools.md) and [ADR 0140](../decisions/0140-run-renku-cloud-on-durable-objects.md). The real-account checks run after each deploy.

Role: design reference

Builds on: [Renku Cloud edition](cloud-edition.md) and [ADR 0140](../decisions/0140-run-renku-cloud-on-durable-objects.md). Tests follow [Test Execution Strategy](test-execution-strategy.md).

## Everything an agent does with local Renku, and how Renku Cloud does the same

The whole thing, not a first slice. Every case comes from what agents actually did in 140 Codex threads, an audit of all 22 skills, every `renku` command, every panel and every provider. Each case has an answer, and everything on the build list is built together.

## Who does what

### Renku: the asset library and context engine

Stores, tracks and serves the project's context and files, and records what happened. It is mechanical: it runs no AI and makes no judgements about content.

- The project database and its files.
- Commands that read and write context.
- Studio and panels for the person.
- Checking request envelopes, building native requests, and recording jobs and provenance.

### The agent: does all the work

Uses its own computer, as today.

- Reading and writing, including reading PDFs.
- Choosing, and prompt wording.
- Cropping storyboard sheets, painting face masks, contact sheets, frames, trims, transcription and Blender.
- Its own scripts.
- Calls to provider MCP servers.

It writes scripts whenever that is the better way, and they keep running on its computer. Renku commands go through Renku's tools instead, many at a time in one batch.

In Renku Cloud the library moves to the cloud and the agent stays on the laptop. The cloud design therefore only has to do three things:

1. Make Renku's mechanical jobs work without provider keys.
2. Move context and files between the library and the agent's computer in as few calls as possible.
3. Run many Renku commands in one call, a batch. A script that used to run `renku` becomes the agent's own work before and after the batch.

## Verdict: feasible, without a rewrite

- **What stays as it is.**
  - Renku's commands and what they mean.
  - The project database and file layout.
  - Studio's screens, how saves work, and the review and approval flow.
  - Engines' request building.
  - How the agent works: its programs, scripts and workbench files stay on its computer.
- **What gets added: 32 build items, all of them additive.**
  - Five Renku tool items that run batches and move context and files. Everything reaches Renku Cloud through the person's signed-in AI app; there is no other way in.
  - 14 command changes. The largest lets Renku's generation checks run without provider keys. Most others serve context in slices, take many items in one call, record provider jobs, or save agents from hand-building documents.
  - One panel change for the panels the Codex desktop app already shows, four small Studio changes for the cloud edition, and a rewrite of the cloud guidance in all 22 skills. Panels stay where they are today; no other app gets panel work.
  - Five test items: the cloud tests, the cloud browser suite, a runner for agent evals in the cloud, the real-account checks, and a check that every case here has a test.
  - No programs for the agent in Renku Cloud, and no image, PDF or media processing in Renku.
- **Two things work today but are not cloud-ready.** Both are fixed in Renku itself, for both editions.
  - Without provider keys, `generation validate`, `prepare`, `schema show` and saving prices all fail. Every estimate is blank, and every provider shows as unavailable.
  - About a dozen read commands give answers over the 100,000-character limit, so the cloud refuses them outright.
- **The main difference by nature: files travel.** The agent's work happens on its computer and the library is in the cloud. So the files the agent works on come down once, and its results go up once.
- **Out of scope for the cloud version (decided 2026-11-12):** Pika, Comfy Router and World Labs, so no Location World generation in the cloud; and chat apps such as Claude and ChatGPT. Renku Cloud is for Codex and Claude Code, in their desktop apps or CLIs.
- **Every decision is made.** The last one, receipts as provenance, was accepted on 2026-11-12. The checks with real accounts run after each deploy.

## 87 cases, and where each one ends up

| Cases | Result |
|---|---|
| 16 | Works today in Renku Cloud |
| 26 | Agent works as today on its computer; files go down and up |
| 41 | Works after a change on the build list |
| 3 | Same result, different route |
| 1 | Not possible by nature (working offline) |

## Terms used in this document

- **Renku Cloud**: Today's Renku Core running in Cloudflare Durable Objects, one per account and one per project: the asset library (each project's database and file index, its file bytes in R2), commands, Studio and panels.
- **The agent's computer**: The laptop where Codex or Claude Code runs. Its programs (ffmpeg, ImageMagick, Python, Blender, whisper), its scripts and its workbench files are there.
- **Workbench files**: The files the agent makes for itself: request, design and import documents, saved answers, notes, scripts, crops and trims. Locally they sit in the project's `tmp/`; with Renku Cloud they sit on the agent's computer.
- **Renku tool**: One of the MCP tools an agent uses to reach Renku Cloud: `renku_command`, `renku_upload`, `renku_download`, `renku_view` and `renku_guide`.
- **Command**: One `renku` CLI command, run inside Renku Cloud.
- **Batch**: Several commands sent in one `renku_command` call and run in order, each with its own answer.
- **List form**: One command that takes many items, such as several request files or several imports.
- **Provider MCP server**: A media provider's own MCP server (fal, WaveSpeed, Replicate, ElevenLabs), connected in Codex or Claude Code and signed in with the person's own account.
- **Native request**: The exact request body a provider expects, built by Renku's Engines from an approved review document.
- **Receipt**: What the provider returned about a generation, such as its job id and draft id, kept with the media as part of its provenance.
- **AI app**: Codex or Claude Code, in its desktop app or CLI, running on the person's computer. These are the only apps Renku Cloud is for.

Result labels:

- **works**: Works in Renku Cloud as built.
- **travel**: The agent does it exactly as today, with its own programs and scripts. The files come down from the library and the results go up, in one call each way once the upload and download items are built.
- **change**: Works once the build item named in the row is done.
- **route**: The same project result, reached by a different route; the row says which.
- **nature**: Cannot be done by any cloud product; the local edition stays for it.
- **S · M · L**: Relative size: S is one focused change; M touches a few files in one or two packages; L reaches across many commands or files.

## Where each kind of work runs

### Renku Cloud

- The asset library: database and files
- Every command
- Studio and panels
- Records of jobs and provenance

### The agent's computer

- Workbench files
- Scripts
- Image, audio, video and PDF work
- Blender, whisper, Codex image generation

### The AI app

- The agent's reasoning and writing
- Panels in the Codex desktop app, as today
- Calls to provider MCP servers

### Provider MCP servers

- Generation, billed to the person's own provider account
- Job status and results
- Schemas and prices

### The person's browser

- Studio
- Previs recording
- Downloads and history

The settled rules stay:

- Renku Cloud holds no provider keys and resells no credits.
- No agent-written code runs in Renku Cloud.
- Nothing Renku-specific is installed on the person's computer.

## The complete case list

Each row shows the case, what it hits in Renku Cloud without its answer, then the answer as built, the build item that delivers it, and the result.

### A. Running commands

| # | Case (with evidence) | Without its answer | Answer | Build | Result |
|---|---|---|---|---|---|
| A1 | Run one command | `renku_command` with the same arguments | No change: the command runs in-process in its project's object | — | works |
| A2 | A command that runs longer than 45 seconds | Returns a run id the agent passes back | No change | — | works |
| A3 | Many commands in a row, driven by the agent | One call per command | A batch in one call; the most-looped commands take many items | T1 R8 | change |
| A4 | Answers over 100,000 characters, measured on Big Fish (BF) and Urban Basilica (UB): `screenplay show` 633k BF; `analyze context` 696k BF, 111k UB; shot-plan `generation context` 173k UB; `asset list` 293k UB; `previs show` 143k UB. | Refused outright; a write still runs but loses its report | Never refused. A big answer is saved as a file and handed back as a download link, so the agent reads it on its computer. Renku also serves context in slices: sections, scene ranges, one revision. | T1 R6 | change |
| A5 | Keeping only some fields: `renku … \| jq` 287 times | No shell in Renku Cloud: arguments are plain text | The agent saves the answer as a file and runs jq on its computer, as today | T1 | travel |
| A6 | Save an answer and read it in pieces: 109 reads of `tmp/scratch` | No redirect | The answer comes down as a file; sed, jq or a script read it locally, as today | T1 | travel |
| A7 | Machine setup: `init`, `studio start`, `credentials`, `update`, `codex permissions` | Refused with a reason; not needed in the cloud | Also refuse `telemetry enable\|disable`, `--storage-root` and `--file -` | T1 | works |
| A8 | `cast`, `location`, `prop` and `production-design` ignore `--project` | A document written for one project can be applied to another | Every command honours `--project`, in both editions | R10 | change |
| A9 | `info` without `--project` uses whatever Studio has open | Fails with CLI022 when no Studio tab is open | Uses the current project like every other command | R10 | change |

### B. Workbench files and library files

| # | Case (with evidence) | Without its answer | Answer | Build | Result |
|---|---|---|---|---|---|
| B1 | The agent's workbench: request, design and import documents, saved answers, notes, its own scripts. In threads it read these with sed (268 times), cat, rg and jq. | Skills tell the agent to keep them in the project's `tmp/`, which in the cloud it cannot read back | The workbench lives on the agent's computer; it reads, searches and edits there with its usual tools. Documents go to Renku as inline files or uploads when a command reads them. | W1 | travel |
| B2 | Reading files Renku wrote: specs, provenance, a review document after a Studio Preview prompt edit | Download links for up to 50 paths | Download, then read locally, as locally the agent rereads the file | — | works |
| B3 | Seeing which files a library folder holds: Previs sources, files Studio wrote | Paths must be known in advance | `renku_download` on a folder lists it and gives one archive | T3 | change |
| B4 | Send a document a command reads | `renku_command` `files`, under `tmp/`, up to 5 MB | No change | — | works |
| B5 | Personal model guides, kept in Renku's settings | The agent cannot read or write them | `generation models guide show\|write` | R11 | change |

### C. Files in and out of the library

| # | Case (with evidence) | Without its answer | Answer | Build | Result |
|---|---|---|---|---|---|
| C1 | Files from the agent's computer: Codex images, crops, masks, renders, trims | One file per upload call | Many files per call, sent with one `curl` | T2 | change |
| C2 | Files from the web: provider outputs, film stills | One link per call | Many links per call | T2 | change |
| C3 | A file the person gives the agent | Locally it sits on the laptop, where the agent reads it | It still sits on the laptop. The agent uploads it with its other files in one call | T2 | travel |
| C4 | A folder of files, such as previs sources with subfolders | Uploads land flat | Upload a `.tar` archive; it is unpacked into a named folder with its folders kept | T2 | change |
| C5 | Library files to the agent's computer | Links for up to 50 paths, valid one hour | Works; whole folders as one archive arrive with T3 | T3 | works |
| C6 | Library files to a provider as reference inputs | Requests mark references with `$file` paths a provider cannot reach | The native request carries links valid 24 hours, served with the file's real type. Links never go into provenance. | R3 T3 | change |
| C7 | Media out to the person for editing: takes, selects, the whole project | Fifty links at a time | A project or any of its folders as one archive, from the project downloads page | T3 S4 | change |
| C8 | Commands given a laptop path: FDX, supporting materials, voice files, face masks, references | The path is on the laptop; Renku Cloud holds only the project's files | Upload first, then run the same command with the uploaded Project path | W1 | travel |

### D. Looking at and measuring media (the agent)

| # | Case (with evidence) | Without its answer | Answer | Build | Result |
|---|---|---|---|---|---|
| D1 | Quick looks at images | `renku_view` previews, 1,024 px, 8 per call | No change | — | works |
| D2 | Fine detail: ruler marks, small faces, sheet text | Lost in previews | Download the original and look at it on the agent's computer at full size, as today | T3 | travel |
| D3 | Video frames | `renku_view` on a video gives a one-hour download link and a note to take frames locally | The agent takes frames on its computer, for example with ffmpeg, from the download, as today. Renku stores and serves files; it takes no frames. | T3 | travel |
| D4 | Size and duration of media (15 scripts dug them out; ffprobe ran 31 times, file 35) | Renku records no width, height or duration today; the values are empty | ffprobe on the agent's computer reads the library file through a download link, which serves byte ranges, so nothing is downloaded in full | T3 | travel |
| D5 | Audio: what is said, when, by whom (local whisper) | Renku Cloud runs no programs for the agent | whisper on the agent's computer, or a provider's speech-to-text MCP tool given a download link. The person listens in Studio, as today. | T3 | travel |
| D6 | PDFs: supporting materials, a screenplay PDF | Not readable through the tools | The agent reads the PDF itself on its computer, as today. Renku does no PDF parsing. | T3 | travel |
| D7 | 3D worlds | The person reviews them in Studio's 3D tab | No change | — | works |

### E. Image and media work (the agent)

| # | Case (with evidence) | Without its answer | Answer | Build | Result |
|---|---|---|---|---|---|
| E1 | Crop panels from storyboard and location sheets | Renku Cloud runs no programs for the agent | The agent crops on its computer with its own tools or scripts, as today, then uploads the crops in one call and imports them | T2 T3 | travel |
| E2 | Contact sheets, montages, prompt sheets | Same | On the agent's computer, as today | T2 T3 | travel |
| E3 | Face masks on character sheets | Same | On the agent's computer, as today; the masked copy is uploaded and imported with `asset face-mask import` | T2 T3 | travel |
| E4 | Frames from a video: first, last, continuation frames | Same | ffmpeg on the agent's computer, as today | T2 T3 | travel |
| E5 | Audio and video excerpts; time-scaled copies with a time map | Same | ffmpeg on the agent's computer, as today | T2 T3 | travel |
| E6 | Resize or convert images for a provider | Same | On the agent's computer, as today | T2 T3 | travel |
| E7 | Turn rendered frames into a video (Blender) | Same | On the agent's computer, as today | T2 | travel |
| E8 | Any other computation the agent invents | Agent code does not run in Renku Cloud | On the agent's computer, as today | T2 T3 | travel |

### F. Generation

| # | Case (with evidence) | Without its answer | Answer | Build | Result |
|---|---|---|---|---|---|
| F1 | Choose a provider and model | Every provider shows as unavailable (no key); Codex built-in becomes the only choice, even in Claude | In the cloud a provider is available "through your AI app"; Codex built-in is offered only to Codex | R2 | change |
| F2 | Read the model's request schema | Fails: PROVIDER_CREDENTIALS004 | Read without a key, from the provider's public catalog or from a schema the agent fetched with the provider MCP's schema tool and saved with `generation schema record` | R1 | change |
| F3 | Validate the request | Fails: PROVIDER_CREDENTIALS004 | Validates without a key, against that schema | R1 | change |
| F4 | Estimate the cost | Always blank; prices cannot be saved | Prices saved without a key, from the provider MCP's price tool or the agent's research | R1 | change |
| F5 | Review and approve | `prepare` fails; Studio Preview "delivered" with nobody watching | Keyless `prepare`; Studio Preview delivered only to an open tab. Panels and chat steps stay as today. | R1 S1 | change |
| F6 | Send the approved request | Refused (`generation execute`) | The agent takes Renku's native request and sends it through the provider's MCP server, connected in Codex or Claude Code | R3 W2 | route |
| F7 | Reference files reach the provider | No step exists | The native request carries the links | R3 T3 | change |
| F8 | Long jobs, and finishing them after a broken session | `recover` refused; job ids live only in the chat | `generation job record` keeps each provider job id; `generation job list` shows unfinished jobs to any later session | R4 | change |
| F9 | Bring the outputs in | One upload and one import per file: about 36 calls for a 12-candidate round | One upload call for all output links, then one import list | T2 R8 | change |
| F10 | Provenance, so Asset Inspection, draft completion and dialogue route takes work | Imported without provenance | `generation job record` keeps the approved request with the provider's job id; `media import --job <id> --receipt <provider reply>` writes provenance in today's shape after checking the request is unchanged. A receipt holding secrets or signed links is refused, naming each field. | R4 R5 | change |
| F11 | Limit on generations at once | Kept by `generation execute` locally; nothing enforces it in the cloud | The agent applies the project's limit to its own provider calls | W1 | route |
| F12 | Codex built-in images | References sit in the library; images land on the laptop | Generated on the laptop as today: references come down, images go up, then import with the request as provenance, the same as locally | T2 T3 W2 | travel |
| F13 | Finish a Seedance 2.5 draft later | Lost: the `draft_id` lives only in the receipt | Kept in the receipt, as locally | R5 | change |
| F15 | Voice samples (ElevenLabs) | The skill's fetch-by-id path cannot work, and is out of date locally too | Generate with ElevenLabs' MCP server, upload, then `cast voice attach` | W2 W3 | route |
| F16 | The skills check for keys first | `credentials status` is refused, which stops every generation | Cloud skills check that the provider's MCP server is connected | W1 | change |
| F17 | Hand-building documents (43 scripts): copying the prompt into its second field; rebuilding casting round requests from the project's defaults; copying panel settings into requests; small documents that flags could express. | Works as today, at the same token cost | The prompt is written once. Round requests are built from the project's casting defaults. `previs register` takes its source folder, render and title as flags. The prompt wording stays the agent's. | R14 | change |
| F18 | Looking up model details: agents read the skills' model files for operations and guides (24 scripts) | Works as today | No change: the model files ship with the plugin's skills on the agent's computer, where it reads them | — | works |

### G. Panels and review

| # | Case (with evidence) | Without its answer | Answer | Build | Result |
|---|---|---|---|---|---|
| G1 | Panels in the Codex desktop app, where they open today | Review references would travel as full bytes; media links stop after an hour | References as links; expired links refreshed; then a real test | P1 V1 | change |
| G3 | Apps without panels: Claude Code (desktop app and CLI) and the Codex CLI | The same chat steps as locally | Add the one missing chat step, for voice casting | W1 | works |
| G4 | Studio Preview | Always "delivered"; previews sent before a tab opens are dropped | Delivered only to an open tab on that project; waiting previews show when one opens; `studio current` gives the Studio address | S1 | change |
| G5 | What the person is looking at in Studio | Events would live with one Studio server | Studio events are kept with the account; an open tab reports focus again as it reconnects | T5 | change |
| G6 | Sessions across requests | Each request reaches a new server, which would not know the client ("server not initialized") | Each session's initialize is saved with the account and replayed for every request, so the client stays known and Codex keeps its panels | T4 | change |
| G7 | An open panel polls every 2 seconds | Each poll is a request to Renku Cloud | Its project's object answers it from its own storage; nothing runs for the panel between polls, and an object not in memory costs nothing | T5 | change |

### H. Previs

| # | Case (with evidence) | Without its answer | Answer | Build | Result |
|---|---|---|---|---|---|
| H1 | The agent records a staging. The recording runs in a browser page; the command only opens the page in a hidden Chrome and waits. | There is no Chrome in Renku Cloud | In the cloud the command hands back the recorder link; the agent opens it in the person's own browser; the page records and saves as locally and reports its result, which the command waits for | R13 | change |
| H2 | The person records with Studio's Record button | Works | No change | — | works |
| H3 | Blender previs | Renku Cloud runs no programs for the agent | Blender runs on the agent's computer, as today; sources go up as an archive and the render as a file, then `previs register` | T2 W1 | travel |
| H4 | Previs to AI video: frames, excerpts, retimed copies | Renku Cloud runs no programs for the agent | Made on the agent's computer, as today; registered in one `shot-plan reference import` list | T2 R8 | travel |

### I. Screenplay

| # | Case (with evidence) | Without its answer | Answer | Build | Result |
|---|---|---|---|---|---|
| I1 | Read the screenplay (30 scripts turned its JSON into text) | Refused for any feature-length script | `screenplay show --text` with `--scenes`, `--character` and `--outline`: Renku printing its own data in the form agents read | R7 | change |
| I2 | Analyse a feature (`analyze context` 696k) | Cannot start | Analysis context and analysis show by scene range; validate returns issues only | R6 | change |
| I3 | Import an FDX or PDF from the laptop | The laptop path is not found | Upload, then import | T2 W1 | travel |
| I4 | PDF to FDX | Renku Cloud reads no PDFs | The agent reads the PDF and writes the FDX on its computer, as today; then uploads and imports | T2 W1 | travel |
| I5 | Final Draft round trip: export, edit, review the update | "Open containing folder" does nothing; the edited file cannot be put back | Studio offers download and upload of the FDX; `screenplay fdx update --source` puts it in place and the same review runs | S2 R12 | change |
| I6 | Work across every scene: beats for 202 scenes | One scene per call: 600 to 1,000 calls | Beats context and status for many scenes at once, or one batch | R8 T1 | change |
| I7 | Large writes whose report is too big | Runs, but the new ids are lost | Reports give counts and save the id map; anything over the limit comes back as a file | R6 T1 | change |

### J. Studio for the person

| # | Case (with evidence) | Without its answer | Answer | Build | Result |
|---|---|---|---|---|---|
| J1 | Studio in the browser | Works, and follows the agent | No change | — | works |
| J2 | "Open containing folder" for supporting files and the FDX | Opens nothing | Becomes "Download" in the cloud edition | S2 | change |
| J3 | Provider keys in Settings | Shown, but cannot be used | Hidden in the cloud; providers show as "through your AI app" | S3 | change |
| J4 | Model menus in Settings | Empty: the default model list is never linked | The bundled list is linked when the account is first used | R9 | change |
| J5 | History and going back to an earlier save | Renku keeps no saves of its own | The history page rewinds a project to a time in the last 30 days with Durable Object point-in-time restore, and undoes the last rewind | — | works |
| J6 | Working offline | Not possible with any cloud product | The local edition remains for offline work | — | nature |

### K. Skills

| # | Case (with evidence) | Without its answer | Answer | Build | Result |
|---|---|---|---|---|---|
| K1 | Skill text reaches the agent | Through the plugin, which carries every skill file | No change: the plugin is distributed as today, through GitHub or the Codex and Claude plugin directories | — | works |
| K2 | Skills and Renku in step | The plugin and Renku update separately, as locally | No change: the plugin updates from where it was installed, Renku Cloud with each deploy, and the two are released together | — | works |
| K3 | 366 instructions in 22 skills written for one computer | One shared cloud note; a fal section that cannot be followed as written | A cloud section in every skill: where the workbench lives, files down and up, batches, provider steps | W1 W2 | change |
| K4 | Skill files given to commands: `--route-index`, the default model list | Laptop paths fail in Renku Cloud (DEFAULT_MODELS003) | Commands and panels accept `<skill>/<path>` and find the bundled file | R9 | change |
| K5 | Out-of-date skill text: the ElevenLabs sample attachment, a nonexistent `generation preview` | Wrong in both editions | Corrected | W3 | change |

### L. Research

| # | Case (with evidence) | Without its answer | Answer | Build | Result |
|---|---|---|---|---|---|
| L1 | Model documentation and prices | The agent's own web tools | Saving the prices it finds works without a key (F4) | R1 | works |
| L2 | Film stills from a reference website (10 scripts) | One link per upload call | The agent collects them as today, then sends many files or links in one call | T2 | travel |

### M. The agent's scripts

| # | Case (with evidence) | Without its answer | Answer | Build | Result |
|---|---|---|---|---|---|
| M1 | Scripts that do local work: 142 scripts for writing documents, image work, transcription, research | Agent code does not run in Renku Cloud | They run on the agent's computer, as today; their files go up in one call | T2 | travel |
| M2 | Scripts that ran Renku commands: 228 times in 34 threads, 591 commands in all. 116 ran one command; 112 ran 2 to 20. | A laptop script cannot run `renku`: the cloud edition installs nothing there, and scripts cannot call MCP tools. | The script is split around a batch. Its own work runs on the laptop before and after; the Renku commands go in one batch. All 228, read again one by one: 112 need one command; 107 need one batch; 6 need two batches, because the second uses ids from the first answer. List forms make 3 of them one call; 1 reads staging, edits it on the laptop and writes it back: two calls, guarded by the expected version; 2 were not needed: they re-ran a create only to recover ids a filter had dropped.No script needs to call Renku from the laptop. | T1 T2 R8 | change |
| M3 | Checking its own documents (11 scripts) | Its documents live on its computer, not in Renku Cloud | The documents live on its computer, where it checks them, as today | W1 | travel |

16 Renku-development threads are left out. Evidence counts come from 140 Codex threads (7,620 shell commands; 568 agent-written programs in 62 of them) and four audits: every skill line, every command (sizes measured on copies of Big Fish and Urban Basilica), every panel and every provider.

## Everything to build

One list, all built together, in the existing packages. Codes match the Build column above:

- T: Renku tools
- R: Renku commands
- P: panels
- S: Studio
- W: skill writing
- Q: tests
- V: checks with real accounts

### Renku tools

Packages: packages/cloud

They move context and files and run commands. None of them looks inside a file.

#### T1 `renku_command`: batches and answers as files

Size: M

- `commands: [{args, files}]` runs several commands in order, each with its own answer. Text files the commands read travel inline, as they do today.
- Stops at the first failed command, or keeps going when asked. A command fails when it exits with an error or its answer says `valid: false`.
- `saveAnswers: true` saves each answer as a file and returns the download links in the same reply, so the agent's next local script fetches them without another call. An answer over the limit always comes back this way.
- A batch that runs past 45 seconds returns a run id, as a single command does today, and shows the running command's output so far, such as a recorder link.
- The AI app asks the person once for the whole batch, not once per command.
- No variables, conditions or loops, and no passing one answer into another command. When later commands need ids from an answer, the agent sends a second batch.
- Clear refusals for `--storage-root`, `--file -` and `telemetry enable|disable`.

Covers A3 A4 A5 A6 A7 I6 I7 M2.

#### T2 `renku_upload`: many files, links and archives

Size: M

Many files and links per call, text as well as media, each into a chosen folder under `tmp/`. A `.tar` or `.tar.gz` archive can be unpacked on arrival with its folders kept, read by the cloud package's own tar reader in the project's object.

Covers C1 C2 C4 E1–E8 F9 F12 H3 H4 I3 I4 L2 M1 M2.

#### T3 `renku_download`: folders, archives, byte ranges and provider links

Size: M

Any project file by its path already works. Added: a folder comes as one `.tar` archive with its listing; download links serve byte ranges, so ffprobe and ffmpeg read them without a full download; provider-input links serve the file's real type and last 24 hours.

Covers B3 C5 C6 C7 D2 D4 D5 D6 E1–E6 F7 F12.

#### T4 MCP sessions across requests

Size: M

Each session's initialize is saved in the AccountObject. Every later request of the session replays it before it is handled, on whichever isolate serves it, so the client stays known, Codex keeps its panels, and nothing has to reconnect.

Covers G6.

#### T5 Studio events and panel polls

Size: S

Studio events are kept in the AccountObject, and an open tab reports its focus again as it reconnects. An open panel's polls are answered by its project's object from its own storage.

Covers G5 G7.

### Commands

Packages: packages/core · packages/cli · packages/engines

All mechanical: checking envelopes, serving and recording context. Both editions get them.

#### R1 Generation checks without provider keys

Size: L

Split how Engines reaches a provider into two parts:

- **Catalog**, with no key: schema, validate, prepare, estimate, price show and record. It reads public catalogs and saved schemas and prices.
- **Execution**, which needs a key.

New `generation schema record` saves a schema the agent fetched with the provider MCP's schema tool.

Covers F2 F3 F4 F5 L1.

#### R2 Provider availability in each edition

Size: M

Locally, a provider is available when its key is saved. In the cloud, a provider with an MCP server is available "through your AI app", and Pika, Comfy Router and World Labs show as not available in the cloud. Codex built-in is offered only to Codex.

Covers F1.

#### R3 `generation native-request`

Size: L

The exact provider request for an approved review document, from Engines' existing mapping. References become links in the cloud. `--output` writes it as a file. Accepts several files.

Covers C6 F6 F7.

#### R4 `generation job record` and `generation job list`

Size: S

`generation job record` keeps the approved request and the provider's job id; `generation job list` shows unfinished jobs; `generation job close` ends one the provider failed. A new project database table.

Covers F8.

#### R5 Import with the job and the provider's receipt

Size: M

`media import --job <id> --receipt <file>`, and a job and receipt on every import path that takes provenance: import lists, scene storyboard lists, dialogue audio and `cast voice attach`. One job can bring in several outputs. Renku writes provenance in today's shape, refuses a request that changed since it was approved, and refuses a receipt holding secrets or signed links, naming each field.

Covers F10 F13, and dialogue route takes.

#### R6 Context in slices

Size: L

- `generation context --section` and `--list-sections`.
- Screenplay analysis by scene range; analysis validation returns only the issues.
- `cast context` and `asset list` leave out each asset's generation provenance unless `--include-generation-provenance` is passed.
- `previs show --revision <id|latest>` for one revision.
- Write reports give counts and save the id map to a file.

Covers A4 I2 I7.

#### R7 Screenplay as text

Size: S

`screenplay show --text` with `--scenes`, `--character` and `--outline`.

Covers I1.

#### R8 List forms

Size: L

- `generation validate|estimate|prepare|native-request` take several files.
- `generation context` takes several targets.
- `media import --file` takes a list.
- `shot-plan reference import` takes a list.
- `asset select` and `cast casting candidate status` take several items.
- `screenplay beats context|status` take several scenes.

Covers A3 F9 H4 I6 M2.

#### R9 Skill files by reference; default model list linked at start

Size: S

Commands and panels accept `skill:<skill>/<path>` and read the bundled skills. The AccountObject links the bundled default model list when the account is first used.

Covers J4 K4.

#### R10 `--project` honoured everywhere

Size: L

Covers A8 A9.

#### R11 `generation models guide show|write`

Size: S

Covers B5.

#### R12 `screenplay fdx update --source`

Size: S

Covers I5.

#### R13 Staging recording in the person's browser

Size: M

In the cloud, `shot-plan staging record` returns the recorder link and a recording id. The recorder page saves its result on the Studio server, and the command waits for it. The page itself is unchanged.

Covers H1.

#### R14 Fewer hand-built documents

Size: M

A review document may carry its prompt once; Engines puts it into the route's prompt field. `cast casting round create --look|--costume` builds the round from the project's casting defaults. `shot-plan previs register` takes `--source-directory`, `--render` and `--title`.

Covers F17.

### Panels

Packages: packages/codex · Studio panel pages

#### P1 Panel media as links

Size: S

Review references go through the link delivery that already exists; expired links are fetched again.

Covers G1.

### Studio, cloud edition

Packages: packages/studio · packages/cloud

#### S1 Studio Preview delivered only to an open tab

Size: M

Waiting previews show when a tab opens. `studio current` gives the Studio address.

Covers F5 G4.

#### S2 Download in place of "Open containing folder"; FDX round trip

Size: S

Covers I5 J2.

#### S3 No keys page; providers "through your AI app"

Size: S

Covers J3.

#### S4 Project downloads page

Size: M

A Worker page that hands the person a whole project, or any of its folders, chosen from its folder tree, as one archive.

Covers C7.

### Skills

Packages: studio-skills

#### W1 A cloud section in every skill

Size: L

All 366 single-computer instructions in 22 skills, rewritten against this design:

- the workbench on the agent's computer;
- files down and up in one call;
- the agent's own programs and scripts, as today;
- scripts that ran Renku commands: a local script, the batch, a local script;
- checking that a provider is connected;
- the concurrency limit;
- the voice-casting fallback.

Covers B1 C8 F11 F16 F18 G3 H3 I3 I4 K3 M3.

#### W2 Provider cloud sections

Size: M

One per provider: which MCP tool to call, waiting, job ids, several outputs and receipts. Also the Codex built-in round trip.

Covers F6 F12 F15 K3.

#### W3 Out-of-date text fixed

Size: S

Covers F15 K5.

### Tests

Packages: packages/cloud · packages/studio · studio-skills

How each case is proved is in the next section.

#### Q1 Cloud tests

Size: L

In `packages/cloud`, run by `pnpm test`. The Worker and its AccountObject and ProjectObjects in-process over Node stand-ins (SQLite Durable Object storage, an in-memory R2 bucket, the built static assets), so the real agent tools, `renku` commands, Studio routes and Codex panels run as on Cloudflare, played by an MCP test client as Codex or Claude Code. Every object and R2 call is recorded, so tests hold requests to their budgets.

Proves the cases of the agent tools, the files and the cloud's own pages.

#### Q2 Cloud end-to-end suite

Size: L

The Worker and its Durable Objects in Wrangler's local runtime under `wrangler dev`, Playwright as the person's browser and an MCP client as the AI app, both signed in through the development sign-in. Beside it, the local end-to-end check walks the same stack from a script, including `renku cloud upload` and `download`.

Proves the cases that need the real stack.

#### Q3 Agent evals in the cloud

Size: M

Claude Code (headless) and the Codex CLI (`codex exec`) with the cloud plugin, against a local cloud stack and the fake provider MCP server. They use the skills' existing evals plus cloud ones. Pass or fail comes from the project afterwards and the number of calls, not from the transcript. The runner starts the local cloud stack with `packages/cloud/tests/evals/serve-cloud-for-evals.mjs`: the Worker in Wrangler's local runtime with Engines' fictional providers, the fixture Project moved in with `renku cloud upload`, and a recording address in front of its `/mcp` ([test execution strategy](test-execution-strategy.md#renku-cloud)).

Proves the agent's own work and the skills' cloud sections.

#### Q4 Real-account checks

Size: S

V1 to V15 as a scripted release checklist with real Codex desktop, fal, ElevenLabs and Replicate accounts and Cloudflare itself, using the smallest paid requests.

Proves what only real accounts and Cloudflare can.

#### Q5 Every case has a test

Size: S

Reads the case ids from this document in `docs/` and fails when an id has no test or eval named with it, such as `it('M2: seven sheets import in one batch')`.

Keeps this list and the tests in step.

Totals: 5 tool items, 14 command items, 1 panel item, 4 Studio items, 3 skill items and 5 test items (32 in all). By size: 11 S, 13 M, 8 L.

## Generation, provider by provider

Renku holds no keys, so the agent calls the provider through the provider's MCP server, connected in Codex or Claude Code. Renku keeps its mechanical jobs before and after that call:

- checking the request against the schema, the estimate and the review;
- the exact native request;
- a record of the job;
- the import, with provenance.

| Provider | How the cloud generates | Codex | Claude Code | What to know |
|---|---|---|---|---|
| **fal** | fal's MCP server, signed in with the person's fal account | yes | yes | Submit, check, fetch. The receipt keeps `requestId` and `draft_id`, as locally. |
| **WaveSpeed** | WaveSpeed's MCP server, signed in | yes | yes | Waits up to 100 s, then the agent checks; it has a price tool. |
| **Replicate** | Replicate's MCP server; its sign-in asks for the person's token, which Replicate keeps | yes | yes | Outputs expire after an hour, so upload and import come straight after. |
| **ElevenLabs** | ElevenLabs' MCP server, signed in | yes | yes | Exact model, voice and seed control must be tested (V3). |
| **Codex built-in** | Codex's own image tool on the laptop | yes | — | Provenance is the request with no receipt, the same as locally. |

### A casting round in the cloud

1. **Agent**: Writes every candidate's request document on its computer. Creates the round, sends the documents and validates and estimates them, all in one batch. (1–2 Renku)
2. **Person**: Approves the round in the casting round panel, or in chat.
3. **Renku**: `generation native-request` for every candidate at once. (1 Renku)
4. **Provider**: The agent submits every candidate, several per model step, up to the project's limit. (1 per candidate)
5. **Renku**: All job ids recorded in one call. (1 Renku)
6. **Provider**: Status and results. (1+ per candidate)
7. **Renku**: One upload call for all output links, then one import list with requests and receipts. The casting board fills in. (2 Renku)

The round takes about 6 Renku calls whatever its size, plus about 2 provider calls per candidate.

## What differs between Codex and Claude Code

Renku Cloud is for Codex and Claude Code, in their desktop apps or CLIs. Everything not in this table works the same in both.

| Case | Codex desktop app | Codex CLI | Claude Code (desktop app and CLI) |
|---|---|---|---|
| Panels | yes, as today | chat steps, as today | chat steps, as today |
| Scripts that ran Renku commands | local script, batch, local script; its JavaScript can do all three in one step | local script, batch, local script | local script, batch, local script |
| Codex built-in images | yes | yes | — |

These are the apps local Renku supports today, and both reach every case. Chat apps such as Claude and ChatGPT are out of scope: they have no computer of their own for the agent's work and scripts.

## What is not identical, and why the result still is

### Files travel between the library and the agent's computer

Locally the agent's programs read project files where they are. In the cloud, the files it works on come down once and its results go up once: one call each way with the upload and download items. The work itself, and the programs and scripts that do it, are unchanged.

### The AI app calls the provider, not Renku

Renku builds the exact request, checks at import that the media's request matches the approved one, and stores the provider's reply as the agent reports it. The provenance has the same shape and content as locally.

### Approval and the concurrency limit are kept by the agent and checked at import

Locally, `generation execute` enforces both. In the cloud, the person's AI app asks before each provider call, the skills apply the limit, and Renku refuses at import any request that does not match the approved one.

### Scripts that ran Renku commands take more steps in Claude Code

Locally, one script did the agent's work and ran `renku` in a single step. In the cloud it becomes a local script, the batch and a local script, because only the AI app can reach Renku. Counted over the 228 scripts, Claude Code goes from 234 steps to about 515. Codex's JavaScript can run all three in one step, as it already calls Renku's panel tools, so Codex stays close to today. The result is the same.

### Every call crosses the internet

Batches, list forms and context in slices keep the number of calls close to the number of decisions, not the number of items.

## How every case is tested

Every case in this document has at least one automated test or eval, named with its case id, and a check fails the build when one is missing (Q5). The tests use Renku's existing test tiers, plus new suites for the cloud.

### Package tests

- Exist today; fast.
- Each build item's own tests in its package: Core, the CLI, Engines' simulation, Studio and Codex panels with fictional routes, and node checks in studio-skills.
- 40 cases.

### Cloud tests (Q1)

- New; deterministic.
- The agent's exact calls, played by an MCP test client as Codex or Claude Code, against the Worker and its objects in-process.
- Checks the project, its files, and the number of object and R2 calls.
- 29 cases.

### Cloud end-to-end (Q2)

- New; slower.
- The Worker and its Durable Objects in Wrangler's local runtime, Playwright in the browser.
- Studio, MCP sessions and Studio events, the recorder page, downloads and exports.
- 10 cases.

### Agent evals (Q3)

- New runner; uses model time, so run on demand and before release.
- Claude Code and Codex with the cloud plugin.
- The agent's own work on its computer, and the skills' cloud sections.
- 27 cases.

### Real accounts (Q4)

- Release gate.
- V1 to V15 with real Codex desktop, fal, ElevenLabs and Replicate accounts, and Cloudflare itself.
- 13 cases.

The fixtures are made by the tests themselves, not taken from real films:

- a small project built with `renku` commands;
- small image, audio, video, PDF, FDX and 3D world files;
- a fake provider MCP server with fictional routes that submits, reports status, serves results, prices, and records what it was sent and how many jobs ran at once (the agent evals).

| Case | What it is | Suites | What the test proves |
|---|---|---|---|
| A1 | Run one command | Cloud, Real accounts | One command run in-process in its Project's object answers as the local `renku` program does on the same project; V6 times commands on Cloudflare. |
| A2 | A command that runs longer than 45 seconds | Cloud, Real accounts | A batch held past the wait returns a run id; passing it back returns the same answer. V7 on Cloudflare. |
| A3 | Many commands in a row, driven by the agent | Package | Several `generation context` targets are read in one call, in order, each with its own answer; every Renku Cloud section of the skills shows its commands as a batch. |
| A4 | Answers over 100,000 characters, measured on Big Fish (BF) and Urban Basilica (UB) | Package | `generation context` reads only the sections asked for, and lists them; `asset list` and `cast context` leave out generation provenance unless asked; `previs show` reads one revision. Answers over the limit come back as files (A6, I7). |
| A5 | Keeping only some fields: renku … \| jq 287 times | Cloud | Arguments are plain text: no pipe, redirect or variable reaches a shell, and a saved answer is filtered on the agent's computer. |
| A6 | Save an answer and read it in pieces: 109 reads of tmp/scratch | Cloud | Every saved answer is byte-identical to the local `renku` output redirected to a file, as a one-hour link. |
| A7 | Machine setup: init, studio start, credentials, update, codex permissions | Cloud | Each refused command and flag, `telemetry enable|disable`, `--storage-root` and `--file -` among them, is refused with its reason, and a batch holding one runs nothing. |
| A8 | cast, location, prop and production-design ignore --project | Package | `cast`, `location`, `prop`, `production-design` and `cast casting` write to the project named by `--project` while another is current. |
| A9 | info without --project uses whatever Studio has open | Package | `info` with no Studio tab open uses the current project. |
| B1 | The agent's workbench: request, design and import documents, saved answers, notes, its own scripts. In threads it read these with sed (268 times), cat, rg and jq. | Agent evals | The agent keeps its documents on its computer and sends them inline or by upload; inline files land under `tmp/` and are read. |
| B2 | Reading files Renku wrote: specs, provenance, a review document after a Studio Preview prompt edit | Cloud | Files Renku wrote download byte-identical, up to 50 paths in one call. |
| B3 | Seeing which files a library folder holds: Previs sources, files Studio wrote | Cloud | A library folder download lists its files, and its archive matches the folder. |
| B4 | Send a document a command reads | Cloud | An inline document under `tmp/` is read by the command; inline files outside `tmp/` or over 5 MB are refused before any command runs. |
| B5 | Personal model guides, kept in Renku's settings | Package | `generation models guide write` then `show` gives the guide back exactly as written. |
| C1 | Files from the agent's computer: Codex images, crops, masks, renders, trims | Cloud, Real accounts | Seven files from the agent's computer go up in one call with matching sizes and hashes. V8 proves R2 checks the SHA-256 of a presigned upload. |
| C2 | Files from the web: provider outputs, film stills | Cloud, Real accounts | Five provider outputs go up as links in one call; one over 95 MB that says its length streams into one upload, and one that does not in parts, hashed on the way. V10 on Cloudflare. |
| C3 | A file the person gives the agent | Agent evals | The person names a file on the laptop; the agent uploads it with its other files and imports it. |
| C4 | A folder of files, such as previs sources with subfolders | Cloud | A `.tar` and a `.tar.gz` with subfolders unpack into named folders with their folders kept; an archive with a link, a path outside it or an absolute path is refused, naming each, with nothing written. |
| C5 | Library files to the agent's computer | Cloud | Three files and one folder archive download with matching bytes, as links valid one hour. |
| C6 | Library files to a provider as reference inputs | Package | In Renku Cloud `generation native-request` replaces each `$file` marker with a link, asking for each file once; the links serve the right bytes and type (F7). |
| C7 | Media out to the person for editing: takes, selects, the whole project | Cloud, End-to-end, Real accounts | The project downloads page hands over the whole project and a folder chosen in its folder tree as archives whose listings match, without `tmp/`; V15 streams a large one on Cloudflare. |
| C8 | Commands given a laptop path: FDX, supporting materials, voice files, face masks, references | Cloud, Agent evals | An FDX and a supporting file uploaded to the project import by their Project paths (I3); in the evals the agent uploads first for FDX, voice-file and face-mask commands. |
| D1 | Quick looks at images | Cloud, Real accounts | `renku_view` returns up to 8 previews at most 1,024 px on the long edge, made by Cloudflare Images; a deploy without the binding fails, naming what to turn on. V9 on Cloudflare. |
| D2 | Fine detail: ruler marks, small faces, sheet text | Agent evals | The agent downloads originals and inspects them at full size on its computer. |
| D3 | Video frames | Cloud, Real accounts | `renku_view` on a video answers with a one-hour download link that serves the file and a note to take frames on the agent's computer, with no media binding. |
| D4 | Size and duration of media (15 scripts dug them out; ffprobe ran 31 times, file 35) | Agent evals | ffprobe reads width, height and duration through a download link, which serves byte ranges. |
| D5 | Audio: what is said, when, by whom (local whisper) | Agent evals | The agent transcribes a downloaded dialogue take on its computer. |
| D6 | PDFs: supporting materials, a screenplay PDF | Agent evals | The agent reads a fixture PDF on its computer and imports what it wrote. |
| D7 | 3D worlds | Package | Studio's 3D tab shows a world file from the project, the same code in both editions. A cloud project gets worlds only from imported local projects, since World Labs is not in the cloud. |
| E1 | Crop panels from storyboard and location sheets | Agent evals | The agent crops a fixture sheet with its own tools, sends the crops up in one call and imports them in one list. |
| E2 | Contact sheets, montages, prompt sheets | Agent evals | The agent makes a contact sheet on its computer; it goes up and imports. |
| E3 | Face masks on character sheets | Agent evals | The agent paints a masked copy; it goes up and imports with `asset face-mask import`. |
| E4 | Frames from a video: first, last, continuation frames | Agent evals | The agent takes frames from a downloaded video with ffmpeg; they go up and import. |
| E5 | Audio and video excerpts; time-scaled copies with a time map | Agent evals | Excerpts and a time-scaled copy with its time map go up and import. |
| E6 | Resize or convert images for a provider | Agent evals | Resized images go up and are used in a native request. |
| E7 | Turn rendered frames into a video (Blender) | Agent evals | Rendered frames turned into a video go up and import. The eval runs only where Blender is installed. |
| E8 | Any other computation the agent invents | Agent evals | Covered with M1: the agent's own programs run on its computer, and only their results go up. |
| F1 | Choose a provider and model | Package, Cloud | Availability by edition: in the cloud, MCP providers show "through your AI app"; Pika, Comfy Router and World Labs show as not available; Codex built-in is offered only to Codex, and each command runs for the AI app of the MCP session that sent it. |
| F2 | Read the model's request schema | Package | A route's schema is read with no keys, from the catalog or a recorded schema. |
| F3 | Validate the request | Package | A request validates with no keys. |
| F4 | Estimate the cost | Package | A price is recorded, then the estimate shows it, with no keys. |
| F5 | Review and approve | Package | Keyless `prepare` validates and estimates a request and hands it to Studio Preview, which waits when no tab is on the project. Studio Preview is proved under G4. |
| F6 | Send the approved request | Package, Real accounts | `native-request` gives the exact provider request for each approved review, in order, with the prompt written once. Real providers in V2–V4. |
| F7 | Reference files reach the provider | Cloud | A native request carries a 24-hour provider-input link for each reference file, served with its bytes and real type. |
| F8 | Long jobs, and finishing them after a broken session | Package, End-to-end, Real accounts | A job is recorded and listed as unfinished; a new MCP session lists it, brings its output in with the receipt and finishes it. V5 with a real provider. |
| F9 | Bring the outputs in | Package | Twelve candidate requests validate in one command and estimate in another; a list of outputs imports in one call, each with its job and receipt. |
| F10 | Provenance, so Asset Inspection, draft completion and dialogue route takes work | Package | Import with a recorded job and a receipt writes provenance in the shape a local run writes; a receipt with a secret or a signed link is refused, naming each field, and nothing is written. |
| F11 | Limit on generations at once | Package, Agent evals | The fake provider records how many jobs ran at once; it never exceeds the project's limit. |
| F12 | Codex built-in images | Agent evals | Codex only: references come down, images go up, and they import with the request as provenance. |
| F13 | Finish a Seedance 2.5 draft later | Package | With a fictional route, a draft id kept in the receipt is used to finish the draft later. |
| F15 | Voice samples (ElevenLabs) | Package, Real accounts | `cast voice attach` attaches a voice sample with its recorded job and receipt. ElevenLabs itself in V3. |
| F16 | The skills check for keys first | Package, Agent evals | No Renku Cloud section of the skills names a key check; the agent checks the provider's MCP server is connected first. |
| F17 | Hand-building documents (43 scripts) | Package | Round requests come from the casting defaults; the new `previs register` flags work. |
| F18 | Looking up model details: agents read the skills' model files for operations and guides (24 scripts) | Agent evals | The agent reads model files from the plugin's skills on its computer. |
| G1 | Panels in the Codex desktop app, where they open today | Package, Real accounts | With fictional routes, panel references arrive as links that carry their expiry, and a link near or past its expiry is read again. The real Codex desktop app in V1. |
| G3 | Apps without panels: Claude Code (desktop app and CLI) and the Codex CLI | Package, Agent evals | A client that isn't Codex gets the chat steps, with no panel; Claude Code runs the voice-casting chat step. |
| G4 | Studio Preview | Package, End-to-end | Previews reach only an open tab; a preview sent before the tab opens shows when it does; `studio current` gives the Worker's address. |
| G5 | What the person is looking at in Studio | Package, End-to-end | Studio events are kept with the account; an open tab reports what the person is looking at again as it reconnects or reloads, and a reader whose cursor is past the end of the log continues from its end. |
| G6 | Sessions across requests | Cloud, End-to-end | Each request of a session is rebuilt from the initialize saved in the AccountObject, so the client stays known; a Codex connection keeps its session across requests and its panels open. |
| G7 | An open panel polls every 2 seconds | Cloud | An open panel's poll is answered by its Project's object, with no R2 call, and nothing runs for it between polls: the object's only alarm is the panel record's day. |
| H1 | The agent records a staging. The recording runs in a browser page; the command only opens the page in a hidden Chrome and waits. | Package, Cloud, End-to-end | The command prints the recorder link, which the running batch shows; Playwright opens it in the person's browser; the recording lands in the project and the command finishes. |
| H2 | The person records with Studio's Record button | End-to-end | The person records with Studio's Record button in the cloud, and the revision lands in the project. |
| H3 | Blender previs | Agent evals | A source archive and a render register as a previs revision. The eval runs only where Blender is installed. |
| H4 | Previs to AI video: frames, excerpts, retimed copies | Package | Frames, excerpts and audio register from one `shot-plan reference import` list in one write, in list order. |
| I1 | Read the screenplay (30 scripts turned its JSON into text) | Package | `screenplay show --text` prints the screenplay with its production numbers; `--scenes`, `--character` and `--outline` keep only what they name. |
| I2 | Analyse a feature (analyze context 696k) | Package | Analysis context and analysis read by production-number range; validate answers without the analysis. |
| I3 | Import an FDX or PDF from the laptop | Package, Cloud, Agent evals | An FDX uploaded to the project imports by its Project path, as does a supporting file; a PDF goes the way of I4. |
| I4 | PDF to FDX | Agent evals | The agent reads a fixture PDF, writes the FDX on its computer, uploads it and imports it. |
| I5 | Final Draft round trip: export, edit, review the update | Package, Cloud, End-to-end | An uploaded export goes in place with `screenplay fdx update --source` by its Project path; in the browser, the person downloads the FDX from Studio, changes it, uploads it, and the review runs and applies. |
| I6 | Work across every scene: beats for 202 scenes | Package | Beats context and storyboard status for several Scenes come from one read each. |
| I7 | Large writes whose report is too big | Cloud | An answer too big for the batch's inline budget comes back as a file holding all of it. |
| J1 | Studio in the browser | End-to-end, Real accounts | Studio's smoke checks in the cloud: the Project Library lists and opens a project the agent made, creates and deletes one, a Scene keeps its route, a profile image loads from R2, and there is no Settings. V6 times it on Cloudflare. |
| J2 | "Open containing folder" for supporting files and the FDX | Package, End-to-end | The cloud edition shows Download, and the file downloads. |
| J3 | Provider keys in Settings | Package | The cloud edition offers no Settings, so no keys, and shows providers "through your AI app". |
| J4 | Model menus in Settings | Cloud | The bundled Default Model List is linked when the account is first used, and Studio's default-models route lists it. |
| J5 | History and going back to an earlier save | Cloud, Real accounts | A rewind goes back to an earlier time, releases the files added since and can be undone; a time out of range changes nothing; an unfinished restore finishes when the history page opens; an upload on its way is dropped. V11 and V12 on real storage. |
| J6 | Working offline | None | Offline work is the local edition, covered by its own suites. |
| K1 | Skill text reaches the agent | Package | One Renku plugin, every committed skill file with it, with the Renku Cloud connection `renku-cloud` (plan 0269). |
| K2 | Skills and Renku in step | Package, Cloud | The Worker bundles the committed studio-skills files with the commit they came from, and `info` shows that commit and its release tag. |
| K3 | 366 instructions in 22 skills written for one computer | Package, Agent evals | Every skill has a cloud section; the evals follow them. |
| K4 | Skill files given to commands: --route-index, the default model list | Package | `skill:<skill>/<path>` finds the bundled file; `--route-index` and the default model list read it. |
| K5 | Out-of-date skill text: the ElevenLabs sample attachment, a nonexistent generation preview | Package | Every `renku` command a skill names exists, checked against the CLI, which catches out-of-date text in both editions. |
| L1 | Model documentation and prices | Cloud | A price the agent found in the provider documentation is saved with no key, in the account, and read back. |
| L2 | Film stills from a reference website (10 scripts) | Cloud | One upload call with ten links. |
| M1 | Scripts that do local work: 142 scripts for writing documents, image work, transcription, research | Agent evals | The agent's own scripts run on its computer, and their outputs go up in one call. |
| M2 | Scripts that ran Renku commands: 228 times in 34 threads, 591 commands in all. 116 ran one command; 112 ran 2 to 20. | Package, Agent evals | List forms: a selection list, several candidate statuses and several imports from one job each take one call; the seven-sheet import (one upload, one batch) runs as an eval. |
| M3 | Checking its own documents (11 scripts) | Agent evals | The agent checks its own documents on its computer. |

## Checks with real accounts

These facts cannot be confirmed from documentation or in Wrangler's local runtime. Each is checked after a deploy, with the alternative to use if it fails; the full list is in the [cloud release checks](../operations/cloud-release-checks.md).

1. **V1** Codex desktop panels over the remote connection. If they fail, Codex uses the chat steps.
2. **V2** fal: its live tool list; that it fetches Renku's reference links; that results carry `draft_id` and the request id.
3. **V3** ElevenLabs: exact model, voice, seed and number of takes. If not, the agent sends Renku's native request with the person's own ElevenLabs key, kept on the laptop.
4. **V4** Replicate's remote tool list.
5. **V5** A casting round finished in a new session: jobs recorded, results brought in later.

## Accepted decision

### Receipts reported by the agent become provenance

Without this, cloud media has no recipe in Asset Inspection, drafts cannot be finished later, and dialogue takes never match their route. Renku checks the request against the approved one and stores the receipt as reported. Codex built-in images already import with agent-written provenance.

Accepted on 2026-11-12.

## Sources

- Earlier study pages (private artifacts):
  - [Why Agents Write Scripts](https://claude.ai/artifact/8Js39Azcn7uPrAb4az8Gx5)
  - [Agents And Renku Cloud](https://claude.ai/artifact/3VCipHgieRegfE2d4GjgJn)
- Provider MCP servers:
  - [fal](https://fal.ai/docs/model-apis/mcp)
  - [WaveSpeed](https://wavespeed.ai/docs/mcp)
  - [Replicate](https://replicate.com/docs/reference/mcp.md)
  - [ElevenLabs](https://elevenlabs.io/docs/eleven-api/resources/mcp-server)
