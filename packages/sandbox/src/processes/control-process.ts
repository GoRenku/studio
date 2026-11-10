import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { listen, writeJson, writeJsonError } from './http-listener.js';

/** Internal control port, reached only by the account's Durable Object. */
export const CONTROL_PORT = 5190;

export type ControlRoute = (request: IncomingMessage, response: ServerResponse) => Promise<void>;

/** The control endpoints the Durable Object calls, keyed by "METHOD /path"; each route is one entry. */
export type ControlRoutes = Readonly<Record<`${'GET' | 'POST'} /${string}`, ControlRoute>>;

export async function startControlProcess(routes: ControlRoutes): Promise<Server> {
  const table: Readonly<Record<string, ControlRoute>> = routes;
  const server = createServer((request, response) => {
    const key = `${request.method ?? 'GET'} ${new URL(request.url ?? '/', 'http://sandbox.local').pathname}`;
    const route = table[key];
    if (!route) {
      writeJsonError(response, 404, 'SANDBOX_CONTROL_NOT_FOUND', `Unknown control endpoint: ${key}.`);
      return;
    }
    void route(request, response).catch((error: unknown) => {
      writeJsonError(response, 500, 'SANDBOX_CONTROL_FAILED', error instanceof Error ? error.message : String(error));
    });
  });
  return await listen(server, CONTROL_PORT);
}

export function readyRoute(): ControlRoute {
  return async (_request, response) => writeJson(response, 200, { ready: true });
}
