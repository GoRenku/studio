import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { BusyState } from '../activity/busy-state.js';
import type { Saver } from '../saver/saver.js';
import { listen, writeJson, writeJsonError } from './http-listener.js';
import type { Readiness } from './readiness.js';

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

const READY_STATUS = { restoring: 503, ready: 200, failed: 500 } as const;

/** 200 once restored and serving, 503 while restoring, 500 with the reason when start failed. */
export function readyRoute(readiness: Readiness): ControlRoute {
  return async (_request, response) => {
    const state = readiness.read();
    writeJson(response, READY_STATUS[state.state], state);
  };
}

/** Whether the sandbox may sleep, and how saving is going. */
export function statusRoute(saver: Saver, busy: BusyState): ControlRoute {
  return async (_request, response) => writeJson(response, 200, { busy: busy.isBusy(), work: busy.describe(), saver: saver.status() });
}

/** A full save now, waiting for any running cycle; the Durable Object calls this before stopping. */
export function saveRoute(saver: Saver): ControlRoute {
  return async (_request, response) => writeJson(response, 200, { saver: await saver.saveNow() });
}
