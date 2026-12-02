import type { ImportReferenceFilesInput, ReferenceFilesImportReport } from '../client/asset-files.js';
import type {
  FaceMaskedReference,
  FaceMaskedReferenceImportReport,
  ImportFaceMaskedReferenceInput,
  ShowFaceMaskedReferenceInput,
} from '../client/face-masked-references.js';
import type { ShotPlanClipCommands } from '../client/shot-plan-clips.js';
import type { ReadShotPlanPrevisRevisionsInput, RegisterShotPlanPrevisInput, ShotPlanPrevisReport } from '../client/shot-plan-previs.js';
import type {
  ReadShotPlanStagingInput,
  ReadShotPlanStagingRecordingReportInput,
  RecordShotPlanStagingInput,
  ShotPlanStagingRecordingReport,
  ShotPlanStagingReport,
  WriteShotPlanStagingInput,
} from '../client/shot-plan-staging/types.js';
import type {
  LocationSetLayoutReport,
  ReadLocationSetLayoutInput,
  WriteLocationSetLayoutInput,
} from '../client/location-set-layouts/types.js';
import type {
  CastStandInReport,
  PropStandInReport,
  ReadCastStandInInput,
  ReadPropStandInInput,
  WriteCastStandInInput,
  WritePropStandInInput,
} from '../client/stand-ins/types.js';
import type { CleanProjectTemporaryFilesInput, ProjectTemporaryFilesCleanupReport } from '../client/project-temporary-files.js';
import type { FdxExportReplacement, FdxUpdateStatus, FdxUpdateReview } from '../client/screenplay/fdx-updates.js';
import type { FdxExportFile, ReplaceFdxExportFileInput } from './screenplay/fdx/export-file-transfer.js';
import type {
  CastMemberCharacterArcResource,
  CharacterArcListReport,
  CharacterArcReadReport,
  CharacterArcsValidationReport,
  CharacterArcsWriteDocument,
  CharacterArcsWriteReport,
} from '../client/character-arcs/model.js';
import type {
  CastCastingResource,
  CastingCandidateStatus,
  CastingCandidateStatusListReport,
  CastingCandidateStatusReport,
  CastingCostumeReport,
  CastingLookReport,
  CastingRoundFromDefaultsReport,
  CastingRoundReport,
  CastingRoundSubject,
  CastingSettingsReport,
  CastLooksReport,
  CastWardrobeReport,
} from '../client/casting/model.js';
import type { GenerationCostEstimate } from '../client/generation-cost-estimate.js';
import type { JsonValue } from '../client/json.js';
import type {
  AssetFile,
  AssetFileLocaleContext,
  AssetFileOwner,
  AssetFilePage,
  ListedAssetFile,
  AssetFileSelectionListReport,
  AssetFileSelectionReport,
  AssetFileSelectionTarget,
  AssetFileUpdateReport,
  SelectAssetFilesInput,
  CastMemberResource,
  CastOverviewResource,
  CastNavigationRow,
  DirectorContextReport,
  CastDesignContextReport,
  CastDesignDocument,
  CastDesignListReport,
  CastDesignReadReport,
  CastDesignWriteReport,
  CastVoiceAttachmentReport,
  CastVoiceDefaultSelectionReport,
  CastVoiceFileAttachmentDocument,
  CastVoiceListReport,
  CastVoiceReadReport,
  CastVoiceRemoveReport,
  CastVoiceValidationReport,
  CastOperationDocument,
  DepartmentCommandReport,
  InspirationAnalysisValidationReport,
  InspirationAnalysisWriteReport,
  InspirationFolder,
  InspirationFolderReport,
  InspirationFolderDeleteReport,
  InspirationFolderMutationReport,
  InspirationFolderReorderReport,
  InspirationFolderResourceMutationReport,
  InspirationFolderResource,
  InspirationResource,
  LookbookImageMutationReport,
  LookbookSheetMutationReport,
  LookbookResource,
  LookbookSourceInspirationsReport,
  ProjectLookbooksResource,
  LookbookSection,
  LookbookValidationReport,
  LookbookWriteReport,
  LocationNavigationRow,
  LocationOverviewResource,
  LocationResource,
  LocationWorldGenerationDocument,
  LocationWorldGenerationReport,
  LocationWorldResource,
  PropNavigationRow,
  PropOverviewResource,
  PropResource,
  LocationDesignDocument,
  LocationDesignListReport,
  LocationDesignReadReport,
  LocationDesignWriteReport,
  LocationOperationDocument,
  SceneDesignResource,
  ProductionDesignLocationContextReport,
  ProductionDesignPropContextReport,
  PropDesignDocument,
  PropDesignListReport,
  PropDesignReadReport,
  PropDesignWriteReport,
  PropOperationDocument,
  SceneNarrativeResource,
  ScreenplayAnalysisContextReport,
  ScreenplayAnalysis,
  ScreenplayAnalysisListReport,
  ScreenplayAnalysisReadReport,
  ScreenplayAnalysisValidationReport,
  ScreenplayAnalysisWriteReport,
  SceneBeatsOperationsReport,
  SceneBeatsContextListReport,
  SceneBeatsContextReport,
  SceneBeatsInput,
  SceneBeatsRevisionListReport,
  SceneBeatsOperationsInput,
  SceneBeatsRevisionReadReport,
  SceneStoryboardStatus,
  SceneStoryboardStatusListReport,
  SceneBeatsValidationReport,
  SceneBeatsRevisionWriteReport,
  StudioSelection,
  StudioSelectionContextResult,
  PageResponse,
  Project,
  ProjectCreateReport,
  ProjectCreateRequest,
  ProjectDeleteReport,
  ProjectInformationResource,
  ProjectInformationPatch,
  ProjectSettingsMutationReport,
  UpdateGenerationTypeSettingsChange,
  ProjectSettingsResource,
  MediaGenerationContextListReport,
  MediaGenerationContextReport,
  ReadMediaGenerationContextInput,
  ReadMediaGenerationContextsInput,
  ProjectLibrary,
  ProjectShell,
  UpdateAssetFileInput,
  StoryArcResource,
  ProductionPathResource,
  SceneBeatsResource,
  ScreenplayBeatGalleryResource,
  GarbageCollectionPreview,
  GarbageCollectionReport,
  RecoverableMutationReport,
  TrashListReport,
  CreateShotPlanInput,
  UpdateShotPlanDetailsInput,
  AddShotToPlanInput,
  UpdateShotInPlanInput,
  MoveShotInPlanInput,
  RemoveShotFromPlanInput,
  DiscardShotImageCandidateInput,
  CopyShotPlanInput,
  ReadShotPlanInput,
  ListSceneShotPlansInput,
  ShotPlanReport,
  ShotPlanListReport,
  ShotPlanValidationReport,
  DeleteShotPlanInput,
  ListSceneShotPlanVideoGenerationsInput,
  SceneShotPlanVideoGenerations,
  ReadShotPlanAssetFilesInput,
  ImportShotPlanReferenceInput,
  ImportShotPlanReferencesInput,
  ShotPlanReferenceImportReport,
  ShotPlanReferenceListImportReport,
  ShotPlanAssetFiles,
  DiscardShotPlanAssetFileInput,
  SceneStoryboardImageCandidateInput,
  ShotPlanDialogueAudioMutationReport,
  ShotPlanDialogueAudioResource,
  DialogueTurnRange,
  MediaGenerationProvenance,
  AssetFileMetadataInput,
} from '../client/index.js';
import type {
  ScreenplayInput,
  ScreenplayMutationReport,
  ScreenplayOperationsInput,
  ScreenplayRevisionListReport,
  ScreenplayRevisionReadReport,
  ScreenplaySceneResource,
  ScreenplaySectionResource,
  ScreenplayStatusReport,
  ScreenplayStructureResource,
  ScreenplayTextReport,
  SceneProductionNumberListReport,
  SceneProductionNumberRenumberReport,
  SceneProductionNumberResolveReport,
} from '../client/screenplay/index.js';
import type {
  InspirationAnalysisDocument,
  LookbookSourceInspirationsDocument,
  ProductionLookbookDocument,
  StoryboardLookbookDocument,
} from './visual-language-json/validator.js';
import type { ProjectDatabasePreMigrationBackupReport } from './database/lifecycle/project-database-backups.js';
import type {
  StudioCurrent,
  StudioProjectRef,
} from './studio-coordination/events.js';
import type { RenkuConfigPathOptions } from './config/index.js';
import type { ImageEditLineageEntry, ImageEditTarget } from './image-edit-targets/index.js';
import type { ProjectIdGenerator } from './entity-ids.js';
import type {
  ImportFdxScreenplayInput,
  ImportFdxScreenplayReport,
} from './screenplay/fdx/contracts.js';
import type {
  ImportScreenplaySupportingMaterialInput,
  ImportScreenplaySupportingMaterialReport,
} from './screenplay/supporting-material/contracts.js';
import type { ScreenplayTextSelection } from './screenplay/text/screenplay-text.js';
import type { ProviderCatalog } from './provider-catalog/contracts.js';
import type { ProjectFileDelivery } from './project-files/project-file-store.js';

