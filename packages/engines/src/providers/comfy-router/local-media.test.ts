import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { JsonValue } from '../../media/contracts.js';
import { embedLocalMedia, replaceLocalMediaWithValidationValues } from './local-media.js';

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const BASE64 = Buffer.from(PNG).toString('base64');
const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map(
    (directory) => fs.rm(directory, { recursive: true, force: true }),
  ));
});

describe('Comfy Router local media embedding', () => {
  it('sends bare base64 where the field schema declares base64 content and a data URI elsewhere', async () => {
    const file = await writeImage();
    const schema: JsonValue = {
      $ref: '#/components/schemas/Request',
      components: {
        schemas: {
          Request: {
            type: 'object',
            properties: {
              contents: { type: 'array', items: { $ref: '#/components/schemas/Content' } },
              reference: { oneOf: [{ type: 'string', format: 'uri' }, { type: 'array', items: { type: 'string' } }] },
            },
          },
          Content: {
            type: 'object',
            properties: { parts: { type: 'array', items: { $ref: '#/components/schemas/Part' } } },
          },
          Part: {
            type: 'object',
            properties: { inlineData: { allOf: [{ $ref: '#/components/schemas/Blob' }] } },
          },
          Blob: {
            type: 'object',
            properties: { mimeType: { type: 'string' }, data: { type: 'string', format: 'byte' } },
          },
        },
      },
    };

    const value: JsonValue = {
      contents: [{ parts: [{ inlineData: { mimeType: 'image/png', data: { $file: file, reviewLabel: 'Base' } } }] }],
      reference: [{ $file: file, mimeType: 'image/png', reviewLabel: 'Style' }],
    };

    await expect(embedLocalMedia({ model: 'acme/still-1', schema, value })).resolves.toEqual({
      contents: [{ parts: [{ inlineData: { mimeType: 'image/png', data: BASE64 } }] }],
      reference: [`data:image/png;base64,${BASE64}`],
    });
    await expect(replaceLocalMediaWithValidationValues({ schema, value })).resolves.toEqual({
      contents: [{ parts: [{ inlineData: { mimeType: 'image/png', data: 'AAAA' } }] }],
      reference: [`https://local-media.invalid/${encodeURIComponent(file)}`],
    });
  });

  it('fails clearly for a file whose type is neither given nor recognizable', async () => {
    const directory = await makeTemporaryDirectory();
    const file = path.join(directory, 'notes.txt');
    await fs.writeFile(file, 'plain text');

    await expect(embedLocalMedia({
      model: 'acme/still-1',
      schema: { type: 'object' },
      value: { image: { $file: file, reviewLabel: 'Notes' } },
    })).rejects.toMatchObject({ code: 'ENGINE_LOCAL_MEDIA_INVALID' });
  });
});

async function writeImage(): Promise<string> {
  const file = path.join(await makeTemporaryDirectory(), 'frame.png');
  await fs.writeFile(file, PNG);
  return file;
}

async function makeTemporaryDirectory(): Promise<string> {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-comfy-router-media-'));
  temporaryDirectories.push(directory);
  return directory;
}
