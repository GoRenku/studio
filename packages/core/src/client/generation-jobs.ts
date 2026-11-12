import type { JsonValue } from './json.js';
import type { AssetFile } from './asset-files.js';
import type { MediaPurpose, MediaTarget } from './media-attachments.js';
import type { ProjectRelativePath } from './project/index.js';

/**
 * A recorded job is `submitted` until its first import, `imported` once
 * media came from it (more imports may follow), and `closed` when the
 * provider failed it or the person cancelled it.
 */
export type GenerationJobStatus = 'submitted' | 'imported' | 'closed';

export type GenerationJobCloseReason = 'failed' | 'cancelled';

/** A provider job started from an approved review outside Renku, such as through the provider's own MCP server. */
export interface GenerationJob {
  id: string;
  /** The approved review document, Project-relative. */
  reviewPath: ProjectRelativePath;
  /** The review document's SHA-256 when the job was recorded; an import checks the file still has it. */
  requestSha256: string;
  provider: string;
  model: string;
  providerJobId: string;
  draftId: string | null;
  status: GenerationJobStatus;
  closeReason: GenerationJobCloseReason | null;
  createdAt: string;
  updatedAt: string;
}

/** The `generationJobs` document `generation job record` reads: one entry per job the provider started. */
export interface GenerationJobsDocument {
  jobs: Array<{
    review: string;
    expectedRequestSha256: string;
    providerJobId: string;
    draftId?: string;
  }>;
}

export interface GenerationJobRecordReport {
  valid: true;
  jobs: GenerationJob[];
}

export interface GenerationJobListReport {
  jobs: GenerationJob[];
}

export interface GenerationJobCloseReport {
  valid: true;
  job: GenerationJob;
}

/** Media a recorded job made, imported with the provider's receipt for it. */
export interface GenerationJobImport {
  jobId: string;
  receipt: JsonValue;
}

/**
 * The `mediaImportList` document `media import --file` reads: every entry is
 * one import, in the single import's terms. Paths are Project-relative; the
 * receipt and provenance are files.
 */
export interface MediaImportList {
  imports: Array<{
    purpose: string;
    target: string;
    source: string;
    title?: string;
    summary?: string;
    referenceName?: string;
    select?: boolean;
    /** The round route's model key, for `cast.casting-candidate`, as `--casting-model` gives it. */
    castingModel?: string;
    /** The dialogue turns, for `shot-plan.dialogue-audio`, as `--turns` gives them. */
    turns?: string;
    job?: string;
    receipt?: string;
    provenance?: string;
  }>;
}

export interface MediaImportListReport {
  valid: true;
  warnings: [];
  project: { projectName: string; id: string; projectFolder: string };
  imports: Array<{
    purpose: MediaPurpose;
    target: MediaTarget;
    assetFile: AssetFile;
    generationJobId: string | null;
  }>;
  resourceKeys: string[];
}
