import { validatePrevisPlayback } from './timeline.js';
import { createDiagnosticWarning, type DiagnosticIssue } from '@gorenku/studio-diagnostics';
import type { PrevisPlayback } from '../../client/shot-plan-previs.js';
import { resolveAssetFileInSession } from '../asset-files/resources.js';
import type { DatabaseSession } from '../database/lifecycle/store.js';
import { joinProjectRelativePath, normalizeProjectRelativePath } from '../files/project-relative-paths.js';
import type { ProjectFileStore } from '../project-files/project-file-store.js';

export async function readPrevisDisplay(session: DatabaseSession, files: ProjectFileStore, sourceDirectory: string) {
  const warnings: DiagnosticIssue[] = [];
  const description = await readDisplayFile(files, sourceDirectory, 'description.md', warnings);
  const json = await readDisplayFile(files, sourceDirectory, 'playback.json', warnings);
  let playback: PrevisPlayback | null = null;
  if (json !== null) {
    try {
      const decoded = validatePrevisPlayback(JSON.parse(json));
      playback = decoded.playback;
      warnings.push(...decoded.warnings);
    } catch {
      warnings.push(createDiagnosticWarning('CORE_PREVIS_PLAYBACK_INVALID', 'Previs cues are unavailable: playback.json has an invalid display envelope.', { path: ['playback'] }));
    }
  }
  if (playback?.cues.some((cue) => cue.kind === 'dialogue' && cue.audio)) {
    playback.cues.forEach((cue, index) => {
      if (cue.kind !== 'dialogue' || !cue.audio) { return; }
      try {
        const { assetFile: file } = resolveAssetFileInSession({ session, files, assetFileId: cue.audio.assetFileId });
        if (!file || file.mediaKind !== 'audio' || !file.mimeType?.startsWith('audio/')) { throw new TypeError(); }
      } catch {
        delete cue.audio;
        warnings.push(createDiagnosticWarning('CORE_PREVIS_AUDIO_UNAVAILABLE', 'Recorded audio is unavailable.', { path: ['playback', 'cues', String(index), 'audio'] }));
      }
    });
  }
  return { description, playback, warnings };
}

async function readDisplayFile(files: ProjectFileStore, sourceDirectory: string, name: string, warnings: DiagnosticIssue[]): Promise<string | null> {
  try {
    const directory = normalizeProjectRelativePath(sourceDirectory);
    const projectRelativePath = joinProjectRelativePath(directory, name);
    // Check the retained directory even when the optional file is absent.
    if (files.stat(directory)?.kind !== 'folder') { throw new TypeError('The retained directory is unavailable.'); }
    if (!files.exists(projectRelativePath)) { return null; }
    return await files.readText(projectRelativePath);
  } catch {
    warnings.push(createDiagnosticWarning('CORE_PREVIS_DISPLAY_UNAVAILABLE', `${name} is unavailable.`, { path: [name === 'description.md' ? 'description' : 'playback'] }));
    return null;
  }
}
