// @vitest-environment jsdom
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DefaultModelListResource, ProjectSettingsDocument, ProviderAvailability } from '@gorenku/studio-core/client';
import { ProjectSettingsFields } from './project-settings-fields';

beforeAll(() => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  delete window.__RENKU_STUDIO_BOOTSTRAP__;
});

describe('ProjectSettingsFields', () => {
  it('offers each generation type the keyed providers that make its media, with Image-only Codex and no model-only provider', () => {
    const onRefreshProviders = vi.fn();
    render(<ProjectSettingsFields settings={settings()} onChange={() => undefined} providers={providers()} providersLoading={false} onRefreshProviders={onRefreshProviders} defaultModels={null} />);
    expect(screen.getByRole('button', { name: 'Generation' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Image Generation' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Video Generation' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Audio Generation' })).toBeTruthy();
    expect(screen.getByText('Codex (built-in)')).toBeTruthy();
    expect(screen.getByText('Vandelay')).toBeTruthy();
    expect((screen.getByRole('switch', {
      name: 'Enable prompt expansion at the provider level when available for a model',
    }) as HTMLButtonElement).getAttribute('data-state')).toBe('checked');
    const providerSelects = screen.getAllByRole('combobox', { name: 'Provider' });
    fireEvent.click(providerSelects[0]!);
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['Codex (built-in)', 'Acme', 'Initech']);
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(providerSelects[1]!);
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['Codex (built-in)', 'Acme', 'Initech']);
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(providerSelects[2]!);
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['Acme', 'Initech']);
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(providerSelects[3]!);
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['Acme', 'Vandelay']);
    expect(screen.queryByRole('option', { name: 'Globex' })).toBeNull();
    expect(onRefreshProviders).toHaveBeenCalledTimes(4);
  });

  it('keeps an unkeyed saved provider without offering it as a choice', () => {
    const value = settings();
    value.generation.audio.provider = 'hooli';
    render(<ProjectSettingsFields settings={value} onChange={() => undefined} providers={providers()} providersLoading={false} onRefreshProviders={() => undefined} defaultModels={null} />);
    expect(screen.getByText('Hooli (API key missing)')).toBeTruthy();
    expect(screen.getByText('This provider has no saved API key.')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('combobox', { name: 'Provider' })[3]!);
    expect(screen.queryByRole('option', { name: 'Hooli' })).toBeNull();
  });

  it('keeps a keyed provider saved for media it does not make without claiming its key is missing', () => {
    const value = settings();
    value.generation.image.provider = 'vandelay';
    value.generation.video.provider = 'globex';
    render(<ProjectSettingsFields settings={value} onChange={() => undefined} providers={providers()} providersLoading={false} onRefreshProviders={() => undefined} defaultModels={null} />);
    expect(screen.getByText('Vandelay (unavailable here)')).toBeTruthy();
    expect(screen.getByText('Globex (unavailable here)')).toBeTruthy();
    expect(screen.getAllByText('This provider is not available for this setting.')).toHaveLength(2);
    expect(screen.queryByText('This provider has no saved API key.')).toBeNull();
  });

  it('leaves Video unavailable when an audio-only provider is the only configured provider', () => {
    const keyedAudio = providers().map((provider) => keyed(provider, provider.provider === 'vandelay'));
    render(<ProjectSettingsFields settings={settings()} onChange={() => undefined} providers={keyedAudio} providersLoading={false} onRefreshProviders={() => undefined} defaultModels={null} />);
    const providerSelects = screen.getAllByRole('combobox', { name: 'Provider' });
    expect(providerSelects[2]).toHaveProperty('disabled', true);
    expect(providerSelects[3]).toHaveProperty('disabled', false);
    expect(screen.getByText('No providers available')).toBeTruthy();
    expect(screen.queryByText('No API keys added')).toBeNull();
  });

  it('shows no external choices without saved keys while keeping Codex', () => {
    const onChange = vi.fn();
    render(<ProjectSettingsFields settings={settings()} onChange={onChange} providers={providers().map((provider) => keyed(provider, false))} providersLoading={false} onRefreshProviders={() => undefined} defaultModels={null} />);
    expect(screen.getByRole('region', { name: 'Provider API key setup' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Add API keys' })).toHaveLength(1);
    expect(screen.getAllByText('No API keys added')).toHaveLength(2);
    const providerSelects = screen.getAllByRole('combobox', { name: 'Provider' });
    expect(providerSelects[2]).toHaveProperty('disabled', true);
    expect(providerSelects[3]).toHaveProperty('disabled', true);
    expect(screen.getAllByRole('switch', { name: 'Ask Before Generating' })[1]).toHaveProperty('disabled', false);
    fireEvent.click(screen.getAllByRole('combobox', { name: 'Provider' })[0]!);
    expect(screen.getByRole('option', { name: 'Codex (built-in)' })).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(screen.getAllByRole('combobox', { name: 'Provider' })[2]!);
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('anchors and focuses an open menu while provider choices are refreshing', async () => {
    render(<ProjectSettingsFields settings={settings()} onChange={() => undefined} providers={providers()} providersLoading onRefreshProviders={() => undefined} defaultModels={null} />);
    expect(screen.queryByRole('region', { name: 'Provider API key setup' })).toBeNull();
    const trigger = screen.getAllByRole('combobox', { name: 'Provider' })[2]!;
    trigger.focus();
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    const menu = await screen.findByRole('listbox');
    await waitFor(() => expect(document.activeElement).toBe(menu));
    expect(menu.closest('[data-radix-popper-content-wrapper]')).toBeTruthy();
    expect(menu.getAttribute('data-side')).toBe('bottom');
    fireEvent.keyDown(menu, { key: 'Escape' });
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it('shows four generation types with Image Editing, route choice, and no preview toggle', () => {
    const onChange = vi.fn();
    render(<ProjectSettingsFields settings={settings()} onChange={onChange} providers={providers()} providersLoading={false} onRefreshProviders={() => undefined} defaultModels={null} />);
    expect(screen.getByRole('button', { name: 'Image Editing' })).toBeTruthy();
    expect(screen.getAllByRole('combobox', { name: 'Provider' })).toHaveLength(4);
    expect(screen.getAllByRole('combobox', { name: 'Model' })).toHaveLength(4);
    expect(screen.queryByText('Show Generation Previews')).toBeNull();
    const chooseSwitches = screen.getAllByRole('switch', { name: 'Choose Provider and Model Each Time' });
    expect(chooseSwitches).toHaveLength(4);
    fireEvent.click(chooseSwitches[1]!);
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({
      generation: expect.objectContaining({
        imageEdit: expect.objectContaining({ chooseRouteBeforeGenerating: false }),
        image: expect.objectContaining({ chooseRouteBeforeGenerating: true }),
      }),
    }));
  });

  it('shows Not chosen and keeps route choice on while a generation type has no provider', () => {
    const onChange = vi.fn();
    const value = settings();
    value.generation.video.provider = null;
    render(<ProjectSettingsFields settings={value} onChange={onChange} providers={providers()} providersLoading={false} onRefreshProviders={() => undefined} defaultModels={defaultModels()} />);
    expect(screen.getAllByRole('combobox', { name: 'Provider' })[2]!.textContent).toBe('Not chosen');
    const model = screen.getAllByRole('combobox', { name: 'Model' })[2]!;
    expect(model).toHaveProperty('disabled', true);
    expect(model.textContent).toBe('Choose a provider first');
    const chooseRoute = screen.getAllByRole('switch', { name: 'Choose Provider and Model Each Time' })[2]!;
    expect(chooseRoute).toHaveProperty('disabled', true);
    expect(chooseRoute.getAttribute('data-state')).toBe('checked');
    expect(document.getElementById(chooseRoute.getAttribute('aria-describedby')!)?.textContent).toBe('Stays on until a provider is chosen.');
    fireEvent.click(chooseRoute);
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getAllByRole('switch', { name: 'Choose Provider and Model Each Time' })[1]).toHaveProperty('disabled', false);
  });

  it('sets the casting candidate and character sheet detail levels', async () => {
    const onChange = vi.fn();
    render(<ProjectSettingsFields settings={settings()} onChange={onChange} providers={providers()} providersLoading={false} onRefreshProviders={() => undefined} defaultModels={null} />);
    expect(screen.getByRole('combobox', { name: 'Candidate detail' }).textContent).toBe('Lowest');
    expect(screen.getByRole('combobox', { name: 'Character sheet detail' }).textContent).toBe('Highest');
    const trigger = screen.getByRole('combobox', { name: 'Candidate detail' });
    trigger.focus();
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    fireEvent.click(await screen.findByRole('option', { name: 'Mid' }));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ casting: { candidateRoutes: [], characterSheetRoutes: [], candidateDetail: 'mid', characterSheetDetail: 'highest' } }));
  });

  it('disables the model select when no models are available', () => {
    render(<ProjectSettingsFields settings={settings()} onChange={() => undefined} providers={providers()} providersLoading={false} onRefreshProviders={() => undefined} defaultModels={{ state: 'notLinked' }} />);
    const model = screen.getAllByRole('combobox', { name: 'Model' })[1]!;
    expect(model).toHaveProperty('disabled', true);
    expect(model.textContent).toContain('No models available');
  });

  it('lists the families for the selected provider and saves a chosen model by key and name', () => {
    const onChange = vi.fn();
    render(<ProjectSettingsFields settings={settings()} onChange={onChange} providers={providers()} providersLoading={false} onRefreshProviders={() => undefined} defaultModels={defaultModels()} />);
    const model = screen.getAllByRole('combobox', { name: 'Model' })[1]!;
    expect(model.textContent).toContain('Fictional Edit');
    fireEvent.click(model);
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Fictional Edit',
      'Fictional Edit Plus',
    ]);
    fireEvent.click(screen.getByRole('option', { name: 'Fictional Edit Plus' }));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({
      generation: expect.objectContaining({
        imageEdit: expect.objectContaining({ model: { key: 'fictional-edit-plus', name: 'Fictional Edit Plus' } }),
      }),
    }));
  });

  it('keeps a saved model that is no longer listed and clears the model when the provider changes', () => {
    const onChange = vi.fn();
    const value = settings();
    value.generation.imageEdit.model = { key: 'retired-edit', name: 'Retired Edit' };
    render(<ProjectSettingsFields settings={value} onChange={onChange} providers={providers()} providersLoading={false} onRefreshProviders={() => undefined} defaultModels={defaultModels()} />);
    expect(screen.getByText('Retired Edit (not in current Renku skills)')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('combobox', { name: 'Provider' })[1]!);
    fireEvent.click(screen.getByRole('option', { name: 'Initech' }));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({
      generation: expect.objectContaining({
        imageEdit: expect.objectContaining({ provider: 'initech', model: null }),
      }),
    }));
  });

  it('retains the configured maximum when concurrency is switched off', () => {
    const onChange = vi.fn();
    const value = settings();
    value.generation.video.runGenerationsConcurrently = true;
    value.generation.video.maxConcurrentGenerations = 3;
    render(<ProjectSettingsFields settings={value} onChange={onChange} providers={providers()} providersLoading={false} onRefreshProviders={() => undefined} defaultModels={null} />);
    fireEvent.click(screen.getAllByRole('switch', { name: 'Run Generations Concurrently' })[2]!);
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({
      generation: expect.objectContaining({
        video: expect.objectContaining({ runGenerationsConcurrently: false, maxConcurrentGenerations: 3 }),
      }),
    }));
  });
});

