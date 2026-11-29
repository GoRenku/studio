import path from 'node:path';
import { createDiagnosticError, type DiagnosticIssue } from '@gorenku/studio-diagnostics';
import type { ProjectRelativePath } from '../../../../client/project/index.js';
import { listInspirationFolderRecordsIncludingDiscarded } from '../../access/inspiration-folders.js';
import { isInspirationFolderGarbageCollected } from '../../access/trash.js';
import type { DatabaseSession } from '../store.js';
import { normalizeProjectRelativePath } from '../../../files/project-relative-paths.js';
import { ProjectDataError } from '../../../project-data-error.js';
import type { ProjectFileStore } from '../../../project-files/project-file-store.js';

const imageExtensions = new Set(['.apng', '.avif', '.gif', '.jpeg', '.jpg', '.png', '.webp']);

export interface ReferenceFileCandidate {
  projectRelativePath: ProjectRelativePath;
  ownerKey: string;
  type: 'inspiration_image' | 'research_reference';
}

export function discoverAssetFileBackfillCandidates(input: {
  session: DatabaseSession;
  files: ProjectFileStore;
}): ReferenceFileCandidate[] {
  const candidates: ReferenceFileCandidate[] = [];
  const issues: DiagnosticIssue[] = [];
  const issue = (relativePath: string, message: string) => {
    issues.push(createDiagnosticError(
      'PROJECT_ASSET_FILE_BACKFILL_FAILED',
      message,
      { path: ['projectRelativePath', relativePath] }
    ));
  };

  function scan(relativeDirectory: string, ownerKey: string, inspiration: boolean, optional = false): void {
    try {
      const directory = normalizeProjectRelativePath(relativeDirectory);
      if (optional && !input.files.exists(directory)) {
        return;
      }
      const entries = input.files.list(directory, { recursive: false })
        .map((entry) => ({ ...entry, name: path.posix.basename(entry.path) }));
      for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
        const relativePath = entry.path;
        if (entry.kind === 'folder') {
          if (!inspiration) {
            scan(relativePath, ownerKey, false);
          }
        } else if (!inspiration || imageExtensions.has(path.extname(entry.name).toLowerCase())) {
          candidates.push({
            projectRelativePath: relativePath,
            ownerKey,
            type: inspiration ? 'inspiration_image' : 'research_reference',
          });
        }
      }
    } catch (error) {
      issue(relativeDirectory, `Cannot discover reference files: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  for (const folder of listInspirationFolderRecordsIncludingDiscarded(input.session)) {
    if (folder.discardedAt && folder.discardOperationId && isInspirationFolderGarbageCollected(input.session, {
      folderId: folder.id,
      discardOperationId: folder.discardOperationId,
    })) {
      continue;
    }
    try {
      const directory = normalizeProjectRelativePath(folder.projectRelativePath);
      if (!directory.startsWith('visual-language/inspiration/')) {
        issue(directory, 'Inspiration folders must remain inside visual-language/inspiration/.');
        continue;
      }
      scan(directory, `inspirationFolder:${encodeURIComponent(folder.id)}`, true);
    } catch (error) {
      issue(folder.projectRelativePath, error instanceof Error ? error.message : String(error));
    }
  }
  scan('research', 'project', false, true);
  const ownersByPath = new Map<string, string>();
  for (const candidate of candidates) {
    const owner = ownersByPath.get(candidate.projectRelativePath);
    if (owner !== undefined) {
      issue(candidate.projectRelativePath, 'A retained reference path belongs to more than one folder.');
    }
    ownersByPath.set(candidate.projectRelativePath, candidate.ownerKey);
  }
  if (issues.length > 0) {
    throw new ProjectDataError(
      'PROJECT_ASSET_FILE_BACKFILL_FAILED',
      'Retained reference discovery could not finish.',
      { issues, suggestion: 'Correct the reported reference paths and open the Project again.' }
    );
  }
  return candidates;
}
