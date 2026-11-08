import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CastStandIn, LocationSetLayout, ShotPlanStaging } from '@gorenku/studio-core/client';
import { useDebouncedAutosave } from '@/hooks/use-debounced-autosave';
import { useStudioResourceRefresh } from '@/hooks/use-studio-resource-refresh';
import {
  readStudioShotPlanStaging,
  writeStudioCastStandIn,
  writeStudioLocationSetLayout,
  writeStudioShotPlanStaging,
} from '@/services/shot-plan-staging/api';
import type { StudioResolvedStaging, StudioShotPlanStaging } from '@/services/shot-plan-staging/contracts';
import { StudioApiError } from '@/services/studio-api-errors';

const HISTORY_LIMIT = 80;
const CONFLICT_CODES = new Set(['CORE_STAGING_VERSION_CONFLICT', 'CORE_SET_LAYOUT_VERSION_CONFLICT', 'CORE_STAND_IN_VERSION_CONFLICT']);

export interface StagingState {
  report: StudioShotPlanStaging | null;
  /** The resolved staging with the current, possibly unsaved, document. */
  live: StudioResolvedStaging | null;
  error: string | null;
  notice: string | null;
  saveState: ReturnType<typeof useDebouncedAutosave>['state'];
  saveMessage: string | null;
  canUndo: boolean;
  canRedo: boolean;
  /** Replaces the document. `record: false` joins a drag to the checkpoint taken when it began. */
  edit(next: ShotPlanStaging, options?: { record?: boolean }): void;
  /** Saves the current document as an undo step, for edits made in many small steps. */
  checkpoint(): void;
  undo(): void;
  redo(): void;
  reload(): void;
  dismissNotice(): void;
  flushPending(): Promise<boolean>;
  writeCastStandIn(castMemberId: string, standIn: CastStandIn): Promise<void>;
  writeSetLayout(layout: LocationSetLayout): Promise<void>;
}

/**
 * Loads one staging, keeps the user's edits with undo and redo, saves them
 * with the version they were based on, and follows the agent's changes.
 */
