import { ProjectDataError } from '../project-data-error.js';

export function projectFileNotFound(projectPath: string): ProjectDataError {
  return new ProjectDataError('CORE_PROJECT_FILE_NOT_FOUND', `No Project file at ${projectPath}.`);
}

export function projectFileNotAFile(projectPath: string): ProjectDataError {
  return new ProjectDataError('CORE_PROJECT_FILE_NOT_A_FILE', `${projectPath} is a folder, not a file.`);
}

export function projectFileExists(projectPath: string): ProjectDataError {
  return new ProjectDataError('CORE_PROJECT_FILE_EXISTS', `A Project file or folder already exists at ${projectPath}.`);
}

export function projectFolderNotEmpty(projectPath: string): ProjectDataError {
  return new ProjectDataError('CORE_PROJECT_FILE_FOLDER_NOT_EMPTY', `${projectPath} is a folder that is not empty.`, {
    suggestion: 'Remove its contents first, or remove the folder with everything in it.',
  });
}

export function projectFilePathInvalid(projectPath: string, reason: string): ProjectDataError {
  return new ProjectDataError('CORE_PROJECT_FILE_PATH_INVALID', `${reason} Received: ${projectPath}`);
}

export function projectFileContentInTransaction(projectPath: string): ProjectDataError {
  return new ProjectDataError(
    'CORE_PROJECT_FILE_CONTENT_IN_TRANSACTION',
    `Project file contents cannot be read or written inside a database transaction: ${projectPath}.`,
    { suggestion: 'Read or write the file before the transaction starts, then record it inside the transaction.' }
  );
}

export function externalProjectFileSourceInvalid(sourcePath: string, reason: string): ProjectDataError {
  return new ProjectDataError('CORE_PROJECT_FILE_EXTERNAL_SOURCE_INVALID', `${reason} Received: ${sourcePath}`);
}

export function externalProjectFileSourceUnavailable(sourcePath: string): ProjectDataError {
  return new ProjectDataError(
    'CORE_PROJECT_FILE_EXTERNAL_SOURCE_UNAVAILABLE',
    `This Project cannot read files from outside it: ${sourcePath}.`,
    { suggestion: 'Upload the file into the Project first, then pass its Project path.' }
  );
}
