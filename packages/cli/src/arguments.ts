import meow from 'meow';
import { createDiagnosticError, StructuredError } from '@gorenku/studio-diagnostics';

const helpText = `
Usage
  $ renku <command>

Commands
  create <project-name>           Create a clean movie project
  init <storage-root>  Create or inspect the global Renku config
  about                Show Renku CLI package information
  asset                Import, list, update, and select retained files
  cast                 Author cast facts, Cast Designs, character arcs, Looks, wardrobe and casting rounds
  director context     Show director readiness for the current movie project
  location             Author location facts and generate 3D Worlds
  prop                 Author Prop facts
  production-design    Author Location and Prop Design documents
  info show            Show project information
  info set             Update project information
  info clear           Clear optional project information fields
  info language        Add, update, remove, or set base languages
  settings show        Show the complete Project Settings document
  settings set         Replace Project Settings from a complete JSON document
  settings casting show     Show the Project's casting models and counts
  settings casting set      Replace casting defaults from --file {"routes": [...]}
  settings generation show  Show generation type defaults; optional --type
  settings generation set   Change one generation type: --type plus --provider, --model/--model-name,
                            --clear-model, --choose-route on|off, --ask-before-generating on|off
  credentials status   Show which provider API keys are saved
  inspiration          Manage Inspiration folders and analysis
  generation           Discover models, read or write personal model guides, link default models, list route options, read context, read or record schemas, price, estimate, validate, preview, execute, or recover
  generation context   One purpose's context: --purpose plus --target (repeatable); --section <name> (repeatable)
                            keeps only those sections; --list-sections lists the names
  generation validate|estimate|prepare  One request --file, or several (repeat --file) answering {results: [...]}
  generation native-request  The exact provider request for approved reviews: --file <review> --expected-request-sha256 <sha>, repeated in pairs
  generation job record     Record provider jobs started from approved reviews: --file {"jobs": [{review, expectedRequestSha256, providerJobId, draftId?}]}
  generation job list       List recorded provider jobs; --unfinished keeps the ones never imported and not closed
  generation job close      End a recorded job: --job <id> --reason failed|cancelled
  lookbook             Manage Lookbooks and Lookbook images
  media                Import media files for a purpose
  media import --file  Import a list: {"imports": [{purpose, target, source, title?, summary?, referenceName?, select?,
                       castingModel?, turns?, job?, receipt?, provenance?}]}; paths are Project-relative
  project list         List the projects in the Project Library
  project current      Show the current authoring project
  project open        Set the current authoring project
  project close        Clear the current authoring project
  project select       Request Studio to select a project; optional --selection <Studio selection JSON>
  project migrate      Apply pending project database migrations
  screenplay           Inspect, import, create, and revise screenplay content
  shot-plan            Author and inspect Shot List and Previs plans
  shot-plan previs show     Read source paths and rendered revisions; --revision <id|latest> reads one
  shot-plan previs register Register --render and its --source-directory snapshot, with an optional --title
  shot-plan staging schema  Print the staging contract (cast, extras, props, dressing, cameras, cuts, lines)
  shot-plan staging show    Read the resolved staging of --shot-plan with its version and next revision number
  shot-plan staging write   Replace the staging of --shot-plan from --file; --expected-version new|<n>
  shot-plan staging record  Record the staging in Chrome in the background and save the next Previs revision
  location set-layout schema|show|write  Read or replace a Location's shared set blocks (--location, --expected-version)
  cast stand-in schema|show|write        Read or replace a Cast Member's staging stand-in (--cast, --expected-version)
  prop stand-in schema|show|write        Read or replace a Prop's staging stand-in (--prop, --expected-version)
  shot-plan reference import Register --source image/video/audio with --media-kind, --title and exact --shot-plan; Previs requires --previs-revision
                            or a list: --file {"references": [{source, mediaKind, title, summary?, previsRevision?}]}
  shot-plan clip list      Read numbered raw clips for --shot-plan and --previs-revision
  shot-plan clip create    Add a raw clip slot to the specified Previs revision; optional --coverage-video
  shot-plan clip take add  Assign --asset-file to --clip; optional --title/--source-take
  shot-plan clip take resolve Resolve --number 1.1 in the specified plan/revision
  shot-plan clip take select Select --take for --clip
  shot-plan clip take clear Clear the selected take for --clip
  shot-plan clip take update Set the short --title of --take
  media import --clip      Atomically attach and register a raw take; optional --take-title/--source-take
  media import --casting-model  Model key of the round route that made a casting candidate or sheet;
                            omit for an outside image without a generation record
  media import --select    For a casting candidate, cast it; for a character sheet, pick it
  sample-film install  Download the Basilica sample film into the Project Library
  codex permissions status  Show whether Codex may run Renku in the Project Library
  codex permissions set     Add Renku's Codex permissions to the Project Library (asks first; --yes)
  codex permissions remove  Remove Renku's Codex permissions from the Project Library
  telemetry status     Show whether usage statistics are on and being sent
  telemetry enable     Turn on usage statistics for this computer
  telemetry disable    Turn off usage statistics and delete the install ID
  studio current       Show current Studio focus and context
  studio start         Start the local Renku Studio web application
  studio stop          Stop the local Renku Studio server
  cloud sign-in        Sign this computer and its AI apps (Codex, Claude Code) in to Renku Cloud in the browser;
                       optional --cloud-origin <url> signs in Renku's own commands only
  cloud sign-out       Sign this computer and its AI apps out of Renku Cloud
  cloud upload         Send --project to Renku Cloud as a new project; running it again goes on where it stopped
  cloud download       Bring --project from Renku Cloud into this computer's Project Library
  update               Update Renku and its Claude/Codex plugins
  update skills        Update Renku's Claude/Codex plugins
  studio server status Show canonical local Studio server status
  trash                List, restore, preview, and empty Trash

Options
  --file               Input document; repeat for generation validate, estimate, prepare, preview show and native-request
  --storage-root       Override configured storage root for this command
  --project            Project to act on; most commands default to the current project
  --cloud-origin       Renku Cloud address for cloud sign-in (default https://app.gorenku.com)
  --owner              Asset owner for Asset listing
  --include-generation-provenance
                       Include each Asset's generation provenance in asset list and cast context
  --limit              Maximum Asset rows to return in one page
  --cursor             Opaque cursor from the previous Asset listing page
  --target             Generation target or Asset selection target; repeat for generation context
  --section            Generation context section to keep (repeatable); see --list-sections
  --list-sections      List the generation context sections and the report keys each keeps
  --purpose            Media purpose key
  --reference-name     Asset reference name
  --tag                 Repeatable Asset intended-use tag
  --clear-tags          Clear all Asset intended-use tags
  --source             Project-relative source file for media import, or the updated FDX for screenplay fdx update
  --turns              Dialogue turn number or inclusive range for Shot Plan Audio
  --previs-revision    Exact registered Previs revision for a Shot Plan video
  --coverage-video     Coverage video of that Previs revision a raw clip is made from
  --expected-version   Version a staging document write is based on, or new
  --resource           Studio resource key for notify-refresh
  --source-sheet       Source Location Sheet asset id for Location Hero import
  --type               Asset type, or the generation type for settings generation and generation route
                       options: image, image-edit, video or audio
  --media-kind         Asset media kind
  --output             Provider output directory or schema snapshot path
  --request-id         Provider request id for generation recovery
  --expected-request-sha256  Request digest returned by generation prepare or validate; repeat once per --file
                             for generation native-request
  --provider           Provider id for generation schema or model discovery
  --model              Exact provider-native model id, or a Skill model key for settings generation set
  --model-name         Display name of the Skill model key for settings generation set
  --detail             Image detail level for generation estimate: lowest, mid or highest
  --clear-model        Return a generation type to the Skill recommendation
  --choose-route       Choose provider and model before each generation: on or off
  --ask-before-generating
                       Ask before generating: on or off
  --route-index        Bundled route index for generation models: a path or skill:<skill>/<path> (repeatable)
  --query              Match generation model identities and display names
  --if-revision        Personal library SHA-256 revision, or absent
  --provenance         Media Generation Provenance JSON file
  --job                Recorded generation job id, for media import and cast voice attach (with --receipt),
                       and for generation job close
  --receipt            JSON file of the provider's reply for the job's output, with --job
  --reason             Why a recorded generation job ends: failed or cancelled
  --unfinished         Only recorded generation jobs never imported and not closed
  --locale             Project locale id
  --cast               Cast member id for cast commands
  --look               Cast Look id for casting commands; a round from the casting defaults for cast casting round create
  --costume            Cast Costume id for casting commands; a round from the casting defaults for cast casting round create
  --status             Casting candidate status: candidate or hidden
  --voice              Cast Voice id or reference name
  --location           Location id for location and production-design commands
  --prop               Prop id for prop and production-design commands
  --design             Cast, Location, or Prop Design id
  --act                Act id for screenplay sequence list
  --analysis           Screenplay Analysis id
  --revision           Screenplay revision id
  --scene              Scene id for scene-owned commands; repeat for screenplay beats context
                       and screenplay beats storyboard status
  --scenes             Production-number range <first>-<last>, or one number, for screenplay show --text
                       and screenplay analyze context|show
  --character          Character name, as the screenplay writes it, for screenplay show --text
  --outline            Scene numbers and headings only, for screenplay show --text
  --text               Print the screenplay as plain text
  --number             Production scene number for scene-number resolve
  --force              Renumber Scenes even when some already have Beats or Shot Plans
  --revision           Scene Beats revision id
  --shot-plan          Shot Plan id
  --shot               Shot id
  --asset-file         Retained file id; repeat for cast casting candidate status
  --source-directory   Previs source folder for shot-plan previs register
  --render             Rendered Previs video for shot-plan previs register
  --position           One-based Shot position
  --placement          Shot add placement: start, end, before, or after
  --beats              Comma-separated Beat ids for storyboard imports
  --beat               Repeatable Beat id for generation context
  --kind               Lookbook role
  --selection          Media import selection: select or take
                       Director context selection: Studio selection JSON
                       Project select: Studio selection JSON to open in Studio
  --replace-selected   Replace the currently selected prepared input in the same slot
  --replace            Replace an existing face-masked reference copy
  --select             Select an imported canonical Asset
  --include-visual-references
                       Include selected visual references in Scene Beats revision context
  --sequence           Sequence id for screenplay scene list
  --folder             Inspiration folder id
  --lookbook           Lookbook id
  --image              Lookbook image id
  --trash-item         Trash item id to restore
  --confirmation-token Empty Trash confirmation token from preview
  --older-than-iso     ISO timestamp cutoff for Empty Trash preview/run
  --name               Inspiration folder name
  --sections           Comma-separated Lookbook section keys
  --anchor             Production Lookbook point id for Lookbook image placement
  --dry-run            Validate an operation without writing
  --no-browser         Do not open a browser when starting Studio
  --title              Project title
  --aspect-ratio       Project aspect ratio
  --logline            Project logline
  --synopsis           Project synopsis
  --premise            Project premise
  --intended-audience  Intended audience
  --format             Project format
  --target-runtime-minutes
                       Intended finished runtime in minutes
  --primary-genre      Primary genre
  --secondary-genres   Comma-separated secondary genres
  --tones              Comma-separated tones
  --content-rating-intent
                       Content rating intent
  --creative-boundaries
                       Comma-separated creative boundaries
  --central-conflict   Central conflict
  --dramatic-question  Dramatic question
  --themes             Comma-separated themes
  --historical-basis   Comma-separated historical basis notes
  --dramatized-elements
                       Comma-separated dramatized elements
  --screenplay-draft-status
                       Screenplay draft status
  --research-sources   Comma-separated research sources
  --assumptions        Comma-separated assumptions
  --open-questions     Comma-separated open questions
  --next-steps         Comma-separated next steps
  --display-name       Language display name
  --base               Mark language as base
  --audio, --no-audio  Toggle language audio support
  --subtitles, --no-subtitles
  --json               Print machine-readable JSON
  --help, -h           Show help
  --version            Show version

Examples
  $ renku create midnight-crossing --title "Midnight Crossing"
  $ renku init ~/Movies/Renku
  $ renku init /Volumes/Media/Renku --json
  $ renku generation preview show --file tmp/operations/media-generation/sheet-1.json --project midnight-crossing --json
  $ renku screenplay supporting-material import --file /absolute/path/to/research.pdf --project midnight-crossing --json
`;

