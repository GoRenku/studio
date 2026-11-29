import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { runRenkuCli } from '../../src/cli.js';

// K5: every `renku` command a skill names exists. Skills live in the
// studio-skills repository, RENKU_SKILLS_REPOSITORY or ../studio-skills.
//
// The commands Renku has are read from its two public descriptions of
// itself: `renku --help` and the CLI reference, docs/cli/commands.md. The
// help lists every family and some of their commands; the reference covers
// the commands the help leaves out. Commands are never run to find out
// whether they exist, because some start servers or change the computer.
//
// A named command is accepted when it is a command Renku has, or the start
// of one (a family or group such as `renku cast arc`), or a command that
// takes a value followed by that value (`renku create <project-name>`).

const STUDIO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const CLI_REFERENCE = path.join(STUDIO_ROOT, 'docs', 'cli', 'commands.md');
const COMMAND_WORD = /^[a-z][a-z0-9-]*(?:\|[a-z][a-z0-9-]*)*$/;

interface KnownCommand {
  words: string[];
  takesValue: boolean;
}

interface NamedCommand {
  words: string[];
  file: string;
}

describe('skill command names', () => {
  it('K5: every renku command a skill names exists', async () => {
    const skillsFolder = await readSkillsFolder();
    const known = [
      ...readHelpCommands(await readRenkuHelp()),
      ...readMarkdownCommands(await fs.readFile(CLI_REFERENCE, 'utf8')),
    ];
    const named = await readSkillCommands(skillsFolder);
    expect(named.length).toBeGreaterThan(0);

    const unknown = named
      .filter((command) => !isKnownCommand(command.words, known))
      .map((command) => `renku ${command.words.join(' ')} (${path.relative(skillsFolder, command.file)})`);
    expect([...new Set(unknown)], 'Skills name renku commands that do not exist').toEqual([]);
  });

  it('K5: accepts commands, their groups and their values, and nothing else', () => {
    const known = readMarkdownCommands('`renku create <project-name>` and\n```bash\nrenku cast arc list --json\n```');
    expect(isKnownCommand(['cast', 'arc', 'list'], known)).toBe(true);
    expect(isKnownCommand(['cast', 'arc'], known)).toBe(true);
    expect(isKnownCommand(['create', 'siege'], known)).toBe(true);
    expect(isKnownCommand(['cast', 'arcs'], known)).toBe(false);
    expect(isKnownCommand(['cast', 'arc', 'list', 'all'], known)).toBe(false);
  });
});

async function readSkillsFolder(): Promise<string> {
  const repository = path.resolve(process.env.RENKU_SKILLS_REPOSITORY ?? path.join(STUDIO_ROOT, '..', 'studio-skills'));
  const skillsFolder = path.join(repository, 'skills');
  try {
    await fs.access(skillsFolder);
  } catch {
    throw new Error(`K5 reads the studio-skills repository, and ${repository} has no skills folder. Set RENKU_SKILLS_REPOSITORY to its path.`);
  }
  return skillsFolder;
}

async function readRenkuHelp(): Promise<string> {
  const stdout: string[] = [];
  const homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-skill-commands-'));
  try {
    const exitCode = await runRenkuCli(['--help'], {
      homeDir,
      io: { stdout: { log: (message: string) => stdout.push(message) }, stderr: { error: () => undefined } },
    });
    expect(exitCode).toBe(0);
  } finally {
    await fs.rm(homeDir, { recursive: true, force: true });
  }
  return stdout.join('\n');
}

/**
 * Each line of the help's command list, `<command words> [<value>]   description`.
 * Wrapped descriptions are indented further than the commands.
 */
