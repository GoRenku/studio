// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { previsVideoChooserFixture } from '@/features/codex-previs-video/testing/previs-video-chooser-fixture';
import { connectPrevisVideoChooserApp, createPrevisVideoChooserApp, notifyPrevisVideoChoice } from './codex-previs-video';

const integration = vi.hoisted(() => ({
  app: { connect: vi.fn(), getHostContext: vi.fn(), addEventListener: vi.fn(), callServerTool: vi.fn() },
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
  integration.extensions.message = { send: vi.fn().mockResolvedValue({}) };
});

function sentText(): string {
  return integration.extensions.message!.send.mock.calls[0]![0].content[0].text;
}

describe('Codex previs video bridge', () => {
  it('opens the chooser inline only', async () => {
    createPrevisVideoChooserApp('Choose');
    expect(integration.App).toHaveBeenLastCalledWith(expect.anything(), { availableDisplayModes: ['inline'] }, { autoResize: true });
    integration.app.getHostContext.mockReturnValue({ displayMode: 'fullscreen' });
    await expect(connectPrevisVideoChooserApp(createPrevisVideoChooserApp('Choose'))).rejects.toMatchObject({ code: 'CODEX_PREVIS_VIDEO_UNSUPPORTED' });
    integration.app.getHostContext.mockReturnValue({ displayMode: 'inline' });
    await expect(connectPrevisVideoChooserApp(createPrevisVideoChooserApp('Choose'))).resolves.toBeUndefined();
  });

  it('posts the exact choice messages the agent consumes', async () => {
    const bridge = createPrevisVideoChooserApp('Choose');
    await notifyPrevisVideoChoice(bridge, previsVideoChooserFixture({ answer: { status: 'chosen', previsRevisionId: 'revision-2', coverageVideoId: 'coverage-loukas' } }));
    expect(sentText()).toBe('Previs video chosen · Revision 2 · Loukas close 24.0–30.0 s. Chooser chooser. Consume it with previs.video.consume once.');
    expect(integration.extensions.message!.send.mock.calls[0]![0]._meta).toEqual({ 'openai/message': { target: 'active', send: true } });

    integration.extensions.message!.send.mockClear();
    await notifyPrevisVideoChoice(bridge, previsVideoChooserFixture({ answer: { status: 'chosen', previsRevisionId: 'revision-1', coverageVideoId: null } }));
    expect(sentText()).toBe('Previs video chosen · Revision 1 · Edit. Chooser chooser. Consume it with previs.video.consume once.');

    integration.extensions.message!.send.mockClear();
    await notifyPrevisVideoChoice(bridge, previsVideoChooserFixture({ answer: { status: 'canceled' } }));
    expect(sentText()).toBe('Previs video choice canceled. Chooser chooser. Consume it with previs.video.consume once.');
  });
});
