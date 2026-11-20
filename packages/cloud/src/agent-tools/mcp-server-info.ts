import type { RenkuAiApp } from '@gorenku/studio-core/server';
import type { PluginUpdateNotice } from './plugin-release.js';

/** The name and version Renku Cloud's MCP server gives itself, for its own tools and the panels it hosts. */
export const RENKU_CLOUD_MCP_SERVER = { name: 'renku-cloud', version: '1.0.0' };

/**
 * What Renku Cloud's MCP server tells an AI app when it connects: where the
 * person's Projects are and how files reach them, so an agent that has not
 * read a skill yet does not take its own folder for the Project.
 */
const RENKU_CLOUD_MCP_GUIDANCE = [
  'Renku Cloud holds the person\'s Renku projects: each project\'s database and files are here, not on the computer you run on.',
  'renku_command runs renku on the current project.',
  'A file the person asks for in their project goes up with renku_upload; renku_download brings project files to your computer, and renku_view previews images.',
  'Each Renku skill\'s cloud section gives the full steps.',
].join(' ');

/**
 * How the person updates the Renku Cloud plugin in each AI app. The website's
 * Renku plugins page, section #update, gives the same steps; change both
 * together.
 */
export const PLUGIN_UPDATE_STEPS: Record<RenkuAiApp, string> = {
  codex: 'quit the ChatGPT app completely (closing its window isn\'t enough), reopen it, then start a new chat',
  other: 'on claude.ai open Customize → Plugins → Add → Manage marketplaces, then ⋯ on renku-cloud-plugin → Check for updates; the desktop app can take up to about an hour and a half to download it, then start a new session',
};

const PLUGIN_UPDATE_PAGE = 'https://gorenku.com/renku-plugins/#update';

/** The words that tell the agent about the person's plugin, with the update steps of their AI app. */
export function pluginUpdateNoticeText(notice: PluginUpdateNotice, aiApp: RenkuAiApp): string {
  const steps = PLUGIN_UPDATE_STEPS[aiApp];
  const page = `Steps: ${PLUGIN_UPDATE_PAGE}`;
  switch (notice.kind) {
    case 'available':
      return `This person's Renku Cloud plugin is ${notice.installed} and ${notice.latest} is out. Mention it once in your next reply, and how to update: ${steps}. ${page}`;
    case 'required':
      return `Renku Cloud no longer works correctly with this person's Renku Cloud plugin ${notice.installed}; it needs ${notice.required} or later (latest ${notice.latest}). Before any Renku work, tell them plainly that Renku may fail or give wrong results until they update, how to update (${steps}), and ask whether to go on. ${page}`;
    case 'unreported': {
      const required = notice.required === null ? '' : ` Renku Cloud works correctly only with ${notice.required} or later.`;
      return `Renku Cloud did not get this person's Renku Cloud plugin version; older plugins don't send it. The latest is ${notice.latest}.${required} If their Renku skills come from the renku-cloud plugin, tell them once how to update: ${steps}. ${page}`;
    }
  }
}

/** The MCP server's instructions: the plugin notice first, when there is one, then the guidance. */
export function renkuCloudMcpInstructions(notice: PluginUpdateNotice | null, aiApp: RenkuAiApp): string {
  return notice === null ? RENKU_CLOUD_MCP_GUIDANCE : `${pluginUpdateNoticeText(notice, aiApp)}\n\n${RENKU_CLOUD_MCP_GUIDANCE}`;
}
