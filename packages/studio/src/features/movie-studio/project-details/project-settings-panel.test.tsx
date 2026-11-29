// @vitest-environment jsdom
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProjectSettingsDocument, ProviderMediaKind } from '@gorenku/studio-core/client';
import {
  readProjectSettings,
  replaceProjectSettings,
} from '@/services/studio-projects-api';
import { readProviderAvailability } from '@/services/studio-provider-availability-api';
import { readProviderCredentials, updateProviderCredentials } from '@/services/studio-provider-credentials-api';
import { ProjectSettingsPanel } from './project-settings-panel';

vi.mock('@/services/studio-projects-api', () => ({
  readProjectSettings: vi.fn(),
  replaceProjectSettings: vi.fn(),
}));
vi.mock('@/services/studio-default-models-api', () => ({
  readDefaultModelList: vi.fn(async () => ({ state: 'notLinked' })),
}));
vi.mock('@/services/studio-provider-availability-api', () => ({
  readProviderAvailability: vi.fn(),
}));
vi.mock('@/services/studio-provider-credentials-api', () => ({
  readProviderCredentials: vi.fn(),
  updateProviderCredentials: vi.fn(),
}));
vi.mock('@/services/studio-telemetry-api', () => ({
  readTelemetryStatus: vi.fn(async () => ({ enabled: false, installId: null, blockedBy: null, debug: false })),
  updateTelemetryChoice: vi.fn(),
}));

