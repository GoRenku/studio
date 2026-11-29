import { createAssetFileServiceWiring } from './project-data-service-wiring/asset-files.js';
import { createCastVoiceServiceWiring } from './project-data-service-wiring/cast-voices.js';
import { createDepartmentDesignServiceWiring } from './project-data-service-wiring/department-design.js';
import { createDesignResourceServiceWiring } from './project-data-service-wiring/design-resources.js';
import { createInspirationServiceWiring } from './project-data-service-wiring/inspiration.js';
import { createLookbookServiceWiring } from './project-data-service-wiring/lookbook.js';
import { createNavigationServiceWiring } from './project-data-service-wiring/navigation.js';
import { createProjectAdministrationServiceWiring } from './project-data-service-wiring/project-administration.js';
import { createScreenplayServiceWiring } from './project-data-service-wiring/screenplay.js';
import { createCharacterArcServiceWiring } from './project-data-service-wiring/character-arcs.js';
import { createCastingServiceWiring } from './project-data-service-wiring/casting.js';
import { createTrashServiceWiring } from './project-data-service-wiring/trash.js';
import { createGenerationServiceWiring } from './project-data-service-wiring/generation.js';
import { createGenerationJobServiceWiring } from './project-data-service-wiring/generation-jobs.js';
import { createShotPlanServiceWiring } from './project-data-service-wiring/shot-plans.js';
import { createShotPlanVideoGenerationServiceWiring } from './project-data-service-wiring/shot-plan-video-generations.js';
import { createLocationWorldServiceWiring } from './project-data-service-wiring/location-worlds.js';
import { createStagingServiceWiring } from './project-data-service-wiring/staging.js';

export function createProjectDataService() {
  return {
    ...createProjectAdministrationServiceWiring(),
    ...createNavigationServiceWiring(),
    ...createAssetFileServiceWiring(),
    ...createCastVoiceServiceWiring(),
    ...createDepartmentDesignServiceWiring(),
    ...createDesignResourceServiceWiring(),
    ...createScreenplayServiceWiring(),
    ...createCharacterArcServiceWiring(),
    ...createCastingServiceWiring(),
    ...createInspirationServiceWiring(),
    ...createLookbookServiceWiring(),
    ...createTrashServiceWiring(),
    ...createGenerationServiceWiring(),
    ...createGenerationJobServiceWiring(),
    ...createShotPlanServiceWiring(),
    ...createShotPlanVideoGenerationServiceWiring(),
    ...createLocationWorldServiceWiring(),
    ...createStagingServiceWiring(),
  };
}

export type ProjectDataService = ReturnType<typeof createProjectDataService>;
