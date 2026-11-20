import {
  BUNDLED_SKILLS_RELEASE_FILE_NAME,
  parseBundledSkillsRelease,
  renkuAiAppOfMcpClient,
  type ProductFileSource,
  type RenkuAiApp,
} from '@gorenku/studio-core/server';

/**
 * The request header that carries the installed Renku Cloud plugin's version.
 * The plugin's connection file sets it: `http_headers` for Codex,
 * `headersHelper` for Claude Code.
 */
export const PLUGIN_VERSION_HEADER = 'Renku-Plugin-Version';

const PLUGIN_VERSION = /^(\d+)\.(\d+)\.(\d+)$/;

/** The plugin releases an installed plugin is compared against, as X.Y.Z versions. */
export interface PluginReleases {
  latest: string;
  required: string | null;
}

/** What the agent is told about the person's Renku Cloud plugin; null when nothing. */
export type PluginUpdateNotice =
  | { kind: 'available'; installed: string; latest: string }
  | { kind: 'required'; installed: string; required: string; latest: string }
  | { kind: 'unreported'; latest: string; required: string | null };

/** One MCP request's plugin: the version its AI app sent, the app, and the notice they lead to. */
export interface PluginSession {
  pluginVersion: string | null;
  aiApp: RenkuAiApp;
  notice: PluginUpdateNotice | null;
}

/**
 * The plugin version the request carries; null when there is none or it is
 * not strict X.Y.Z. An unreadable value is logged and otherwise treated as
 * none: refusing the request would cut the person off from their projects
 * because of one broken release.
 */
export function installedPluginVersion(request: Request): string | null {
  const value = request.headers.get(PLUGIN_VERSION_HEADER);
  if (value === null) return null;
  if (PLUGIN_VERSION.test(value)) return value;
  console.warn(JSON.stringify({ code: 'CLOUD_PLUGIN_VERSION_UNREADABLE', message: `The ${PLUGIN_VERSION_HEADER} header is not an X.Y.Z version.`, value: value.slice(0, 64) }));
  return null;
}

/** The latest and required releases recorded with the bundled skills; null when the bundle has no release. */
export async function pluginReleases(skills: ProductFileSource): Promise<PluginReleases | null> {
  const release = parseBundledSkillsRelease(
    await skills.readText('skills', BUNDLED_SKILLS_RELEASE_FILE_NAME),
    skills.location('skills', BUNDLED_SKILLS_RELEASE_FILE_NAME),
  );
  if (release.latestRelease === null) return null;
  return { latest: versionOfTag(release.latestRelease), required: release.requiredRelease === null ? null : versionOfTag(release.requiredRelease) };
}

/**
 * The notice for an installed plugin: required when it is older than the
 * required release, available when it is older than the latest, unreported
 * when the app sent no version, and none otherwise or without releases.
 */
export function pluginUpdateNotice(installed: string | null, releases: PluginReleases | null): PluginUpdateNotice | null {
  if (releases === null) return null;
  if (installed === null) return { kind: 'unreported', latest: releases.latest, required: releases.required };
  if (releases.required !== null && compareVersions(installed, releases.required) < 0) {
    return { kind: 'required', installed, required: releases.required, latest: releases.latest };
  }
  if (compareVersions(installed, releases.latest) < 0) return { kind: 'available', installed, latest: releases.latest };
  return null;
}

/** The plugin session of a request whose AI app gave `clientName` when it opened the MCP session. */
export function readPluginSession(request: Request, clientName: string | undefined, releases: PluginReleases | null): PluginSession {
  const pluginVersion = installedPluginVersion(request);
  return { pluginVersion, aiApp: renkuAiAppOfMcpClient(clientName), notice: pluginUpdateNotice(pluginVersion, releases) };
}

/** The log line written when an MCP session opens: the plugin version, the app and the notice; no account or person. */
export function pluginSessionLogRecord(session: PluginSession): Record<string, string | null> {
  return {
    event: 'renku-cloud-plugin-session',
    pluginVersion: session.pluginVersion,
    aiApp: session.aiApp,
    notice: session.notice?.kind ?? 'none',
  };
}

function versionOfTag(tag: string): string {
  return tag.slice(1);
}

function compareVersions(left: string, right: string): number {
  const a = left.split('.').map(Number);
  const b = right.split('.').map(Number);
  return a[0]! - b[0]! || a[1]! - b[1]! || a[2]! - b[2]!;
}
