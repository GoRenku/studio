import fs from 'node:fs/promises';
import { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { ErrorCode, McpError, type ReadResourceResult } from '@modelcontextprotocol/sdk/types.js';
import { RESOURCE_MIME_TYPE, registerAppResource, registerAppTool } from '@modelcontextprotocol/ext-apps/server';
import { OpenAIExtensions, type OpenAIUiResourceMetadata } from '@openai/mcp-extensions/server';
import { readRenkuConfig, type ProviderAvailabilityReader, type ProviderCatalog } from '@gorenku/studio-core/server';
import { generationReviewConsumeSchema, generationReviewEstimateSchema, generationReviewInputSchema, generationReviewResponseSchema } from './generation-review-schemas.js';
import { estimateReviewDraft, type GenerationCostEstimator } from './generation-review-estimate.js';
import { generationReviewResult, openGenerationReview } from './generation-review.js';
import { GenerationReviewState } from './generation-review-state.js';
import { consumeGenerationReview, respondToGenerationReview } from './generation-review-responses.js';
import { readGenerationReference } from './generation-reference-resources.js';
import { integrationErrorResult } from './diagnostics.js';
import { assertGenerationReviewCapability, readGenerationReviewCapabilities } from './generation-review-capabilities.js';
import { registerCastingBoard } from './casting-board/index.js';
import { registerCastingRound } from './casting-round/index.js';
import { registerCastingWardrobe } from './casting-wardrobe/index.js';
import { registerDialogueDirection } from './dialogue-direction/index.js';
import { registerImageEdit } from './image-edit/index.js';
import { registerPrevisVideo } from './previs-video/index.js';
import type { PanelMediaDelivery } from './panel-sessions/media-delivery.js';
import { registerRouteChoice } from './route-choice/index.js';
import type { PanelStateStorage } from './panel-sessions/panel-state-storage.js';

export interface CodexServerOptions {
  version: string;
  generationReviewHtml: string;
  dialogueDirectionHtml: string;
  imageEditHtml: string;
  imageEditTargetChooserHtml: string;
  previsVideoChooserHtml: string;
  routeChooserHtml: string;
  castingRoundHtml: string;
  castingBoardHtml: string;
  castingWardrobeHtml: string;
  /** Injected by the CLI composition root; Codex never imports Engines. */
  costEstimator: GenerationCostEstimator;
  /** The edition's provider availability, from the CLI composition root. */
  providerAvailability: ProviderAvailabilityReader;
  /** The runtime's providers, from the CLI composition root. */
  providerCatalog: ProviderCatalog;
  /** Where panel and review records live as files; they expire after a day without use. */
  panelState: PanelStateStorage;
  /** How panel media reaches panels: bytes locally, links where the runtime provides them. */
  panelMediaDelivery: PanelMediaDelivery;
  homeDir?: string;
}

const REVIEW_URI = 'ui://renku/generation-review';

export function createCodexServer(options: CodexServerOptions): McpServer {
  const server = new McpServer({ name: 'renku', version: options.version });
  new OpenAIExtensions(server);
  const state = new GenerationReviewState(options.panelState);
  const panels = { panelState: options.panelState, mediaDelivery: options.panelMediaDelivery, providerCatalog: options.providerCatalog, homeDir: options.homeDir };
  registerHtmlResource(server, REVIEW_URI, 'Generation review', options.generationReviewHtml, { connectDomains: ['blob:'], resourceDomains: ['blob:', ...options.panelMediaDelivery.resourceDomains] }, options.homeDir);
  registerReviewTools(server, state, options.costEstimator, options.providerCatalog, options.homeDir);
  registerReviewResources(server, state, options.panelMediaDelivery, options.homeDir);
  registerDialogueDirection(server, { html: options.dialogueDirectionHtml, ...panels });
  registerImageEdit(server, { editHtml: options.imageEditHtml, targetChooserHtml: options.imageEditTargetChooserHtml, ...panels });
  registerPrevisVideo(server, { chooserHtml: options.previsVideoChooserHtml, ...panels });
  registerRouteChoice(server, { html: options.routeChooserHtml, providerAvailability: options.providerAvailability, ...panels });
  registerCastingRound(server, { html: options.castingRoundHtml, costEstimator: options.costEstimator, providerAvailability: options.providerAvailability, ...panels });
  registerCastingBoard(server, { html: options.castingBoardHtml, ...panels });
  registerCastingWardrobe(server, { html: options.castingWardrobeHtml, ...panels });
  return server;
}

export async function startCodexServer(options: CodexServerOptions): Promise<void> {
  await createCodexServer(options).connect(new StdioServerTransport());
}

function registerReviewTools(server: McpServer, state: GenerationReviewState, estimator: GenerationCostEstimator, providerCatalog: ProviderCatalog, homeDir?: string): void {
  server.registerTool('generation.review.capabilities', {
    title: 'Generation review capabilities', inputSchema: {},
    description: 'Read this connection\'s initialized MCP client identity and advertised Codex review support. Advertisement is not confirmation that a review rendered; the app must still verify inline/fullscreen display and conversation messaging. Use Studio Preview for unsupported or non-Codex hosts.',
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, () => {
    const capabilities = readGenerationReviewCapabilities(server);
    return { content: [{ type: 'text', text: JSON.stringify(capabilities) }], structuredContent: { ...capabilities } };
  });
  registerAppTool(server, 'generation.review', {
    title: 'Generation review', inputSchema: generationReviewInputSchema,
    description: 'Open or refresh the combined generation review panel. Return immediately, end the turn, and wait for its submitted action. This tool never executes generation.',
    annotations: { readOnlyHint: true, openWorldHint: false },
    _meta: { ui: { resourceUri: REVIEW_URI, visibility: ['model'] } },
  }, (input) => guardedResult(async () => {
    assertGenerationReviewCapability(server);
    return generationReviewResult(await openGenerationReview(state, input, estimator, providerCatalog, homeDir));
  }));
  registerAppTool(server, 'generation.review.respond', {
    title: 'Respond to generation review', inputSchema: generationReviewResponseSchema,
    _meta: { ui: { resourceUri: REVIEW_URI, visibility: ['app'] } },
    annotations: { openWorldHint: false, destructiveHint: false },
  }, (input) => guardedResult(async () => ({ content: [], structuredContent: { ...(await respondToGenerationReview(state, input, providerCatalog, homeDir)) } })));
  registerAppTool(server, 'generation.review.estimate', {
    title: 'Estimate edited generation settings', inputSchema: generationReviewEstimateSchema,
    _meta: { ui: { resourceUri: REVIEW_URI, visibility: ['app'] } },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, (input) => guardedResult(async () => ({ content: [], structuredContent: { estimate: await estimateReviewDraft(state, input, estimator, providerCatalog, homeDir) } })));
  registerAppTool(server, 'generation.review.consume', {
    title: 'Consume generation review action', inputSchema: generationReviewConsumeSchema,
    description: 'Consume the exact panel action once. alreadyConsumed authorizes no repeated execution. Continue generation through the existing Skill and CLI only after consuming a submit action.',
    _meta: { ui: { visibility: ['model'] } },
    annotations: { openWorldHint: false, destructiveHint: false },
  }, (input) => guardedResult(async () => ({ content: [], structuredContent: { ...(await consumeGenerationReview(state, input, providerCatalog, homeDir)) } })));
}

function registerReviewResources(server: McpServer, state: GenerationReviewState, delivery: PanelMediaDelivery, homeDir?: string): void {
  server.registerResource('Review state', new ResourceTemplate('renku-review://{reviewId}', { list: undefined }), { mimeType: 'application/json' }, (uri, variables) => guardedResource(async () => ({
    contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(state.read(String(variables.reviewId))) }],
  })));
  server.registerResource('Review reference', new ResourceTemplate('renku-reference://{reviewId}/{referenceId}', { list: undefined }), {}, (uri) => guardedResource(() => readGenerationReference(state, uri.href, delivery, homeDir)));
  server.registerResource('Review thumbnail', new ResourceTemplate('renku-reference://{reviewId}/{referenceId}/thumbnail', { list: undefined }), { mimeType: 'image/webp' }, (uri) => guardedResource(() => readGenerationReference(state, uri.href, delivery, homeDir)));
}

function registerHtmlResource(server: McpServer, uri: string, title: string, file: string, csp: { connectDomains: string[]; resourceDomains: string[] }, homeDir?: string): void {
  registerAppResource(server, title, uri, {}, () => guardedResource(async () => {
    const config = await readRenkuConfig({ homeDir });
    const displayMetadata = { preferredDisplayMode: config.codexGenerationReviewDisplayMode, availableDisplayModes: ['inline', 'fullscreen'] } satisfies OpenAIUiResourceMetadata;
    return {
      contents: [{ uri, mimeType: RESOURCE_MIME_TYPE, text: await fs.readFile(file, 'utf8'), _meta: { 'openai/ui': displayMetadata, ui: { csp } } }],
    };
  }));
}

async function guardedResource(operation: () => Promise<ReadResourceResult>): Promise<ReadResourceResult> {
  try {
    return await operation();
  } catch (error) {
    const failure = integrationErrorResult(error);
    throw new McpError(ErrorCode.InternalError, failure.content[0]!.text, failure.structuredContent);
  }
}

async function guardedResult(operation: () => Promise<import('@modelcontextprotocol/sdk/types.js').CallToolResult>) {
  try {
    return await operation();
  } catch (error) {
    return integrationErrorResult(error);
  }
}
