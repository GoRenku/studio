// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { connectCodexApp, createCodexApp, readCodexAppMedia } from './codex-app';

const integration = vi.hoisted(() => ({
  app: { connect: vi.fn(), getHostContext: vi.fn(), addEventListener: vi.fn(), requestDisplayMode: vi.fn(), readServerResource: vi.fn() },
  extensions: { message: undefined as { send: ReturnType<typeof vi.fn> } | undefined },
  App: vi.fn(),
}));

vi.mock('@modelcontextprotocol/ext-apps', () => ({
  App: integration.App,
  applyDocumentTheme: vi.fn(),
  applyHostStyleVariables: vi.fn(),
}));
vi.mock('@openai/mcp-extensions/app', () => ({
  OpenAIExtensions: vi.fn(function () { return integration.extensions; }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  integration.App.mockImplementation(function () { return integration.app; });
  integration.app.connect.mockResolvedValue(undefined);
  integration.app.getHostContext.mockReturnValue({ displayMode: 'inline', availableDisplayModes: ['inline'] });
  integration.extensions.message = { send: vi.fn() };
});

describe('Codex review display handshake', () => {
  it('advertises both supported modes and enables SDK size notifications', () => {
    createCodexApp('Review', ['inline', 'fullscreen']);
    expect(integration.App).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Review' }),
      { availableDisplayModes: ['inline', 'fullscreen'] },
      { autoResize: true }
    );
  });

  it.each(['inline', 'fullscreen'])('accepts the host-selected %s mode without requesting a different mode', async (mode) => {
    integration.app.getHostContext.mockReturnValue({ displayMode: mode, availableDisplayModes: [mode] });
    await expect(connectCodexApp(createCodexApp('Review', ['inline', 'fullscreen']), true)).resolves.toBe(mode);
    expect(integration.app.requestDisplayMode).not.toHaveBeenCalled();
  });

  it.each([undefined, 'pip'])('rejects an unsupported or missing mode (%s)', async (mode) => {
    integration.app.getHostContext.mockReturnValue({ displayMode: mode, availableDisplayModes: ['inline', 'fullscreen'] });
    await expect(connectCodexApp(createCodexApp('Review', ['inline', 'fullscreen']), true)).rejects.toMatchObject({ code: 'CODEX_REVIEW_UNSUPPORTED' });
    expect(integration.app.requestDisplayMode).not.toHaveBeenCalled();
  });

  it('requires conversation messaging in inline mode before enabling review interaction', async () => {
    integration.extensions.message = undefined;
    await expect(connectCodexApp(createCodexApp('Review', ['inline', 'fullscreen']), true)).rejects.toMatchObject({ code: 'CODEX_REVIEW_UNSUPPORTED' });
  });

  it('propagates a failed connection instead of guessing a display mode', async () => {
    integration.app.connect.mockRejectedValue(new Error('Host connection failed.'));
    await expect(connectCodexApp(createCodexApp('Review', ['inline', 'fullscreen']), true)).rejects.toThrow('Host connection failed.');
    expect(integration.app.getHostContext).not.toHaveBeenCalled();
  });
});

describe('Codex panel media', () => {
  it('returns inline bytes as a blob', async () => {
    integration.app.readServerResource.mockResolvedValue({ contents: [{ uri: 'renku-x://s/media/a', mimeType: 'image/png', blob: btoa('png') }] });
    const media = await readCodexAppMedia(createCodexApp('Panel', ['inline']), 'renku-x://s/media/a');
    expect(media.kind).toBe('bytes');
  });

  it('G1: returns a delivered link as it is, with when it expires', async () => {
    integration.app.readServerResource.mockResolvedValue({ contents: [{ uri: 'renku-x://s/media/v', mimeType: 'text/uri-list', text: 'https://links.renku.test/cloud/links/media/token', _meta: { 'renku/mediaMimeType': 'video/mp4', 'renku/mediaExpiresAt': '2026-11-12T13:00:00.000Z' } }] });
    await expect(readCodexAppMedia(createCodexApp('Panel', ['inline']), 'renku-x://s/media/v')).resolves.toEqual({ kind: 'link', url: 'https://links.renku.test/cloud/links/media/token', expiresAt: '2026-11-12T13:00:00.000Z' });
  });

  it.each([
    ['no expiry', { text: 'https://links.renku.test/cloud/links/media/token', _meta: { 'renku/mediaMimeType': 'image/png' } }],
    ['an unreadable expiry', { text: 'https://links.renku.test/cloud/links/media/token', _meta: { 'renku/mediaExpiresAt': 'soon' } }],
    ['a non-web address', { text: 'file:///Users/example/still.png', _meta: { 'renku/mediaExpiresAt': '2026-11-12T13:00:00.000Z' } }],
  ])('rejects a link with %s instead of showing it', async (_case, link) => {
    integration.app.readServerResource.mockResolvedValue({ contents: [{ uri: 'renku-x://s/media/i', mimeType: 'text/uri-list', ...link }] });
    await expect(readCodexAppMedia(createCodexApp('Panel', ['inline']), 'renku-x://s/media/i')).rejects.toMatchObject({ code: 'CODEX_MEDIA_LINK_INVALID' });
  });
});
