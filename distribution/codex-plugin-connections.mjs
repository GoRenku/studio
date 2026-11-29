// The two connections of the Renku plugin in Codex, and their switches. The
// plugin ships `renku` (Renku on this computer, for the review panels)
// switched off and `renku-cloud` switched on. Codex starts every switched-on
// connection at each new thread and warns about one that can't start or that
// nobody signed in to. So setup switches `renku` on where Renku is installed,
// and switches `renku-cloud` off until the person signs in to Renku Cloud.
// Switches are written through Codex's own config/value/write request, so
// Codex edits its own config.toml; a running Codex picks them up at its next
// thread (plan 0269, slice 1).

export const RENKU_PLUGIN_ID = 'renku@renku';
export const LOCAL_CONNECTION = 'renku';
export const RENKU_CLOUD_CONNECTION = 'renku-cloud';
const SIGNED_IN_STATUSES = ['o_auth', 'bearer_token'];

/** The Codex settings key of one connection's switch. */
export function connectionKeyPath(connection) {
  return `plugins.${RENKU_PLUGIN_ID}.mcp_servers.${connection}.enabled`;
}

/** Each connection's switch as Codex's `config/read` answer holds it: true, false, or null when not set. */
export function readConnectionSwitches(config) {
  const servers = config?.plugins?.[RENKU_PLUGIN_ID]?.mcp_servers ?? {};
  const value = (connection) => (typeof servers[connection]?.enabled === 'boolean' ? servers[connection].enabled : null);
  return { [LOCAL_CONNECTION]: value(LOCAL_CONNECTION), [RENKU_CLOUD_CONNECTION]: value(RENKU_CLOUD_CONNECTION) };
}

/** Whether `codex mcp list --json` shows a saved Renku Cloud sign-in. */
export function hasRenkuCloudSignIn(servers) {
  return SIGNED_IN_STATUSES.includes(servers.find((server) => server.name === RENKU_CLOUD_CONNECTION)?.auth_status);
}

/**
 * The switches setup writes: `renku` on, and `renku-cloud` off unless Codex
 * already holds a Renku Cloud sign-in. Only switches that aren't set yet, so
 * one the person or `renku cloud sign-in` set stays.
 */
export function setupConnectionWrites(switches, { cloudSignedIn }) {
  const writes = [];
  if (switches[LOCAL_CONNECTION] === null) writes.push({ connection: LOCAL_CONNECTION, enabled: true });
  if (switches[RENKU_CLOUD_CONNECTION] === null && !cloudSignedIn) writes.push({ connection: RENKU_CLOUD_CONNECTION, enabled: false });
  return writes;
}

/** Writes each switch through an open Codex app-server. */
export async function writeConnectionSwitches(server, writes) {
  for (const { connection, enabled } of writes) {
    await server.request('config/value/write', { keyPath: connectionKeyPath(connection), value: enabled, mergeStrategy: 'replace' });
  }
}

/** Setup's step after the Renku plugin is installed in Codex; answers the switches it wrote. */
export async function setUpCodexConnections({ openAppServer, listMcpServers }) {
  const cloudSignedIn = hasRenkuCloudSignIn(listMcpServers());
  const server = await openAppServer();
  try {
    const { config } = await server.request('config/read', { includeLayers: false });
    const writes = setupConnectionWrites(readConnectionSwitches(config), { cloudSignedIn });
    await writeConnectionSwitches(server, writes);
    return writes;
  } finally {
    await server.close();
  }
}