function createCliFlags() {
  return {
    json: {
      type: 'boolean',
      default: false,
    },
    yes: {
      type: 'boolean',
      default: false,
    },
    file: {
      type: 'string',
      isMultiple: true,
    },
    storageRoot: {
      type: 'string',
    },
    cloudOrigin: {
      type: 'string',
    },
    project: {
      type: 'string',
    },
    title: {
      type: 'string',
    },
    sourceDirectory: {
      type: 'string',
    },
    render: {
      type: 'string',
    },
    target: {
      type: 'string',
      isMultiple: true,
    },
    section: {
      type: 'string',
      isMultiple: true,
    },
    listSections: {
      type: 'boolean',
      default: false,
    },
    purpose: {
      type: 'string',
    },
    referenceName: {
      type: 'string',
    },
    tag: {
      type: 'string',
      isMultiple: true,
    },
    clearTags: {
      type: 'boolean',
      default: false,
    },
    modelName: { type: 'string' },
    clearModel: { type: 'boolean', default: false },
    chooseRoute: { type: 'string' },
    askBeforeGenerating: { type: 'string' },
    source: {
      type: 'string',
    },
    turns: {
      type: 'string',
    },
    clip: { type: 'string' },
    sourceTake: { type: 'string' },
    takeTitle: { type: 'string' },
    castingModel: { type: 'string' },
    previsRevision: {
      type: 'string',
    },
    coverageVideo: {
      type: 'string',
    },
    expectedVersion: {
      type: 'string',
    },
    resource: {
      type: 'string',
      isMultiple: true,
    },
    type: {
      type: 'string',
    },
    mediaKind: {
      type: 'string',
    },
    output: {
      type: 'string',
    },
    requestId: {
      type: 'string',
    },
    expectedRequestSha256: {
      type: 'string',
      isMultiple: true,
    },
    provider: {
      type: 'string',
    },
    model: {
      type: 'string',
    },
    detail: {
      type: 'string',
    },
    routeIndex: {
      type: 'string',
      isMultiple: true,
    },
    query: {
      type: 'string',
    },
    ifRevision: {
      type: 'string',
    },
    provenance: {
      type: 'string',
    },
    job: {
      type: 'string',
    },
    receipt: {
      type: 'string',
    },
    reason: {
      type: 'string',
    },
    unfinished: {
      type: 'boolean',
      default: false,
    },
    sourceSheet: {
      type: 'string',
    },
    owner: {
      type: 'string',
    },
    includeGenerationProvenance: {
      type: 'boolean',
      default: false,
    },
    limit: {
      type: 'number',
    },
    cursor: {
      type: 'string',
    },
    order: {
      type: 'number',
    },
    locale: {
      type: 'string',
    },
    cast: {
      type: 'string',
    },
    look: {
      type: 'string',
    },
    costume: {
      type: 'string',
    },
    status: {
      type: 'string',
    },
    voice: {
      type: 'string',
    },
    location: {
      type: 'string',
    },
    prop: {
      type: 'string',
    },
    design: {
      type: 'string',
    },
    act: {
      type: 'string',
    },
    analysis: {
      type: 'string',
    },
    scene: {
      type: 'string',
      isMultiple: true,
    },
    scenes: {
      type: 'string',
    },
    character: {
      type: 'string',
    },
    outline: {
      type: 'boolean',
      default: false,
    },
    text: {
      type: 'boolean',
      default: false,
    },
    number: {
      type: 'string',
    },
    force: {
      type: 'boolean',
      default: false,
    },
    dialogue: {
      type: 'string',
    },
    take: {
      type: 'string',
    },
    revision: {
      type: 'string',
    },
    shotPlan: {
      type: 'string',
    },
    shot: {
      type: 'string',
    },
    assetFile: {
      type: 'string',
      isMultiple: true,
    },
    position: {
      type: 'number',
    },
    placement: {
      type: 'string',
    },
    beats: {
      type: 'string',
    },
    beat: {
      type: 'string',
      isMultiple: true,
    },
    kind: {
      type: 'string',
    },
    selection: {
      type: 'string',
    },
    replaceSelected: {
      type: 'boolean',
      default: false,
    },
    replace: {
      type: 'boolean',
      default: false,
    },
    select: {
      type: 'boolean',
      default: false,
    },
    includeVisualReferences: {
      type: 'boolean',
      default: false,
    },
    active: {
      type: 'boolean',
      default: false,
    },
    sequence: {
      type: 'string',
    },
    folder: {
      type: 'string',
    },
    lookbook: {
      type: 'string',
    },
    image: {
      type: 'string',
    },
    trashItem: {
      type: 'string',
    },
    confirmationToken: {
      type: 'string',
    },
    olderThanIso: {
      type: 'string',
    },
    name: {
      type: 'string',
    },
    sections: {
      type: 'string',
    },
    anchor: {
      type: 'string',
    },
    dryRun: {
      type: 'boolean',
      default: false,
    },
    browser: {
      type: 'boolean',
      default: true,
    },
    aspectRatio: {
      type: 'string',
    },
    logline: {
      type: 'string',
    },
    summary: {
      type: 'string',
    },
    synopsis: {
      type: 'string',
    },
    premise: {
      type: 'string',
    },
    intendedAudience: {
      type: 'string',
    },
    format: {
      type: 'string',
    },
    targetRuntimeMinutes: {
      type: 'string',
    },
    primaryGenre: {
      type: 'string',
    },
    secondaryGenres: {
      type: 'string',
    },
    tones: {
      type: 'string',
    },
    contentRatingIntent: {
      type: 'string',
    },
    creativeBoundaries: {
      type: 'string',
    },
    centralConflict: {
      type: 'string',
    },
    dramaticQuestion: {
      type: 'string',
    },
    themes: {
      type: 'string',
    },
    historicalBasis: {
      type: 'string',
    },
    dramatizedElements: {
      type: 'string',
    },
    screenplayDraftStatus: {
      type: 'string',
    },
    researchSources: {
      type: 'string',
    },
    assumptions: {
      type: 'string',
    },
    openQuestions: {
      type: 'string',
    },
    nextSteps: {
      type: 'string',
    },
    displayName: {
      type: 'string',
    },
    base: {
      type: 'boolean',
    },
    audio: {
      type: 'boolean',
    },
    noAudio: {
      type: 'boolean',
    },
    subtitles: {
      type: 'boolean',
    },
    noSubtitles: {
      type: 'boolean',
    },
    help: {
      type: 'boolean',
      shortFlag: 'h',
      default: false,
    },
  } as const;
}

