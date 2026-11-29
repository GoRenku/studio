// Node test stand-in for the Worker's ASSETS binding over the folder scripts/assemble-static-assets.mjs
// assembles: a file by its path, and Studio's page for a path that names no file, as the assets'
// single-page-application handling answers.
import fs from 'node:fs';
import path from 'node:path';

const STATIC_ASSETS = new URL('../../generated/static-assets/', import.meta.url).pathname;
const CONTENT_TYPES: Readonly<Record<string, string>> = { '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.js': 'text/javascript', '.css': 'text/css' };

export function staticAssetsFetcher(folder = STATIC_ASSETS): Fetcher {
  const answer = (file: string) => new Response(fs.readFileSync(file), { headers: { 'Content-Type': CONTENT_TYPES[path.extname(file)] ?? 'application/octet-stream' } });
  return {
    fetch: async (input: RequestInfo | URL) => {
      const pathname = decodeURIComponent(new URL(input instanceof Request ? input.url : String(input)).pathname);
      const file = path.join(folder, pathname);
      const inside = file.startsWith(folder) && fs.existsSync(file) && fs.statSync(file).isFile();
      return answer(inside ? file : path.join(folder, 'index.html'));
    },
  } as unknown as Fetcher;
}
