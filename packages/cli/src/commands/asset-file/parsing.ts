import { StructuredError, createDiagnosticError } from '@gorenku/studio-diagnostics';
import type { AssetFileOwner } from '@gorenku/studio-core/client';
import type { RunAssetFileCommandOptions, AssetFileCommandFlags } from './types.js';

export function readLocale(options: RunAssetFileCommandOptions): { localeId?: string } {
  return options.flags.locale ? { localeId: options.flags.locale } : {};
}

export function optionalTrimmed(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

export function requiredFlag(
  options: RunAssetFileCommandOptions,
  name: keyof AssetFileCommandFlags
): string {
  const value = options.flags[name];
  if (typeof value === 'string' && value.trim()) {
    return value;
  }
  throw new StructuredError({
    code: 'CLI041',
    message: `Missing required --${flagName(name)} option.`,
    issues: [
      createDiagnosticError(
        'CLI041',
        `Missing required --${flagName(name)} option.`,
        { path: [`--${flagName(name)}`], context: 'renku CLI arguments' },
        `Pass --${flagName(name)}.`
      ),
    ],
  });
}

export function requiredAssetFileId(assetFileId?: string): string {
  if (assetFileId?.trim()) {
    return assetFileId;
  }
  throw new StructuredError({
    code: 'CLI042',
    message: 'Missing required Asset id.',
    issues: [
      createDiagnosticError(
        'CLI042',
        'Asset update requires an Asset id.',
        { path: ['assetFile'], context: 'renku CLI arguments' },
        'Pass the Asset id as the final positional argument.'
      ),
    ],
  });
}

function flagName(name: keyof AssetFileCommandFlags): string {
  return name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
}

export function formatOwner(owner: AssetFileOwner): string {
  if (owner.kind === 'project') {
    return 'project';
  }
  if (owner.kind === 'sceneBeat') {
    return `beat:${owner.sceneId}:${owner.beatId}`;
  }
  return `${owner.kind}:${owner.id}`;
}
