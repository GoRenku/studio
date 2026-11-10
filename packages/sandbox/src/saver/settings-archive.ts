import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';
import { StructuredError } from '@gorenku/studio-diagnostics';

const gzipAsync = promisify(gzip);
const gunzipAsync = promisify(gunzip);

interface SettingsArchive {
  version: 1;
  files: { path: string; content: string }[];
}

/** The Renku settings folder as one small gzipped archive, plus a digest of its contents. */
export async function packSettings(configDir: string): Promise<{ archive: Buffer; digest: string }> {
  const files: SettingsArchive['files'] = [];
  for (const relativePath of await listFiles(configDir, '')) {
    files.push({ path: relativePath, content: (await fs.readFile(path.join(configDir, relativePath))).toString('base64') });
  }
  const json = JSON.stringify({ version: 1, files } satisfies SettingsArchive);
  return { archive: await gzipAsync(json), digest: createHash('sha256').update(json).digest('hex') };
}

export async function unpackSettings(configDir: string, archive: Buffer): Promise<void> {
  const parsed = JSON.parse((await gunzipAsync(archive)).toString('utf8')) as SettingsArchive;
  if (parsed.version !== 1 || !Array.isArray(parsed.files)) {
    throw new StructuredError({ code: 'SANDBOX_SETTINGS_ARCHIVE_INVALID', message: 'The saved Renku settings archive is not readable.' });
  }
  for (const file of parsed.files) {
    const target = path.resolve(configDir, file.path);
    if (!target.startsWith(`${path.resolve(configDir)}${path.sep}`)) {
      throw new StructuredError({ code: 'SANDBOX_SETTINGS_ARCHIVE_INVALID', message: `The settings archive names a file outside the settings folder: ${file.path}.` });
    }
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, Buffer.from(file.content, 'base64'));
  }
}

async function listFiles(root: string, relative: string): Promise<string[]> {
  let entries;
  try {
    entries = await fs.readdir(path.join(root, relative), { withFileTypes: true });
  } catch (error) {
    if ((error as { code?: string }).code === 'ENOENT') {
      return [];
    }
    throw error;
  }
  const files: string[] = [];
  for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
    const childPath = relative ? `${relative}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      files.push(...(await listFiles(root, childPath)));
    } else if (entry.isFile()) {
      files.push(childPath);
    }
  }
  return files;
}
