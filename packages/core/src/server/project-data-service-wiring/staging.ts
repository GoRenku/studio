import { readLocationSetLayout, writeLocationSetLayout } from '../location-set-layouts/commands.js';
import type { ProjectDataService } from '../project-data-service-contracts.js';
import { readShotPlanStaging, writeShotPlanStaging } from '../shot-plan-staging/commands.js';
import { recordShotPlanStaging } from '../shot-plan-staging/recording.js';
import { readShotPlanStagingRecordingReport } from '../shot-plan-staging/recording-report.js';
import { readCastStandIn, writeCastStandIn } from '../stand-ins/cast-commands.js';
import { readPropStandIn, writePropStandIn } from '../stand-ins/prop-commands.js';

export function createStagingServiceWiring(): Pick<
  ProjectDataService,
  | 'readShotPlanStaging' | 'writeShotPlanStaging' | 'recordShotPlanStaging' | 'readShotPlanStagingRecordingReport'
  | 'readLocationSetLayout' | 'writeLocationSetLayout'
  | 'readCastStandIn' | 'writeCastStandIn' | 'readPropStandIn' | 'writePropStandIn'
> {
  return {
    readShotPlanStaging,
    writeShotPlanStaging,
    recordShotPlanStaging,
    readShotPlanStagingRecordingReport,
    readLocationSetLayout,
    writeLocationSetLayout,
    readCastStandIn,
    writeCastStandIn,
    readPropStandIn,
    writePropStandIn,
  };
}
