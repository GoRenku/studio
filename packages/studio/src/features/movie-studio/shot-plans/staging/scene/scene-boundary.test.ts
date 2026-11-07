import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

it('keeps the staging scene free of React, Studio services and server code', async () => {
  const folder = path.dirname(fileURLToPath(import.meta.url));
  const files = (await readdir(folder)).filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'));
  const offenders: string[] = [];
  for (const file of files) {
    const source = await readFile(path.join(folder, file), 'utf8');
    if (/from ['"](?:react|react-dom|@gorenku\/studio-core\/server|hono)(?:\/[^'"]*)?['"]/.test(source)) {
      offenders.push(file);
    }
  }
  expect(offenders).toEqual([]);
});