export type { ProjectDatabasePreMigrationBackupReport };

export interface ProjectDataService extends ShotPlanClipCommands {
  uploadScreenplaySupportingMaterial(input: import('./screenplay/supporting-material/uploads.js').UploadScreenplaySupportingMaterialInput): Promise<ImportScreenplaySupportingMaterialReport>;
  listProjectSupportingFiles(input: { projectName: string; homeDir?: string; cursor?: string | null; limit?: number }): Promise<import('../client/screenplay/supporting-files.js').ProjectSupportingFilePage>;
  readProjectSupportingFileInformation(input: { projectName: string; homeDir?: string; assetFileId: string }): Promise<import('../client/screenplay/supporting-files.js').ProjectSupportingFileInformation>;
  resolveProjectSupportingFile(input: { projectName: string; homeDir?: string; assetFileId: string }): Promise<ResolvedProjectSupportingFile>;
  discardProjectSupportingFile(input: { projectName: string; homeDir?: string; assetFileId: string }): Promise<RecoverableMutationReport>;
  createMovieProject(input: CreateMovieProjectInput): Promise<ProjectCreateReport>;
  deleteProject(input: DeleteProjectInput): Promise<ProjectDeleteReport>;
  migrateProjectDatabase(
    input: MigrateProjectDatabaseInput
  ): Promise<ProjectDatabaseMigrationReport>;
  listLibrary(input?: RenkuConfigPathOptions): Promise<ProjectLibrary>;
  readProject(input: ReadProjectInput): Promise<Project>;
  readProjectShell(input: ReadProjectInput): Promise<ProjectShell>;
  /** The shell Studio shows when it opens a Project; records usage statistics for the sample film. */
  openProjectInStudio(input: ReadProjectInput): Promise<ProjectShell>;
  readDirectorContext(input?: ReadDirectorContextInput): Promise<DirectorContextReport>;
  readProjectInformationResource(
    input: ReadProjectInput
  ): Promise<ProjectInformationResource>;
  cleanProjectTemporaryFiles(input: CleanProjectTemporaryFilesInput): Promise<ProjectTemporaryFilesCleanupReport>;
  readProjectSettings(input: ReadProjectInput): Promise<ProjectSettingsResource>;
  readMediaGenerationContext(
    input: ReadMediaGenerationContextInput
  ): Promise<MediaGenerationContextReport>;
  readMediaGenerationContexts(
    input: ReadMediaGenerationContextsInput
  ): Promise<MediaGenerationContextListReport>;
  replaceProjectSettings(
    input: ReadProjectInput & { settings: unknown }
  ): Promise<ProjectSettingsMutationReport>;
  updateGenerationTypeSettings(
    input: ReadProjectInput & UpdateGenerationTypeSettingsChange
  ): Promise<ProjectSettingsMutationReport>;
  listCastNavigation(input: ListNavigationInput): Promise<PageResponse<CastNavigationRow>>;
  listLocationNavigation(
    input: ListNavigationInput
  ): Promise<PageResponse<LocationNavigationRow>>;
  listPropNavigation(
    input: ListNavigationInput
  ): Promise<PageResponse<PropNavigationRow>>;
  listAssetFilePage(input: ListAssetFilePageInput & { includeGenerationProvenance: true }): Promise<AssetFilePage>;
  listAssetFilePage(input: ListAssetFilePageInput): Promise<AssetFilePage<ListedAssetFile>>;
  readSceneDesignResource(
    input: ReadSceneDesignResourceInput
  ): Promise<SceneDesignResource>;
  readCastOverviewResource(input: ListNavigationInput): Promise<CastOverviewResource>;
  readCastMemberResource(
    input: ReadCastMemberResourceInput
  ): Promise<CastMemberResource>;
  readLocationOverviewResource(
    input: ListNavigationInput
  ): Promise<LocationOverviewResource>;
  readLocationResource(input: ReadLocationResourceInput): Promise<LocationResource>;
  prepareLocationWorldGeneration(
    input: PrepareLocationWorldGenerationInput
  ): Promise<import('./location-worlds/input.js').PreparedLocationWorldGeneration>;
  persistLocationWorldGeneration(
    input: PersistLocationWorldGenerationInput
  ): Promise<LocationWorldGenerationReport>;
  readLocationWorldResource(input: ReadLocationWorldResourceInput): Promise<LocationWorldResource>;
  readPropOverviewResource(input: ListNavigationInput): Promise<PropOverviewResource>;
  readPropResource(input: ReadPropResourceInput): Promise<PropResource>;
  readStoryArcResource(input: ReadProjectInput): Promise<StoryArcResource>;
  readProductionPathResource(input: ReadProjectInput): Promise<ProductionPathResource>;
  readCastMemberCharacterArcResource(
    input: ReadCastMemberResourceInput
  ): Promise<CastMemberCharacterArcResource>;
  readSceneNarrativeResource(
    input: ReadSceneNarrativeResourceInput
  ): Promise<SceneNarrativeResource>;
  readSceneBeatsResource(
    input: ReadSceneBeatsResourceInput
  ): Promise<SceneBeatsResource>;
  readScreenplayBeatGalleryResource(
    input: ReadProjectInput
  ): Promise<ScreenplayBeatGalleryResource>;
  readStudioSelectionContext(input: {
    projectName: string;
    selection: StudioSelection;
    homeDir?: string;
  }): Promise<StudioSelectionContextResult>;
  patchProjectInformation(
    input: PatchProjectInformationInput
  ): Promise<ProjectInformationResource>;
  resolveProjectAssetFile(
    input: ResolveProjectAssetFileInput
  ): Promise<ResolvedProjectAssetFile>;
  resolveProjectAssetFileById(
    input: ResolveProjectAssetFileByIdInput
  ): Promise<ResolvedProjectAssetFile>;
  updateAssetFile(input: UpdateAssetFileInput & RenkuConfigPathOptions): Promise<AssetFileUpdateReport>;
  importReferenceFiles(input: ImportReferenceFilesInput): Promise<ReferenceFilesImportReport>;
  importFaceMaskedReference(input: ImportFaceMaskedReferenceInput): Promise<FaceMaskedReferenceImportReport>;
  showFaceMaskedReference(input: ShowFaceMaskedReferenceInput): Promise<FaceMaskedReference>;
  listAssetFiles(input: ListAssetFilesInput): Promise<AssetFile[]>;
  selectAssetFile(input: RenkuConfigPathOptions & {
    projectName: string;
    target: AssetFileSelectionTarget;
    assetFileId: string;
  }): Promise<AssetFileSelectionReport>;
  selectAssetFiles(input: RenkuConfigPathOptions & SelectAssetFilesInput): Promise<AssetFileSelectionListReport>;
  clearAssetFileSelection(input: RenkuConfigPathOptions & {
    projectName: string;
    target: AssetFileSelectionTarget;
  }): Promise<AssetFileSelectionReport>;
  discardAssetFile(input: DiscardAssetFileInput): Promise<RecoverableMutationReport>;
  restoreAssetFile(input: RestoreAssetFileInput): Promise<RecoverableMutationReport>;
  listTrash(input: ListTrashInput): Promise<TrashListReport>;
  restoreTrashItem(input: RestoreTrashItemInput): Promise<RecoverableMutationReport>;
  previewGarbageCollection(
    input: PreviewGarbageCollectionInput
  ): Promise<GarbageCollectionPreview>;
  emptyTrash(input: EmptyTrashInput): Promise<GarbageCollectionReport>;
  readShotPlanPrevis(input: ReadShotPlanPrevisRevisionsInput): Promise<ShotPlanPrevisReport>;
  registerShotPlanPrevis(input: RegisterShotPlanPrevisInput): Promise<ShotPlanPrevisReport>;
  readShotPlanStaging(input: ReadShotPlanStagingInput): Promise<ShotPlanStagingReport>;
  writeShotPlanStaging(input: WriteShotPlanStagingInput): Promise<ShotPlanStagingReport>;
  recordShotPlanStaging(input: RecordShotPlanStagingInput): Promise<ShotPlanStagingRecordingReport>;
  readShotPlanStagingRecordingReport(input: ReadShotPlanStagingRecordingReportInput): Promise<ShotPlanStagingRecordingReport | null>;
  readLocationSetLayout(input: ReadLocationSetLayoutInput): Promise<LocationSetLayoutReport>;
  writeLocationSetLayout(input: WriteLocationSetLayoutInput): Promise<LocationSetLayoutReport>;
  readCastStandIn(input: ReadCastStandInInput): Promise<CastStandInReport>;
  writeCastStandIn(input: WriteCastStandInInput): Promise<CastStandInReport>;
  readPropStandIn(input: ReadPropStandInInput): Promise<PropStandInReport>;
  writePropStandIn(input: WritePropStandInInput): Promise<PropStandInReport>;
  createShotPlan(input: CreateShotPlanInput): Promise<ShotPlanReport>;
  validateShotPlanDocument(input: {
    document: unknown;
  }): Promise<ShotPlanValidationReport>;
  updateShotPlanDetails(
    input: UpdateShotPlanDetailsInput
  ): Promise<ShotPlanReport>;
  addShotToPlan(input: AddShotToPlanInput): Promise<ShotPlanReport>;
  updateShotInPlan(input: UpdateShotInPlanInput): Promise<ShotPlanReport>;
  moveShotInPlan(input: MoveShotInPlanInput): Promise<ShotPlanReport>;
  removeShotFromPlan(
    input: RemoveShotFromPlanInput
  ): Promise<RecoverableMutationReport>;
  copyShotPlan(input: CopyShotPlanInput): Promise<ShotPlanReport>;
  readShotPlan(input: ReadShotPlanInput): Promise<ShotPlanReport>;
  readShotPlanDialogueAudio(
    input: ReadShotPlanDialogueAudioInput
  ): Promise<ShotPlanDialogueAudioResource>;
  readImageEditTargets(
    input: RenkuConfigPathOptions & { projectName?: string; assetFileIds: string[] }
  ): Promise<ImageEditTarget[]>;
  readImageEditLineage(
    input: RenkuConfigPathOptions & { projectName?: string; sourceAssetFileId: string }
  ): Promise<ImageEditLineageEntry[]>;
  attachShotPlanDialogueAudio(
    input: AttachShotPlanDialogueAudioProjectInput
  ): Promise<ShotPlanDialogueAudioMutationReport>;
  selectShotPlanDialogueAudioTake(
    input: MutateShotPlanDialogueAudioTakeInput
  ): Promise<ShotPlanDialogueAudioMutationReport>;
  clearShotPlanDialogueAudioTakeSelection(
    input: MutateShotPlanDialogueAudioTakeInput
  ): Promise<ShotPlanDialogueAudioMutationReport>;
  discardShotPlanDialogueAudioTake(
    input: MutateShotPlanDialogueAudioTakeInput
  ): Promise<ShotPlanDialogueAudioMutationReport>;
  resolveShotPlanDialogueAudioTakeFile(
    input: ResolveShotPlanDialogueAudioTakeFileInput
  ): Promise<ResolvedProjectAssetFile>;
  listSceneShotPlans(
    input: ListSceneShotPlansInput
  ): Promise<ShotPlanListReport>;
  readShotPlanAssetFiles(
    input: ReadShotPlanAssetFilesInput
  ): Promise<ShotPlanAssetFiles>;
  importShotPlanReference(input: ImportShotPlanReferenceInput): Promise<ShotPlanReferenceImportReport>;
  importShotPlanReferences(input: ImportShotPlanReferencesInput): Promise<ShotPlanReferenceListImportReport>;
  discardShotPlanAssetFile(
    input: DiscardShotPlanAssetFileInput
  ): Promise<RecoverableMutationReport>;
  selectSceneStoryboardImageCandidate(
    input: SceneStoryboardImageCandidateInput
  ): Promise<AssetFileSelectionReport>;
  discardSceneStoryboardImageCandidate(
    input: SceneStoryboardImageCandidateInput
  ): Promise<RecoverableMutationReport>;
  listSceneShotPlanVideoGenerations(
    input: ListSceneShotPlanVideoGenerationsInput
  ): Promise<SceneShotPlanVideoGenerations>;
  deleteShotPlan(
    input: DeleteShotPlanInput
  ): Promise<RecoverableMutationReport>;
  discardShotImageCandidate(
    input: DiscardShotImageCandidateInput
  ): Promise<RecoverableMutationReport>;
  resolveStudioProjectRef(
    input: RenkuConfigPathOptions & { projectName?: string }
  ): Promise<StudioProjectRef>;
  listCastMembers(input?: DepartmentProjectInput): Promise<import('../client/cast-members.js').CastMember[]>;
  readCastMember(input: ReadCastMemberInput): Promise<import('../client/cast-members.js').CastMember>;
  listCastVoices(input: ListCastVoicesInput): Promise<CastVoiceListReport>;
  readCastVoice(input: ReadCastVoiceInput): Promise<CastVoiceReadReport>;
  validateCastVoiceAttachment(input: ValidateCastVoiceAttachmentInput): Promise<CastVoiceValidationReport>;
  attachCastVoice(input: AttachCastVoiceInput): Promise<CastVoiceAttachmentReport>;
  selectDefaultCastVoice(input: SelectDefaultCastVoiceInput): Promise<CastVoiceDefaultSelectionReport>;
  removeCastVoice(input: RemoveCastVoiceInput): Promise<CastVoiceRemoveReport>;
  readCastContext(input: ReadCastContextInput): Promise<CastDesignContextReport>;
  updateCastMemberVoiceOverStatus(
    input: UpdateCastMemberVoiceOverStatusInput
  ): Promise<import('../client/cast-members.js').CastMember>;
  validateCastOperations(input: ValidateCastOperationsInput): Promise<DepartmentCommandReport>;
  applyCastOperations(input: ApplyCastOperationsInput): Promise<DepartmentCommandReport>;
  listCastDesigns(input: ListCastDesignsInput): Promise<CastDesignListReport>;
  readCastDesign(input: ReadCastDesignInput): Promise<CastDesignReadReport>;
  validateCastDesign(input: ValidateCastDesignInput): Promise<DepartmentCommandReport>;
  writeCastDesign(input: WriteCastDesignInput): Promise<CastDesignWriteReport>;
  setActiveCastDesign(input: SetActiveCastDesignInput): Promise<CastDesignWriteReport>;
  listLocations(input?: DepartmentProjectInput): Promise<import('../client/locations.js').Location[]>;
  readLocation(input: ReadLocationInput): Promise<import('../client/locations.js').Location>;
  readLocationContext(input: ReadLocationContextInput): Promise<ProductionDesignLocationContextReport>;
  validateLocationOperations(input: ValidateLocationOperationsInput): Promise<DepartmentCommandReport>;
  applyLocationOperations(input: ApplyLocationOperationsInput): Promise<DepartmentCommandReport>;
  listLocationDesigns(input: ListLocationDesignsInput): Promise<LocationDesignListReport>;
  readLocationDesign(input: ReadLocationDesignInput): Promise<LocationDesignReadReport>;
  validateLocationDesign(input: ValidateLocationDesignInput): Promise<DepartmentCommandReport>;
  writeLocationDesign(input: WriteLocationDesignInput): Promise<LocationDesignWriteReport>;
  setActiveLocationDesign(input: SetActiveLocationDesignInput): Promise<LocationDesignWriteReport>;
  listProps(input?: DepartmentProjectInput): Promise<import('../client/props.js').Prop[]>;
  readProp(input: ReadPropInput): Promise<import('../client/props.js').Prop>;
  readPropContext(input: ReadPropContextInput): Promise<ProductionDesignPropContextReport>;
  validatePropOperations(input: ValidatePropOperationsInput): Promise<DepartmentCommandReport>;
  applyPropOperations(input: ApplyPropOperationsInput): Promise<DepartmentCommandReport>;
  listPropDesigns(input: ListPropDesignsInput): Promise<PropDesignListReport>;
  readPropDesign(input: ReadPropDesignInput): Promise<PropDesignReadReport>;
  validatePropDesign(input: ValidatePropDesignInput): Promise<DepartmentCommandReport>;
  writePropDesign(input: WritePropDesignInput): Promise<PropDesignWriteReport>;
  setActivePropDesign(input: SetActivePropDesignInput): Promise<PropDesignWriteReport>;
  readScreenplayStatus(input: ScreenplayProjectInput): Promise<ScreenplayStatusReport>;
  readScreenplayStructure(input: ScreenplayProjectInput): Promise<ScreenplayStructureResource>;
  readScreenplayText(input: ReadScreenplayTextInput): Promise<ScreenplayTextReport>;
  readScreenplaySection(input: ReadScreenplaySectionInput): Promise<ScreenplaySectionResource>;
  readScreenplayScene(input: ReadScreenplaySceneInput): Promise<ScreenplaySceneResource>;
  listSceneProductionNumbers(input: ScreenplayProjectInput): Promise<SceneProductionNumberListReport>;
  resolveSceneProductionNumber(input: ResolveSceneProductionNumberInput): Promise<SceneProductionNumberResolveReport>;
  renumberSceneProductionNumbers(input: RenumberSceneProductionNumbersInput): Promise<SceneProductionNumberRenumberReport>;
  createScreenplay(input: CreateScreenplayInput): Promise<ScreenplayMutationReport>;
  readFdxUpdateStatus(input: RenkuConfigPathOptions & { projectName: string }): Promise<FdxUpdateStatus>;
  /** The handoff file's path on this computer for a Project with an accepted FDX import; null otherwise. */
  readFdxExportLocation(input: RenkuConfigPathOptions & { projectName: string }): Promise<{ exportPath: string }>;
  prepareFdxExportFolder(input: RenkuConfigPathOptions & { projectName: string }): Promise<{ exportPath: string }>;
  readFdxExportFile(input: RenkuConfigPathOptions & { projectName: string }): Promise<FdxExportFile>;
  replaceFdxExportFile(input: ReplaceFdxExportFileInput): Promise<FdxExportReplacement>;
  reviewFdxUpdate(input: RenkuConfigPathOptions & { projectName: string; sourceSha256: string }): Promise<FdxUpdateReview>;
  applyFdxUpdate(input: RenkuConfigPathOptions & { projectName: string; reviewFingerprint: string }): Promise<ImportFdxScreenplayReport>;
  importFdxScreenplay(input: ImportFdxScreenplayInput): Promise<ImportFdxScreenplayReport>;
  importScreenplaySupportingMaterial(
    input: ImportScreenplaySupportingMaterialInput
  ): Promise<ImportScreenplaySupportingMaterialReport>;
  applyScreenplayOperations(input: ApplyScreenplayOperationsInput): Promise<ScreenplayMutationReport>;
  listScreenplayRevisions(input: ScreenplayProjectInput): Promise<ScreenplayRevisionListReport>;
  readScreenplayRevision(input: ReadScreenplayRevisionInput): Promise<ScreenplayRevisionReadReport>;
  restoreScreenplayRevision(input: RestoreScreenplayRevisionInput): Promise<ScreenplayMutationReport>;
  readScreenplayAnalysisContext(input?: ReadScreenplayAnalysisContextInput): Promise<ScreenplayAnalysisContextReport>;
  validateCharacterArcs(input: ValidateCharacterArcsInput): Promise<CharacterArcsValidationReport>;
  writeCharacterArcs(input: ValidateCharacterArcsInput): Promise<CharacterArcsWriteReport>;
  listCharacterArcs(input?: CharacterArcsProjectInput): Promise<CharacterArcListReport>;
  readCharacterArc(input: ReadCharacterArcInput): Promise<CharacterArcReadReport>;
  showCastLooks(input: CastingCastMemberInput): Promise<CastLooksReport>;
  validateCastLooksPlan(input: CastingDocumentInput): Promise<CastLooksReport>;
  writeCastLooksPlan(input: CastingDocumentInput): Promise<CastLooksReport>;
  showCastWardrobe(input: CastingCastMemberInput): Promise<CastWardrobeReport>;
  validateCastWardrobePlan(input: CastingDocumentInput): Promise<CastWardrobeReport>;
  writeCastWardrobePlan(input: CastingDocumentInput): Promise<CastWardrobeReport>;
  createCastingRound(input: CastingDocumentInput): Promise<CastingRoundReport>;
  createCastingRoundFromDefaults(input: CastingRoundFromDefaultsInput): Promise<CastingRoundFromDefaultsReport>;
  showCastingLook(input: CastingProjectInput & { lookId: string }): Promise<CastingLookReport>;
  showCastingCostume(input: CastingProjectInput & { costumeId: string }): Promise<CastingCostumeReport>;
  setCastingCandidateStatus(input: CastingCandidateStatusInput): Promise<CastingCandidateStatusReport>;
  setCastingCandidateStatuses(input: CastingCandidateStatusesInput): Promise<CastingCandidateStatusListReport>;
  showCastingSettings(input: CastingProjectInput): Promise<CastingSettingsReport>;
  setCastingSettings(input: CastingProjectInput & { casting: unknown; filePath?: string }): Promise<CastingSettingsReport>;
  readCastCastingResource(input: ReadCastMemberResourceInput): Promise<CastCastingResource>;
  listScreenplayAnalyses(input?: ScreenplayAnalysisProjectInput): Promise<ScreenplayAnalysisListReport>;
  readScreenplayAnalysis(input: ReadScreenplayAnalysisInput): Promise<ScreenplayAnalysisReadReport>;
  validateScreenplayAnalysis(input: ValidateScreenplayAnalysisInput): Promise<ScreenplayAnalysisValidationReport>;
  writeScreenplayAnalysis(input: WriteScreenplayAnalysisInput): Promise<ScreenplayAnalysisWriteReport>;
  setActiveScreenplayAnalysis(input: SetActiveScreenplayAnalysisInput): Promise<ScreenplayAnalysisWriteReport>;
  readSceneBeatsContext(input: ReadSceneBeatsContextInput): Promise<SceneBeatsContextReport>;
  readSceneBeatsContexts(input: ReadSceneBeatsContextsInput): Promise<SceneBeatsContextListReport>;
  listSceneBeatsRevisions(input: ListSceneBeatsRevisionsInput): Promise<SceneBeatsRevisionListReport>;
  readSceneBeatsRevision(input: ReadSceneBeatsRevisionInput): Promise<SceneBeatsRevisionReadReport>;
  validateSceneBeats(input: ValidateSceneBeatsInput): Promise<SceneBeatsValidationReport>;
  createSceneBeatsRevision(input: CreateSceneBeatsRevisionInput): Promise<SceneBeatsRevisionWriteReport>;
  resetSceneBeats(input: ResetSceneBeatsInput): Promise<SceneBeatsRevisionWriteReport>;
  setActiveSceneBeatsRevision(input: SetActiveSceneBeatsRevisionInput): Promise<SceneBeatsRevisionWriteReport>;
  validateSceneBeatsOperations(input: ApplySceneBeatsOperationsInput): Promise<SceneBeatsOperationsReport>;
  applySceneBeatsOperations(input: ApplySceneBeatsOperationsInput): Promise<SceneBeatsOperationsReport>;
  readSceneStoryboardStatus(input: ReadSceneStoryboardStatusInput): Promise<SceneStoryboardStatus>;
  readSceneStoryboardStatuses(input: ReadSceneStoryboardStatusesInput): Promise<SceneStoryboardStatusListReport>;
  listInspirationFolders(input: ListInspirationFoldersInput): Promise<PageResponse<InspirationFolder>>;
  readInspirationResource(input: ListInspirationFoldersInput): Promise<InspirationResource>;
  readInspirationFolder(input: ReadInspirationFolderInput): Promise<InspirationFolderResource>;
  createInspirationFolder(input: CreateInspirationFolderInput): Promise<InspirationFolderMutationReport>;
  renameInspirationFolder(input: RenameInspirationFolderInput): Promise<InspirationFolderMutationReport>;
  reorderInspirationFolders(input: ReorderInspirationFoldersInput): Promise<InspirationFolderReorderReport>;
  deleteInspirationFolder(input: DeleteInspirationFolderInput): Promise<InspirationFolderDeleteReport>;
  writeInspirationImage(input: WriteInspirationImageInput): Promise<InspirationFolderResourceMutationReport>;
  deleteInspirationImage(input: DeleteInspirationImageInput): Promise<InspirationFolderResourceMutationReport>;
  readInspirationAnalysis(input: ReadInspirationAnalysisInput): Promise<InspirationFolderReport>;
  validateInspirationAnalysis(input: ValidateInspirationAnalysisInput): Promise<InspirationAnalysisValidationReport>;
  writeInspirationAnalysis(input: WriteInspirationAnalysisInput): Promise<InspirationAnalysisWriteReport>;
  readProjectLookbooks(input: ReadProjectLookbooksInput): Promise<ProjectLookbooksResource>;
  readProductionLookbook(input: ReadLookbookByKindInput): Promise<LookbookResource>;
  readStoryboardLookbook(input: ReadLookbookByKindInput): Promise<LookbookResource>;
  validateProductionLookbook(input: ValidateProductionLookbookInput): Promise<LookbookValidationReport>;
  validateStoryboardLookbook(input: ValidateStoryboardLookbookInput): Promise<LookbookValidationReport>;
  writeProductionLookbook(input: WriteProductionLookbookInput): Promise<LookbookWriteReport>;
  writeStoryboardLookbook(input: WriteStoryboardLookbookInput): Promise<LookbookWriteReport>;
  setLookbookSourceInspirations(input: SetLookbookSourceInspirationsInput): Promise<LookbookWriteReport>;
  listLookbookSourceInspirations(input: ListLookbookSourceInspirationsInput): Promise<LookbookSourceInspirationsReport>;
  deleteLookbookImage(input: DeleteLookbookImageInput): Promise<LookbookImageMutationReport>;
  deleteLookbookSheet(input: DeleteLookbookSheetInput): Promise<LookbookSheetMutationReport>;
  setLookbookImagePlacement(input: SetLookbookImagePlacementInput): Promise<LookbookImageMutationReport>;
}

