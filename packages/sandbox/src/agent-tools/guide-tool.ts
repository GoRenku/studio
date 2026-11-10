import fs from 'node:fs/promises';
import path from 'node:path';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { guardedTool, sandboxError, toolResult } from './tool-results.js';

/** The studio-skills release bundled into the image. */
export function bundledSkillsRoot(): string {
  const root = process.env.RENKU_SKILLS_ROOT;
  if (!root) {
    throw sandboxError('SANDBOX_GUIDE_NOT_FOUND', 'This sandbox has no bundled skills.', 'The image sets RENKU_SKILLS_ROOT.');
  }
  return root;
}

export function registerGuideTool(server: McpServer): void {
  server.registerTool('renku_guide', {
    title: 'Read Renku skills',
    description: 'The Renku skills, for AI apps without the Renku Cloud plugin. Without a name: every skill with one line about it. With a skill name: its SKILL.md, including its cloud note. With "<skill>/<path>": one of the skill\'s reference files that SKILL.md points to.',
    inputSchema: { name: z.string().min(1).max(300).optional() },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, (input) => guardedTool(async () => toolResult(input.name ? { name: input.name, text: await readGuide(input.name) } : { skills: await listSkills() })));
}

async function listSkills(): Promise<{ name: string; description: string }[]> {
  const skillsFolder = path.join(bundledSkillsRoot(), 'skills');
  const names = (await fs.readdir(skillsFolder, { withFileTypes: true })).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
  const skills = [];
  for (const name of names) {
    const text = await fs.readFile(path.join(skillsFolder, name, 'SKILL.md'), 'utf8').catch(() => null);
    if (text) {
      skills.push({ name, description: /^description:\s*(.+)$/m.exec(text)?.[1]?.trim() ?? '' });
    }
  }
  return skills;
}

async function readGuide(name: string): Promise<string> {
  const skillsFolder = path.resolve(bundledSkillsRoot(), 'skills');
  const [skill, ...rest] = name.split('/');
  const relative = rest.length > 0 ? rest.join('/') : 'SKILL.md';
  const skillFolder = path.resolve(skillsFolder, skill ?? '');
  const file = path.resolve(skillFolder, relative);
  const allowed = path.dirname(skillFolder) === skillsFolder && file.startsWith(`${skillFolder}${path.sep}`) && ['.md', '.json', '.yaml', '.yml', '.txt'].includes(path.extname(file));
  const text = allowed ? await fs.readFile(file, 'utf8').catch(() => null) : null;
  if (text === null) {
    throw sandboxError('SANDBOX_GUIDE_NOT_FOUND', `There is no Renku skill guide named ${name}.`, 'Call renku_guide without a name to list the skills.');
  }
  return text;
}
