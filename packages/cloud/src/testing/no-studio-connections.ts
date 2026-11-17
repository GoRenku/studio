import type { StudioConnectionSockets } from '../account-state/studio-connection-sockets.js';

/** Account state for a test where no Studio tab is connected. */
export const noStudioConnections: StudioConnectionSockets = {
  broadcast: () => {},
  socketsOf: () => [],
};
