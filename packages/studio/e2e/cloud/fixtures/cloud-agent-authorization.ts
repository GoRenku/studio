import { auth, type OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js';
import type { OAuthClientInformationMixed, OAuthClientMetadata, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js';
import type { Page } from '@playwright/test';
import { CLOUD_E2E_ORIGIN, type CloudE2eAccount } from './cloud-e2e-environment';
import { completeAuthKitSignIn } from './cloud-sign-in';

/** The front door's MCP resource, which AuthKit tokens for AI apps are issued for. */
export const CLOUD_MCP_URL = new URL('/mcp', CLOUD_E2E_ORIGIN);

/**
 * Where AuthKit sends the AI app's authorization code. Nothing listens
 * there: Playwright answers the browser's request and the suite reads the
 * code from its address, as an AI app's local callback does.
 */
const AGENT_REDIRECT_URL = 'http://localhost:47615/callback';

/**
 * The suite's AI app sign-in, kept in memory only: the client AuthKit
 * registered for it, and its access and refresh tokens for the front door's
 * /mcp resource. The MCP transport reads the tokens from here and refreshes
 * them when the front door answers 401.
 */
export class CloudAgentAuthorization implements OAuthClientProvider {
  private registeredClient: OAuthClientInformationMixed | undefined;
  private savedTokens: OAuthTokens | undefined;
  private savedCodeVerifier: string | undefined;
  private pendingAuthorizationUrl: URL | undefined;

  get redirectUrl(): string {
    return AGENT_REDIRECT_URL;
  }

  get clientMetadata(): OAuthClientMetadata {
    return {
      client_name: 'Renku Cloud end-to-end suite',
      redirect_uris: [AGENT_REDIRECT_URL],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    };
  }

  clientInformation(): OAuthClientInformationMixed | undefined {
    return this.registeredClient;
  }

  saveClientInformation(client: OAuthClientInformationMixed): void {
    this.registeredClient = client;
  }

  tokens(): OAuthTokens | undefined {
    return this.savedTokens;
  }

  saveTokens(tokens: OAuthTokens): void {
    this.savedTokens = tokens;
  }

  redirectToAuthorization(authorizationUrl: URL): void {
    this.pendingAuthorizationUrl = authorizationUrl;
  }

  saveCodeVerifier(codeVerifier: string): void {
    this.savedCodeVerifier = codeVerifier;
  }

  codeVerifier(): string {
    if (!this.savedCodeVerifier) {
      throw new Error('The AI app sign-in has no PKCE code verifier: authorization never started.');
    }
    return this.savedCodeVerifier;
  }

  takeAuthorizationUrl(): URL {
    const url = this.pendingAuthorizationUrl;
    if (!url) {
      throw new Error('AuthKit did not ask the AI app to authorize in the browser.');
    }
    this.pendingAuthorizationUrl = undefined;
    return url;
  }
}

/**
 * Signs the suite's AI app in the way Codex or Claude Code signs in to
 * Renku Cloud: the front door's protected-resource metadata names AuthKit,
 * the app registers itself, the person approves it in the browser (already
 * signed in to AuthKit, so usually only consent is left), and the code is
 * exchanged for tokens whose audience is the front door's /mcp.
 */
export async function authorizeCloudAgent(page: Page, account: CloudE2eAccount): Promise<CloudAgentAuthorization> {
  const authorization = new CloudAgentAuthorization();
  if ((await auth(authorization, { serverUrl: CLOUD_MCP_URL })) !== 'REDIRECT') {
    throw new Error('AuthKit authorized the AI app without asking the browser, which a new client cannot be.');
  }
  const isCallback = (url: URL) => url.href.startsWith(AGENT_REDIRECT_URL);
  await page.route(isCallback, (route) => route.fulfill({ status: 200, contentType: 'text/plain', body: 'The AI app is signed in to Renku Cloud.' }));
  await page.goto(authorization.takeAuthorizationUrl().href);
  await completeAuthKitSignIn(page, account, isCallback);
  const callback = new URL(page.url());
  const code = callback.searchParams.get('code');
  if (!code) {
    throw new Error(`AuthKit returned no authorization code: ${callback.searchParams.get('error') ?? 'no error'} ${callback.searchParams.get('error_description') ?? ''}`);
  }
  if ((await auth(authorization, { serverUrl: CLOUD_MCP_URL, authorizationCode: code })) !== 'AUTHORIZED') {
    throw new Error('AuthKit did not exchange the authorization code for tokens.');
  }
  return authorization;
}
