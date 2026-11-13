// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RouteChooser as RouteChooserSession, RouteRespondInput } from '@gorenku/studio-codex/route-choice';
import { RouteChooser } from './route-chooser';

const integration = vi.hoisted(() => ({
  bridge: { app: { ontoolresult: undefined as ((result: object) => void) | undefined, onteardown: undefined as unknown, close: vi.fn() }, extensions: {} },
  chooser: undefined as unknown,
  connect: vi.fn(), respond: vi.fn(), notify: vi.fn(),
}));

vi.mock('@/services/codex-route-choice', () => ({
  createRouteChooserApp: () => integration.bridge,
  connectRouteChooserApp: integration.connect,
  respondToRouteChooser: integration.respond,
  notifyRouteChoice: integration.notify,
}));

beforeAll(() => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  HTMLElement.prototype.hasPointerCapture = vi.fn(() => false);
});

beforeEach(() => {
  vi.clearAllMocks();
  integration.connect.mockImplementation(async () => {
    integration.bridge.app.ontoolresult!({ content: [], structuredContent: { chooser: integration.chooser } });
  });
  integration.respond.mockImplementation(async (_bridge, input: RouteRespondInput) => ({ ...(integration.chooser as RouteChooserSession), revision: 2, answer: input.choice }));
  integration.notify.mockResolvedValue(undefined);
});

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

// Fictional providers and model families: the panel renders whatever the chooser lists.
function chooserFixture(overrides: Partial<RouteChooserSession> = {}): RouteChooserSession {
  return {
    choiceId: 'choice',
    revision: 1,
    generationType: 'imageEdit',
    generationTypeLabel: 'Image Editing',
    purpose: 'image.edit',
    providers: [
      { provider: 'acme-cloud', label: 'Acme Cloud', available: true, reason: 'key-saved', models: [
        { key: 'acme-retouch', name: 'Acme Retouch', recommended: true },
        { key: 'acme-restyle', name: 'Acme Restyle', recommended: false },
      ] },
      { provider: 'acme-locked', label: 'Acme Locked', available: false, reason: 'key-missing', models: [{ key: 'acme-retouch', name: 'Acme Retouch', recommended: false }] },
      { provider: 'acme-host', label: 'Acme Host', available: true, reason: 'built-in', models: [{ key: 'acme-host-edit', name: 'Acme Host Edit', recommended: true }] },
    ],
    preselected: { provider: 'acme-cloud', model: 'acme-retouch' },
    chooseRouteBeforeGenerating: true,
    answer: null,
    ...overrides,
  };
}

async function openChooser(overrides: Partial<RouteChooserSession> = {}) {
  integration.chooser = chooserFixture(overrides);
  render(<RouteChooser />);
  await screen.findByRole('heading', { name: 'Choose provider and model' });
}

