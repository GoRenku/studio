import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createProjectDataService, resolveRenkuProviderCredential } from '@gorenku/studio-core/server';
import { createLocationWorldProvider, type LocationWorldProvider } from '@gorenku/studio-engines';
import { FICTIONAL_PROVIDER_DESCRIPTORS } from '@gorenku/studio-engines/testing';
import { appendStudioResourceChangedEvent } from './studio-resource-event-command.js';
import { runLocationWorldCommand } from './location-world-command.js';

vi.mock('@gorenku/studio-core/server', () => ({
  createProjectDataService: vi.fn(),
  resolveRenkuProviderCredential: vi.fn(),
}));
vi.mock('@gorenku/studio-engines', () => ({
  createLocationWorldProvider: vi.fn(),
  isEngineError: () => false,
}));
vi.mock('./studio-resource-event-command.js', () => ({
  appendStudioResourceChangedEvent: vi.fn(),
}));

describe('Location World command', () => {
  const prepareLocationWorldGeneration = vi.fn();
  const persistLocationWorldGeneration = vi.fn();
  const resolveStudioProjectRef = vi.fn();
  const readLocationWorldResource = vi.fn();
  const generate = vi.fn<LocationWorldProvider['generate']>();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(createLocationWorldProvider).mockReturnValue({ id: 'globex', label: 'Globex', generate });
    vi.mocked(createProjectDataService).mockReturnValue({
      prepareLocationWorldGeneration,
      persistLocationWorldGeneration,
      resolveStudioProjectRef,
      readLocationWorldResource,
    } as never);
  });

  it('delegates the exact generation document and emits one refresh event', async () => {
    const document = {
      kind: 'locationWorldGeneration',
      version: 1,
      locationId: 'location_gate',
      source: {
        kind: 'panorama',
        projectRelativePath: 'tmp/media/location-world/gate/panorama.png',
      },
    };
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'location-world-cli-'));
    const projectName = 'world-project';
    const projectFolder = path.join(directory, projectName);
    await fs.mkdir(projectFolder, { recursive: true });
    const imagePath = path.join(projectFolder, 'source.png');
    await fs.writeFile(imagePath, 'image');
    const file = path.join(directory, 'generation.json');
    await fs.writeFile(file, JSON.stringify(document), 'utf8');
    const report = {
      valid: true,
      selectedAssetFileId: 'asset_world',
      resourceKeys: ['location:location_gate'],
    };
    prepareLocationWorldGeneration.mockResolvedValue({
      document,
      location: { id: 'location_gate', name: 'Gate' },
      source: { kind: 'panorama', image: { fileName: 'source.png', extension: 'png', mimeType: 'image/png', absolutePath: imagePath } },
    });
    vi.mocked(resolveRenkuProviderCredential).mockResolvedValue('world-key');
    generate.mockResolvedValue({
      provider: 'globex',
      model: 'globex-world-1',
      operationId: 'operation_1',
      worldId: 'world_1',
      body: new Response('spz').body!,
      contentLength: 3,
      mediaKind: 'model',
      mimeType: 'application/octet-stream',
      extension: 'spz',
    });
    resolveStudioProjectRef.mockResolvedValue({ storageRoot: directory, name: projectName });
    persistLocationWorldGeneration.mockResolvedValue(report);
    const stdout: string[] = [];

    await runLocationWorldCommand({
      input: ['generate'],
      flags: { file, project: projectName },
      json: true,
      io: captureIo(stdout),
      homeDir: '/tmp/home',
      providerCatalog: FICTIONAL_PROVIDER_DESCRIPTORS,
    });

    expect(prepareLocationWorldGeneration).toHaveBeenCalledWith({
      homeDir: '/tmp/home',
      projectName,
      document,
    });
    expect(resolveStudioProjectRef).toHaveBeenCalledOnce();
    expect(resolveStudioProjectRef).toHaveBeenCalledWith({ homeDir: '/tmp/home', projectName });
    expect(resolveStudioProjectRef.mock.invocationCallOrder[0]!)
      .toBeLessThan(prepareLocationWorldGeneration.mock.invocationCallOrder[0]!);
    expect(resolveRenkuProviderCredential).toHaveBeenCalledWith('globex', {
      homeDir: '/tmp/home',
      providerCatalog: FICTIONAL_PROVIDER_DESCRIPTORS,
    });
    expect(generate).toHaveBeenCalledOnce();
    expect(generate).toHaveBeenCalledWith(expect.objectContaining({ displayName: 'Gate 3D World', credential: 'world-key' }));
    expect(persistLocationWorldGeneration).toHaveBeenCalledWith(expect.objectContaining({
      homeDir: '/tmp/home',
      projectName,
      document,
      provider: { name: 'globex', model: 'globex-world-1', operationId: 'operation_1', worldId: 'world_1' },
    }));
    expect(appendStudioResourceChangedEvent).toHaveBeenCalledOnce();
    expect(JSON.parse(stdout[0]!)).toEqual(report);
  });

  it('refuses to generate when the World provider has no saved key, naming its key from the catalog', async () => {
    const document = { kind: 'locationWorldGeneration', version: 1, locationId: 'location_gate' };
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'location-world-cli-'));
    const file = path.join(directory, 'generation.json');
    await fs.writeFile(file, JSON.stringify(document), 'utf8');
    resolveStudioProjectRef.mockResolvedValue({ storageRoot: directory, name: 'world-project' });
    prepareLocationWorldGeneration.mockResolvedValue({ document, location: { id: 'location_gate', name: 'Gate' } });
    vi.mocked(resolveRenkuProviderCredential).mockResolvedValue(null);

    await expect(runLocationWorldCommand({
      input: ['generate'],
      flags: { file, project: 'world-project' },
      json: true,
      io: captureIo([]),
      providerCatalog: FICTIONAL_PROVIDER_DESCRIPTORS,
    })).rejects.toMatchObject({
      code: 'PROVIDER_CREDENTIALS004',
      message: 'Globex credentials are not configured.',
      suggestion: 'Configure GLOBEX_API_KEY in Renku Settings and try again.',
    });
    expect(generate).not.toHaveBeenCalled();
    expect(persistLocationWorldGeneration).not.toHaveBeenCalled();
  });

  it('reads only the selected World for the exact Location', async () => {
    const resource = { location: { id: 'location_gate' }, selectedWorld: null };
    readLocationWorldResource.mockResolvedValue(resource);
    const stdout: string[] = [];

    await runLocationWorldCommand({
      input: ['show'],
      flags: { location: 'location_gate', project: 'world-project' },
      json: true,
      io: captureIo(stdout),
    });

    expect(readLocationWorldResource).toHaveBeenCalledWith({
      homeDir: undefined,
      projectName: 'world-project',
      locationId: 'location_gate',
    });
    expect(JSON.parse(stdout[0]!)).toEqual(resource);
  });
});

function captureIo(stdout: string[]) {
  return {
    stdout: { log: (message: string) => stdout.push(message) },
    stderr: { error: () => undefined },
  };
}
