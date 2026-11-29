import type { StudioProjectRef } from '@gorenku/studio-core/server';
import type { PanelMediaRegistry } from '../../panel-sessions/media-registry.js';
import { PanelStateFiles } from '../../panel-sessions/panel-state-files.js';
import type { PrevisVideoCandidate, PrevisVideoChoice, PrevisVideoChooser } from '../contracts.js';
import { previsVideoError } from '../diagnostics.js';
import { PANEL_RECORD_LIFETIME, type PanelRecords, type PanelStateStorage } from '../../panel-sessions/panel-state-storage.js';

export const PREVIS_VIDEO_MEDIA_SCHEME = 'renku-previs-video';

export interface PrevisVideoChooserRecord {
  chooserId: string;
  revision: number;
  projectRef: StudioProjectRef;
  shotPlanId: string;
  candidates: PrevisVideoCandidate[];
  answer: PrevisVideoChoice | null;
  consumed: boolean;
  media: PanelMediaRegistry;
}

/** Choosers kept as files that expire after a day without use: the user answers once and the agent consumes that answer once. */
export class PrevisVideoChooserState {
  private readonly choosers: PanelRecords<PrevisVideoChooserRecord>;

  constructor(panelState: PanelStateStorage) {
    this.choosers = panelState.records('previs-video-chooser', PANEL_RECORD_LIFETIME);
  }

  create(record: Omit<PrevisVideoChooserRecord, 'revision' | 'answer' | 'consumed'>): PrevisVideoChooser {
    this.choosers.write(record.chooserId, { ...record, revision: 1, answer: null, consumed: false });
    return this.chooser(record.chooserId);
  }

  record(chooserId: string): PrevisVideoChooserRecord {
    const chooser = this.choosers.read(chooserId);
    if (!chooser) {
      throw previsVideoError('CODEX_PREVIS_VIDEO_NOT_FOUND', 'This previs video chooser does not exist or has expired.', 'Ask the agent to show the previs videos again.');
    }
    return chooser;
  }

  chooser(chooserId: string): PrevisVideoChooser {
    const { revision, candidates, answer } = this.record(chooserId);
    return structuredClone({ chooserId, revision, candidates, answer });
  }

  respond(chooserId: string, choice: PrevisVideoChoice): PrevisVideoChooser {
    const chooser = this.record(chooserId);
    if (chooser.answer) throw previsVideoError('CODEX_PREVIS_VIDEO_INVALID', 'This previs video choice was already answered.');
    if (choice.status === 'chosen' && !findPrevisVideoCandidate(chooser.candidates, choice)) {
      throw previsVideoError('CODEX_PREVIS_VIDEO_INVALID', 'The chosen video is not one of the offered previs videos.');
    }
    chooser.answer = structuredClone(choice);
    chooser.revision += 1;
    this.choosers.write(chooserId, chooser);
    return this.chooser(chooserId);
  }

  /** Returns the answer once; undefined when it was already consumed. */
  consume(chooserId: string): PrevisVideoChoice | undefined {
    const chooser = this.record(chooserId);
    if (chooser.consumed) return undefined;
    if (!chooser.answer) throw previsVideoError('CODEX_PREVIS_VIDEO_INVALID', 'The user has not chosen a previs video yet.', 'End the turn and wait for the chooser message.');
    chooser.consumed = true;
    chooser.revision += 1;
    this.choosers.write(chooserId, chooser);
    return structuredClone(chooser.answer);
  }
}

export function findPrevisVideoCandidate(
  candidates: PrevisVideoCandidate[],
  video: { previsRevisionId: string; coverageVideoId: string | null },
): PrevisVideoCandidate | undefined {
  return candidates.find((candidate) => candidate.previsRevisionId === video.previsRevisionId && candidate.coverageVideoId === video.coverageVideoId);
}
