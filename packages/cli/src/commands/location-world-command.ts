import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import {
  createProjectDataService,
  resolveRenkuProviderCredential,
  type LocationWorldGenerationDocument,
  type ProviderCatalog,
} from '@gorenku/studio-core/server';
import {
  createLocationWorldProvider,
  isEngineError,
  type LocationWorldImage,
} from '@gorenku/studio-engines';
import {
  createDiagnosticError,
  StructuredError,
} from '@gorenku/studio-diagnostics';
import type { RenkuCliIo } from '../cli.js';
import { readRequiredJsonInput, requiredFlag, writeJson } from './command-io.js';
import { appendStudioResourceChangedEvent } from './studio-resource-event-command.js';
import { resolveProviderCatalog } from '../runtime-composition/provider-composition.js';

export async function runLocationWorldCommand(options: {
  input: string[];
  flags: { file?: string; location?: string; project?: string };
  json: boolean;
  io: RenkuCliIo;
  homeDir?: string;
  providerCatalog?: ProviderCatalog;
}): Promise<number> {
  const [subcommand] = options.input;
  const service = createProjectDataService();
  if (subcommand === 'generate') {
    const document = await readRequiredJsonInput(
      requiredFlag(options.flags.file, '--file'),
      'location world generate',
    ) as LocationWorldGenerationDocument;
    const projectRef = await service.resolveStudioProjectRef({
      homeDir: options.homeDir,
      projectName: options.flags.project,
    });
    const prepared = await service.prepareLocationWorldGeneration({
      homeDir: options.homeDir,
      projectName: projectRef.name,
      document,
    });
    const provider = createLocationWorldProvider();
    const providerCatalog = resolveProviderCatalog(options.providerCatalog);
    const descriptor = providerCatalog.find((entry) => entry.id === provider.id);
    const credential = await resolveRenkuProviderCredential(provider.id, {
      homeDir: options.homeDir,
      providerCatalog,
    });
    if (!descriptor || !credential) {
      throw new StructuredError({
        code: 'PROVIDER_CREDENTIALS004',
        message: `${provider.label} credentials are not configured.`,
        ...(descriptor ? { suggestion: `Configure ${descriptor.environmentVariable} in Renku Settings and try again.` } : {}),
      });
    }
    const source = prepared.source.kind === 'panorama'
      ? { kind: 'panorama' as const, image: await readWorldImage(prepared.source.image) }
      : {
          kind: 'multiImage' as const,
          images: await Promise.all(prepared.source.images.map(readWorldImage)),
        };
    let generated;
    try {
      generated = await provider.generate({
        displayName: `${prepared.location.name} 3D World`.slice(0, 64),
        ...(prepared.document.prompt === undefined ? {} : { prompt: prepared.document.prompt }),
        source,
        credential,
        signal: new AbortController().signal,
      });
    } catch (error) {
      if (isEngineError(error)) {
        throw new StructuredError({ code: error.code, message: error.message });
      }
      throw error;
    }
    const projectFolder = path.join(projectRef.storageRoot, projectRef.name);
    const stagingRelativePath = `tmp/operations/location-world/${randomUUID()}.spz`;
    const stagingPath = path.join(projectFolder, stagingRelativePath);
    try {
      await fs.mkdir(path.dirname(stagingPath), { recursive: true });
      await pipeline(
        Readable.fromWeb(generated.body),
        fsSync.createWriteStream(stagingPath, { flags: 'wx' }),
      );
      const report = await service.persistLocationWorldGeneration({
        homeDir: options.homeDir,
        projectName: projectRef.name,
        document,
        sourceProjectRelativePath: stagingRelativePath,
        provider: {
          name: generated.provider,
          model: generated.model,
          operationId: generated.operationId,
          worldId: generated.worldId,
        },
      });
      await appendStudioResourceChangedEvent({
        runtime: {
          homeDir: options.homeDir,
          json: options.json,
          io: options.io,
          projectDataService: service,
        },
        report,
        command: 'location world generate',
      });
      writeJson(options.io, report);
      return 0;
    } finally {
      await fs.unlink(stagingPath).catch(() => undefined);
    }
  }
  if (subcommand === 'show') {
    writeJson(
      options.io,
      await service.readLocationWorldResource({
        homeDir: options.homeDir,
        projectName: options.flags.project,
        locationId: requiredFlag(options.flags.location, '--location'),
      }),
    );
    return 0;
  }
  throw new StructuredError({
    code: 'CLI164',
    message: 'Unknown Location World command.',
    issues: [
      createDiagnosticError(
        'CLI164',
        'Unknown Location World command.',
        { path: ['location', 'world', subcommand ?? ''] },
        'Use generate or show.',
      ),
    ],
    suggestion: 'Use `renku location world generate` or `renku location world show`.',
  });
}

async function readWorldImage(image: {
  fileName: string;
  extension: 'jpg' | 'jpeg' | 'png' | 'webp';
  mimeType: string;
  absolutePath: string;
}): Promise<LocationWorldImage> {
  return { ...image, bytes: await fs.readFile(image.absolutePath) };
}
