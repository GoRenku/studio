import { currentCoreHost } from '../core-host/core-host.js';
import type {
  MigrateProjectDatabaseInput,
  ProjectDatabaseMigrationReport,
} from '../project-data-service-contracts.js';

export async function migrateProjectDatabaseForProject(
  input: MigrateProjectDatabaseInput
): Promise<ProjectDatabaseMigrationReport> {
  const migration = await currentCoreHost().projects.migrateProject(input);
  return {
    projectName: input.projectName,
    projectPath: migration.projectFolder,
    databasePath: migration.databasePath,
    preMigrationBackup: migration.preMigrationBackup,
  };
}
