import type { ProjectRelativePath } from '../../client/index.js';
import { joinProjectRelativePath } from '../files/project-relative-paths.js';
import { ProjectDataError } from '../project-data-error.js';
import type { ProjectFileStore } from '../project-files/project-file-store.js';
import {
  createGenerationFileToken,
  isGenerationFileToken,
  type GenerationFileTokenSource,
} from './naming/generation-tokens.js';
import {
  fixedFileStem,
  sourceFileStem,
} from './naming/safe-segments.js';
import { normalizedProjectFileExtension } from './naming/source-file-names.js';
import type { ProjectAssetFileNamingMode } from './types.js';

export function allocateProjectRelativeFolderPath(input: {
  files: ProjectFileStore;
  parent: ProjectRelativePath;
  baseName: string;
}): ProjectRelativePath {
  const baseName = fixedFileStem(input.baseName);
  for (let index = 0; index < 1000; index += 1) {
    const candidate = joinProjectRelativePath(
      input.parent,
      index === 0 ? baseName : `${baseName}-${index + 1}`
    );
    if (!input.files.exists(candidate)) {
      return candidate;
    }
  }
  throw folderAllocationFailed(baseName);
}

export function allocateProjectRelativeFilePath(input: {
  files: ProjectFileStore;
  parent: ProjectRelativePath;
  baseName: string;
  extension: string;
}): ProjectRelativePath {
  const names = allocatePlainNames({ ...input, count: 1 });
  return joinProjectRelativePath(input.parent, names[0]!);
}

export function allocateProjectAssetFilePath(input: {
  files: ProjectFileStore;
  parent: ProjectRelativePath;
  namingMode: ProjectAssetFileNamingMode;
  generatedBaseName: string;
  sourceProjectRelativePath: string;
  outputFormatHint?: string;
  tokenSource?: GenerationFileTokenSource;
  reservedProjectRelativePaths?: ReadonlySet<ProjectRelativePath>;
}): ProjectRelativePath {
  const names = allocateProjectAssetFileNames({ ...input, count: 1 });
  return joinProjectRelativePath(input.parent, names[0]!);
}

export function allocateProjectAssetFileNames(input: {
  files: ProjectFileStore;
  parent: ProjectRelativePath;
  namingMode: ProjectAssetFileNamingMode;
  generatedBaseName: string;
  sourceProjectRelativePath: string;
  outputFormatHint?: string;
  count: number;
  tokenSource?: GenerationFileTokenSource;
  reservedProjectRelativePaths?: ReadonlySet<ProjectRelativePath>;
}): string[] {
  return input.namingMode.kind === 'generated'
    ? allocateGeneratedNames(input, (name) =>
        projectAssetFilePathIsOccupied(input, name)
      )
    : allocateExternalNames(input, (name) =>
        projectAssetFilePathIsOccupied(input, name)
      );
}

function projectAssetFilePathIsOccupied(
  input: {
    files: ProjectFileStore;
    parent: ProjectRelativePath;
    reservedProjectRelativePaths?: ReadonlySet<ProjectRelativePath>;
  },
  name: string,
): boolean {
  const candidate = joinProjectRelativePath(input.parent, name);
  return input.reservedProjectRelativePaths?.has(candidate) === true
    || input.files.exists(candidate);
}

function allocateGeneratedNames(
  input: {
    generatedBaseName: string;
    sourceProjectRelativePath: string;
    outputFormatHint?: string;
    count: number;
    tokenSource?: GenerationFileTokenSource;
  },
  exists: (name: string) => boolean
): string[] {
  const baseName = fixedFileStem(input.generatedBaseName);
  const extension = normalizedProjectFileExtension(
    input.sourceProjectRelativePath,
    input.outputFormatHint
  );
  const tokenSource = input.tokenSource ?? createGenerationFileToken;
  const names: string[] = [];
  const reserved = new Set<string>();
  for (let output = 0; output < input.count; output += 1) {
    let allocated: string | null = null;
    for (let attempt = 0; attempt < 16; attempt += 1) {
      const token = tokenSource();
      if (!isGenerationFileToken(token)) {
        throw new ProjectDataError(
          'PROJECT_ASSET_FILE_GENERATION_TOKEN_INVALID',
          'Generated project asset file token source returned an invalid token.'
        );
      }
      const name = `${baseName}-g${token}${extension}`;
      if (!reserved.has(name) && !exists(name)) {
        allocated = name;
        break;
      }
    }
    if (!allocated) {
      throw new ProjectDataError(
        'PROJECT_ASSET_FILE_GENERATION_TOKEN_ALLOCATION_FAILED',
        `Could not allocate a generated project asset file name for ${baseName}${extension}.`
      );
    }
    reserved.add(allocated);
    names.push(allocated);
  }
  return names;
}

function allocateExternalNames(
  input: {
    sourceProjectRelativePath: string;
    outputFormatHint?: string;
    count: number;
  },
  exists: (name: string) => boolean
): string[] {
  const baseName = sourceFileStem(input.sourceProjectRelativePath);
  const extension = normalizedProjectFileExtension(
    input.sourceProjectRelativePath,
    input.outputFormatHint
  );
  const names: string[] = [];
  const reserved = new Set<string>();
  for (let index = 0; names.length < input.count && index < 1000; index += 1) {
    const name = index === 0
      ? `${baseName}${extension}`
      : `${baseName}-${index + 1}${extension}`;
    if (!reserved.has(name) && !exists(name)) {
      reserved.add(name);
      names.push(name);
    }
  }
  assertExternalNameCount(names, input.count, baseName, extension);
  return names;
}

function allocatePlainNames(input: {
  files: ProjectFileStore;
  parent: ProjectRelativePath;
  baseName: string;
  extension: string;
  count: number;
}): string[] {
  const baseName = fixedFileStem(input.baseName);
  const extension = normalizedProjectFileExtension(
    `asset${input.extension}`
  );
  const names: string[] = [];
  for (let index = 0; names.length < input.count && index < 1000; index += 1) {
    const name = index === 0
      ? `${baseName}${extension}`
      : `${baseName}-${index + 1}${extension}`;
    if (!input.files.exists(joinProjectRelativePath(input.parent, name))) {
      names.push(name);
    }
  }
  assertExternalNameCount(names, input.count, baseName, extension);
  return names;
}

function assertExternalNameCount(
  names: string[],
  expectedCount: number,
  baseName: string,
  extension: string
): void {
  if (names.length !== expectedCount) {
    throw new ProjectDataError(
      'PROJECT_ASSET_FILE_EXTERNAL_NAME_ALLOCATION_FAILED',
      `Could not allocate ${expectedCount} external project asset file name(s) for ${baseName}${extension}.`
    );
  }
}

function folderAllocationFailed(baseName: string): ProjectDataError {
  return new ProjectDataError(
    'PROJECT_ASSET_FILE_FOLDER_ALLOCATION_FAILED',
    `Could not allocate a project asset folder for ${baseName}.`
  );
}