describe('Route Chooser', () => {
  it('preselects the Project\'s saved choice and marks providers without a key', async () => {
    await openChooser();
    expect(screen.getByText('Image Editing')).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Provider' }).textContent).toContain('Acme Cloud');
    expect(screen.getByRole('combobox', { name: 'Model' }).textContent).toContain('Acme Retouch · Recommended');
    fireEvent.click(screen.getByRole('combobox', { name: 'Provider' }));
    expect(screen.getByRole('option', { name: 'Acme Locked (API key missing)' }).getAttribute('data-disabled')).not.toBeNull();
    expect(screen.queryByText(/\$/)).toBeNull();
  });

  it('J3: in Renku Cloud marks providers reached through the AI app and the ones the cloud does not offer', async () => {
    await openChooser({
      providers: [
        { provider: 'acme-mcp', label: 'Acme MCP', available: true, reason: 'through-ai-app', models: [{ key: 'acme-retouch', name: 'Acme Retouch', recommended: true }] },
        { provider: 'acme-desk', label: 'Acme Desk', available: false, reason: 'not-in-cloud', models: [{ key: 'acme-retouch', name: 'Acme Retouch', recommended: false }] },
      ],
      preselected: { provider: 'acme-mcp', model: 'acme-retouch' },
    });
    fireEvent.click(screen.getByRole('combobox', { name: 'Provider' }));
    expect(screen.getByRole('option', { name: 'Acme MCP (through your AI app)' }).getAttribute('data-disabled')).toBeNull();
    expect(screen.getByRole('option', { name: 'Acme Desk (not available in Renku Cloud)' }).getAttribute('data-disabled')).not.toBeNull();
    expect(screen.queryByText(/API key/)).toBeNull();
  });

  it('continues with the preselected choice and leaves generation type settings alone', async () => {
    await openChooser();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Continue' })); });
    expect(integration.respond).toHaveBeenCalledWith(integration.bridge, {
      choiceId: 'choice',
      choice: { kind: 'chosen', provider: 'acme-cloud', model: 'acme-retouch' },
      saveAsProjectDefault: false,
      chooseRouteBeforeGenerating: true,
    });
    expect(integration.notify.mock.calls[0]![2]).toBe('Acme Retouch on Acme Cloud');
    expect(screen.getByText('Chosen for Image Editing')).toBeTruthy();
  });

  it('switches provider to its recommended model and applies both toggles on Continue', async () => {
    await openChooser();
    fireEvent.click(screen.getByRole('combobox', { name: 'Provider' }));
    fireEvent.click(screen.getByRole('option', { name: 'Acme Host' }));
    expect(screen.getByRole('combobox', { name: 'Model' }).textContent).toContain('Acme Host Edit');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Save as Project default for Image Editing' }));
    fireEvent.click(screen.getByRole('checkbox', { name: "Don't ask which provider and model again for Image Editing" }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Continue' })); });
    expect(integration.respond).toHaveBeenCalledWith(integration.bridge, {
      choiceId: 'choice',
      choice: { kind: 'chosen', provider: 'acme-host', model: 'acme-host-edit' },
      saveAsProjectDefault: true,
      chooseRouteBeforeGenerating: false,
    });
  });

  it('starts with "Don\'t ask again" ticked when the generation type no longer asks', async () => {
    await openChooser({ chooseRouteBeforeGenerating: false });
    expect(screen.getByRole('checkbox', { name: "Don't ask which provider and model again for Image Editing" }).getAttribute('data-state')).toBe('checked');
  });

  it('asks for a provider and model when nothing is suggested or saved', async () => {
    await openChooser({ preselected: null });
    expect(screen.getByRole('combobox', { name: 'Provider' }).textContent).toBe('Choose a provider');
    expect(screen.getByRole('button', { name: 'Continue' })).toHaveProperty('disabled', true);
    expect(screen.queryByText('No provider with a saved API key offers a model for Image Editing.')).toBeNull();
    fireEvent.click(screen.getByRole('combobox', { name: 'Provider' }));
    fireEvent.click(screen.getByRole('option', { name: 'Acme Cloud' }));
    expect(screen.getByRole('combobox', { name: 'Model' }).textContent).toContain('Acme Retouch · Recommended');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Continue' })); });
    expect(integration.respond.mock.calls[0]![1]).toMatchObject({ choice: { kind: 'chosen', provider: 'acme-cloud', model: 'acme-retouch' } });
  });

  it('cancels and disables Continue when nothing is available', async () => {
    await openChooser({
      providers: [{ provider: 'acme-locked', label: 'Acme Locked', available: false, reason: 'key-missing', models: [{ key: 'acme-retouch', name: 'Acme Retouch', recommended: false }] }],
      preselected: null,
    });
    expect(screen.getByText('No provider with a saved API key offers a model for Image Editing.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Continue' })).toHaveProperty('disabled', true);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Cancel' })); });
    expect(integration.respond.mock.calls[0]![1]).toMatchObject({ choice: { kind: 'canceled' } });
    expect(screen.getByText('Provider and model choice canceled.')).toBeTruthy();
  });
});
