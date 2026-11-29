// The eval runner's own door to the launcher, on loopback: the records of
// the eval so far, and renku commands on the person's copy of the Project.
import { readBody, sendError, sendJson, startLoopbackServer } from './loopback-http.mjs';

/**
 * - `GET /records`: copies the Project from the cloud to the computer first
 *   (`copyProject()`), so what the runner checks next on the computer is the
 *   Project as the agent left it; then answers `records()`.
 * - `POST /renku` with `{ args }`: runs one renku command on the computer's
 *   copy, the one the last `GET /records` made (before that, the fixture as
 *   it was placed), and answers `{ exitCode, stdout, stderr }`.
 */
export async function startEvalControl({ records, copyProject, runRenku }) {
  return await startLoopbackServer(async (request, response, url) => {
    const route = `${request.method} ${url.pathname}`;
    if (route === 'GET /records') {
      await copyProject();
      sendJson(response, 200, records());
      return;
    }
    if (route === 'POST /renku') {
      const args = parseRenkuArgs(await readBody(request));
      if (!args) {
        sendError(response, 400, 'CLOUD_EVAL_RENKU_ARGS_INVALID', 'POST /renku takes { "args": [string, ...] }.');
        return;
      }
      sendJson(response, 200, await runRenku(args));
      return;
    }
    sendError(response, 404, 'CLOUD_EVAL_CONTROL_ROUTE_UNKNOWN', `No eval control route for ${route}.`);
  });
}

function parseRenkuArgs(body) {
  try {
    const { args } = JSON.parse(body.toString('utf8'));
    return Array.isArray(args) && args.every((arg) => typeof arg === 'string') ? args : null;
  } catch {
    return null;
  }
}