export function parseCliArguments(argv: string[]) {
  const flags = createCliFlags();
  const cli = meow(helpText, { importMeta: { url: import.meta.url } as ImportMeta, argv, autoHelp: false, flags });
  return { cli, unknownFlags: findUnknownFlags(argv, cli.flags, Object.keys(flags)) };
}

export type CliFlags = ReturnType<typeof parseCliArguments>['cli']['flags'];

/** A repeatable flag's single value, for the commands that take one; repeating it fails with CLI154. */
export function singleCommandFlagValue(
  values: readonly string[] | undefined,
  flagName: '--file' | '--scene' | '--asset-file' | '--expected-request-sha256' | '--target'
): string | undefined {
  if (!values) {
    return undefined;
  }
  if (values.length > 1) {
    const suggestion = `Pass one ${flagName} value; this command takes one.`;
    throw new StructuredError({
      code: 'CLI154',
      message: `Repeated ${flagName} values are not supported by this command.`,
      issues: [
        createDiagnosticError(
          'CLI154',
          `The ${flagName} flag was provided more than once for a scalar command.`,
          { path: ['arguments', flagName], context: 'renku CLI arguments' },
          suggestion
        ),
      ],
      suggestion,
    });
  }
  return values[0];
}

function findUnknownFlags(
  argv: string[],
  receivedFlags: Record<string, unknown>,
  knownFlags: string[]
): string[] {
  const knownFlagSet = new Set(knownFlags);
  const unknownFlagSet = new Set(
    Object.keys(receivedFlags).filter((flag) => !knownFlagSet.has(flag))
  );
  const unknownTokens = argv
    .slice(0, argv.indexOf('--') === -1 ? argv.length : argv.indexOf('--'))
    .filter((argument) => unknownFlagSet.has(normalizeFlagToken(argument)));

  if (unknownTokens.length > 0) {
    return Array.from(new Set(unknownTokens));
  }

  return Array.from(unknownFlagSet, formatUnknownFlagName);
}

function normalizeFlagToken(argument: string): string {
  if (!argument.startsWith('-') || argument === '-') {
    return '';
  }
  const flagName = argument.replace(/^-+/, '').split('=')[0] ?? '';
  return toCamelCase(flagName.startsWith('no-') ? flagName.slice(3) : flagName);
}

function formatUnknownFlagName(flagName: string): string {
  return `--${flagName.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;
}

function toCamelCase(flagName: string): string {
  return flagName.replace(/-([a-zA-Z0-9])/g, (_match, letter: string) =>
    letter.toUpperCase()
  );
}