export interface CreateMovieProjectInput
  extends ProjectCreateRequest, RenkuConfigPathOptions {
  aspectRatio?: string;
  logline?: string;
  synopsis?: string;
  idGenerator?: ProjectIdGenerator;
}

export interface DeleteProjectInput extends RenkuConfigPathOptions {
  projectName: string;
  confirmationProjectName: string;
}

export interface MigrateProjectDatabaseInput extends RenkuConfigPathOptions {
  projectName: string;
}

export interface ListTrashInput extends RenkuConfigPathOptions {
  projectName: string;
}

export interface RestoreTrashItemInput extends RenkuConfigPathOptions {
  projectName: string;
  trashItemId: string;
}

export interface PreviewGarbageCollectionInput extends RenkuConfigPathOptions {
  projectName: string;
  olderThanIso?: string;
}

export interface EmptyTrashInput extends PreviewGarbageCollectionInput {
  confirmationToken: string;
  dryRun?: boolean;
}


export interface ProjectDatabaseMigrationReport {
  projectName: string;
  projectPath: string;
  databasePath: string;
  preMigrationBackup: ProjectDatabasePreMigrationBackupReport | null;
}

export interface ReadProjectInput extends RenkuConfigPathOptions {
  projectName: string;
}

export interface ReadDirectorContextInput extends RenkuConfigPathOptions {
  projectName?: string;
  selection?: StudioSelection;
  studioCurrent?: StudioCurrent;
}

