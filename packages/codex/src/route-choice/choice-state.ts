import type { StudioProjectRef } from '@gorenku/studio-core/server';
import type { RouteChoiceAnswer, RouteChooser } from './contracts.js';
import { PanelStateFiles } from '../panel-sessions/panel-state-files.js';
import { routeChoiceError } from './diagnostics.js';
import { PANEL_RECORD_LIFETIME, type PanelRecords, type PanelStateStorage } from '../panel-sessions/panel-state-storage.js';

export interface RouteChooserRecord {
  chooser: Omit<RouteChooser, 'revision' | 'answer'>;
  projectRef: StudioProjectRef;
  revision: number;
  answer: RouteChoiceAnswer | null;
  generationTypeSettingsChanged: boolean;
  consumed: boolean;
}

/** Route Choosers kept as files that expire after a day without use: the user answers once and the agent consumes that answer once. */
export class RouteChooserState {
  private readonly choosers: PanelRecords<RouteChooserRecord>;

  constructor(panelState: PanelStateStorage) {
    this.choosers = panelState.records('route-choice', PANEL_RECORD_LIFETIME);
  }

  create(chooser: RouteChooserRecord['chooser'], projectRef: StudioProjectRef): RouteChooser {
    this.choosers.write(chooser.choiceId, { chooser, projectRef, revision: 1, answer: null, generationTypeSettingsChanged: false, consumed: false });
    return this.chooser(chooser.choiceId);
  }

  record(choiceId: string): RouteChooserRecord {
    const record = this.choosers.read(choiceId);
    if (!record) {
      throw routeChoiceError('CODEX_ROUTE_CHOICE_NOT_FOUND', 'This Route Chooser does not exist or has expired.', 'Ask the agent to open the Route Chooser again.');
    }
    return record;
  }

  chooser(choiceId: string): RouteChooser {
    const record = this.record(choiceId);
    return structuredClone({ ...record.chooser, revision: record.revision, answer: record.answer });
  }

  answer(choiceId: string, answer: RouteChoiceAnswer, generationTypeSettingsChanged: boolean): RouteChooser {
    const record = this.record(choiceId);
    record.answer = structuredClone(answer);
    record.generationTypeSettingsChanged = generationTypeSettingsChanged;
    record.revision += 1;
    this.choosers.write(choiceId, record);
    return this.chooser(choiceId);
  }

  /** Returns the record once after it was answered; undefined when it was already consumed. */
  consume(choiceId: string): RouteChooserRecord | undefined {
    const record = this.record(choiceId);
    if (record.consumed) return undefined;
    if (!record.answer) {
      throw routeChoiceError('CODEX_ROUTE_CHOICE_INVALID', 'The user has not chosen a provider and model yet.', 'End the turn and wait for the Route Chooser message.');
    }
    record.consumed = true;
    record.revision += 1;
    this.choosers.write(choiceId, record);
    return structuredClone(record);
  }
}
