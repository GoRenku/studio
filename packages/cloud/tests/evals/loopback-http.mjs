// HTTP servers on 127.0.0.1 for the eval launcher: the recording front of
// Renku Cloud's /mcp, the fake provider's MCP server and result files, and
// the runner's eval control.
import { createServer } from 'node:http';

/**
 * An HTTP server on 127.0.0.1 with a free port, answering `{ origin, close }`.
 * A handler failure answers 500 with its code and message.
 */
export async function startLoopbackServer(handler) {
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    handler(request, response, url).catch((error) => {
      if (response.headersSent) {
        response.destroy();
        return;
      }
      sendError(response, 500, error?.code ?? 'CLOUD_EVAL_LOOPBACK_FAILED', error instanceof Error ? error.message : String(error));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    origin: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => {
      server.closeAllConnections();
      server.close(() => resolve());
    }),
  };
}

export async function readBody(request) {
  const chunks = [];
  for await (const chunk of request) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export function sendJson(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(body));
}

/** Renku Cloud's error shape: `{ error: { code, message } }`. */
export function sendError(response, status, code, message) {
  sendJson(response, status, { error: { code, message } });
}