/** Cast, Location and Prop commands act on the named Project, or the current authoring Project when omitted. */
export interface DepartmentProjectInput extends RenkuConfigPathOptions {
  projectName?: string;
}

export interface ReadCastMemberInput extends DepartmentProjectInput {
  castMemberId: string;
}

export interface ListCastVoicesInput extends RenkuConfigPathOptions {
  projectName?: string;
  castMemberId: string;
}

export interface ReadCastVoiceInput extends ListCastVoicesInput {
  voiceIdOrName: string;
}

export interface ValidateCastVoiceAttachmentInput extends RenkuConfigPathOptions {
  projectName?: string;
  document: CastVoiceFileAttachmentDocument;
  providerCatalog: ProviderCatalog;
}

export interface AttachCastVoiceInput extends ValidateCastVoiceAttachmentInput {
  idGenerator?: ProjectIdGenerator;
  /** The recorded job that generated the sample, with its provider receipt, in place of the sample's provenance. */
  generationJob?: import('../client/generation-jobs.js').GenerationJobImport;
}

export interface SelectDefaultCastVoiceInput extends ListCastVoicesInput {
  castVoiceId: string;
}

export interface RemoveCastVoiceInput extends ReadCastVoiceInput {}

export interface ReadShotPlanDialogueAudioInput extends RenkuConfigPathOptions {
  projectName?: string;
  shotPlanId: string;
}