describe('ProjectSettingsFields in Renku Cloud', () => {
  // Fictional providers: the generation types show whatever the cloud's provider availability answers.
  const cloudProviders: ProviderAvailability[] = [
    { provider: 'acme-mcp', label: 'Acme MCP', mediaKinds: ['image', 'video', 'audio'], available: true, reason: 'through-ai-app' },
    { provider: 'acme-desk', label: 'Acme Desk', mediaKinds: ['image', 'video', 'audio'], available: false, reason: 'not-in-cloud' },
  ];

  function renderCloud(value = settings()) {
    window.__RENKU_STUDIO_BOOTSTRAP__ = { edition: 'cloud' };
    render(<ProjectSettingsFields settings={value} onChange={() => undefined} providers={cloudProviders} providersLoading={false} onRefreshProviders={() => undefined} defaultModels={null} />);
  }

  it('J3: lists each provider with its reason, offers only the ones the AI app reaches, and asks for no keys', () => {
    const value = settings();
    value.generation.video.provider = 'acme-mcp';
    renderCloud(value);

    expect(screen.queryByRole('region', { name: 'Provider API key setup' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add API keys' })).toBeNull();
    expect(screen.queryByText(/API key missing|no saved API key|API keys added/)).toBeNull();
    const video = screen.getAllByRole('combobox', { name: 'Provider' })[2]!;
    expect(video.textContent).toBe('Acme MCP (through your AI app)');
    fireEvent.click(video);
    expect(screen.getByRole('option', { name: 'Acme MCP (through your AI app)' }).getAttribute('data-disabled')).toBeNull();
    expect(screen.getByRole('option', { name: 'Acme Desk (not available in Renku Cloud)' }).getAttribute('data-disabled')).not.toBeNull();
  });

  it('J3: says why a saved provider the cloud does not offer cannot generate, without offering keys', () => {
    const value = settings();
    value.generation.video.provider = 'acme-desk';
    renderCloud(value);

    expect(screen.getByText('Acme Desk (not available in Renku Cloud)')).toBeTruthy();
    expect(screen.getByText('This provider is not available in Renku Cloud.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add API keys' })).toBeNull();
  });
});

function defaultModels(): DefaultModelListResource {
  return {
    state: 'linked',
    file: '/fictional/skills/media-producer/references/default-models.json',
    generationTypes: {
      image: [],
      imageEdit: [
        { model: 'fictional-edit', name: 'Fictional Edit', providers: [{ provider: 'acme', route: 'route/fictional-edit' }], recommendedFor: ['acme'] },
        { model: 'fictional-edit-plus', name: 'Fictional Edit Plus', providers: [{ provider: 'acme', route: 'route/fictional-edit-plus' }, { provider: 'initech', route: 'route/fictional-edit-plus' }], recommendedFor: [] },
        { model: 'fictional-host-edit', name: 'Fictional Host Edit', providers: [{ provider: 'codex', route: 'route/fictional-host-edit' }], recommendedFor: ['codex'] },
      ],
      video: [],
      audio: [],
    },
  };
}

function providers(): ProviderAvailability[] {
  return [
    keyed({ provider: 'acme', label: 'Acme', mediaKinds: ['image', 'video', 'audio'] }, true),
    keyed({ provider: 'hooli', label: 'Hooli', mediaKinds: ['image', 'video', 'audio'] }, false),
    keyed({ provider: 'initech', label: 'Initech', mediaKinds: ['image', 'video'] }, true),
    keyed({ provider: 'vandelay', label: 'Vandelay', mediaKinds: ['audio'] }, true),
    keyed({ provider: 'globex', label: 'Globex', mediaKinds: ['model'] }, true),
  ];
}

/** A provider as a person's own computer reports it: available once its key is saved. */
function keyed(provider: Pick<ProviderAvailability, 'provider' | 'label' | 'mediaKinds'>, saved: boolean): ProviderAvailability {
  return { provider: provider.provider, label: provider.label, mediaKinds: provider.mediaKinds, available: saved, reason: saved ? 'key-saved' : 'key-missing' };
}

function settings(): ProjectSettingsDocument {
  return {
    version: 10,
    screenplayImport: {
      createContinuitySubjects: true,
      generateContinuityImages: false,
      runScreenplayAnalysis: false,
      generateSceneBeats: false,
      generateBeatStoryboardImages: false,
    },
    generation: {
      enableProviderPromptExpansion: true,
      image: {
        provider: 'codex',
        model: null,
        chooseRouteBeforeGenerating: true,
        askBeforeGenerating: false,
        runGenerationsConcurrently: true,
        maxConcurrentGenerations: 5,
      },
      imageEdit: {
        provider: 'acme',
        model: null,
        chooseRouteBeforeGenerating: true,
        askBeforeGenerating: true,
        runGenerationsConcurrently: false,
        maxConcurrentGenerations: 1,
      },
      video: {
        provider: 'acme',
        model: null,
        chooseRouteBeforeGenerating: true,
        askBeforeGenerating: true,
        runGenerationsConcurrently: false,
        maxConcurrentGenerations: 1,
      },
      audio: {
        provider: 'vandelay',
        model: null,
        chooseRouteBeforeGenerating: true,
        askBeforeGenerating: true,
        runGenerationsConcurrently: false,
        maxConcurrentGenerations: 1,
      },
    },
    casting: { candidateRoutes: [], characterSheetRoutes: [], candidateDetail: 'lowest', characterSheetDetail: 'highest' },
  };
}
