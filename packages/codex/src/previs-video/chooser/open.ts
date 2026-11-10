import { randomUUID } from 'node:crypto';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerAppTool } from '@modelcontextprotocol/ext-apps/server';
import { formatPrevisVideoName, type AssetFile, type PrevisRevision, type ShotPlanPrevisReport } from '@gorenku/studio-core/client';
import { createProjectDataService, type StudioProjectRef } from '@gorenku/studio-core/server';
import { isStructuredError } from '@gorenku/studio-diagnostics';
import { readGenerationReviewCapabilities } from '../../generation-review-capabilities.js';
import { createPanelMediaRegistry, panelMediaUri } from '../../panel-sessions/media-registry.js';
import type { PrevisVideoChooseInput, PrevisVideoChooser } from '../contracts.js';
import { previsVideoError, previsVideoToolResult } from '../diagnostics.js';
import { previsVideoChooseSchema } from '../schemas.js';
import { PREVIS_VIDEO_MEDIA_SCHEME, type PrevisVideoChooserState } from './chooser-state.js';

export const PREVIS_VIDEO_CHOOSER_URI = 'ui://renku/previs-video/chooser';
export const PREVIS_VIDEO_CHOOSER_MIN_CANDIDATES = 2;
export const PREVIS_VIDEO_CHOOSER_MAX_CANDIDATES = 24;

/** A previs video with a file, named the way the director and the agent both say it. */
export interface ChoosablePrevisVideo {
  previsRevisionId: string;
  coverageVideoId: string | null;
  name: string;
  video: AssetFile;
}

export function registerPrevisVideoChooserOpening(server: McpServer, state: PrevisVideoChooserState, homeDir?: string): void {
  registerAppTool(server, 'previs.video.choose', {
    title: 'Ask which previs video to use',
    description: 'Show a Previs plan\'s videos inline (each revision\'s edit and coverage videos) so the user picks one. Use only when the request matches more than one video. Return immediately and end the turn; the user\'s choice arrives as a message.',
    inputSchema: previsVideoChooseSchema,
    annotations: { readOnlyHint: true, openWorldHint: false },
    _meta: { ui: { resourceUri: PREVIS_VIDEO_CHOOSER_URI, visibility: ['model'] } },
  }, (input) => previsVideoToolResult(async () => {
    assertPrevisVideoChooserCapability(server);
    const chooser = await openPrevisVideoChooser(state, input, homeDir);
    return {
      content: [{ type: 'text' as const, text: `Previs video chooser ${chooser.chooserId} is open. End the turn now and wait. The user's choice arrives as a message; consume it once with previs.video.consume.` }],
      structuredContent: { chooser },
    };
  }));
}

export async function openPrevisVideoChooser(state: PrevisVideoChooserState, input: PrevisVideoChooseInput, homeDir?: string): Promise<PrevisVideoChooser> {
  const projectRef = await resolvePrevisVideoProject(input.project, homeDir);
  const report = await createProjectDataService().readShotPlanPrevis({ projectName: projectRef.name, shotPlanId: input.shotPlanId, homeDir });
  const videos = choosablePrevisVideos(report, input.previsRevisionId);
  const chooserId = randomUUID();
  const media = createPanelMediaRegistry(PREVIS_VIDEO_MEDIA_SCHEME, chooserId);
  return state.create({
    chooserId,
    projectRef,
    shotPlanId: report.shotPlanId,
    media,
    candidates: videos.map((video) => ({
      previsRevisionId: video.previsRevisionId,
      coverageVideoId: video.coverageVideoId,
      name: video.name,
      videoUri: panelMediaUri(media, video.video.projectRelativePath),
    })),
  });
}