export interface AttachShotPlanDialogueAudioProjectInput
  extends ReadShotPlanDialogueAudioInput {
  sourceProjectRelativePath: string;
  turnRange: DialogueTurnRange;
  generationProvenance?: MediaGenerationProvenance;
  title?: string;
  assetFileMetadata?: AssetFileMetadataInput;
  idGenerator?: ProjectIdGenerator;
  providerCatalog: ProviderCatalog;
}

export interface MutateShotPlanDialogueAudioTakeInput
  extends ReadShotPlanDialogueAudioInput {
  takeId: string;
}

export interface ResolveShotPlanDialogueAudioTakeFileInput
  extends MutateShotPlanDialogueAudioTakeInput {
  assetFileId: string;
}

export interface ReadCastContextInput extends DepartmentProjectInput {
  castMemberId: string;
  /** Each of the Cast Member's Assets carries its generation provenance only when this is true. */
  includeGenerationProvenance?: boolean;
}

export interface ValidateCastOperationsInput extends DepartmentProjectInput {
  document: CastOperationDocument;
  filePath?: string;
  idGenerator?: ProjectIdGenerator;
}

export interface ApplyCastOperationsInput extends ValidateCastOperationsInput {
  dryRun?: boolean;
}

export interface UpdateCastMemberVoiceOverStatusInput
  extends DepartmentProjectInput {
  projectName: string;
  castMemberId: string;
  isVoiceOver: boolean;
}

