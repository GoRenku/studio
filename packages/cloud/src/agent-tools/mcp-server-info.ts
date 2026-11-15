/** The name and version Renku Cloud's MCP server gives itself, for its own tools and the panels it hosts. */
export const RENKU_CLOUD_MCP_SERVER = { name: 'renku-cloud', version: '1.0.0' };

/**
 * What Renku Cloud's MCP server tells an AI app when it connects: where the
 * person's Projects are and how files reach them, so an agent that has not
 * read a skill yet does not take its own folder for the Project.
 */
export const RENKU_CLOUD_MCP_INSTRUCTIONS = [
  'Renku Cloud holds the person\'s Renku projects: each project\'s database and files are here, not on the computer you run on.',
  'renku_command runs renku on the current project.',
  'A file the person asks for in their project goes up with renku_upload; renku_download brings project files to your computer, and renku_view previews images.',
  'Each Renku skill\'s cloud section gives the full steps.',
].join(' ');
