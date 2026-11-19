import type { CastMemberCastingReadiness } from './casting/model.js';
import type { DiagnosticIssue } from '@gorenku/studio-diagnostics';
import type { AssetFile, ListedAssetFile } from './asset-files.js';
import type { CastMember } from './cast-members.js';
import type { Location } from './locations.js';
import type { Prop } from './props.js';
import type {
  CastMemberDescription,
  LocationDescription,
  PropDescription,
} from './profile-descriptions/model.js';
import type { ProjectLanguage } from './project-languages.js';
import type {
  ScreenplayBlock,
} from './screenplay/index.js';
import type {
  Lookbook,
  LookbookImage,
} from './visual-language.js';

export interface DepartmentProjectSummary {
  projectName: string;
  id?: string;
  projectFolder?: string;
  title?: string;
  aspectRatio?: string | null;
  logline?: string | null;
  synopsis?: string | null;
  languages?: ProjectLanguage[];
}

export interface DepartmentGeneratedId {
  kind: string;
  path: string[];
  key: string;
  id: string;
}

export interface DepartmentCommandChange {
  operation: string;
  [key: string]: string | number | boolean | null;
}

export interface DepartmentCommandReport {
  valid: true;
  warnings: DiagnosticIssue[];
  project: DepartmentProjectSummary;
  changes?: DepartmentCommandChange[];
  generatedIds?: DepartmentGeneratedId[];
  resourceKeys: string[];
}

export interface CastMemberInput {
  id?: string;
  key?: string;
  handle: string;
  name: string;
  role?: string;
  isVoiceOver?: boolean;
  age?: number;
  want?: string;
  need?: string;
  arc?: string;
  voiceNotes?: string;
  description?: CastMemberDescription;
}

export type CastOperation =
  | { operation: 'castMember.add'; castMember: CastMemberInput; placement?: DepartmentPlacement }
  | { operation: 'castMember.update'; castMember: CastMemberInput }
  | { operation: 'castMember.delete'; castMemberId: string }
  | { operation: 'castMember.move'; castMemberId: string; placement: DepartmentPlacement };

export interface CastOperationDocument {
  kind: 'castOperations';
  operations: CastOperation[];
}

export interface LocationInput {
  id?: string;
  key?: string;
  handle: string;
  name: string;
  timePeriod?: string;
  description?: LocationDescription;
  visualNotes?: string;
}

export type LocationOperation =
  | { operation: 'location.add'; location: LocationInput; placement?: DepartmentPlacement }
  | { operation: 'location.update'; location: LocationInput }
  | { operation: 'location.delete'; locationId: string }
  | { operation: 'location.move'; locationId: string; placement: DepartmentPlacement };

export interface LocationOperationDocument {
  kind: 'locationOperations';
  operations: LocationOperation[];
}

export interface PropInput {
  id?: string;
  key?: string;
  handle: string;
  name: string;
  description?: PropDescription;
  visualNotes?: string;
}

export type PropOperation =
  | { operation: 'prop.add'; prop: PropInput; placement?: DepartmentPlacement }
  | { operation: 'prop.update'; prop: PropInput }
  | { operation: 'prop.delete'; propId: string }
  | { operation: 'prop.move'; propId: string; placement: DepartmentPlacement };

export interface PropOperationDocument {
  kind: 'propOperations';
  operations: PropOperation[];
}

export interface DepartmentPlacement {
  beforeId?: string;
  afterId?: string;
  position?: 'only';
}

export interface CastInterpretation {
  roleUnderstanding: string;
  audienceRead: string[];
  contradictions: string[];
}

export interface CastAppearanceDesign {
  ageRead?: string;
  build?: string;
  face?: string;
  posture?: string;
  movement?: string;
  grooming?: string;
  silhouette?: string;
}

export interface CastPerformanceDesign {
  behavioralPressure: string[];
  stillness: string[];
  gesture: string[];
  statusShifts: string[];
  sceneEnergy: string[];
}

/** Wardrobe logic shared by every costume; costumes themselves are Cast Costume records. */
export interface CastCostumeDesign {
  baseWardrobeLogic: string[];
}

export interface CastVoiceCastingDesign {
  voiceIdentity: string;
  accent?: string;
  tempo?: string;
  texture?: string;
  emotionalRange?: string[];
  localeNotes?: string[];
}

export interface CastContinuityGuidance {
  mustRemainConsistent: string[];
  canChange: string[];
}

export interface CastGenerationGuidance {
  characterSheetPositive: string[];
  characterSheetNegative: string[];
  profilePositive: string[];
  profileNegative: string[];
  futureCostumeMediaNotes?: string[];
  futureVoiceMediaNotes?: string[];
}

export interface CastDesignDocument {
  kind: 'castDesign';
  castMemberId: string;
  title?: string;
  design: {
    interpretation: CastInterpretation;
    appearance: CastAppearanceDesign;
    performance: CastPerformanceDesign;
    costume: CastCostumeDesign;
    voiceCasting?: CastVoiceCastingDesign;
    continuity: CastContinuityGuidance;
    generationGuidance: CastGenerationGuidance;
  };
  openQuestions?: string[];
}

export interface LocationRecurringObject {
  name: string;
  description: string;
  continuityNotes?: string[];
}

export interface LocationDesignDocument {
  kind: 'locationDesign';
  locationId: string;
  title?: string;
  design: {
    spatialThesis: string;
    architecture: string[];
    setDressing: string[];
    materialsAndSurfaces: string[];
    atmosphere: string[];
    recurringObjects: LocationRecurringObject[];
    continuity: string[];
    locationSheetGuidance: string[];
    generationGuidance: string[];
  };
  openQuestions?: string[];
}