export interface ListCastDesignsInput extends DepartmentProjectInput {
  castMemberId: string;
}

export interface ReadCastDesignInput extends DepartmentProjectInput {
  castMemberId?: string;
  designId?: string;
  active?: boolean;
}

export interface ValidateCastDesignInput extends DepartmentProjectInput {
  document: CastDesignDocument;
  filePath?: string;
}

export interface WriteCastDesignInput extends ValidateCastDesignInput {
  idGenerator?: ProjectIdGenerator;
}

export interface SetActiveCastDesignInput extends DepartmentProjectInput {
  castMemberId: string;
  designId: string;
}

export interface ReadLocationInput extends DepartmentProjectInput {
  locationId: string;
}

export interface ReadLocationContextInput extends DepartmentProjectInput {
  locationId: string;
}

export interface ValidateLocationOperationsInput extends DepartmentProjectInput {
  document: LocationOperationDocument;
  filePath?: string;
  idGenerator?: ProjectIdGenerator;
}

export interface ApplyLocationOperationsInput extends ValidateLocationOperationsInput {
  dryRun?: boolean;
}

export interface ListLocationDesignsInput extends DepartmentProjectInput {
  locationId: string;
}

export interface ReadLocationDesignInput extends DepartmentProjectInput {
  locationId?: string;
  designId?: string;
  active?: boolean;
}

