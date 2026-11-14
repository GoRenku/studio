import { getRequestListener } from '@hono/node-server';
import type { Connect } from 'vite';
import { createStudioServerApp, type CreateStudioServerAppOptions } from './app.js';

/** Serves Studio's API from the Vite dev server, for `pnpm dev:studio` and browser tests. */
export function createStudioApiMiddleware(
  options: CreateStudioServerAppOptions
): Connect.NextHandleFunction {
  const listener = getRequestListener(createStudioServerApp(options).fetch);
  return async (req, res, next) => {
    if (!req.url || !req.url.startsWith('/studio-api')) {
      next();
      return;
    }
    await listener(req, res);
  };
}
