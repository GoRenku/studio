import type { RenkuAiApp } from '@gorenku/studio-core/server';
import type { PluginUpdateNotice } from './plugin-release.js';

/** The name and version Renku Cloud's MCP server gives itself, for its own tools and the panels it hosts. */
export const RENKU_CLOUD_MCP_SERVER = { name: 'renku-cloud', version: '1.0.0' };

/**
 * What Renku Cloud's MCP server tells an AI app when it connects: where the
 * person's Projects are, that the computer may hold others, and how files
 * reach them, so an agent that has not read a skill yet neither takes its own
 * folder for the Project nor misses the Projects on the computer.
 */
const RENKU_CLOUD_MCP_GUIDANCE = [
  'Renku Cloud holds the person\'s Renku Cloud projects: each one\'s database and files are here, not in your working folder.',
  'They may also have Renku on this computer: if you can run commands and `renku project list --json` runs, first, before any other command and also when the person names a project, list the projects of both places, labelled Renku Cloud and This computer, with the current one of each (`project current --json`); a named project that is in one place is worked on there and never in the other, a name that is in both places, by title or project name, is said to be in both and the person is asked which one before anything is read or changed, and with none named the person is asked which one; keep that place for the rest of the task.',
  'If `renku` does not run, work here and don\'t mention the computer.',
  'renku_command runs renku on the current Renku Cloud project; ["project", "list", "--json"] lists them.',
  'A file the person asks for in their project goes up with renku_upload; renku_download brings project files to your computer, and renku_view previews images.',
  'Each Renku skill\'s Where Renku Runs and Renku Cloud sections give the full steps.',
].join(' ');

/**
 * How the person updates the Renku plugin in each AI app. On a computer with
 * Renku, Renku's own update refreshes the plugin in both apps. The website's
 * Renku plugins page, section #update, gives the same steps; change both
 * together.
 */
const RENKU_INSTALLED_UPDATE = 'with Renku installed on this computer, run `renku update skills`';
export const PLUGIN_UPDATE_STEPS: Record<RenkuAiApp, string> = {
  codex: `${RENKU_INSTALLED_UPDATE}; otherwise quit the ChatGPT app completely (closing its window isn't enough), reopen it, then start a new chat`,
  other: `${RENKU_INSTALLED_UPDATE}; otherwise on claude.ai open Plugins → Add → Manage marketplaces, then ⋯ on renku-plugin → Check for updates; the desktop app can take up to about an hour and a half to download it, then start a new session`,
};

const PLUGIN_UPDATE_PAGE = 'https://gorenku.com/renku-plugins/#update';

type UnreportedNotice = Extract<PluginUpdateNotice, { kind: 'unreported' }>;

/**
 * What a session without a plugin version tells the agent, by app. The
 * ChatGPT app sends the version from every plugin that has one, so none means
 * an older plugin. Claude's apps reach Renku Cloud through a claude.ai
 * connector, which never sends it, so the agent checks the version the
 * Renku skills name, and says nothing before it has read one.
 */
const UNREPORTED_NOTICE: Record<RenkuAiApp, (notice: UnreportedNotice, steps: string, page: string) => string> = {
  codex: (notice, steps, page) => {
    const required = notice.required === null ? '' : ` Renku Cloud works correctly only with ${notice.required} or later.`;
    return `Renku Cloud did not get this person's Renku plugin version; older plugins don't send it. The latest is ${notice.latest}.${required} If their Renku skills come from a Renku plugin, tell them once how to update: ${steps}. ${page}`;
  },
  other: (notice, steps, page) => {
    const required = notice.required === null ? '' : ` If it is older than ${notice.required}, tell them plainly before any Renku work that Renku may fail or give wrong results until they update, how to update, and ask whether to go on.`;
    return `This app doesn't send Renku Cloud the Renku plugin version, so check it yourself, and only once you have read a Renku skill: the end of its Where Renku Runs section names the plugin version it comes from, and a skill that names none is older than ${notice.latest}.${required} If it is older than ${notice.latest}, mention once in your next reply that ${notice.latest} is out, and how to update. Otherwise say nothing about the plugin. To update: ${steps}. ${page}`;
  },
};

/** The words that tell the agent about the person's plugin, with the update steps of their AI app. */
export function pluginUpdateNoticeText(notice: PluginUpdateNotice, aiApp: RenkuAiApp): string {
  const steps = PLUGIN_UPDATE_STEPS[aiApp];
  const page = `Steps: ${PLUGIN_UPDATE_PAGE}`;
  switch (notice.kind) {
    case 'available':
      return `This person's Renku plugin is ${notice.installed} and ${notice.latest} is out. Mention it once in your next reply, and how to update: ${steps}. ${page}`;
    case 'required':
      return `Renku Cloud no longer works correctly with this person's Renku plugin ${notice.installed}; it needs ${notice.required} or later (latest ${notice.latest}). Before any Renku work, tell them plainly that Renku may fail or give wrong results until they update, how to update (${steps}), and ask whether to go on. ${page}`;
    case 'unreported':
      return UNREPORTED_NOTICE[aiApp](notice, steps, page);
  }
}

/** The MCP server's instructions: the plugin notice first, when there is one, then the guidance. */
export function renkuCloudMcpInstructions(notice: PluginUpdateNotice | null, aiApp: RenkuAiApp): string {
  return notice === null ? RENKU_CLOUD_MCP_GUIDANCE : `${pluginUpdateNoticeText(notice, aiApp)}\n\n${RENKU_CLOUD_MCP_GUIDANCE}`;
}
