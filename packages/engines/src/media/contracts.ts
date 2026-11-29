import type { CostEstimate, CostQuote, RoutePrice } from '../pricing/contracts.js';

export type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue };

export interface LocalMediaFile {
  $file: string;
  mimeType?: string;
  reviewLabel?: string;
  promptMention?: string;
}

export interface ProviderRequest {
  model: string;
  input: JsonValue;
  /**
   * The review document's top-level prompt. When the request leaves out the
   * route's prompt field, the engine writes this prompt there; when both are
   * set they must be equal. Providers never receive it.
   */
  prompt?: string | null;
}

/**
 * The exact request a provider's own API or MCP server receives for one
 * review document. Its fields are the provider's own.
 */
export type NativeProviderRequest = { [key: string]: JsonValue };

export interface ProviderRecoveryRequest extends ProviderRequest {
  requestId: string;
}

export interface EngineLogger {
  debug?(message: string, details?: Record<string, JsonValue>): void;
  info?(message: string, details?: Record<string, JsonValue>): void;
  warn?(message: string, details?: Record<string, JsonValue>): void;
  error?(message: string, details?: Record<string, JsonValue>): void;
}

/**
 * What a provider's catalog reads and request checks receive: its schema,
 * prices, quotes and validation. They need no key; the key, when one is saved,
 * is sent only to catalog endpoints that the provider serves to key holders.
 */
export interface ProviderCatalogContext {
  credential?: string;
  metadataCache: ProviderMetadataCache;
  fetch: typeof globalThis.fetch;
  logger?: EngineLogger;
  clock?: () => Date;
  sleep?: (milliseconds: number, signal: AbortSignal) => Promise<void>;
  random?: () => number;
  signal: AbortSignal;
  requestTimeoutMs: number;
  operationTimeoutMs: number;
  /**
   * Set while estimating cost: cached provider metadata younger than
   * `maxAgeMs` is used as is, an older entry gets one refresh attempt, and a
   * failed refresh falls back to the cached copy. `failedRefreshes` holds the
   * entries whose refresh already failed in this estimate, so they are not
   * tried again.
   */
  cachedMetadataReuse?: { maxAgeMs: number; failedRefreshes: Set<string> };
}

/** What generation and recovery receive: they always run with the provider key. */
export interface ProviderExecutionContext extends ProviderCatalogContext {
  credential: string;
  outputDirectory: string;
}

/**
 * How Renku Cloud generates with a provider: through the provider's own MCP
 * server, connected in the person's AI app, or not at all.
 */
export type CloudGeneration = 'provider-mcp' | 'unavailable';

/** Who a registered provider is, without its methods. */
export interface MediaProviderDescription {
  id: string;
  label: string;
  cloudGeneration: CloudGeneration;
}

export interface MediaProvider {
  readonly id: string;
  /** The provider's name as people see it. */
  readonly label: string;
  readonly cloudGeneration: CloudGeneration;
  /** The provider's API price for a route, or null when the provider publishes none. */
  readPrice?(model: string, context: ProviderCatalogContext): Promise<RoutePrice | null>;
  /** The provider's quote for one native request, used when its price cannot be computed from the request. */
  quoteCost?(model: string, request: JsonValue, context: ProviderCatalogContext): Promise<CostQuote>;
  /** The route's input schema from the provider's own catalog. */
  readInputSchema?(
    model: string,
    context: ProviderCatalogContext,
  ): Promise<JsonValue>;
  validate(request: ProviderRequest, context: ProviderCatalogContext): Promise<void>;
  /** The field a route's prompt goes in, or null when the route has no prompt field. */
  promptField?(model: string): string | null;
  /**
   * The exact native request for a checked request whose media references
   * are already links the provider can fetch. `execute` sends the same request.
   */
  buildNativeRequest?(request: ProviderRequest): NativeProviderRequest;
  execute(
    request: ProviderRequest,
    context: ProviderExecutionContext,
  ): Promise<ProviderExecutionResult>;
  recover?(
    request: ProviderRecoveryRequest,
    context: ProviderExecutionContext,
  ): Promise<ProviderExecutionResult>;
}

export interface ProviderExecutionResult {
  provider: string;
  model: string;
  requestId?: string;
  artifacts: GeneratedMediaArtifact[];
  receipt?: JsonValue;
}

export interface MediaEngine {
  readonly providerIds: readonly string[];
  describeProvider(provider: string): MediaProviderDescription;
  /** The route's input schema: the recorded one when there is one, otherwise the provider's catalog. */
  readInputSchema(
    provider: string,
    model: string,
    context: ProviderCatalogContext,
  ): Promise<JsonValue>;
  /** Stores a route's input schema read through the provider's own tools. It never expires; recording again replaces it. */
  recordInputSchema(
    provider: string,
    model: string,
    schema: unknown,
    context: ProviderCatalogContext,
  ): Promise<JsonValue>;
  readRecordedInputSchema(
    provider: string,
    model: string,
    context: ProviderCatalogContext,
  ): Promise<JsonValue | null>;
  validate(
    provider: string,
    request: ProviderRequest,
    context: ProviderCatalogContext,
  ): Promise<void>;
  /**
   * The exact native request the provider receives for one request, after
   * the request is checked. Its media references must already be links.
   */
  buildNativeRequest(
    provider: string,
    request: ProviderRequest,
    context: ProviderCatalogContext,
  ): Promise<NativeProviderRequest>;
  execute(
    provider: string,
    request: ProviderRequest,
    context: ProviderExecutionContext,
  ): Promise<ProviderExecutionResult>;
  recover(
    provider: string,
    request: ProviderRecoveryRequest,
    context: ProviderExecutionContext,
  ): Promise<ProviderExecutionResult>;
  estimateCost(
    provider: string,
    request: ProviderRequest,
    context: ProviderCatalogContext,
  ): Promise<CostEstimate>;
  /**
   * One output of a route at its schema defaults, for comparing routes before a
   * request exists. `fields` set native fields over the defaults, such as an
   * output size.
   */
  estimateRouteDefaultsCost(
    provider: string,
    model: string,
    context: ProviderCatalogContext,
    fields?: Record<string, JsonValue>,
  ): Promise<CostEstimate>;
  /** The saved price estimates use for one route: a researched entry, else the provider API price. */
  readRoutePrice(
    provider: string,
    model: string,
    context: ProviderCatalogContext,
  ): Promise<RoutePrice | null>;
  recordRoutePrice(
    provider: string,
    model: string,
    price: unknown,
    context: ProviderCatalogContext,
  ): Promise<RoutePrice>;
}

export interface GeneratedMediaArtifact {
  path: string;
  mimeType: string;
  byteLength: number;
  providerOutput?: JsonValue;
}

export interface ProviderMetadataCache {
  read(key: ProviderMetadataCacheKey): Promise<CachedProviderMetadata | null>;
  write(
    key: ProviderMetadataCacheKey,
    entry: CachedProviderMetadata,
  ): Promise<void>;
  remove(key: ProviderMetadataCacheKey): Promise<void>;
}

export interface ProviderMetadataCacheKey {
  provider: string;
  model: string;
  url: string;
  contractVersion?: string;
}

export interface CachedProviderMetadata {
  body: JsonValue | string;
  contentType?: string;
  fetchedAt: string;
  expiresAt?: string;
  etag?: string;
  lastModified?: string;
  cacheControl?: string;
}