function readHelpCommands(help: string): KnownCommand[] {
  const lines = help.split('\n');
  const start = lines.findIndex((line) => line.trim() === 'Commands');
  const end = lines.findIndex((line) => line.trim() === 'Options');
  const commandLines = lines.slice(start + 1, end).filter((line) => line.trim().length > 0);
  expect(commandLines.length, 'renku --help lists its commands under Commands').toBeGreaterThan(0);
  const indent = /^ */.exec(commandLines[0]!)![0];
  return commandLines
    .filter((line) => line.startsWith(indent) && line[indent.length] !== ' ')
    .flatMap((line) => toKnownCommands(line.trim().split(/ {2,}/)[0]!.split(' ')));
}

/** Every `renku …` written in the reference's code. */
function readMarkdownCommands(markdown: string): KnownCommand[] {
  return markdownCode(markdown).flatMap((code) =>
    [...code.matchAll(/\brenku((?: \S+)+)/g)].flatMap((match) => toKnownCommands(match[1]!.trim().split(' '))));
}

function toKnownCommands(tokens: string[]): KnownCommand[] {
  const commandWords = leadingCommandWords(tokens);
  const takesValue = tokens[commandWords.length]?.startsWith('<') ?? false;
  return expandAlternatives(commandWords).map((words) => ({ words, takesValue }));
}

function expandAlternatives(words: string[]): string[][] {
  return words.reduce<string[][]>(
    (paths, word) => paths.flatMap((prefix) => word.split('|').map((alternative) => [...prefix, alternative])),
    [[]],
  ).filter((words) => words.length > 0);
}

function leadingCommandWords(tokens: string[]): string[] {
  const end = tokens.findIndex((token) => !COMMAND_WORD.test(token));
  return end === -1 ? tokens : tokens.slice(0, end);
}

async function readSkillCommands(skillsFolder: string): Promise<NamedCommand[]> {
  const commands: NamedCommand[] = [];
  for (const file of await listMarkdownFiles(skillsFolder)) {
    const markdown = await fs.readFile(file, 'utf8');
    for (const code of markdownCode(markdown)) {
      for (const match of code.matchAll(/\brenku((?: \S+)+)/g)) {
        commands.push({ words: leadingNamedWords(match[1]!.trim().split(' ')), file });
      }
    }
    for (const match of markdown.matchAll(/"args"\s*:\s*\[([^\]]*)\]/g)) {
      const args = [...match[1]!.matchAll(/"([^"]*)"/g)].map((arg) => arg[1]!);
      commands.push({ words: leadingNamedWords(args), file });
    }
  }
  return commands.filter((command) => command.words.length > 0);
}

/** A skill's command words stop at the first flag, placeholder, path or other value. */
function leadingNamedWords(tokens: string[]): string[] {
  const end = tokens.findIndex((token) => !/^[a-z][a-z0-9-]*$/.test(token));
  return end === -1 ? tokens : tokens.slice(0, end);
}

/** Fenced code lines and inline code spans; a span may wrap onto the next line. */
function markdownCode(markdown: string): string[] {
  const code: string[] = [];
  const prose = markdown.replace(/^(```|~~~)[^\n]*\n([\s\S]*?)^\1[ \t]*$/gm, (_block, _fence, body: string) => {
    code.push(...body.split('\n'));
    return '';
  });
  for (const span of prose.matchAll(/(`+)([^`]+?)\1/g)) {
    code.push(span[2]!.replace(/\s+/g, ' '));
  }
  return code;
}

function isKnownCommand(words: string[], known: KnownCommand[]): boolean {
  return known.some((command) =>
    startsWith(command.words, words) || (command.takesValue && words.length === command.words.length + 1 && startsWith(words, command.words)));
}

function startsWith(words: string[], prefix: string[]): boolean {
  return prefix.length <= words.length && prefix.every((word, index) => words[index] === word);
}

async function listMarkdownFiles(folder: string): Promise<string[]> {
  const files: string[] = [];
  for (const entry of await fs.readdir(folder, { withFileTypes: true })) {
    const entryPath = path.join(folder, entry.name);
    if (entry.isDirectory()) {
      files.push(...await listMarkdownFiles(entryPath));
    } else if (entry.name.endsWith('.md')) {
      files.push(entryPath);
    }
  }
  return files;
}
