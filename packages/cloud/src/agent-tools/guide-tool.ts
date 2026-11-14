import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ProductFileSource } from '@gorenku/studio-core/server';
import { z } from 'zod';
import { guardedTool, toolError, toolResult } from './tool-results.js';

const GUIDE_EXTENSIONS = ['.md', '.json', '.yaml', '.yml', '.txt'];
const SKILL_NAME = /^[a-z0-9][a-z0-9-]*$/;

export function registerGuideTool(server: McpServer, skills: ProductFileSource): void {
  server.registerTool('renku_guide', {
    title: 'Read Renku skills',
    description: 'The Renku skills, for AI apps without the Renku Cloud plugin. Without a name: every skill with one line about it. With a skill name: its SKILL.md, including its cloud note. With "<skill>/<path>": one of the skill\'s reference files that SKILL.md points to.',
    inputSchema: { name: z.string().min(1).max(300).optional() },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, (input) => guardedTool(async () => toolResult(input.name ? { name: input.name, text: await readGuide(skills, input.name) } : { skills: await listSkills(skills) })));
}

/** Every skill bundled with Renku Cloud, with the description its SKILL.md gives. */
async function listSkills(skills: ProductFileSource): Promise<{ name: string; description: string }[]> {
  const names = (await skills.listFiles('skills'))
    .map((file) => /^skills\/([^/]+)\/SKILL\.md$/.exec(file)?.[1])
    .filter((name): name is string => name !== undefined)
    .sort();
  const listed = [];
  for (const name of names) {
    const text = await skills.readText('skills', `skills/${name}/SKILL.md`);
    listed.push({ name, description: /^description:\s*(.+)$/m.exec(text ?? '')?.[1]?.trim() ?? '' });
  }
  return listed;
}

/** A skill's SKILL.md, or one of its reference files, from the skills bundled with Renku Cloud. */
async function readGuide(skills: ProductFileSource, name: string): Promise<string> {
  const [skill = '', ...rest] = name.split('/');
  const relative = rest.length > 0 ? rest.join('/') : 'SKILL.md';
  const allowed = SKILL_NAME.test(skill)
    && GUIDE_EXTENSIONS.some((extension) => relative.toLowerCase().endsWith(extension))
    && relative.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..');
  const text = allowed ? await skills.readText('skills', `skills/${skill}/${relative}`) : null;
  if (text === null) {
    throw toolError('CLOUD_GUIDE_NOT_FOUND', `There is no Renku skill guide named ${name}.`, 'Call renku_guide without a name to list the skills.');
  }
  return text;
}
