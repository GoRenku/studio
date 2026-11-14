import type { StructuredError } from '@gorenku/studio-diagnostics';
import { PanelStateFiles } from './panel-state-files.js';
import { PANEL_RECORD_LIFETIME, type PanelRecords, type PanelStateStorage } from './panel-state-storage.js';

export interface PanelAnswerErrors {
  notFound: () => StructuredError;
  alreadyAnswered: () => StructuredError;
  notAnswered: () => StructuredError;
}

/** What the panel reads: the opening view plus the shared revision and answer. */
export type AnsweredPanel<TPanel extends { panelId: string }, TAnswer> = TPanel & {
  revision: number;
  answer: TAnswer | null;
};

export interface PanelAnswerRecord<TPanel extends { panelId: string }, TAnswer, TContext> {
  panel: TPanel;
  /** Server-side data the panel never sees, such as the project reference and media registry. */
  context: TContext;
  revision: number;
  answer: TAnswer | null;
  consumed: boolean;
}

/**
 * One-answer panels kept as files that expire after a day without use: the
 * user answers once and the agent consumes that answer once. Every change
 * bumps the revision.
 */
export class PanelAnswerStore<TPanel extends { panelId: string }, TAnswer, TContext> {
  private readonly records: PanelRecords<PanelAnswerRecord<TPanel, TAnswer, TContext>>;

  constructor(private readonly errors: PanelAnswerErrors, panelState: PanelStateStorage, kind: string) {
    this.records = panelState.records(kind, PANEL_RECORD_LIFETIME);
  }

  create(panel: TPanel, context: TContext): AnsweredPanel<TPanel, TAnswer> {
    this.records.write(panel.panelId, { panel, context, revision: 1, answer: null, consumed: false });
    return this.read(panel.panelId);
  }

  /** A read-only copy; change records only through this store's methods. */
  record(panelId: string): PanelAnswerRecord<TPanel, TAnswer, TContext> {
    const record = this.records.read(panelId);
    if (!record) throw this.errors.notFound();
    return record;
  }

  read(panelId: string): AnsweredPanel<TPanel, TAnswer> {
    const record = this.record(panelId);
    return structuredClone({ ...record.panel, revision: record.revision, answer: record.answer });
  }

  answer(panelId: string, answer: TAnswer): AnsweredPanel<TPanel, TAnswer> {
    const record = this.record(panelId);
    if (record.answer) throw this.errors.alreadyAnswered();
    record.answer = structuredClone(answer);
    record.revision += 1;
    this.records.write(panelId, record);
    return this.read(panelId);
  }

  /** Returns the answer once; undefined when it was already consumed. */
  consume(panelId: string): TAnswer | undefined {
    const record = this.record(panelId);
    if (record.consumed) return undefined;
    if (!record.answer) throw this.errors.notAnswered();
    record.consumed = true;
    record.revision += 1;
    this.records.write(panelId, record);
    return structuredClone(record.answer);
  }
}
