/**
 * The response header the front door reads to tell the person's own work from
 * background traffic; only `background` keeps a request from counting as activity.
 */
export const ACTIVITY_HEADER = 'X-Renku-Activity';
export const BACKGROUND_ACTIVITY = 'background';

const BACKGROUND_METHODS: ReadonlySet<string> = new Set(['resources/read']);

/**
 * Whether an MCP request is background traffic: an open panel reading its
 * resources every few seconds. Tool calls and everything else are the agent at
 * work. A batch is background only when every message in it is.
 */
export function isBackgroundMcpRequest(body: unknown): boolean {
  const messages = Array.isArray(body) ? body : [body];
  return messages.length > 0 && messages.every(isBackgroundMessage);
}

function isBackgroundMessage(message: unknown): boolean {
  const method = (message as { method?: unknown } | null)?.method;
  return typeof method === 'string' && BACKGROUND_METHODS.has(method);
}
