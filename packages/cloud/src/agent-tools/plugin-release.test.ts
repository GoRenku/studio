import { describe, expect, it, vi } from 'vitest';
import { BundledProductFileSource } from '../product-files/bundled-product-file-source.js';
import { PLUGIN_UPDATE_STEPS, pluginUpdateNoticeText, renkuCloudMcpInstructions } from './mcp-server-info.js';
import {
  installedPluginVersion,
  pluginReleases,
  pluginSessionLogRecord,
  pluginUpdateNotice,
  readPluginSession,
  type PluginUpdateNotice,
} from './plugin-release.js';

const RELEASES = { latest: '0.7.0', required: '0.6.0' };

function requestWith(version?: string): Request {
  return new Request('https://renku-cloud.test/mcp', { method: 'POST', headers: version === undefined ? {} : { 'Renku-Plugin-Version': version } });
}

function bundleWith(record: Record<string, unknown>): BundledProductFileSource {
  return new BundledProductFileSource({ visualLanguageCatalog: {}, skills: { 'SKILLS_RELEASE.json': JSON.stringify({ commit: 'abc123', tag: null, ...record }) } });
}

describe('the installed Renku plugin', () => {
  it('reads a strict X.Y.Z version from the request header, and none without it', () => {
    expect(installedPluginVersion(requestWith('0.5.0'))).toBe('0.5.0');
    expect(installedPluginVersion(requestWith('12.0.31'))).toBe('12.0.31');
    expect(installedPluginVersion(requestWith())).toBeNull();
  });

  it('logs a version that is not X.Y.Z and counts it as none, so the request still goes through', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      for (const value of ['v0.5.0', '0.5', '0.5.0-beta', 'latest']) {
        expect(installedPluginVersion(requestWith(value))).toBeNull();
      }
      expect(warn).toHaveBeenCalledTimes(4);
      expect(JSON.parse(String(warn.mock.calls[0]![0]))).toMatchObject({ code: 'CLOUD_PLUGIN_VERSION_UNREADABLE', value: 'v0.5.0' });
    } finally {
      warn.mockRestore();
    }
  });

  it('takes the latest and required releases from the bundled skills record, as versions', async () => {
    await expect(pluginReleases(bundleWith({ latestRelease: 'v0.7.0', requiredRelease: 'v0.6.0' }))).resolves.toEqual(RELEASES);
    await expect(pluginReleases(bundleWith({ latestRelease: 'v0.7.0', requiredRelease: null }))).resolves.toEqual({ latest: '0.7.0', required: null });
    await expect(pluginReleases(bundleWith({ latestRelease: null, requiredRelease: null }))).resolves.toBeNull();
    await expect(pluginReleases(bundleWith({ latestRelease: '0.7.0', requiredRelease: null }))).rejects.toMatchObject({ code: 'CORE_SKILLS_RELEASE_INVALID' });
  });

  it('decides the notice: required below the required release, available below the latest, unreported without a version', () => {
    expect(pluginUpdateNotice('0.5.3', RELEASES)).toEqual({ kind: 'required', installed: '0.5.3', required: '0.6.0', latest: '0.7.0' });
    expect(pluginUpdateNotice('0.6.0', RELEASES)).toEqual({ kind: 'available', installed: '0.6.0', latest: '0.7.0' });
    expect(pluginUpdateNotice('0.6.1', RELEASES)).toEqual({ kind: 'available', installed: '0.6.1', latest: '0.7.0' });
    expect(pluginUpdateNotice('0.7.0', RELEASES)).toBeNull();
    expect(pluginUpdateNotice('0.10.0', RELEASES)).toBeNull();
    expect(pluginUpdateNotice('0.6.9', { latest: '0.6.10', required: null })).toEqual({ kind: 'available', installed: '0.6.9', latest: '0.6.10' });
    expect(pluginUpdateNotice(null, RELEASES)).toEqual({ kind: 'unreported', latest: '0.7.0', required: '0.6.0' });
    expect(pluginUpdateNotice(null, null)).toBeNull();
    expect(pluginUpdateNotice('0.1.0', null)).toBeNull();
  });

  it('names the app from the client name, and logs the session without any account or person', () => {
    const codex = readPluginSession(requestWith('0.6.5'), 'codex-mcp-client', RELEASES);
    expect(codex).toEqual({ pluginVersion: '0.6.5', aiApp: 'codex', notice: { kind: 'available', installed: '0.6.5', latest: '0.7.0' } });
    expect(pluginSessionLogRecord(codex)).toEqual({ event: 'renku-cloud-plugin-session', pluginVersion: '0.6.5', aiApp: 'codex', notice: 'available' });
    const claude = readPluginSession(requestWith('0.7.0'), 'claude-code', RELEASES);
    expect(pluginSessionLogRecord(claude)).toEqual({ event: 'renku-cloud-plugin-session', pluginVersion: '0.7.0', aiApp: 'other', notice: 'none' });
  });
});

