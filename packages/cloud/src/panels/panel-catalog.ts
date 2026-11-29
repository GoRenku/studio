import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { Resource, ResourceTemplate, Tool } from '@modelcontextprotocol/sdk/types.js';
import { StructuredError } from '@gorenku/studio-diagnostics';
import { RENKU_CLOUD_MCP_SERVER } from '../agent-tools/mcp-server-info.js';
import { createCloudPanelServer, type CloudPanelServerParts } from './cloud-panel-server.js';

/** The Codex panels' tools and resources, as the panel server in every ProjectObject lists them. */
export interface PanelCatalog {
  tools: Tool[];
  resources: Resource[];
  resourceTemplates: ResourceTemplate[];
  toolNames: ReadonlySet<string>;
}

function listingOnly(): never {
  throw new StructuredError({
    code: 'CLOUD_PANEL_LISTING_ONLY',
    message: 'The front door only lists the Codex panels; a Project\'s object answers their tools and resources.',
  });
}

/** A listing reads no panel page, record, media or thumbnail, so the front door's copy of the server refuses each. */
const LISTING_PARTS: CloudPanelServerParts = {
  panelPages: { read: listingOnly },
  panelState: { records: () => ({ read: listingOnly, write: listingOnly }) },
  panelMediaDelivery: { resourceDomains: [], deliver: listingOnly },
  referenceThumbnails: { create: listingOnly },
};

async function listPanelCatalog(): Promise<PanelCatalog> {
  const server = createCloudPanelServer(LISTING_PARTS);
  const client = new Client(RENKU_CLOUD_MCP_SERVER);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  await client.connect(clientSide);
  try {
    const { tools } = await client.listTools();
    const { resources } = await client.listResources();
    const { resourceTemplates } = await client.listResourceTemplates();
    return { tools, resources, resourceTemplates, toolNames: new Set(tools.map((tool) => tool.name)) };
  } finally {
    await client.close();
  }
}

let catalog: Promise<PanelCatalog> | undefined;

/**
 * The panel catalog, listed once per isolate by the same panel server the
 * ProjectObjects run. Listing needs no Project, so an AI app that connects
 * before any Project is open still sees the panels. The catalog is part of
 * the deployed code, the same in every isolate of a version.
 */
export async function panelCatalog(): Promise<PanelCatalog> {
  if (!catalog) {
    catalog = listPanelCatalog();
    // A failed listing is not kept, so the next request lists again.
    catalog.catch(() => (catalog = undefined));
  }
  return await catalog;
}