beforeAll(() => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  // The Settings dialog's usage statistics Switch measures itself inside a form.
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

describe('ProjectSettingsPanel', () => {
  beforeEach(() => {
    vi.mocked(readProjectSettings).mockReset();
    vi.mocked(replaceProjectSettings).mockReset();
    vi.mocked(readProviderAvailability).mockReset();
    vi.mocked(readProviderCredentials).mockReset();
    vi.mocked(updateProviderCredentials).mockReset();
    vi.mocked(readProviderAvailability).mockResolvedValue({ providers: [
      keyed('acme', 'Acme', true),
      keyed('vandelay', 'Vandelay', true),
    ] });
    vi.mocked(readProjectSettings).mockResolvedValue(resource(settings()));
    vi.mocked(replaceProjectSettings).mockImplementation(async (_name, value) => ({
      resource: resource(value),
      resourceKeys: ['project-settings'],
    }));
  });

  it('autosaves the complete latest document', async () => {
    render(
      <ProjectSettingsPanel
        projectName='constantinople'
        onSaveStatusChange={() => undefined}
      />
    );
    const control = await screen.findByRole('switch', { name: 'Analyze the screenplay' });
    fireEvent.click(control);
    await waitFor(
      () => expect(replaceProjectSettings).toHaveBeenCalledOnce(),
      { timeout: 2000 }
    );
    expect(replaceProjectSettings).toHaveBeenCalledWith(
      'constantinople',
      expect.objectContaining({
        version: 10,
        screenplayImport: expect.objectContaining({
          createContinuitySubjects: true,
          runScreenplayAnalysis: true,
          generateBeatStoryboardImages: false,
        }),
        generation: expect.any(Object),
      })
    );
  });

  it('refreshes provider availability when a provider menu opens without saving the Project', async () => {
    render(
      <ProjectSettingsPanel
        projectName='constantinople'
        onSaveStatusChange={() => undefined}
      />
    );
    await waitFor(() => expect(readProviderAvailability).toHaveBeenCalledOnce());
    vi.mocked(readProviderAvailability).mockResolvedValue({ providers: [
      keyed('acme', 'Acme', true),
      keyed('initech', 'Initech', true),
      keyed('vandelay', 'Vandelay', true),
    ] });
    const providerSelects = await screen.findAllByRole('combobox', { name: 'Provider' });
    fireEvent.click(providerSelects[2]!);
    await waitFor(() => expect(readProviderAvailability).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole('option', { name: 'Initech' })).toBeTruthy();
    expect(replaceProjectSettings).not.toHaveBeenCalled();
  });

  it('keeps autosaving pending edits while API key setup is open and returns focus on Cancel', async () => {
    vi.mocked(readProviderAvailability).mockResolvedValue({ providers: [keyed('acme', 'Acme', false)] });
    vi.mocked(readProviderCredentials).mockResolvedValue({ providers: [
      { provider: 'acme', label: 'Acme', configured: false },
    ] });
    render(<ProjectSettingsPanel projectName='constantinople' onSaveStatusChange={() => undefined} />);
    const control = await screen.findByRole('switch', { name: 'Analyze the screenplay' });
    const setup = screen.getByRole('button', { name: 'Add API keys' });
    const route = window.location.href;
    fireEvent.click(screen.getByRole('button', { name: 'Image Generation' }));
    fireEvent.click(control);
    setup.focus();
    fireEvent.click(setup);
    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(window.location.href).toBe(route);
    await waitFor(() => expect(replaceProjectSettings).toHaveBeenCalledWith(
      'constantinople', expect.objectContaining({
        screenplayImport: expect.objectContaining({ runScreenplayAnalysis: true }),
      })
    ), { timeout: 2000 });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Image Generation' })));
    expect(control.getAttribute('data-state')).toBe('checked');
  });

  it('refreshes choices after adding a key without changing the saved provider defaults', async () => {
    const empty = { providers: [
      { provider: 'acme', label: 'Acme', configured: false },
      { provider: 'vandelay', label: 'Vandelay', configured: false },
    ] };
    const configured = { providers: empty.providers.map((provider) => ({ ...provider, configured: true })) };
    vi.mocked(readProviderAvailability).mockResolvedValue({ providers: empty.providers.map((provider) => keyed(provider.provider, provider.label, false)) });
    vi.mocked(readProviderCredentials).mockResolvedValue(empty);
    vi.mocked(updateProviderCredentials).mockResolvedValue(configured);
    render(<ProjectSettingsPanel projectName='constantinople' onSaveStatusChange={() => undefined} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add API keys' }));
    fireEvent.change(await screen.findByLabelText('Acme'), { target: { value: 'test-key' } });
    vi.mocked(readProviderAvailability).mockResolvedValue({ providers: empty.providers.map((provider) => keyed(provider.provider, provider.label, true)) });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Provider API key setup' })).toBeNull());
    const selects = screen.getAllByRole('combobox', { name: 'Provider' });
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Image Generation' })));
    expect(selects[2]).toHaveProperty('disabled', false);
    expect(selects[2]!.textContent).toContain('Acme');
    expect(selects[3]!.textContent).toContain('Vandelay');
    expect(replaceProjectSettings).not.toHaveBeenCalled();
  });

  it('reports a provider availability failure while leaving other Project settings editable', async () => {
    vi.mocked(readProviderAvailability).mockRejectedValue(new Error('Could not read saved API keys.'));
    render(
      <ProjectSettingsPanel
        projectName='constantinople'
        onSaveStatusChange={() => undefined}
      />
    );
    expect(await screen.findAllByRole('alert')).toHaveLength(1);
    expect(screen.getByRole('switch', { name: 'Analyze the screenplay' })).toBeTruthy();
    const providerSelects = screen.getAllByRole('combobox', { name: 'Provider' });
    expect(providerSelects[0]!.hasAttribute('disabled')).toBe(false);
    expect(providerSelects[2]!.hasAttribute('disabled')).toBe(true);
    fireEvent.click(providerSelects[0]!);
    expect(screen.getByRole('option', { name: 'Codex (built-in)' })).toBeTruthy();
    await waitFor(() => expect(readProviderAvailability).toHaveBeenCalledTimes(2));
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(1));
    expect(replaceProjectSettings).not.toHaveBeenCalled();
  });

  it('does not overwrite a dirty draft during a resource refresh', async () => {
    render(
      <ProjectSettingsPanel
        projectName='constantinople'
        onSaveStatusChange={() => undefined}
      />
    );
    const control = await screen.findByRole('switch', { name: 'Analyze the screenplay' });
    fireEvent.click(control);
    const refreshed = settings();
    refreshed.screenplayImport.generateContinuityImages = true;
    vi.mocked(readProjectSettings).mockResolvedValue(resource(refreshed));
    act(() => {
      window.dispatchEvent(
        new CustomEvent('renku:studio-resource-changed', {
          detail: {
            projectName: 'constantinople',
            resourceKeys: ['project-settings'],
          },
        })
      );
    });

    await waitFor(() => expect(readProjectSettings).toHaveBeenCalledTimes(2));
    expect(control.getAttribute('data-state')).toBe('checked');
    expect(
      screen.getByRole('switch', { name: 'Generate profile and hero images' })
        .getAttribute('data-state')
    ).toBe('unchecked');
  });

  it('flushes a pending settings change when the panel unmounts', async () => {
    const view = render(
      <ProjectSettingsPanel
        projectName='constantinople'
        onSaveStatusChange={() => undefined}
      />
    );
    const control = await screen.findByRole('switch', {
      name: 'Analyze the screenplay',
    });
    fireEvent.click(control);

    view.unmount();

    await waitFor(() => expect(replaceProjectSettings).toHaveBeenCalledOnce());
    expect(replaceProjectSettings).toHaveBeenCalledWith(
      'constantinople',
      expect.objectContaining({
        screenplayImport: expect.objectContaining({
          runScreenplayAnalysis: true,
        }),
      })
    );
  });
});

/** What each fictional provider makes. */
const PROVIDER_MEDIA_KINDS: Record<string, ProviderMediaKind[]> = {
  acme: ['image', 'video', 'audio'],
  initech: ['image', 'video'],
  vandelay: ['audio'],
};

/** A provider as a person's own computer reports it: available once its key is saved. */
function keyed(provider: string, label: string, saved: boolean) {
  return { provider, label, mediaKinds: PROVIDER_MEDIA_KINDS[provider]!, available: saved, reason: saved ? 'key-saved' as const : 'key-missing' as const };
}

function resource(value: ReturnType<typeof settings>) {
  return {
    project: { id: 'project_test', name: 'constantinople' },
    settings: value,
  };
}

function settings(): ProjectSettingsDocument {
  return {
    version: 10 as const,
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
