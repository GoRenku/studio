import {
  type RenkuSetup,
  type RenkuSetupInitializationReport,
} from '../../client/renku-setup.js';
import { prepareRecommendedProjectLibraryFolder } from '../installation/project-library-folder.js';
import {
  findRenkuConfig,
  initRenkuConfig,
} from './document.js';
import {
  resolveRecommendedRenkuStorageRoot,
  type RenkuConfigPathOptions,
} from './paths.js';

export async function readRenkuSetup(
  options: RenkuConfigPathOptions = {}
): Promise<RenkuSetup> {
  const config = await findRenkuConfig(options);
  if (!config) {
    return {
      status: 'setupRequired',
      recommendedStorageRoot: resolveRecommendedRenkuStorageRoot(options),
    };
  }
  return {
    status: 'configured',
    storageRoot: config.storageRoot,
  };
}

export async function initializeRenkuSetup(
  options: RenkuConfigPathOptions = {}
): Promise<RenkuSetupInitializationReport> {
  const currentSetup = await readRenkuSetup(options);
  if (currentSetup.status === 'configured') {
    return {
      status: 'existing',
      setup: currentSetup,
    };
  }

  await prepareRecommendedProjectLibraryFolder(currentSetup.recommendedStorageRoot);
  const result = await initRenkuConfig(
    currentSetup.recommendedStorageRoot,
    options
  );
  return {
    status: result.status,
    setup: {
      status: 'configured',
      storageRoot: result.storageRoot,
    },
  };
}
