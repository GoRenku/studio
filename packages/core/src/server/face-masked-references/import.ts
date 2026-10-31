import fs from 'node:fs';
import path from 'node:path';
import { createDiagnosticError, type DiagnosticIssue } from '@gorenku/studio-diagnostics';
import type {
  FaceMaskedReferenceImportReport,
  ImportFaceMaskedReferenceInput,
} from '../../client/face-masked-references.js';
import type { ProjectRelativePath } from '../../client/index.js';
import { readProjectRecord } from '../database/access/project.js';
import { readAssetFileRecordByPath } from '../database/access/asset-files.js';
import { normalizeProjectRelativePath, resolveProjectRelativePath } from '../files/project-relative-paths.js';
import { assertProjectFilePathWithoutSymlinks } from '../project-asset-files/path-guards.js';
import { ProjectDataError } from '../project-data-error.js';
import { withProject } from '../project-operation.js';
import { readFaceMaskTarget } from './target.js';

const PAINTED_FILE_ROOT = 'tmp/';

export async function importFaceMaskedReference(
  input: ImportFaceMaskedReferenceInput
): Promise<FaceMaskedReferenceImportReport> {
  return withProject(input, ({ session, projectFolder }) => {
    const target = readFaceMaskTarget({ session, projectFolder, assetFileId: input.assetFileId });
    if (readAssetFileRecordByPath(session, target.faceMaskedProjectRelativePath)) {
      throw new ProjectDataError(
        'CORE_FACE_MASKED_REFERENCE_DESTINATION_REGISTERED',
        `The face-masked destination belongs to a registered AssetFile: ${target.faceMaskedProjectRelativePath}.`,
        { suggestion: 'Choose a source whose face-masked destination is not a registered AssetFile.' }
      );
    }
    const paintedPath = readPaintedFilePath(projectFolder, input.sourceProjectRelativePath, target.sourceProjectRelativePath);
    if (target.exists && input.replace !== true) {
      throw new ProjectDataError(
        'CORE_FACE_MASKED_REFERENCE_EXISTS',
        `A face-masked copy already exists: ${target.faceMaskedProjectRelativePath}.`,
        { suggestion: 'Reuse the existing copy, or pass --replace to replace it.' }
      );
    }
    copyIntoPlace(resolveProjectRelativePath(projectFolder, paintedPath), target.faceMaskedAbsolutePath);
    const project = readProjectRecord(session)!;
    return {
      valid: true,
      project: { projectName: project.projectName, id: project.id, projectFolder },
      sourceAssetFileId: target.sourceAssetFileId,
      sourceProjectRelativePath: target.sourceProjectRelativePath,
      faceMaskedProjectRelativePath: target.faceMaskedProjectRelativePath,
      replaced: target.exists,
    };
  });
}

function readPaintedFilePath(
  projectFolder: string,
  value: string,
  sourcePath: ProjectRelativePath
): ProjectRelativePath {
  let paintedPath: ProjectRelativePath;
  try {
    paintedPath = normalizeProjectRelativePath(value);
  } catch {
    throw fileInvalid([paintedIssue('The painted file must be a Project-relative path.')]);
  }
  const issues: DiagnosticIssue[] = [];
  if (!paintedPath.startsWith(PAINTED_FILE_ROOT)) {
    issues.push(paintedIssue('The painted file must be inside tmp/.'));
  }
  if (path.extname(paintedPath).toLowerCase() !== path.extname(sourcePath).toLowerCase()) {
    issues.push(paintedIssue(`The painted file must use the source's ${path.extname(sourcePath)} extension.`));
  }
  assertProjectFilePathWithoutSymlinks(projectFolder, paintedPath);
  const stats = fs.statSync(resolveProjectRelativePath(projectFolder, paintedPath), { throwIfNoEntry: false });
  if (!stats?.isFile()) {
    issues.push(paintedIssue(`The painted file does not exist: ${paintedPath}.`));
  }
  if (issues.length > 0) {
    throw fileInvalid(issues);
  }
  return paintedPath;
}

function copyIntoPlace(sourceAbsolute: string, destinationAbsolute: string): void {
  const staging = `${destinationAbsolute}.${process.pid}.${Date.now()}.partial`;
  try {
    fs.copyFileSync(sourceAbsolute, staging);
    fs.renameSync(staging, destinationAbsolute);
  } catch (error) {
    fs.rmSync(staging, { force: true });
    throw new ProjectDataError(
      'CORE_FACE_MASKED_REFERENCE_WRITE_FAILED',
      'The face-masked copy could not be written.',
      { suggestion: error instanceof Error ? error.message : String(error) }
    );
  }
}

function paintedIssue(message: string): DiagnosticIssue {
  return createDiagnosticError(
    'CORE_FACE_MASKED_REFERENCE_FILE_INVALID',
    message,
    { path: ['sourceProjectRelativePath'] }
  );
}

function fileInvalid(issues: DiagnosticIssue[]): ProjectDataError {
  return new ProjectDataError(
    'CORE_FACE_MASKED_REFERENCE_FILE_INVALID',
    'The painted file cannot be imported as a face-masked copy.',
    { issues }
  );
}
