import { describe, expect, it } from 'vitest';
import type { ProjectRelativePath } from '../../client/index.js';
import { contentTypeForProjectFile } from './project-file-content-types.js';

describe('contentTypeForProjectFile', () => {
  it('knows the media, text and document files Projects hold, whatever the extension case', () => {
    const types = Object.fromEntries(
      ['cast/a.PNG', 'b.jpeg', 'c.webp', 'd.mp4', 'e.mov', 'f.wav', 'g.mp3', 'notes.md', 'h.txt', 'i.csv', 'j.json', 'k.pdf', 'script.fdx']
        .map((projectPath) => [projectPath, contentTypeForProjectFile(projectPath as ProjectRelativePath)]),
    );
    expect(types).toEqual({
      'cast/a.PNG': 'image/png',
      'b.jpeg': 'image/jpeg',
      'c.webp': 'image/webp',
      'd.mp4': 'video/mp4',
      'e.mov': 'video/quicktime',
      'f.wav': 'audio/wav',
      'g.mp3': 'audio/mpeg',
      'notes.md': 'text/markdown; charset=utf-8',
      'h.txt': 'text/plain; charset=utf-8',
      'i.csv': 'text/csv; charset=utf-8',
      'j.json': 'application/json',
      'k.pdf': 'application/pdf',
      'script.fdx': 'application/xml',
    });
  });

  it('stores any other file as bytes', () => {
    expect(contentTypeForProjectFile('archive.bin' as ProjectRelativePath)).toBe('application/octet-stream');
    expect(contentTypeForProjectFile('README' as ProjectRelativePath)).toBe('application/octet-stream');
  });
});
