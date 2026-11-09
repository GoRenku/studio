/**
 * Type-only contracts shared by the Codex previs video chooser and its Studio app.
 * This file is the `@gorenku/studio-codex/previs-video` package export; keep it free of runtime code.
 */

/** One previs video the user may pick: a revision's cut or one of its coverage videos. */
export interface PrevisVideoCandidate {
  previsRevisionId: string;
  /** Null for the cut. */
  coverageVideoId: string | null;
  /** "Revision 2 · Edit" or "Revision 2 · Loukas close 24.0–30.0 s". */
  name: string;
  videoUri: string;
}

export type PrevisVideoChoice =
  | { status: 'chosen'; previsRevisionId: string; coverageVideoId: string | null }
  | { status: 'canceled' };

export interface PrevisVideoChooser {
  chooserId: string;
  revision: number;
  /** Newest revision first; each revision's cut before its coverage videos. */
  candidates: PrevisVideoCandidate[];
  answer: PrevisVideoChoice | null;
}

export interface PrevisVideoChooseInput {
  project: string;
  shotPlanId: string;
  /** Limits the candidates to one revision's videos. */
  previsRevisionId?: string;
}

export interface PrevisVideoRespondInput {
  chooserId: string;
  choice: PrevisVideoChoice;
}

export type PrevisVideoConsumeResult =
  | {
    status: 'chosen';
    chooserId: string;
    project: string;
    shotPlanId: string;
    previsRevisionId: string;
    coverageVideoId: string | null;
    name: string;
  }
  | { status: 'canceled'; chooserId: string }
  | { status: 'alreadyConsumed'; chooserId: string };
