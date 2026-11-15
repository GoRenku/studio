import { createDiagnosticError, StructuredError } from '@gorenku/studio-diagnostics';
import { ProjectDataError } from '@gorenku/studio-core/server';

/** A ProjectObject holds one Project's database; a request named another. */
export function projectObjectMismatch(objectProjectName: string, requestedProjectName: string): StructuredError {
  return new StructuredError({
    code: 'CLOUD_PROJECT_OBJECT_MISMATCH',
    message: `This Project object holds ${objectProjectName}, not ${requestedProjectName}.`,
    suggestion: 'Send the request to the object of the Project it names.',
  });
}

/** Core ran before the object brought its database to the bundled schema. */
export function projectDatabaseUnprepared(databasePath: string): StructuredError {
  return new StructuredError({
    code: 'CLOUD_PROJECT_DATABASE_UNPREPARED',
    message: `The Project database at ${databasePath} was used before it was prepared.`,
    suggestion: 'Call prepare() while the object starts, before it serves requests.',
  });
}

/** The account object keeps the Project registry; each Project's database lives in its own object. */
export function projectDatabaseInProjectObject(projectName: string): StructuredError {
  return new StructuredError({
    code: 'CLOUD_PROJECT_DATABASE_IN_PROJECT_OBJECT',
    message: `The database of ${projectName} lives in its own Project object, not in the account object.`,
    suggestion: 'Run Project work in the Project object of that Project.',
  });
}

export function projectDatabaseNotFound(databasePath: string): ProjectDataError {
  return new ProjectDataError('PROJECT_DATA020', `Project database not found at ${databasePath}.`);
}

export function projectAlreadyExists(projectName: string, projectFolder: string): ProjectDataError {
  return new ProjectDataError('PROJECT_DATA024', `Project already exists: ${projectFolder}`, {
    issues: [
      createDiagnosticError(
        'PROJECT_DATA024',
        `Folder name is already in use: ${projectName}`,
        { path: ['projectName'], context: 'Project creation' },
        'Choose another Folder name.'
      ),
    ],
    suggestion: 'Choose another Folder name.',
  });
}

export function projectDatabaseNewerThanRuntime(databasePath: string, schemaGeneration: number, bundledGeneration: number): ProjectDataError {
  return new ProjectDataError(
    'PROJECT_DATA044',
    `This project was saved by a newer version of Renku (database schema generation ${schemaGeneration}; this Renku Cloud supports ${bundledGeneration}): ${databasePath}.`,
    { suggestion: 'Renku Cloud is being updated. Open the project again in a few minutes.' }
  );
}

export function projectDatabaseSchemaUnsupported(databasePath: string, schemaGeneration: number | null, bundledGeneration: number): ProjectDataError {
  return new ProjectDataError(
    'PROJECT_DATA044',
    `Project database schema generation ${String(schemaGeneration ?? 'unknown')} is not supported by this Renku Cloud runtime; expected ${bundledGeneration}: ${databasePath}.`
  );
}

export function projectDatabaseSchemaGenerationMissing(databasePath: string): ProjectDataError {
  return new ProjectDataError('PROJECT_DATA044', `Project database has no valid project store schema generation row: ${databasePath}.`);
}

export function projectDatabaseMigrationFailed(databasePath: string, cause: unknown, migrationTag: string | null): ProjectDataError {
  const reason = cause instanceof Error ? cause.message : String(cause);
  const migration = migrationTag ? `migration ${migrationTag}` : 'migration';
  return new ProjectDataError(
    'PROJECT_DATA042',
    `Project database ${migration} failed for ${databasePath} and was rolled back: ${reason}`,
    { suggestion: 'The Project is unchanged. A migration Durable Object SQLite refuses must be fixed before release.' }
  );
}

/** The account's Project Library has no Project of this name. */
export function projectNotInLibrary(projectName: string): ProjectDataError {
  return new ProjectDataError('PROJECT_DATA020', `Project does not exist: ${projectName}`, {
    issues: [
      createDiagnosticError(
        'PROJECT_DATA020',
        `Project does not exist: ${projectName}`,
        { path: ['projectName'] },
        'Refresh the Project Library and choose an existing Project.'
      ),
    ],
    suggestion: 'Refresh the Project Library and choose an existing Project.',
  });
}
