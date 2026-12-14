import { execFileSync } from 'node:child_process';
import { expect } from '@playwright/test';
import { cloudE2eSkillsRepository, readMissingCloudE2eRequirement } from '../fixtures/cloud-e2e-environment';
import { test } from '../fixtures/cloud-e2e-test';

const missingRequirement = readMissingCloudE2eRequirement();
test.skip(missingRequirement !== null, missingRequirement ?? '');

const CODEX_STEPS = 'quit the ChatGPT app completely';
const CLAUDE_STEPS = 'Check for updates';
const UPDATE_PAGE = 'https://gorenku.com/renku-plugins/#update';
/** How the guidance every AI app gets begins; a plugin notice comes before it. */
const GUIDANCE_OPENING = 'Renku Cloud holds the person\'s Renku Cloud projects';

/** The newest release merged into the studio-skills commit the Worker bundles, as X.Y.Z. */
function latestSkillsRelease(): string {
  const tags = execFileSync('git', ['-C', cloudE2eSkillsRepository(), 'tag', '--merged', 'HEAD', '--list', 'v*', '--sort=-version:refname'], { encoding: 'utf8' });
  const latest = tags.split('\n').find((tag) => /^v\d+\.\d+\.\d+$/.test(tag));
  if (!latest) throw new Error('The bundled studio-skills commit has no release tag merged into it, so Renku Cloud tells no plugin to update.');
  return latest.slice(1);
}

/** The release the studio-skills commit the Worker bundles marks as required, as X.Y.Z; null when it requires none. */
function requiredSkillsRelease(): string | null {
  const record = execFileSync('git', ['-C', cloudE2eSkillsRepository(), 'show', 'HEAD:cloud-plugin-required-release.json'], { encoding: 'utf8' });
  const { requiredRelease } = JSON.parse(record) as { requiredRelease: string | null };
  return requiredRelease === null ? null : requiredRelease.slice(1);
}

/** Everything the Worker's instructions say before their guidance; null when they begin with it. */
function pluginNotice(instructions: string | undefined): string | null {
  const guidanceStart = (instructions ?? '').indexOf(GUIDANCE_OPENING);
  if (guidanceStart === -1) throw new Error(`The Worker's instructions do not hold the guidance that begins "${GUIDANCE_OPENING}".`);
  return guidanceStart === 0 ? null : instructions!.slice(0, guidanceStart).trimEnd();
}

/** The Renku plugin's version, as the Worker in Wrangler's local runtime reads it from each AI app's requests. */
test.describe('the Renku plugin update notice', () => {
  test('P1: an older plugin hears that it must update, or that a newer one is out when none is required, with its own app\'s steps, and Codex\'s notice stays within 512 characters', async ({ connectAgent }) => {
    const latest = latestSkillsRelease();
    const required = requiredSkillsRelease();
    const codex = pluginNotice((await connectAgent('codex-mcp-client', '0.0.1')).client.getInstructions());
    expect(codex).toContain(required === null
      ? `This person's Renku plugin is 0.0.1 and ${latest} is out.`
      : `Renku Cloud no longer works correctly with this person's Renku plugin 0.0.1; it needs ${required} or later (latest ${latest}).`);
    expect(codex).toContain(CODEX_STEPS);
    expect(codex).toContain(UPDATE_PAGE);
    expect(codex!.length).toBeLessThanOrEqual(512);
    const claude = pluginNotice((await connectAgent('claude-code', '0.0.1')).client.getInstructions());
    expect(claude).toContain(CLAUDE_STEPS);
    expect(claude).not.toContain(CODEX_STEPS);
  });

  test('P2: a plugin at the latest release hears nothing, and its commands run as before', async ({ connectAgent }) => {
    const agent = await connectAgent('claude-code', latestSkillsRelease());
    expect(pluginNotice(agent.client.getInstructions())).toBeNull();
    expect(agent.client.getInstructions()).toContain('renku_command');
    const answer = await agent.call<Record<string, unknown>>('renku_command', { commands: [{ args: ['about', '--json'] }] });
    expect(answer).toMatchObject({ status: 'completed' });
    expect(answer).not.toHaveProperty('pluginUpdate');
  });

  test('P3: an AI app that sends no version gets the conditional sentence, which stays within 512 characters for Codex', async ({ connectAgent }) => {
    const notice = pluginNotice((await connectAgent('codex-mcp-client')).client.getInstructions());
    expect(notice).toContain('Renku Cloud did not get this person\'s Renku plugin version');
    expect(notice).toContain(`The latest is ${latestSkillsRelease()}.`);
    expect(notice!.length).toBeLessThanOrEqual(512);
  });
});