export function useStaging(projectName: string, shotPlanId: string): StagingState {
  const [report, setReport] = useState<StudioShotPlanStaging | null>(null);
  const [draft, setDraft] = useState<ShotPlanStaging | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [history, setHistory] = useState<{ undo: ShotPlanStaging[]; redo: ShotPlanStaging[] }>({ undo: [], redo: [] });
  const version = useRef<number | null>(null);
  const serverDraft = useRef<ShotPlanStaging | null>(null);
  const [refresh, setRefresh] = useState(0);
  const reload = useCallback(() => setRefresh((value) => value + 1), []);

  const adopt = useCallback((next: StudioShotPlanStaging) => {
    setReport(next);
    version.current = next.staging?.version ?? null;
    serverDraft.current = next.staging?.staging ?? null;
    setDraft(next.staging?.staging ?? null);
    setHistory({ undo: [], redo: [] });
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void readStudioShotPlanStaging({ projectName, shotPlanId, signal: controller.signal }).then((next) => {
      if (controller.signal.aborted) return;
      // Our own saves come back here too; only a newer version replaces the draft.
      if (next.staging?.version === version.current && serverDraft.current !== null) {
        setReport(next);
        return;
      }
      adopt(next);
      setError(null);
    }).catch((caught: unknown) => {
      if (!controller.signal.aborted) setError(caught instanceof Error ? caught.message : 'The staging could not be loaded.');
    });
    return () => controller.abort();
  }, [adopt, projectName, shotPlanId, refresh]);

  useStudioResourceRefresh({
    projectName,
    matches: (keys) => keys.some((key) => report?.resourceKeys.includes(key) ?? false),
    onRefresh: reload,
  });

  const save = useCallback(async (next: ShotPlanStaging) => {
    try {
      const saved = await writeStudioShotPlanStaging({ projectName, shotPlanId, expectedVersion: version.current, staging: next });
      // Queued edits need every successful version, even when onSaved is skipped.
      version.current = saved.staging?.version ?? null;
      serverDraft.current = next;
      return saved;
    } catch (caught) {
      if (caught instanceof StudioApiError && caught.code && CONFLICT_CODES.has(caught.code)) {
        setNotice('The staging changed elsewhere, probably by your agent. Showing the latest version.');
        reload();
      }
      throw caught;
    }
  }, [projectName, reload, shotPlanId]);

  const onSaved = useCallback((saved: StudioShotPlanStaging) => {
    setReport(saved);
  }, []);

  const autosave = useDebouncedAutosave<ShotPlanStaging | null, StudioShotPlanStaging>({
    value: draft,
    delayMs: 600,
    flushOnUnmount: true,
    save: save as (value: ShotPlanStaging | null) => Promise<StudioShotPlanStaging>,
    onSaved,
    isReady: (value) => value !== null && value !== serverDraft.current,
    failureMessage: 'The staging could not be saved.',
  });

  const edit = useCallback((next: ShotPlanStaging, options?: { record?: boolean }) => {
    setDraft((current) => {
      if (current && options?.record !== false) {
        setHistory((stacks) => ({ undo: [...stacks.undo, current].slice(-HISTORY_LIMIT), redo: [] }));
      }
      return next;
    });
  }, []);

  const checkpoint = useCallback(() => {
    if (draft) setHistory((stacks) => ({ undo: [...stacks.undo, draft].slice(-HISTORY_LIMIT), redo: [] }));
  }, [draft]);

  const undo = useCallback(() => {
    setHistory((stacks) => {
      const previous = stacks.undo.at(-1);
      if (!previous || !draft) return stacks;
      setDraft(previous);
      return { undo: stacks.undo.slice(0, -1), redo: [...stacks.redo, draft] };
    });
  }, [draft]);

  const redo = useCallback(() => {
    setHistory((stacks) => {
      const next = stacks.redo.at(-1);
      if (!next || !draft) return stacks;
      setDraft(next);
      return { undo: [...stacks.undo, draft], redo: stacks.redo.slice(0, -1) };
    });
  }, [draft]);

  const writeShared = useCallback(async (write: () => Promise<unknown>) => {
    try {
      await write();
    } catch (caught) {
      if (caught instanceof StudioApiError && caught.code && CONFLICT_CODES.has(caught.code)) {
        setNotice('A shared set or stand-in changed elsewhere. Showing the latest version.');
      } else {
        setError(caught instanceof Error ? caught.message : 'The change could not be saved.');
      }
    }
    reload();
  }, [reload]);

  const writeCastStandIn = useCallback(async (castMemberId: string, standIn: CastStandIn) => {
    const current = report?.staging?.castStandIns.find((entry) => entry.castMemberId === castMemberId);
    if (!current) return;
    await writeShared(() => writeStudioCastStandIn({ projectName, castMemberId, expectedVersion: current.version, standIn }));
  }, [projectName, report, writeShared]);

  const writeSetLayout = useCallback(async (layout: LocationSetLayout) => {
    const location = report?.staging?.location;
    if (!location) return;
    await writeShared(() => writeStudioLocationSetLayout({ projectName, locationId: location.locationId, expectedVersion: location.version, layout }));
  }, [projectName, report, writeShared]);

  const live = useMemo(() => report?.staging && draft ? { ...report.staging, staging: draft } : null, [draft, report]);

  return {
    report,
    live,
    error,
    notice,
    saveState: autosave.state,
    saveMessage: autosave.message,
    canUndo: history.undo.length > 0,
    canRedo: history.redo.length > 0,
    edit,
    checkpoint,
    undo,
    redo,
    reload,
    dismissNotice: () => setNotice(null),
    flushPending: autosave.flushPending,
    writeCastStandIn,
    writeSetLayout,
  };
}