export interface ValidateLocationDesignInput extends DepartmentProjectInput {
  document: LocationDesignDocument;
  filePath?: string;
}

export interface WriteLocationDesignInput extends ValidateLocationDesignInput {
  idGenerator?: ProjectIdGenerator;
}

export interface SetActiveLocationDesignInput extends DepartmentProjectInput {
  locationId: string;
  designId: string;
}

export interface ReadPropInput extends DepartmentProjectInput {
  propId: string;
}

export interface ReadPropContextInput extends DepartmentProjectInput {
  propId: string;
}

export interface ValidatePropOperationsInput extends DepartmentProjectInput {
  document: PropOperationDocument;
  filePath?: string;
  idGenerator?: ProjectIdGenerator;
}

export interface ApplyPropOperationsInput extends ValidatePropOperationsInput {
  dryRun?: boolean;
}

export interface ListPropDesignsInput extends DepartmentProjectInput {
  propId: string;
}

export interface ReadPropDesignInput extends DepartmentProjectInput {
  propId?: string;
  designId?: string;
  active?: boolean;
}

export interface ValidatePropDesignInput extends DepartmentProjectInput {
  document: PropDesignDocument;
  filePath?: string;
}

export interface WritePropDesignInput extends ValidatePropDesignInput {
  idGenerator?: ProjectIdGenerator;
}

export interface SetActivePropDesignInput extends DepartmentProjectInput {
  propId: string;
  designId: string;
}

export interface ScreenplayProjectInput extends RenkuConfigPathOptions {
  projectName: string;
}

export interface ReadScreenplayTextInput extends RenkuConfigPathOptions, ScreenplayTextSelection {
  projectName?: string;
}

export interface ReadScreenplaySectionInput extends ScreenplayProjectInput {
  sectionId: string;
}

export interface ReadScreenplaySceneInput extends ScreenplayProjectInput {
  sceneId: string;
}

export interface ResolveSceneProductionNumberInput extends ScreenplayProjectInput {
  productionNumber: string;
}

export interface RenumberSceneProductionNumbersInput extends ScreenplayProjectInput {
  force?: boolean;
}

export interface CreateScreenplayInput extends ScreenplayProjectInput {
  screenplay: ScreenplayInput;
  idGenerator?: ProjectIdGenerator;
}

export interface ApplyScreenplayOperationsInput extends ScreenplayProjectInput {
  operations: ScreenplayOperationsInput['operations'];
  idGenerator?: ProjectIdGenerator;
}

export interface ReadScreenplayRevisionInput extends ScreenplayProjectInput {
  revisionId: string;
}

export interface RestoreScreenplayRevisionInput extends ScreenplayProjectInput {
  revisionId: string;
}

export interface ScreenplayAnalysisProjectInput extends RenkuConfigPathOptions {
  projectName?: string;
}

export interface CharacterArcsProjectInput extends RenkuConfigPathOptions {
  projectName?: string;
}

/** Casting commands act on the named Project, or the current authoring Project when omitted. */
export interface CastingProjectInput extends RenkuConfigPathOptions {
  projectName?: string;
}

export interface CastingCastMemberInput extends CastingProjectInput {
  castMemberId: string;
}

export interface CastingDocumentInput extends CastingProjectInput {
  document: unknown;
  filePath?: string;
  idGenerator?: ProjectIdGenerator;
}

/** Prices one image of a provider route with a detail level's native fields; the composition root supplies it. */
export interface CastingRoundImageEstimator {
  estimate(input: {
    homeDir?: string;
    provider: string;
    model: string;
    fields: Record<string, JsonValue>;
    requestSha256: null;
  }): Promise<GenerationCostEstimate>;
}

export interface CastingRoundFromDefaultsInput extends CastingProjectInput {
  subject: CastingRoundSubject;
  estimator: CastingRoundImageEstimator;
  idGenerator?: ProjectIdGenerator;
}

export interface CastingCandidateStatusInput extends CastingProjectInput {
  assetFileId: string;
  status: CastingCandidateStatus;
}

export interface CastingCandidateStatusesInput extends CastingProjectInput {
  assetFileIds: string[];
  status: CastingCandidateStatus;
}

export interface ValidateCharacterArcsInput extends CharacterArcsProjectInput {
  document: CharacterArcsWriteDocument;
  filePath?: string;
}

export interface ReadCharacterArcInput extends CharacterArcsProjectInput {
  castMemberId: string;
}

export interface ReadScreenplayAnalysisContextInput extends ScreenplayAnalysisProjectInput {
  /** A production-number range, `<first>-<last>` or one number; limits the screenplay's Scenes. */
  scenes?: string;
}

export interface ReadScreenplayAnalysisInput extends ScreenplayAnalysisProjectInput {
  active?: boolean;
  analysisId?: string;
  /** A production-number range, `<first>-<last>` or one number; limits the analysis to its Scenes. */
  scenes?: string;
}

export interface ValidateScreenplayAnalysisInput extends ScreenplayAnalysisProjectInput {
  analysis: ScreenplayAnalysis;
  filePath?: string;
}

export interface WriteScreenplayAnalysisInput extends ValidateScreenplayAnalysisInput {
  idGenerator?: ProjectIdGenerator;
}

export interface SetActiveScreenplayAnalysisInput extends ScreenplayAnalysisProjectInput {
  analysisId: string;
}

export interface SceneBeatsProjectInput extends RenkuConfigPathOptions {
  projectName?: string;
}

export interface ReadSceneBeatsContextInput extends SceneBeatsProjectInput {
  sceneId: string;
  includeVisualReferences?: boolean;
}

export interface ReadSceneBeatsContextsInput extends SceneBeatsProjectInput {
  sceneIds: string[];
  includeVisualReferences?: boolean;
}

export interface ListSceneBeatsRevisionsInput extends SceneBeatsProjectInput {
  sceneId: string;
}

export interface ReadSceneBeatsRevisionInput extends SceneBeatsProjectInput {
  active?: boolean;
  sceneId?: string;
  revisionId?: string;
}

export interface ValidateSceneBeatsInput extends SceneBeatsProjectInput {
  document: SceneBeatsInput;
  filePath?: string;
}

export interface CreateSceneBeatsRevisionInput extends ValidateSceneBeatsInput {
  idGenerator?: ProjectIdGenerator;
}

export interface ResetSceneBeatsInput extends CreateSceneBeatsRevisionInput {}

export interface SetActiveSceneBeatsRevisionInput extends SceneBeatsProjectInput {
  sceneId: string;
  revisionId: string;
}

export interface ApplySceneBeatsOperationsInput
  extends SceneBeatsProjectInput {
  document: SceneBeatsOperationsInput;
  filePath?: string;
  dryRun?: boolean;
  idGenerator?: ProjectIdGenerator;
}

export interface ReadSceneStoryboardStatusInput
  extends SceneBeatsProjectInput {
  sceneId: string;
  sceneBeatsRevisionId: string;
}

