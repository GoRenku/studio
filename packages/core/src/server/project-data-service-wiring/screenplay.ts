import {
  applyScreenplayOperations,
  createScreenplay,
  importFdxScreenplay,
  readFdxExportLocation, readFdxUpdateStatus, prepareFdxExportFolder, reviewFdxUpdate, applyFdxUpdate,
  readFdxExportFile, replaceFdxExportFile,
  importScreenplaySupportingMaterial,
  listSceneProductionNumbers,
  renumberSceneProductionNumbers,
  listScreenplayRevisions,
  readScreenplayRevision,
  readScreenplayScene,
  readScreenplaySection,
  readScreenplayStatus,
  readScreenplayStructure,
  readScreenplayText,
  resolveSceneProductionNumber,
  restoreScreenplayRevision,
} from '../screenplay/index.js';
import { listScreenplayAnalyses, readScreenplayAnalysis, readScreenplayAnalysisContext, setActiveScreenplayAnalysis, validateScreenplayAnalysis, writeScreenplayAnalysis } from '../screenplay-analysis/index.js';
import {
  listSceneBeatsRevisions,
  readSceneBeatsRevision,
  resetSceneBeats,
  setActiveSceneBeatsRevision,
  validateSceneBeats,
  createSceneBeatsRevision,
} from '../scene-beats/history.js';
import { readSceneBeatsContext, readSceneBeatsContexts } from '../screenplay/context/scene-beats.js';
import {
  applySceneBeatsOperations,
  validateSceneBeatsOperations,
} from '../scene-beats/operations.js';
import { readSceneStoryboardStatus, readSceneStoryboardStatuses } from '../scene-beats/storyboard-status.js';
import {
  discardSceneStoryboardImageCandidate,
  selectSceneStoryboardImageCandidate,
} from '../scene-beats/storyboard-image-candidates.js';
import type { ProjectDataService } from '../project-data-service-contracts.js';
import { recordTelemetryEvent } from '../telemetry/service.js';
import { uploadScreenplaySupportingMaterial } from '../screenplay/supporting-material/uploads.js';
import { listProjectSupportingFiles, readProjectSupportingFileInformation, resolveProjectSupportingFile, discardProjectSupportingFile } from '../screenplay/supporting-files/index.js';

export function createScreenplayServiceWiring(): Pick<
  ProjectDataService,
  | 'uploadScreenplaySupportingMaterial'
  | 'listProjectSupportingFiles' | 'readProjectSupportingFileInformation'
  | 'resolveProjectSupportingFile' | 'discardProjectSupportingFile'
  | 'readScreenplayStatus' | 'readScreenplayStructure' | 'readScreenplayText'
  | 'readScreenplaySection' | 'readScreenplayScene'
  | 'listSceneProductionNumbers' | 'resolveSceneProductionNumber' | 'renumberSceneProductionNumbers'
  | 'createScreenplay' | 'importFdxScreenplay' | 'importScreenplaySupportingMaterial'
  | 'readFdxExportLocation' | 'readFdxUpdateStatus' | 'prepareFdxExportFolder' | 'reviewFdxUpdate' | 'applyFdxUpdate'
  | 'readFdxExportFile' | 'replaceFdxExportFile'
  | 'applyScreenplayOperations'
  | 'listScreenplayRevisions' | 'readScreenplayRevision'
  | 'restoreScreenplayRevision'
  | 'readScreenplayAnalysisContext' | 'listScreenplayAnalyses'
  | 'readScreenplayAnalysis' | 'validateScreenplayAnalysis'
  | 'writeScreenplayAnalysis' | 'setActiveScreenplayAnalysis'
  | 'readSceneBeatsContext' | 'readSceneBeatsContexts' | 'listSceneBeatsRevisions' | 'readSceneBeatsRevision'
  | 'validateSceneBeats' | 'createSceneBeatsRevision' | 'resetSceneBeats'
  | 'setActiveSceneBeatsRevision'
  | 'validateSceneBeatsOperations' | 'applySceneBeatsOperations'
  | 'readSceneStoryboardStatus' | 'readSceneStoryboardStatuses'
  | 'selectSceneStoryboardImageCandidate' | 'discardSceneStoryboardImageCandidate'
> {
  return {
    readFdxExportLocation, readFdxUpdateStatus, prepareFdxExportFolder, reviewFdxUpdate, applyFdxUpdate,
    readFdxExportFile, replaceFdxExportFile,
    uploadScreenplaySupportingMaterial,
    listProjectSupportingFiles, readProjectSupportingFileInformation,
    resolveProjectSupportingFile, discardProjectSupportingFile,
    readScreenplayStatus, readScreenplayStructure, readScreenplayText,
    readScreenplaySection, readScreenplayScene,
    listSceneProductionNumbers, resolveSceneProductionNumber, renumberSceneProductionNumbers,
    createScreenplay,
    async importFdxScreenplay(input) {
      const report = await importFdxScreenplay(input);
      void recordTelemetryEvent({ name: 'fdx_imported' }, input);
      return report;
    },
    importScreenplaySupportingMaterial,
    applyScreenplayOperations,
    listScreenplayRevisions, readScreenplayRevision, restoreScreenplayRevision,
    readScreenplayAnalysisContext, listScreenplayAnalyses,
    readScreenplayAnalysis, validateScreenplayAnalysis,
    writeScreenplayAnalysis, setActiveScreenplayAnalysis,
    readSceneBeatsContext, readSceneBeatsContexts, listSceneBeatsRevisions, readSceneBeatsRevision,
    validateSceneBeats, createSceneBeatsRevision, resetSceneBeats,
    setActiveSceneBeatsRevision,
    validateSceneBeatsOperations, applySceneBeatsOperations,
    readSceneStoryboardStatus, readSceneStoryboardStatuses,
    selectSceneStoryboardImageCandidate, discardSceneStoryboardImageCandidate,
  };
}
