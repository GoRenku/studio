import { showCastLooks, validateCastLooksPlan, writeCastLooksPlan } from '../casting/looks/commands.js';
import { readCastCastingResource } from '../casting/resource.js';
import { createCastingRound, setCastingCandidateStatus, setCastingCandidateStatuses, showCastingCostume, showCastingLook } from '../casting/rounds/commands.js';
import { createCastingRoundFromDefaults } from '../casting/rounds/round-from-defaults.js';
import { setCastingSettings, showCastingSettings } from '../casting/settings.js';
import { showCastWardrobe, validateCastWardrobePlan, writeCastWardrobePlan } from '../casting/wardrobe/commands.js';
import type { ProjectDataService } from '../project-data-service-contracts.js';

export function createCastingServiceWiring(): Pick<
  ProjectDataService,
  | 'showCastLooks' | 'validateCastLooksPlan' | 'writeCastLooksPlan'
  | 'showCastWardrobe' | 'validateCastWardrobePlan' | 'writeCastWardrobePlan'
  | 'createCastingRound' | 'createCastingRoundFromDefaults' | 'showCastingLook' | 'showCastingCostume' | 'setCastingCandidateStatus' | 'setCastingCandidateStatuses'
  | 'showCastingSettings' | 'setCastingSettings' | 'readCastCastingResource'
> {
  return {
    showCastLooks,
    validateCastLooksPlan,
    writeCastLooksPlan,
    showCastWardrobe,
    validateCastWardrobePlan,
    writeCastWardrobePlan,
    createCastingRound,
    createCastingRoundFromDefaults,
    showCastingLook,
    showCastingCostume,
    setCastingCandidateStatus,
    setCastingCandidateStatuses,
    showCastingSettings,
    setCastingSettings,
    readCastCastingResource,
  };
}