export interface ReadSceneStoryboardStatusesInput extends SceneBeatsProjectInput {
  sceneIds: string[];
}

export interface VisualLanguageProjectInput extends RenkuConfigPathOptions {
  projectName?: string;
}

export interface ListInspirationFoldersInput extends VisualLanguageProjectInput {
  limit?: number;
  cursor?: string | null;
}

export interface ReadInspirationFolderInput extends VisualLanguageProjectInput {
  folderId: string;
}

export interface CreateInspirationFolderInput extends VisualLanguageProjectInput {
  name: string;
  idGenerator?: ProjectIdGenerator;
}

export interface RenameInspirationFolderInput extends VisualLanguageProjectInput {
  folderId: string;
  name: string;
}

export interface ReorderInspirationFoldersInput extends VisualLanguageProjectInput {
  folderIds: string[];
}

export interface DeleteInspirationFolderInput extends VisualLanguageProjectInput {
  folderId: string;
}

export interface WriteInspirationImageInput extends VisualLanguageProjectInput {
  folderId: string;
  fileName: string;
  contents: ArrayBuffer | Uint8Array;
}

export interface DeleteInspirationImageInput extends VisualLanguageProjectInput {
  folderId: string;
  assetFileId: string;
}

export interface ReadInspirationAnalysisInput extends VisualLanguageProjectInput {
  folderId: string;
}

export interface ValidateInspirationAnalysisInput extends VisualLanguageProjectInput {
  folderId: string;
  document: InspirationAnalysisDocument;
  filePath?: string;
}

export interface WriteInspirationAnalysisInput extends VisualLanguageProjectInput {
  folderId: string;
  document: InspirationAnalysisDocument;
  filePath?: string;
}

export interface ReadProjectLookbooksInput extends VisualLanguageProjectInput {}

export interface ReadLookbookByKindInput extends VisualLanguageProjectInput {}

export interface ValidateProductionLookbookInput extends VisualLanguageProjectInput {
  document: ProductionLookbookDocument;
  filePath?: string;
}

export interface ValidateStoryboardLookbookInput extends VisualLanguageProjectInput {
  document: StoryboardLookbookDocument;
  filePath?: string;
}

export interface WriteProductionLookbookInput extends ValidateProductionLookbookInput {
  idGenerator?: ProjectIdGenerator;
}

export interface WriteStoryboardLookbookInput extends ValidateStoryboardLookbookInput {
  idGenerator?: ProjectIdGenerator;
}

export interface SetLookbookSourceInspirationsInput extends VisualLanguageProjectInput {
  lookbookId: string;
  document: LookbookSourceInspirationsDocument;
  filePath?: string;
  idGenerator?: ProjectIdGenerator;
}

export interface ListLookbookSourceInspirationsInput extends VisualLanguageProjectInput {
  lookbookId: string;
}

export interface DeleteLookbookImageInput extends VisualLanguageProjectInput {
  imageId: string;
}

export interface DeleteLookbookSheetInput extends VisualLanguageProjectInput {
  sheetId: string;
}

export interface SetLookbookImagePlacementInput extends VisualLanguageProjectInput {
  imageId: string;
  sections: LookbookSection[];
  anchorPointId?: string;
  idGenerator?: ProjectIdGenerator;
}

export interface ListNavigationInput extends RenkuConfigPathOptions {
  projectName: string;
  limit?: number;
  cursor?: string | null;
}

export interface ListSequencesForActNavigationInput extends ListNavigationInput {
  actId: string;
}

export interface ListSceneNavigationInput extends ListNavigationInput {
  sequenceId: string;
}

export interface ListAssetFilePageInput extends RenkuConfigPathOptions {
  projectName: string;
  owner: AssetFileOwner;
  locale?: AssetFileLocaleContext;
  type?: string;
  mediaKind?: string;
  limit?: number;
  cursor?: string | null;
  /** Each Asset carries its generation provenance only when this is true. */
  includeGenerationProvenance?: boolean;
}

export interface ReadCastMemberResourceInput extends RenkuConfigPathOptions {
  projectName: string;
  castMemberId: string;
}

export interface ReadLocationResourceInput extends RenkuConfigPathOptions {
  projectName: string;
  locationId: string;
}

export interface PrepareLocationWorldGenerationInput extends RenkuConfigPathOptions {
  projectName?: string;
  document: LocationWorldGenerationDocument;
}

export interface PersistLocationWorldGenerationInput
  extends PrepareLocationWorldGenerationInput {
  /** The SPZ file the World provider generated. */
  world: Uint8Array;
  /** The provider id and model that made the World, as the provider reported them. */
  provider: { name: string; model: string; operationId: string; worldId: string };
}

export interface ReadLocationWorldResourceInput extends RenkuConfigPathOptions {
  projectName?: string;
  locationId: string;
}

export interface ReadPropResourceInput extends RenkuConfigPathOptions {
  projectName: string;
  propId: string;
}

export interface ReadSceneNarrativeResourceInput extends RenkuConfigPathOptions {
  projectName: string;
  sceneId: string;
}

export interface ReadSceneBeatsResourceInput extends RenkuConfigPathOptions {
  projectName: string;
  sceneId: string;
}

export interface ReadSceneDesignResourceInput
  extends RenkuConfigPathOptions {
  projectName: string;
  sceneId: string;
  activeRole?: string;
  limit?: number;
  cursor?: string | null;
}

export interface PatchProjectInformationInput extends RenkuConfigPathOptions {
  projectName: string;
  patch: ProjectInformationPatch;
}

export interface ResolveProjectAssetFileInput extends RenkuConfigPathOptions {
  projectName: string;
  owner: AssetFileOwner;
  assetFileId: string;
}

export interface ResolvedProjectSupportingFile {
  supportingFile: import('../client/screenplay/supporting-files.js').ProjectSupportingFile;
  /** How the file's bytes reach a client: from this computer's disk, or as a stored object. */
  delivery: ProjectFileDelivery;
}

export interface ResolvedProjectAssetFile {
  assetFile: AssetFile;
  /** How the file's bytes reach a client: from this computer's disk, or as a stored object. */
  delivery: ProjectFileDelivery;
}

export interface ResolveProjectAssetFileByIdInput extends RenkuConfigPathOptions {
  projectName: string;
  assetFileId: string;
}

export interface ListAssetFilesInput extends RenkuConfigPathOptions {
  projectName: string;
  owner: AssetFileOwner;
  locale?: AssetFileLocaleContext;
  type?: string;
  mediaKind?: string;
}

export interface DiscardAssetFileInput extends RenkuConfigPathOptions {
  projectName: string;
  owner: AssetFileOwner;
  assetFileId: string;
  expectedType?: string;
}

export interface RestoreAssetFileInput extends RenkuConfigPathOptions {
  projectName: string;
  assetFileId: string;
}