export interface DepartmentDocumentSummary {
  id: string;
  ownerId: string;
  title: string | null;
  createdAt: string;
  isActive: boolean;
  sourceCommand: string | null;
}

export interface CastDesignListReport extends DepartmentCommandReport {
  castMember: CastMember;
  designs: DepartmentDocumentSummary[];
  activeDesignId: string | null;
}

export interface CastDesignReadReport extends DepartmentCommandReport {
  castMember: CastMember;
  design: CastDesignDocument | null;
  summary: DepartmentDocumentSummary | null;
  activeDesignId: string | null;
}

export interface CastDesignWriteReport extends DepartmentCommandReport {
  castMember: CastMember;
  design: CastDesignDocument;
  designId: string;
  activeDesignId: string;
}

export interface LocationDesignListReport extends DepartmentCommandReport {
  location: Location;
  designs: DepartmentDocumentSummary[];
  activeDesignId: string | null;
}

export interface LocationDesignReadReport extends DepartmentCommandReport {
  location: Location;
  design: LocationDesignDocument | null;
  summary: DepartmentDocumentSummary | null;
  activeDesignId: string | null;
}

export interface LocationDesignWriteReport extends DepartmentCommandReport {
  location: Location;
  design: LocationDesignDocument;
  designId: string;
  activeDesignId: string;
}

export interface PropDesignDocument {
  kind: 'propDesign';
  propId: string;
  title?: string;
  design: {
    designThesis: string;
    formAndSilhouette: string[];
    materialsAndSurfaces: string[];
    constructionAndFunction: string[];
    scaleAndHandling: string[];
    statesAndVariants: string[];
    continuity: string[];
    propSheetGuidance: string[];
    generationGuidance: string[];
  };
  openQuestions?: string[];
}

export interface PropDesignListReport extends DepartmentCommandReport {
  prop: Prop;
  designs: DepartmentDocumentSummary[];
  activeDesignId: string | null;
}

export interface PropDesignReadReport extends DepartmentCommandReport {
  prop: Prop;
  design: PropDesignDocument | null;
  summary: DepartmentDocumentSummary | null;
  activeDesignId: string | null;
}

export interface PropDesignWriteReport extends DepartmentCommandReport {
  prop: Prop;
  design: PropDesignDocument;
  designId: string;
  activeDesignId: string;
}

export interface CastDesignSummary {
  id: string;
  castMemberId: string;
  title: string | null;
  interpretation: string | null;
  appearance: string[];
  costume: string[];
  voiceCasting: string | null;
  generationGuidance: string[];
}

export interface LocationDesignSummary {
  id: string;
  locationId: string;
  title: string | null;
  spatialThesis: string;
  architecture: string[];
  setDressing: string[];
  recurringObjects: string[];
  locationSheetGuidance: string[];
  generationGuidance: string[];
}

export interface PropDesignSummary {
  id: string;
  propId: string;
  title: string | null;
  designThesis: string;
  formAndSilhouette: string[];
  materialsAndSurfaces: string[];
  constructionAndFunction: string[];
  scaleAndHandling: string[];
  statesAndVariants: string[];
  continuity: string[];
  propSheetGuidance: string[];
  generationGuidance: string[];
}

export interface DepartmentLookbookContext {
  lookbook: Lookbook;
  selectedImage: LookbookImage | null;
  isActive: true;
}

export interface CastDesignContextReport extends DepartmentCommandReport {
  castMember: CastMember;
  screenplay: {
    title: string;
    logline?: string;
    synopsis?: string;
    centralConflict?: string;
    dramaticQuestion?: string;
  };
  activeDesign: CastDesignDocument | null;
  activeDesignSummary: CastDesignSummary | null;
  scenes: Array<{
    sceneId: string;
    productionNumber?: string;
    heading: string;
    title?: string;
    blocks: ScreenplayBlock[];
  }>;
  activeLookbook: DepartmentLookbookContext | null;
  assetFiles: ListedAssetFile[];
  assetFileTypeCounts: Array<{ type: string; count: number }>;
  generationReadiness: {
    /** Casting progress of an on-screen Cast Member; null for a voice-over Cast Member. */
    casting: CastMemberCastingReadiness | null;
    profile: boolean;
    notes: string[];
  };
}

export interface ProductionDesignLocationContextReport extends DepartmentCommandReport {
  location: Location;
  activeDesign: LocationDesignDocument | null;
  activeDesignSummary: LocationDesignSummary | null;
  scenes: Array<{
    sceneId: string;
    productionNumber?: string;
    heading: string;
    title?: string;
    excerpts: string[];
  }>;
  activeLookbook: DepartmentLookbookContext | null;
  assetFiles: AssetFile[];
  assetFileTypeCounts: Array<{ type: string; count: number }>;
  generationReadiness: {
    locationSheet: boolean;
    notes: string[];
  };
}

export interface ProductionDesignPropContextReport extends DepartmentCommandReport {
  prop: Prop;
  activeDesign: PropDesignDocument | null;
  activeDesignSummary: PropDesignSummary | null;
  activeLookbook: DepartmentLookbookContext | null;
  assetFiles: AssetFile[];
  assetFileTypeCounts: Array<{ type: string; count: number }>;
  generationReadiness: {
    propSheet: boolean;
    propHero: boolean;
    notes: string[];
  };
}