/** One revision's videos, or every revision's videos newest first; the chooser shows 2 to 24. */
export function choosablePrevisVideos(report: ShotPlanPrevisReport, previsRevisionId?: string): ChoosablePrevisVideo[] {
  const revisions = previsRevisionId === undefined ? [...report.revisions].reverse() : [requirePrevisRevision(report, previsRevisionId)];
  const videos = revisions.flatMap(revisionVideos);
  if (videos.length < PREVIS_VIDEO_CHOOSER_MIN_CANDIDATES) {
    throw videos.length === 0
      ? previsVideoError('CODEX_PREVIS_VIDEO_INVALID', 'There are no previs videos to choose from.', 'Record the staging or register a previs revision first.')
      : previsVideoError('CODEX_PREVIS_VIDEO_INVALID', `There is only one previs video: ${videos[0]!.name}.`, 'Name the only video instead of opening the chooser.');
  }
  if (videos.length > PREVIS_VIDEO_CHOOSER_MAX_CANDIDATES) {
    throw previsVideoError(
      'CODEX_PREVIS_VIDEO_INVALID',
      `There are ${videos.length} previs videos; the chooser shows at most ${PREVIS_VIDEO_CHOOSER_MAX_CANDIDATES}.`,
      previsRevisionId === undefined ? 'Pass previsRevisionId to choose among one revision\'s videos.' : 'Ask in chat, listing the video names.',
    );
  }
  return videos;
}

function requirePrevisRevision(report: ShotPlanPrevisReport, previsRevisionId: string): PrevisRevision {
  const revision = report.revisions.find((entry) => entry.id === previsRevisionId);
  if (!revision) {
    throw previsVideoError('CODEX_PREVIS_VIDEO_NOT_FOUND', `Previs revision ${previsRevisionId} is not a revision of this Previs plan.`, 'Read the revisions with `renku shot-plan previs show`.');
  }
  return revision;
}

/** The cut, then each coverage video; videos whose file is missing cannot be chosen. */
function revisionVideos(revision: PrevisRevision): ChoosablePrevisVideo[] {
  const cut = revision.render
    ? [{ previsRevisionId: revision.id, coverageVideoId: null, name: formatPrevisVideoName({ revisionNumber: revision.number, video: { kind: 'edit' } }), video: revision.render }]
    : [];
  const recorded = revision.coverageVideos.flatMap((coverage) => (coverage.video ? [{ ...coverage, video: coverage.video }] : []));
  if (recorded.length === 0) return cut;
  if (!revision.playback) {
    throw previsVideoError('CODEX_PREVIS_VIDEO_INVALID', `Previs revision ${revision.number} has coverage videos but no timeline.`, 'Record the staging again.');
  }
  const { frameRate } = revision.playback;
  const coverageVideos = recorded.map((coverage) => ({
    previsRevisionId: revision.id,
    coverageVideoId: coverage.id,
    name: formatPrevisVideoName({
      revisionNumber: revision.number,
      video: { kind: 'coverage', cameraLabel: coverage.cameraLabel, startFrame: coverage.startFrame, endFrame: coverage.endFrame, frameRate },
    }),
    video: coverage.video,
  }));
  return [...cut, ...coverageVideos];
}

function assertPrevisVideoChooserCapability(server: McpServer): void {
  const capabilities = readGenerationReviewCapabilities(server);
  if (capabilities.panel.status !== 'advertised') {
    throw previsVideoError(
      'CODEX_PREVIS_VIDEO_UNSUPPORTED',
      `This connection cannot open a Codex previs video chooser (${capabilities.panel.reason}).`,
      'Ask in chat which previs video to use, listing the video names.',
    );
  }
}

async function resolvePrevisVideoProject(project: string, homeDir?: string): Promise<StudioProjectRef> {
  try {
    return await createProjectDataService().resolveStudioProjectRef({ projectName: project, homeDir });
  } catch (error) {
    if (isStructuredError(error)) throw error;
    throw previsVideoError('CODEX_PREVIS_VIDEO_INVALID', `Project ${project} could not be resolved.`);
  }
}