describe('what the agent is told about the plugin', () => {
  const notices: PluginUpdateNotice[] = [
    { kind: 'available', installed: '10.20.30', latest: '10.20.31' },
    { kind: 'required', installed: '10.20.30', required: '10.21.0', latest: '10.22.10' },
    { kind: 'unreported', latest: '10.22.10', required: '10.21.0' },
    { kind: 'unreported', latest: '10.22.10', required: null },
  ];

  it('gives each app its own update steps and the website link', () => {
    for (const notice of notices) {
      expect(pluginUpdateNoticeText(notice, 'codex')).toContain(PLUGIN_UPDATE_STEPS.codex);
      expect(pluginUpdateNoticeText(notice, 'other')).toContain(PLUGIN_UPDATE_STEPS.other);
      expect(pluginUpdateNoticeText(notice, 'codex')).toContain('https://gorenku.com/renku-plugins/#update');
    }
  });

  it('keeps every Codex notice within the 512 characters Codex keeps together', () => {
    for (const notice of notices) {
      expect(pluginUpdateNoticeText(notice, 'codex').length).toBeLessThanOrEqual(512);
    }
  });

  it('says plainly when the update is required, and asks whether to go on', () => {
    const text = pluginUpdateNoticeText(notices[1]!, 'other');
    expect(text).toContain('no longer works correctly');
    expect(text).toContain('Renku may fail or give wrong results');
    expect(text).toContain('ask whether to go on');
    expect(pluginUpdateNoticeText(notices[2]!, 'codex')).toContain('works correctly only with 10.21.0 or later');
  });

  it('without a version in Claude\'s apps, has the agent check the version the skills name, and say nothing before it has read one', () => {
    const text = pluginUpdateNoticeText(notices[2]!, 'other');
    expect(text).toContain('only once you have read a Renku skill');
    expect(text).toContain('Where Renku Runs section names the plugin version');
    expect(text).toContain('a skill that names none is older than 10.22.10');
    expect(text).toContain('If it is older than 10.21.0, tell them plainly before any Renku work that Renku may fail or give wrong results');
    expect(text).toContain('Otherwise say nothing about the plugin.');
    expect(pluginUpdateNoticeText(notices[3]!, 'other')).not.toContain('older than 10.21.0');
  });

  it('puts the notice first in the instructions, and leaves them as they were without one', () => {
    const withNotice = renkuCloudMcpInstructions(notices[0]!, 'codex');
    const without = renkuCloudMcpInstructions(null, 'codex');
    expect(withNotice.startsWith(pluginUpdateNoticeText(notices[0]!, 'codex'))).toBe(true);
    expect(withNotice.endsWith(without)).toBe(true);
    expect(without).toContain('renku_command');
    expect(without).not.toContain('plugin');
  });

  it('tells an agent that has read no skill that the computer may hold projects too', () => {
    const guidance = renkuCloudMcpInstructions(null, 'other');
    expect(guidance).toContain('if you can run commands and `renku project list --json` runs, first, before any other command and also when the person names a project, list the projects of both places, labelled Renku Cloud and This computer');
    expect(guidance).toContain('a named project that is in one place is worked on there and never in the other');
    expect(guidance).toContain('a name that is in both places, by title or project name, is said to be in both and the person is asked which one before anything is read or changed');
    expect(guidance).toContain('keep that place for the rest of the task');
    expect(guidance).toContain('If `renku` does not run, work here and don\'t mention the computer.');
  });
});
