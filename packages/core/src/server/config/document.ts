import path from 'node:path';
import { createDiagnosticError, StructuredError } from '@gorenku/studio-diagnostics';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import type { CodexGenerationReviewDisplayMode } from '../../client/project-settings.js';
import { ACCOUNT_DOCUMENT_NOT_A_FILE } from '../account-state/account-state-errors.js';
import type { AccountStateStore } from '../account-state/account-state-store.js';
import { currentCoreHost } from '../core-host/core-host.js';
import { setUpCodexPermissions, type CodexPermissionsFile } from '../installation/codex-permissions/codex-permissions.js';
import { prepareProjectLibraryFolder } from '../installation/project-library-folder.js';
import { RenkuConfigError } from './errors.js';
import type { RenkuConfigPathOptions } from './paths.js';

export const RENKU_CONFIG_VERSION = '0.1.0' as const;

const RENKU_CONFIG_DOCUMENT = 'renkuConfig' as const;

export interface RenkuConfig {
  version: typeof RENKU_CONFIG_VERSION;
  storageRoot: string;
  codexGenerationReviewDisplayMode: CodexGenerationReviewDisplayMode;
}

export interface InitRenkuConfigResult {
  status: 'created' | 'existing';
  config: RenkuConfig;
  configDir: string;
  configPath: string;
  storageRoot: string;
  /** Codex permissions set up for a new Project Library; null when it already existed or Codex is not in use. */
  codexPermissions: CodexPermissionsFile | null;
}

export async function readRenkuConfig(
  options: RenkuConfigPathOptions = {}
): Promise<RenkuConfig> {
  const account = currentCoreHost().account(options);
  const config = await readStoredRenkuConfig(account);
  if (!config) {
    throw new RenkuConfigError(
      'CONFIG002',
      `Renku config not found at ${account.documentLocation(RENKU_CONFIG_DOCUMENT)}. Run \`renku init <storage-root>\` first.`
    );
  }
  return config;
}

/** The Renku config, or null before `renku init` or first-run setup recorded one. */
export async function findRenkuConfig(
  options: RenkuConfigPathOptions = {}
): Promise<RenkuConfig | null> {
  return await readStoredRenkuConfig(currentCoreHost().account(options));
}

export async function resolveRenkuStorageRoot(
  options: RenkuConfigPathOptions = {}
): Promise<string> {
  if (options.storageRoot?.trim()) {
    return path.resolve(options.storageRoot);
  }
  const config = await readRenkuConfig(options);
  return config.storageRoot;
}

export async function initRenkuConfig(
  storageRootInput: string,
  options: RenkuConfigPathOptions = {}
): Promise<InitRenkuConfigResult> {
  if (!storageRootInput.trim()) {
    throw new RenkuConfigError(
      'CONFIG001',
      'storageRoot is required. Run `renku init <storage-root>` with an explicit path.'
    );
  }

  const account = currentCoreHost().account(options);
  const configPath = account.documentLocation(RENKU_CONFIG_DOCUMENT);
  const configDir = path.dirname(configPath);

  const existingConfig = await readStoredRenkuConfig(account);
  if (existingConfig) {
    return {
      status: 'existing',
      config: existingConfig,
      configDir,
      configPath,
      storageRoot: existingConfig.storageRoot,
      codexPermissions: null,
    };
  }

  const storageRoot = path.resolve(storageRootInput);
  await prepareProjectLibraryFolder(storageRoot);

  const config = defaultRenkuConfig(storageRoot);
  await account.writeDocument(RENKU_CONFIG_DOCUMENT, stringifyYaml(config));

  return {
    status: 'created',
    config,
    configDir,
    configPath,
    storageRoot,
    codexPermissions: await setUpCodexPermissions({ ...options, projectLibrary: storageRoot }),
  };
}

/**
 * Records the account's Renku config with `storageRoot` and the current
 * defaults when the account has none yet, and leaves an existing one as it
 * is. Unlike initRenkuConfig it prepares nothing on this computer: Renku
 * Cloud sets up each account this way, because each of its Projects lives in
 * its own Durable Object and `storageRoot` only names the Project Library.
 */
export async function recordRenkuConfig(
  storageRootInput: string,
  options: RenkuConfigPathOptions = {}
): Promise<{ status: 'created' | 'existing'; config: RenkuConfig }> {
  if (!storageRootInput.trim()) {
    throw new RenkuConfigError('CONFIG001', 'storageRoot is required to record a Renku config.');
  }
  const account = currentCoreHost().account(options);
  const existingConfig = await readStoredRenkuConfig(account);
  if (existingConfig) {
    return { status: 'existing', config: existingConfig };
  }
  const config = defaultRenkuConfig(path.resolve(storageRootInput));
  await account.writeDocument(RENKU_CONFIG_DOCUMENT, stringifyYaml(config));
  return { status: 'created', config };
}

