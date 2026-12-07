import type { CharacterArc } from '../character-arcs/model.js';
import type { DiagnosticIssue } from '@gorenku/studio-diagnostics';
import type { CastMember } from '../cast-members.js';
import type { Location } from '../locations.js';
import type { Project } from '../project/index.js';
import type { Prop } from '../props.js';
import type { OpeningElement, Scene, ScreenplayReference } from '../screenplay/index.js';

export type ScreenplayAnalysisId = string;
export type ScreenplayAnalysisStructureModel = 'threeAct';
export type ScreenplayAnalysisActRole = 'actOne' | 'actTwo' | 'actThree';
export type ScreenplayAnalysisBeatRole =
  | 'hook'
  | 'incitingIncident'
  | 'firstPlotPoint'
  | 'firstPinchPoint'
  | 'midpoint'
  | 'secondPinchPoint'
  | 'secondPlotPoint'
  | 'climax'
  | 'resolution';

export interface ScreenplayAnalysis {
  structureModel: ScreenplayAnalysisStructureModel;
  title: string;
  summary: string;
  storyLine: ScreenplayStoryLine;
  actSegments: ScreenplayAnalysisActSegment[];
  keyBeats: ScreenplayAnalysisKeyBeat[];
  sceneGroups?: ScreenplayAnalysisSceneGroup[];
  sceneAnalyses: ScreenplaySceneAnalysis[];
  audienceQuestions: AudienceQuestion[];
  suggestedScenes: SuggestedScene[];
}

/** How things stand for the main character on the story's central value, best to worst. */
export type StoryLineLevel = 'good' | 'bad' | 'worse' | 'worst';
export const STORY_LINE_LEVELS = ['good', 'bad', 'worse', 'worst'] as const satisfies readonly StoryLineLevel[];

/** The main character's standing on the story's central value, through the film. */
export interface ScreenplayStoryLine {
  castMemberId: string;
  centralValue: string;
  levelNames: Record<StoryLineLevel, string>;
  startLevel: StoryLineLevel;
}

export type SceneValueCharge = 'positive' | 'negative';

/** What is at stake in a Scene for whoever drives it, before and after the Scene. */
export interface SceneTurn {
  valueAtStake: string;
  before: SceneValueCharge;
  after: SceneValueCharge;
  reason: string;
}

/** A question the screenplay makes the audience ask, from the Scene raising it to the Scene answering it. */
export interface AudienceQuestion {
  key: string;
  question: string;
  isMain: boolean;
  raisedInSceneId: string;
  answeredInSceneId?: string;
  answer?: string;
}

export interface ScreenplayAnalysisActSegment {
  role: ScreenplayAnalysisActRole;
  title: string;
  synopsis: string;
  sceneIds: string[];
  critique: ScreenplayAnalysisCritique;
}

export interface ScreenplayAnalysisKeyBeat {
  key: ScreenplayAnalysisBeatRole;
  label: string;
  sceneId?: string;
  synopsis: string;
  critique: ScreenplayAnalysisCritique;
}

export interface ScreenplayAnalysisSceneGroup {
  title: string;
  synopsis: string;
  sceneIds: string[];
  beatRole?: ScreenplayAnalysisBeatRole;
  critique: ScreenplayAnalysisCritique;
}

export interface ScreenplaySceneAnalysis {
  sceneId: string;
  synopsis: string;
  beatRole?: ScreenplayAnalysisBeatRole;
  turn: SceneTurn;
  /** The story line's level after this Scene. */
  storyLineLevel: StoryLineLevel;
  conflict?: string;
  critique: ScreenplayAnalysisCritique;
}

export interface ScreenplayAnalysisCritique {
  summary: string;
  strengths?: string[];
  concerns?: string[];
  evidence: ScreenplayAnalysisEvidence[];
  suggestions: string[];
}

export interface ScreenplayAnalysisEvidence { sceneId?: string; text: string }

export interface SuggestedScene {
  placement: SuggestedScenePlacement;
  title: string;
  purpose: string;
  synopsis: string;
  rationale: string;
}

