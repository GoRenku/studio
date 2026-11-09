import type { PrevisVideoChooser, PrevisVideoRespondInput } from '@gorenku/studio-codex/previs-video';
import type { CodexApp } from '@/services/codex-app';
import {
  callCodexPanelTool,
  connectCodexPanelApp,
  createCodexPanelApp,
  invalidPanelResponse,
  sendCodexPanelMessage,
  type CodexPanelFamily,
} from '@/services/codex-panel';

const PREVIS_VIDEO: CodexPanelFamily = {
  label: 'previs video choice',
  invalidCode: 'CODEX_PREVIS_VIDEO_INVALID',
  unsupportedCode: 'CODEX_PREVIS_VIDEO_UNSUPPORTED',
};

export function createPrevisVideoChooserApp(name: string): CodexApp {
  return createCodexPanelApp(name, 'inline');
}

export function connectPrevisVideoChooserApp(bridge: CodexApp): Promise<void> {
  return connectCodexPanelApp(bridge, 'inline', PREVIS_VIDEO);
}

export async function respondToPrevisVideoChooser(bridge: CodexApp, input: PrevisVideoRespondInput): Promise<PrevisVideoChooser> {
  const result = await callCodexPanelTool(bridge, 'previs.video.respond', { ...input }, PREVIS_VIDEO);
  const chooser = result.chooser as PrevisVideoChooser | undefined;
  if (!chooser) throw invalidPanelResponse('previs.video.respond', PREVIS_VIDEO);
  return chooser;
}

/** A neutral notice naming the chosen video; it carries no authority beyond starting the agent's turn. */
export function notifyPrevisVideoChoice(bridge: CodexApp, chooser: PrevisVideoChooser): Promise<void> {
  const answer = chooser.answer;
  if (!answer) throw invalidPanelResponse('previs.video.respond', PREVIS_VIDEO);
  if (answer.status === 'canceled') {
    return sendCodexPanelMessage(bridge, `Previs video choice canceled. Chooser ${chooser.chooserId}. Consume it with previs.video.consume once.`, PREVIS_VIDEO);
  }
  const chosen = chooser.candidates.find((candidate) => candidate.previsRevisionId === answer.previsRevisionId && candidate.coverageVideoId === answer.coverageVideoId);
  if (!chosen) throw invalidPanelResponse('previs.video.respond', PREVIS_VIDEO);
  return sendCodexPanelMessage(bridge, `Previs video chosen · ${chosen.name}. Chooser ${chooser.chooserId}. Consume it with previs.video.consume once.`, PREVIS_VIDEO);
}