function defaultRenkuConfig(storageRoot: string): RenkuConfig {
  return {
    version: RENKU_CONFIG_VERSION,
    storageRoot,
    codexGenerationReviewDisplayMode: 'inline',
  };
}

async function readStoredRenkuConfig(account: AccountStateStore): Promise<RenkuConfig | null> {
  const configPath = account.documentLocation(RENKU_CONFIG_DOCUMENT);
  let contents: string | null;
  try {
    contents = await account.readDocument(RENKU_CONFIG_DOCUMENT);
  } catch (error) {
    if (error instanceof StructuredError && error.code === ACCOUNT_DOCUMENT_NOT_A_FILE) {
      throw new RenkuConfigError(
        'CONFIG009',
        `Renku config path exists but is not a file: ${configPath}.`
      );
    }
    throw error;
  }
  if (contents === null) {
    return null;
  }
  return validateRenkuConfig(parseConfigYaml(contents, configPath), configPath);
}

function parseConfigYaml(contents: string, configPath: string): unknown {
  try {
    return parseYaml(contents);
  } catch (error) {
    throw new RenkuConfigError(
      'CONFIG003',
      `Invalid YAML in Renku config at ${configPath}: ${
        error instanceof Error ? error.message : String(error)
      }`
    );
  }
}

function validateRenkuConfig(value: unknown, configPath: string): RenkuConfig {
  if (!isPlainObject(value)) {
    throw new RenkuConfigError(
      'CONFIG004',
      `Renku config at ${configPath} must be a YAML object.`
    );
  }

  for (const key of Object.keys(value)) {
    if (!isCamelCaseKey(key)) {
      throw new RenkuConfigError(
        'CONFIG005',
        `Renku config key "${key}" must use camelCase.`
      );
    }
  }

  assertAllowedKeys(value, ['version', 'storageRoot', 'codexGenerationReviewDisplayMode'], configPath);

  if (value.version !== RENKU_CONFIG_VERSION) {
    throw new RenkuConfigError(
      'CONFIG006',
      `Renku config version must be "${RENKU_CONFIG_VERSION}".`
    );
  }

  if (typeof value.storageRoot !== 'string' || !value.storageRoot.trim()) {
    throw new RenkuConfigError(
      'CONFIG007',
      'Renku config must define storageRoot as a non-empty string.'
    );
  }

  const codexGenerationReviewDisplayMode = value.codexGenerationReviewDisplayMode === undefined
    ? 'inline'
    : value.codexGenerationReviewDisplayMode;
  if (codexGenerationReviewDisplayMode !== 'inline' && codexGenerationReviewDisplayMode !== 'fullscreen') {
    throw new RenkuConfigError(
      'CONFIG016',
      'Renku config codexGenerationReviewDisplayMode must be "inline" or "fullscreen".',
      {
        issues: [createDiagnosticError(
          'CONFIG016',
          'Choose "inline" or "fullscreen".',
          { path: ['codexGenerationReviewDisplayMode'], context: 'Renku config' }
        )],
        suggestion: 'Set codexGenerationReviewDisplayMode to "inline" or "fullscreen" in the global Renku config.',
      }
    );
  }

  return {
    version: RENKU_CONFIG_VERSION,
    storageRoot: path.resolve(value.storageRoot),
    codexGenerationReviewDisplayMode,
  };
}

function assertAllowedKeys(
  value: Record<string, unknown>,
  allowedKeys: readonly string[],
  configPath: string
): void {
  const allowed = new Set(allowedKeys);
  const unknownKey = Object.keys(value).find((key) => !allowed.has(key));
  if (!unknownKey) {
    return;
  }
  throw new RenkuConfigError(
    'CONFIG013',
    `Unknown Renku config key "${unknownKey}" at ${configPath}.`,
    {
      issues: [
        createDiagnosticError(
          'CONFIG013',
          `Unknown Renku config key "${unknownKey}".`,
          { path: [unknownKey], context: 'Renku config' },
          'Remove the unknown key or update Renku to a version that supports it.'
        ),
      ],
      suggestion: 'Remove unknown Renku config keys before running Studio commands.',
    }
  );
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isCamelCaseKey(key: string): boolean {
  return /^[a-z][A-Za-z0-9]*$/.test(key);
}