export type SuggestedScenePlacement =
  | { beforeSceneId: string; afterSceneId?: never }
  | { beforeSceneId?: never; afterSceneId: string };

export interface ScreenplayAnalysisSummary {
  id: ScreenplayAnalysisId;
  structureModel: ScreenplayAnalysisStructureModel;
  title: string;
  summary: string;
  createdAt: string;
  updatedAt: string;
  isActive: boolean;
  freshness: 'current' | 'needsRefresh';
  needsRefresh: boolean;
}

export type ScreenplayAnalysisMethod =
  | { supported: true; model: 'threeAct'; sourceActMode: 'flat' }
  | {
      supported: true;
      model: 'threeAct';
      sourceActMode: 'sourceThreeAct';
      sourceActs: Array<{ id: string; title: string; sceneIds: string[] }>;
    }
  | {
      supported: false;
      model: 'threeAct';
      sourceActMode: 'unsupported';
      sourceActCount: number;
      reason: string;
    };

export interface ScreenplayAnalysisCommandReport {
  valid: true;
  warnings: DiagnosticIssue[];
  project: { id: string; projectName: string };
  resourceKeys: string[];
}

export interface ScreenplayAnalysisContextReport extends ScreenplayAnalysisCommandReport {
  analysisMethod: ScreenplayAnalysisMethod;
  project: { id: string; projectName: string } & Pick<Project,
    | 'title' | 'logline' | 'synopsis' | 'premise' | 'intendedAudience'
    | 'format' | 'targetRuntimeMinutes' | 'primaryGenre' | 'secondaryGenres'
    | 'tones' | 'contentRatingIntent' | 'creativeBoundaries' | 'centralConflict'
    | 'dramaticQuestion' | 'themes' | 'historicalBasis' | 'dramatizedElements'
    | 'screenplayDraftStatus' | 'researchSources' | 'assumptions'
    | 'openQuestions' | 'nextSteps'
  >;
  screenplay: {
    opening: OpeningElement[];
    scenes: Array<Pick<Scene, 'id' | 'productionNumber' | 'heading' | 'title' | 'blocks'>>;
    references: ScreenplayReference[];
  };
  cast: Array<Pick<CastMember, 'id' | 'handle' | 'name' | 'role' | 'isVoiceOver' | 'age' | 'want' | 'need' | 'arc' | 'description'> & {
    /** The current character arc, so a re-analysis can see what exists. */
    characterArc: CharacterArc | null;
  }>;
  locations: Array<Pick<Location, 'id' | 'handle' | 'name' | 'timePeriod' | 'description'>>;
  props: Array<Pick<Prop, 'id' | 'handle' | 'name' | 'description'>>;
  activeAnalysis: ScreenplayAnalysisSummary | null;
  activeAnalysisFreshness: 'current' | 'needsRefresh';
}

export interface ScreenplayAnalysisListReport extends ScreenplayAnalysisCommandReport {
  analyses: ScreenplayAnalysisSummary[];
  activeAnalysisId: ScreenplayAnalysisId | null;
}

export interface ScreenplayAnalysisReadReport extends ScreenplayAnalysisCommandReport {
  analysis: ScreenplayAnalysis | null;
  summary: ScreenplayAnalysisSummary | null;
  activeAnalysisId: ScreenplayAnalysisId | null;
  freshness: 'current' | 'needsRefresh';
  needsRefresh: boolean;
  freshnessHelp: string | null;
}

/** A valid analysis answers with its warnings only; an invalid one fails with every issue. */
export type ScreenplayAnalysisValidationReport = ScreenplayAnalysisCommandReport;

export type ScreenplayAnalysisChange =
  | { type: 'screenplayAnalysis.created'; analysisId: ScreenplayAnalysisId }
  | { type: 'screenplayAnalysis.activeSet'; analysisId: ScreenplayAnalysisId };

export interface ScreenplayAnalysisWriteReport extends ScreenplayAnalysisCommandReport {
  analysis: ScreenplayAnalysisSummary;
  activeAnalysisId: ScreenplayAnalysisId;
  changes: ScreenplayAnalysisChange[];
}
