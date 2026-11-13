import { readCurrentProject, closeCurrentProject } from '@gorenku/studio-core/server/project-selection';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  claimStudioRuntimeDescriptor,
  createDeterministicIdGenerator,
  createProjectDataService,
  createStudioCoordinationService,
  resolveStudioEventStorePath,
  resolveStudioRuntimeDescriptorPath,
} from '@gorenku/studio-core/server';
import { FICTIONAL_PROVIDER_DESCRIPTORS } from '@gorenku/studio-engines/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { runRenkuCli } from '../../src/cli.js';
import { renderMediaGenerationContext } from '../../src/commands/generation/context-output/index.js';

describe('renku CLI', () => {
  let homeDir: string;
  let stdout: string[];
  let stderr: string[];

  beforeEach(async () => {
    homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-cli-test-'));
    stdout = [];
    stderr = [];
  });

  it('presents the same Core generation briefing as readable text and explicit JSON', async () => {
    const io = captureIo(stdout, stderr);
    expect(await runRenkuCli(['init', path.join(homeDir, 'movies')], { homeDir, io })).toBe(0);
    const service = createProjectDataService();
    await service.createMovieProject({ homeDir, projectName: 'briefing', title: 'Exact “Film”' });
    const report = await service.readMediaGenerationContext({ homeDir, projectName: 'briefing',
      purpose: 'project.cover', target: { kind: 'project', id: 'project' } });
    const args = ['generation', 'context', '--project', 'briefing', '--purpose', 'project.cover', '--target', 'project'];
    stdout.length = 0;
    expect(await runRenkuCli(args, { homeDir, io })).toBe(0);
    expect(stdout).toEqual([renderMediaGenerationContext(report)]);
    stdout.length = 0;
    expect(await runRenkuCli([...args, '--json'], { homeDir, io })).toBe(0);
    expect(JSON.parse(stdout.join('\n'))).toEqual(report);
    expect(stderr).toEqual([]);
  });

  it('shows top-level help with the renku binary and init command', async () => {
    const exitCode = await runRenkuCli([], {
      homeDir,
      io: captureIo(stdout, stderr),
    });

    expect(exitCode).toBe(0);
    expect(stdout.join('\n')).toContain('$ renku <command>');
    expect(stdout.join('\n')).toContain('create <project-name>');
    expect(stdout.join('\n')).toContain('init <storage-root>');
    expect(stdout.join('\n')).toContain('generation');
    expect(stdout.join('\n')).toContain('media');
    expect(stderr).toEqual([]);
  });

  it('creates config with renku init <storage-root>', async () => {
    const storageRoot = path.join(homeDir, 'movies');

    const exitCode = await runRenkuCli(['init', storageRoot], {
      homeDir,
      io: captureIo(stdout, stderr),
    });

    expect(exitCode).toBe(0);
    expect(stdout.join('\n')).toContain('Renku config created.');
    expect(stdout.join('\n')).toContain(`Storage root: ${storageRoot}`);
    expect(stderr).toEqual([]);
    await expect(
      fs.readFile(path.join(homeDir, '.config', 'renku', 'config.yaml'), 'utf8')
    ).resolves.toContain(`storageRoot: ${storageRoot}`);
  });

  it('prints JSON for renku init <storage-root> --json', async () => {
    const storageRoot = path.join(homeDir, 'movies');

    const exitCode = await runRenkuCli(['init', storageRoot, '--json'], {
      homeDir,
      io: captureIo(stdout, stderr),
    });

    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout.join('\n'))).toEqual({
      status: 'created',
      configPath: path.join(homeDir, '.config', 'renku', 'config.yaml'),
      storageRoot,
      codexPermissions: null,
    });
    expect(stderr).toEqual([]);
  });

  it('fails clearly when init is missing a storage root', async () => {
    const exitCode = await runRenkuCli(['init'], {
      homeDir,
      io: captureIo(stdout, stderr),
    });

    expect(exitCode).toBe(1);
    expect(stdout).toEqual([]);
    expect(stderr.join('\n')).toContain(
      'Missing required storage root. Usage: renku init <storage-root>'
    );
  });

  it('reports existing config without overwriting it', async () => {
    const firstStorageRoot = path.join(homeDir, 'first');
    const secondStorageRoot = path.join(homeDir, 'second');

    await runRenkuCli(['init', firstStorageRoot], {
      homeDir,
      io: captureIo(stdout, stderr),
    });
    stdout = [];
    stderr = [];

    const exitCode = await runRenkuCli(['init', secondStorageRoot], {
      homeDir,
      io: captureIo(stdout, stderr),
    });

    expect(exitCode).toBe(0);
    expect(stdout.join('\n')).toContain('Renku config already exists.');
    expect(stdout.join('\n')).toContain(`Storage root: ${firstStorageRoot}`);
    expect(stdout.join('\n')).not.toContain(secondStorageRoot);
    expect(stderr).toEqual([]);
  });

  it('creates a clean movie project from a positional project name', async () => {
    const storageRoot = await initializeStorageRoot();

    const exitCode = await runRenkuCli(
      [
        'create',
        'constantinople',
        '--title',
        'Preparation of the Siege',
        '--synopsis',
        'A SQLite-backed project summary.',
      ],
      { homeDir, io: captureIo(stdout, stderr) }
    );
    if (isMissingSqliteBindings(exitCode, stderr)) {
      return;
    }

    expect(exitCode, stderr.join('\n')).toBe(0);
    expect(stdout.join('\n')).toContain('Renku project created: constantinople');
    expect(stdout.join('\n')).toContain('Current authoring project: constantinople');
    await expect(
      fs.stat(path.join(storageRoot, 'constantinople', '.renku', 'project.sqlite'))
    ).resolves.toHaveProperty('isFile');
    await expect(
      readCurrentProject({ homeDir })
    ).resolves.toMatchObject({
      projectName: 'constantinople',
      status: 'unchanged',
    });
    await expect(
      createProjectDataService().readProject({
        projectName: 'constantinople',
        homeDir,
      })
    ).resolves.toMatchObject({
      synopsis: 'A SQLite-backed project summary.',
    });
    expect(stderr).toEqual([]);
  });

  it('prints JSON for renku create and opens the project as current', async () => {
    const storageRoot = await initializeStorageRoot();

    const exitCode = await runRenkuCli(
      ['create', 'json-movie', '--title', 'JSON Movie', '--json'],
      { homeDir, io: captureIo(stdout, stderr) }
    );
    if (isMissingSqliteBindings(exitCode, stderr)) {
      return;
    }

    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout.join('\n'))).toMatchObject({
      projectName: 'json-movie',
      projectPath: path.join(storageRoot, 'json-movie'),
      databasePath: path.join(storageRoot, 'json-movie', '.renku', 'project.sqlite'),
      currentProject: {
        projectName: 'json-movie',
        databasePath: path.join(storageRoot, 'json-movie', '.renku', 'project.sqlite'),
        status: 'set',
      },
    });
    expect(stderr).toEqual([]);
  });

  it('K2: info show names the bundled skills commit and release tag', async () => {
    await initializeStorageRoot();
    const createExitCode = await createProject();
    if (isMissingSqliteBindings(createExitCode, stderr)) {
      return;
    }
    expect(createExitCode).toBe(0);
    const skillsRoot = path.join(homeDir, 'bundled-skills');
    await fs.mkdir(skillsRoot, { recursive: true });
    await fs.writeFile(path.join(skillsRoot, 'SKILLS_RELEASE.json'), JSON.stringify({
      repository: 'studio-skills', commit: 'abc123', tag: 'v1.4.0', files: 12,
    }));

    const configuredSkillsRoot = process.env.RENKU_SKILLS_ROOT;
    try {
      delete process.env.RENKU_SKILLS_ROOT;
      stdout = [];
      stderr = [];
      expect(await runRenkuCli(['info', 'show', '--project', 'constantinople', '--json'], { homeDir, io: captureIo(stdout, stderr) })).toBe(0);
      expect(JSON.parse(stdout.join('\n'))).not.toHaveProperty('bundledSkills');

      process.env.RENKU_SKILLS_ROOT = skillsRoot;
      stdout = [];
      expect(await runRenkuCli(['info', 'show', '--project', 'constantinople', '--json'], { homeDir, io: captureIo(stdout, stderr) })).toBe(0);
      expect(JSON.parse(stdout.join('\n'))).toMatchObject({
        project: { projectName: 'constantinople' },
        bundledSkills: { commit: 'abc123', tag: 'v1.4.0' },
      });
      stdout = [];
      expect(await runRenkuCli(['info', 'show', '--project', 'constantinople'], { homeDir, io: captureIo(stdout, stderr) })).toBe(0);
      expect(stdout).toContain('Bundled skills: abc123 (v1.4.0)');
    } finally {
      if (configuredSkillsRoot === undefined) {
        delete process.env.RENKU_SKILLS_ROOT;
      } else {
        process.env.RENKU_SKILLS_ROOT = configuredSkillsRoot;
      }
    }
    expect(stderr).toEqual([]);
  });

  it('sets, reads, and clears Scene-first Project information fields', async () => {
    await initializeStorageRoot();
    const createExitCode = await createProject();
    if (isMissingSqliteBindings(createExitCode, stderr)) {
      return;
    }
    expect(createExitCode).toBe(0);

    stdout = [];
    stderr = [];
    expect(await runRenkuCli([
      'info', 'set',
      '--project', 'constantinople',
      '--premise', 'Craft becomes complicity.',
      '--target-runtime-minutes', '112',
      '--themes', 'responsibility,craft',
      '--json',
    ], { homeDir, io: captureIo(stdout, stderr) })).toBe(0);
    expect(JSON.parse(stdout.join('\n'))).toMatchObject({
      project: {
        projectName: 'constantinople',
        premise: 'Craft becomes complicity.',
        targetRuntimeMinutes: 112,
        themes: ['responsibility', 'craft'],
      },
      changedFields: expect.arrayContaining([
        'premise', 'targetRuntimeMinutes', 'themes',
      ]),
    });

    stdout = [];
    stderr = [];
    expect(await runRenkuCli([
      'info', 'clear', '--project', 'constantinople',
      '--premise', 'clear', '--themes', 'clear', '--json',
    ], { homeDir, io: captureIo(stdout, stderr) })).toBe(0);
    const clearReport = JSON.parse(stdout.join('\n'));
    expect(clearReport).toMatchObject({
      project: { targetRuntimeMinutes: 112 },
      changedFields: expect.arrayContaining(['premise', 'themes']),
    });
    expect(clearReport.project).not.toHaveProperty('premise');
    expect(clearReport.project).not.toHaveProperty('themes');
    expect(stderr).toEqual([]);
  });

  it('migrates a project database by project name', async () => {
    const storageRoot = await initializeStorageRoot();
    const createExitCode = await createProject();
    if (isMissingSqliteBindings(createExitCode, stderr)) {
      return;
    }
    expect(createExitCode).toBe(0);

    stdout = [];
    stderr = [];
    const migrateExitCode = await runRenkuCli(
      ['project', 'migrate', 'constantinople', '--json'],
      {
        homeDir,
        io: captureIo(stdout, stderr),
      }
    );

    expect(migrateExitCode).toBe(0);
    const jsonReport = JSON.parse(stdout.join('\n')) as {
      preMigrationBackup: { backupPath: string; metadataPath: string };
    };
    expect(jsonReport).toMatchObject({
      projectName: 'constantinople',
      projectPath: path.join(storageRoot, 'constantinople'),
      databasePath: path.join(storageRoot, 'constantinople', '.renku', 'project.sqlite'),
      preMigrationBackup: {
        backupPath: expect.stringContaining(
          path.join(
            storageRoot,
            'constantinople',
            '.renku',
            'project-database-backups',
            'project-before-migration-from-generation-'
          )
        ),
        metadataPath: expect.stringContaining(
          path.join(
            storageRoot,
            'constantinople',
            '.renku',
            'project-database-backups',
            'project-before-migration-from-generation-'
          )
        ),
      },
    });
    await expect(fs.stat(jsonReport.preMigrationBackup.backupPath)).resolves.toHaveProperty(
      'isFile'
    );
    await expect(fs.stat(jsonReport.preMigrationBackup.metadataPath)).resolves.toHaveProperty(
      'isFile'
    );
    expect(stderr).toEqual([]);

    stdout = [];
    stderr = [];
    const humanExitCode = await runRenkuCli(
      ['project', 'migrate', 'constantinople'],
      {
        homeDir,
        io: captureIo(stdout, stderr),
      }
    );

    expect(humanExitCode).toBe(0);
    expect(stdout.join('\n')).toContain(
      'Renku project database migrated: constantinople'
    );
    expect(stdout.join('\n')).toContain(
      `Project: ${path.join(storageRoot, 'constantinople')}`
    );
    expect(stdout.join('\n')).toContain(
      `Database: ${path.join(
        storageRoot,
        'constantinople',
        '.renku',
        'project.sqlite'
      )}`
    );
    expect(stdout.join('\n')).toContain('Pre-migration backup:');
    expect(stdout.join('\n')).toContain(
      path.join(
        storageRoot,
        'constantinople',
        '.renku',
        'project-database-backups',
        'project-before-migration-from-generation-'
      )
    );
    expect(stderr).toEqual([]);
  });

  it('keeps a created project open and creates screenplay JSON through the CLI', async () => {
    const storageRoot = await initializeStorageRoot();
    const createExitCode = await createProject();
    if (isMissingSqliteBindings(createExitCode, stderr)) {
      return;
    }
    expect(createExitCode).toBe(0);

    stdout = [];
    stderr = [];
    const openExitCode = await runRenkuCli(
      ['project', 'open', 'constantinople', '--json'],
      { homeDir, io: captureIo(stdout, stderr) }
    );

    expect(openExitCode).toBe(0);
    expect(JSON.parse(stdout.join('\n'))).toMatchObject({
      projectName: 'constantinople',
      projectId: expect.any(String),
      databasePath: path.join(storageRoot, 'constantinople', '.renku', 'project.sqlite'),
      status: 'unchanged',
    });
    expect(stderr).toEqual([]);

    const facts = await seedCliFacts();
    const screenplayPath = path.join(homeDir, 'screenplay.json');
    await fs.writeFile(
      screenplayPath,
      JSON.stringify(minimalScreenplayJson(facts), null, 2),
      'utf8'
    );

    stdout = [];
    stderr = [];
    const screenplayExitCode = await runRenkuCli(
      ['screenplay', 'create', '--file', screenplayPath, '--json'],
      { homeDir, io: captureIo(stdout, stderr) }
    );

    expect(screenplayExitCode).toBe(0);
    expect(JSON.parse(stdout.join('\n'))).toMatchObject({
      valid: true,
      project: { projectName: 'constantinople' },
      generatedIdentities: expect.arrayContaining([
        expect.objectContaining({ key: 'act-one' }),
        expect.objectContaining({ key: 'commission' }),
        expect.objectContaining({ key: 'first-scene' }),
      ]),
    });
    expect(stderr).toEqual([]);

    stdout = [];
    stderr = [];
    const statusExitCode = await runRenkuCli(['screenplay', 'status', '--json'], {
      homeDir,
      io: captureIo(stdout, stderr),
    });

    expect(statusExitCode).toBe(0);
    expect(JSON.parse(stdout.join('\n'))).toMatchObject({
      counts: {
        openingElements: 0,
        sections: 2,
        acts: 1,
        sequences: 1,
        scenes: 1,
        blocks: 1,
        references: 2,
      },
    });
  });

  it('shows a cast member from the documented positional id', async () => {
    await initializeStorageRoot();
    const createExitCode = await createProject();
    if (isMissingSqliteBindings(createExitCode, stderr)) {
      return;
    }
    expect(createExitCode).toBe(0);

    const facts = await seedCliFacts();

    stdout = [];
    stderr = [];
    const showExitCode = await runRenkuCli(
      ['cast', 'show', facts.castMemberId, '--json'],
      { homeDir, io: captureIo(stdout, stderr) }
    );

    expect(showExitCode).toBe(0);
    expect(JSON.parse(stdout.join('\n'))).toMatchObject({
      id: facts.castMemberId,
      handle: 'urban',
      name: 'Urban',
    });
    expect(stderr).toEqual([]);
  });

  it('applies and shows a sectioned cast member description', async () => {
    await initializeStorageRoot();
    const createExitCode = await createProject();
    if (isMissingSqliteBindings(createExitCode, stderr)) {
      return;
    }
    expect(createExitCode).toBe(0);

    const description = {
      overview: 'A Hungarian cannon founder.',
      wardrobe: 'Leather apron scorched at the hem.\n\nSoot on both forearms.',
      sourceNotes: 'Scenes 1–10.',
    };
    const castPath = path.join(homeDir, 'sectioned-cast-operations.json');
    await fs.writeFile(
      castPath,
      JSON.stringify({
        kind: 'castOperations',
        operations: [{
          operation: 'castMember.add',
          castMember: { key: 'urban', handle: 'urban', name: 'Urban', description },
        }],
      }),
      'utf8'
    );
    stdout = [];
    stderr = [];
    const applyExitCode = await runRenkuCli(
      ['cast', 'apply', '--file', castPath, '--json'],
      { homeDir, io: captureIo(stdout, stderr) }
    );
    expect(applyExitCode).toBe(0);
    const castMemberId = JSON.parse(stdout.join('\n')).generatedIds[0].id as string;

    stdout = [];
    stderr = [];
    const showExitCode = await runRenkuCli(
      ['cast', 'show', castMemberId, '--json'],
      { homeDir, io: captureIo(stdout, stderr) }
    );
    expect(showExitCode).toBe(0);
    expect(JSON.parse(stdout.join('\n'))).toMatchObject({ id: castMemberId, description });
  });

  it('prints the character arc schema, then validates, writes, lists and shows arcs', async () => {
    await initializeStorageRoot();
    const createExitCode = await createProject();
    if (isMissingSqliteBindings(createExitCode, stderr)) {
      return;
    }
    expect(createExitCode).toBe(0);
    expect(
      await runRenkuCli(['project', 'open', 'constantinople', '--json'], { homeDir, io: captureIo(stdout, stderr) })
    ).toBe(0);
    const facts = await seedCliFacts();
    const screenplayPath = path.join(homeDir, 'screenplay-arc.json');
    await fs.writeFile(screenplayPath, JSON.stringify(threeActScreenplayJson(facts), null, 2), 'utf8');
    expect(
      await runRenkuCli(['screenplay', 'create', '--file', screenplayPath, '--json'], { homeDir, io: captureIo(stdout, stderr) })
    ).toBe(0);

    stdout = [];
    stderr = [];
    expect(await runRenkuCli(['cast', 'arc', 'schema', '--json'], { homeDir, io: captureIo(stdout, stderr) })).toBe(0);
    expect(JSON.parse(stdout.join('\n'))).toMatchObject({
      writeDocument: { $id: 'https://schemas.gorenku.com/studio/character-arcs-write.schema.json' },
      characterArc: { $id: 'https://schemas.gorenku.com/studio/character-arc.schema.json' },
    });

    stdout = [];
    stderr = [];
    expect(await runRenkuCli(['screenplay', 'analyze', 'context', '--json'], { homeDir, io: captureIo(stdout, stderr) })).toBe(0);
    const context = JSON.parse(stdout.join('\n'));
    const sceneIds = (context.screenplay.scenes as Array<{ id: string }>).map((scene) => scene.id);
    expect(context.cast).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: facts.castMemberId, characterArc: null }),
    ]));

    const arcsPath = path.join(homeDir, 'character-arcs.json');
    await fs.writeFile(arcsPath, JSON.stringify({
      kind: 'characterArcs',
      arcs: [{
        castMemberId: facts.castMemberId,
        arc: {
          kind: 'characterArc',
          arcType: 'flat',
          startState: 'Certain his cannon can break any wall.',
          endState: 'Still certain; the empire around him changes.',
          ends: { high: 'Certain', low: 'Doubting' },
          spine: {
            want: { text: 'A patron for the cannon.', sceneIds: [sceneIds[0]] },
            truthHeld: { text: 'Bronze outlasts walls.', sceneIds: [sceneIds[0]] },
          },
          turningPoints: [
            { sceneIds: [sceneIds[0]], label: 'Rejected', state: 'Undeterred.', position: 3 },
            { sceneIds: [sceneIds[sceneIds.length - 1]], label: 'The breach', state: 'Vindicated.', position: 5 },
          ],
        },
      }],
    }), 'utf8');

    stdout = [];
    stderr = [];
    expect(await runRenkuCli(['cast', 'arc', 'validate', '--file', arcsPath, '--json'], { homeDir, io: captureIo(stdout, stderr) })).toBe(0);
    expect(JSON.parse(stdout.join('\n'))).toMatchObject({ valid: true, arcCount: 1 });

    stdout = [];
    stderr = [];
    expect(await runRenkuCli(['cast', 'arc', 'write', '--file', arcsPath, '--json'], { homeDir, io: captureIo(stdout, stderr) })).toBe(0);
    expect(JSON.parse(stdout.join('\n'))).toMatchObject({
      written: [facts.castMemberId],
      cleared: [],
      resourceKeys: expect.arrayContaining([`surface:castMember:${facts.castMemberId}`]),
    });

    stdout = [];
    stderr = [];
    expect(await runRenkuCli(['cast', 'arc', 'list', '--json'], { homeDir, io: captureIo(stdout, stderr) })).toBe(0);
    expect(JSON.parse(stdout.join('\n')).arcs).toEqual([
      expect.objectContaining({ castMemberId: facts.castMemberId, arcType: 'flat', freshness: 'current' }),
    ]);

    stdout = [];
    stderr = [];
    expect(await runRenkuCli(['cast', 'arc', 'show', '--cast', facts.castMemberId, '--json'], { homeDir, io: captureIo(stdout, stderr) })).toBe(0);
    expect(JSON.parse(stdout.join('\n'))).toMatchObject({ castMemberId: facts.castMemberId, arc: { arcType: 'flat' } });
  });

  it('validates, writes, lists, and activates Screenplay Analysis through the CLI', async () => {
    await initializeStorageRoot();
    const createExitCode = await createProject();
    if (isMissingSqliteBindings(createExitCode, stderr)) {
      return;
    }
    expect(createExitCode).toBe(0);

    stdout = [];
    stderr = [];
    expect(
      await runRenkuCli(['project', 'open', 'constantinople', '--json'], {
        homeDir,
        io: captureIo(stdout, stderr),
      })
    ).toBe(0);

    const facts = await seedCliFacts();
    const screenplayPath = path.join(homeDir, 'screenplay-three-act.json');
    await fs.writeFile(
      screenplayPath,
      JSON.stringify(threeActScreenplayJson(facts), null, 2),
      'utf8'
    );
    stdout = [];
    stderr = [];
    const screenplayCreateExitCode = await runRenkuCli(
        ['screenplay', 'create', '--file', screenplayPath, '--json'],
        { homeDir, io: captureIo(stdout, stderr) }
      );
    expect({ screenplayCreateExitCode, stderr }).toEqual({
      screenplayCreateExitCode: 0,
      stderr: [],
    });

    stdout = [];
    stderr = [];
    expect(
      await runRenkuCli(['screenplay', 'analyze', 'context', '--json'], {
        homeDir,
        io: captureIo(stdout, stderr),
      })
    ).toBe(0);
    const context = JSON.parse(stdout.join('\n'));
    expect(context).toMatchObject({
      valid: true,
      defaultCriteria: [
        expect.objectContaining({ key: 'dramaticEnergy' }),
        expect.objectContaining({ key: 'stakes' }),
        expect.objectContaining({ key: 'characterAgency' }),
      ],
      activeAnalysis: null,
    });

    const analysisPath = path.join(homeDir, 'screenplay-analysis.json');
    await fs.writeFile(
      analysisPath,
      JSON.stringify(screenplayAnalysisJson(context), null, 2),
      'utf8'
    );

    stdout = [];
    stderr = [];
    const validationExitCode = await runRenkuCli(
        ['screenplay', 'analyze', 'validate', '--file', analysisPath, '--json'],
        { homeDir, io: captureIo(stdout, stderr) }
      );
    expect({ validationExitCode, stderr }).toEqual({
      validationExitCode: 0,
      stderr: [],
    });
    const validation = JSON.parse(stdout.join('\n'));
    expect(validation).toMatchObject({ valid: true, warnings: [] });
    expect(validation).not.toHaveProperty('analysis');

    stdout = [];
    stderr = [];
    expect(
      await runRenkuCli(
        ['screenplay', 'analyze', 'write', '--file', analysisPath, '--json'],
        { homeDir, io: captureIo(stdout, stderr) }
      )
    ).toBe(0);
    const writeReport = JSON.parse(stdout.join('\n'));
    expect(writeReport).toMatchObject({
      valid: true,
      changes: [
        { type: 'screenplayAnalysis.created' },
        { type: 'screenplayAnalysis.activeSet' },
      ],
      resourceKeys: expect.arrayContaining([
        'surface:story-arc',
        'screenplay-analysis',
      ]),
    });

    stdout = [];
    stderr = [];
    expect(
      await runRenkuCli(['screenplay', 'analyze', 'list', '--json'], {
        homeDir,
        io: captureIo(stdout, stderr),
      })
    ).toBe(0);
    expect(JSON.parse(stdout.join('\n'))).toMatchObject({
      activeAnalysisId: writeReport.analysis.id,
      analyses: [expect.objectContaining({ id: writeReport.analysis.id })],
    });

    stdout = [];
    stderr = [];
    expect(
      await runRenkuCli(['screenplay', 'analyze', 'show', '--active', '--json'], {
        homeDir,
        io: captureIo(stdout, stderr),
      })
    ).toBe(0);
    expect(JSON.parse(stdout.join('\n'))).toMatchObject({
      summary: { id: writeReport.analysis.id },
      analysis: { structureModel: 'threeAct' },
    });

  });

  it.each(['author', 'validate-only'])('supports explicit-target two-call Inspiration %s without selection writes', async (intent) => {
    const storageRoot = await initializeStorageRoot();
    const createExitCode = await createProject();
    if (isMissingSqliteBindings(createExitCode, stderr)) {
      return;
    }
    expect(createExitCode).toBe(0);
    await openProjectAndCreateScreenplay();

    stdout = [];
    stderr = [];
    const createFolderExitCode = await runRenkuCli(
      ['inspiration', 'create', '--name', 'Blade Runner 2049', '--json'],
      { homeDir, io: captureIo(stdout, stderr) }
    );
    expect(createFolderExitCode).toBe(0);
    const createFolderReport = JSON.parse(stdout.join('\n')) as {
      folder: {
        id: string;
        projectRelativePath: string;
      };
      resourceKeys: string[];
    };
    const folder = createFolderReport.folder;
    expect(createFolderReport.resourceKeys).toEqual(
      expect.arrayContaining([
        'surface:visual-language:inspiration',
        `surface:visual-language:inspiration:${folder.id}`,
      ])
    );

    const inspirationFolderPath = path.join(
      storageRoot,
      'constantinople',
      folder.projectRelativePath
    );
    await fs.writeFile(path.join(inspirationFolderPath, 'frame-001.png'), 'image bytes');
    await createProjectDataService().importReferenceFiles({ homeDir, projectName: 'constantinople',
      destination: { kind: 'inspiration', folderId: folder.id },
      files: [{ sourceProjectRelativePath: `${folder.projectRelativePath}/frame-001.png` }] });

    await closeCurrentProject({ homeDir });
    expect(await readCurrentProject({ homeDir })).toBeNull();

    const analysisPath = path.join(homeDir, 'inspiration-analysis.json');
    await fs.writeFile(
      analysisPath,
      JSON.stringify(inspirationAnalysisJson('frame-001.png'), null, 2),
      'utf8'
    );

    stdout = [];
    stderr = [];
    const showExitCode = await runRenkuCli(
      ['inspiration', 'show', '--project', 'constantinople', '--folder', folder.id, '--json'],
      { homeDir, io: captureIo(stdout, stderr) }
    );
    expect(showExitCode).toBe(0);
    const showReport = JSON.parse(stdout.join('\n'));
    expect(showReport).toMatchObject({
      valid: true,
      folder: {
        id: folder.id,
        absolutePath: inspirationFolderPath,
      },
      analysis: null,
    });
    expect(showReport.images).toBeUndefined();

    stdout = [];
    stderr = [];
    const writeExitCode = await runRenkuCli(
      [
        'inspiration',
        'analysis',
        intent === 'author' ? 'write' : 'validate',
        '--project',
        'constantinople',
        '--folder',
        folder.id,
        '--file',
        analysisPath,
        '--json',
      ],
      { homeDir, io: captureIo(stdout, stderr) }
    );
    expect(writeExitCode).toBe(0);
    expect(await readCurrentProject({ homeDir })).toBeNull();
    if (intent === 'validate-only') {
      expect(JSON.parse(stdout.join('\n'))).toMatchObject({ valid: true });
      const persisted = await createProjectDataService().readInspirationFolder({
        homeDir, projectName: 'constantinople', folderId: folder.id,
      });
      expect(persisted.analysis).toBeNull();
      return;
    }
    expect(JSON.parse(stdout.join('\n'))).toMatchObject({
      valid: true,
      changes: [{ type: 'inspirationAnalysis.upserted', folderId: folder.id }],
      analysis: {
        folderId: folder.id,
        thesis: { statement: expect.stringContaining('Reference images') },
      },
      resourceKeys: expect.arrayContaining([
        'surface:visual-language:inspiration',
        `surface:visual-language:inspiration:${folder.id}`,
      ]),
    });


  });

  it('validates and applies project Lookbooks through the top-level command', async () => {
    const storageRoot = await initializeStorageRoot();
    const createExitCode = await createProject();
    if (isMissingSqliteBindings(createExitCode, stderr)) {
      return;
    }
    expect(createExitCode).toBe(0);
    await openProjectAndCreateScreenplay();

    stdout = [];
    stderr = [];
    const createFolderExitCode = await runRenkuCli(
      ['inspiration', 'create', '--name', 'The Substance', '--json'],
      { homeDir, io: captureIo(stdout, stderr) }
    );
    expect(createFolderExitCode).toBe(0);
    const createFolderReport = JSON.parse(stdout.join('\n')) as {
      folder: {
        id: string;
        projectRelativePath: string;
      };
      resourceKeys: string[];
    };
    const folder = createFolderReport.folder;
    expect(createFolderReport.resourceKeys).toEqual(
      expect.arrayContaining([
        'surface:visual-language:inspiration',
        `surface:visual-language:inspiration:${folder.id}`,
      ])
    );
    const inspirationFolderPath = path.join(
      storageRoot,
      'constantinople',
      folder.projectRelativePath
    );

    const lookbookPath = path.join(homeDir, 'lookbook.json');
    await fs.writeFile(
      lookbookPath,
      JSON.stringify(lookbookJson([folder.id]), null, 2),
      'utf8'
    );

    stdout = [];
    stderr = [];
    const validateExitCode = await runRenkuCli(
      ['lookbook', 'validate', '--file', lookbookPath, '--json'],
      { homeDir, io: captureIo(stdout, stderr) }
    );
    expect(validateExitCode).toBe(0);
    expect(JSON.parse(stdout.join('\n'))).toMatchObject({
      valid: true,
      sourceInspirationFolders: [
        {
          id: folder.id,
          absolutePath: inspirationFolderPath,
        },
      ],
    });

    stdout = [];
    stderr = [];
    const createLookbookExitCode = await runRenkuCli(
      ['lookbook', 'apply', '--file', lookbookPath, '--json'],
      { homeDir, io: captureIo(stdout, stderr) }
    );
    expect(createLookbookExitCode).toBe(0);
    const report = JSON.parse(stdout.join('\n'));
    expect(report).toMatchObject({
      valid: true,
      changes: [{ type: 'lookbook.created' }],
      lookbook: {
        name: 'Contaminated Tenderness',
        kind: 'production',
        definition: { palette: { colors: [{ hex: '#39FF75' }] } },
      },
      sourceInspirationFolders: [{ id: folder.id }],
      resourceKeys: expect.arrayContaining([
        'surface:visual-language:lookbooks',
      ]),
    });

    stdout = [];
    stderr = [];
    const showExitCode = await runRenkuCli(
      ['lookbook', 'show', '--kind', 'production', '--json'],
      { homeDir, io: captureIo(stdout, stderr) }
    );
    expect(showExitCode).toBe(0);
    expect(JSON.parse(stdout.join('\n'))).toMatchObject({
      valid: true,
      lookbook: { id: report.lookbook.id },
      sourceInspirationFolders: [{ id: folder.id }],
      imagesBySection: { palette: [] },
    });


    const generatedPath = 'generated/media/lookbook-palette.png';
    await fs.mkdir(path.dirname(path.join(storageRoot, 'constantinople', generatedPath)), {
      recursive: true,
    });
    await fs.writeFile(
      path.join(storageRoot, 'constantinople', generatedPath),
      'image bytes'
    );

    stdout = [];
    stderr = [];
    const mediaImportExitCode = await runRenkuCli(
      [
        'media',
        'import',
        '--purpose',
        'lookbook.image',
        '--target',
        `lookbook:${report.lookbook.id}`,
        '--source',
        generatedPath,
        '--sections',
        'palette,lighting',
        '--json',
      ],
      { homeDir, io: captureIo(stdout, stderr) }
    );
    expect(mediaImportExitCode).toBe(0);
    const mediaImportReport = JSON.parse(stdout.join('\n'));
    expect(mediaImportReport).toMatchObject({
      valid: true,
      purpose: 'lookbook.image',
      target: { kind: 'lookbook', id: report.lookbook.id },
      assetFile: expect.objectContaining({ id: expect.any(String) }),
      ownerRecord: { kind: 'lookbookImage', id: expect.any(String) },
    });

    stdout = [];
    stderr = [];
    const placementExitCode = await runRenkuCli(
      [
        'lookbook',
        'image',
        'set-placement',
        '--image',
        mediaImportReport.ownerRecord.id,
        '--sections',
        'thesis,lighting',
        '--anchor',
        'lighting-contaminated-practicals',
        '--json',
      ],
      { homeDir, io: captureIo(stdout, stderr) }
    );
    expect(placementExitCode).toBe(0);
    expect(JSON.parse(stdout.join('\n'))).toMatchObject({
      image: {
        id: mediaImportReport.ownerRecord.id,
        sections: ['thesis'],
        points: ['lighting-contaminated-practicals'],
      },
    });

    stdout = [];
    stderr = [];
    const lookbookReadExitCode = await runRenkuCli(
      [
        'lookbook',
        'show',
        '--kind',
        'production',
        '--json',
      ],
      { homeDir, io: captureIo(stdout, stderr) }
    );
    expect(lookbookReadExitCode).toBe(0);
    expect(JSON.parse(stdout.join('\n'))).toMatchObject({
      imagesBySection: {
        thesis: [expect.objectContaining({ id: mediaImportReport.ownerRecord.id })],
      },
      imagesByPoint: {
        'lighting-contaminated-practicals': [
          expect.objectContaining({ id: mediaImportReport.ownerRecord.id }),
        ],
      },
    });

    const generatedSheetPath = 'generated/media/imperial-wound-lookbook-sheet.png';
    await fs.writeFile(
      path.join(storageRoot, 'constantinople', generatedSheetPath),
      'sheet image bytes'
    );

    stdout = [];
    stderr = [];
    const sheetImportExitCode = await runRenkuCli(
      [
        'media',
        'import',
        '--purpose',
        'lookbook.video-sheet',
        '--target',
        `lookbook:${report.lookbook.id}`,
        '--source',
        generatedSheetPath,
        '--title',
        'Imperial Wound lookbook sheet',
        '--summary',
        'Model-facing visual language guide.',
        '--json',
      ],
      { homeDir, io: captureIo(stdout, stderr) }
    );
    expect(sheetImportExitCode).toBe(0);
    const sheetImportReport = JSON.parse(stdout.join('\n'));
    expect(sheetImportReport).toMatchObject({
      valid: true,
      purpose: 'lookbook.video-sheet',
      target: { kind: 'lookbook', id: report.lookbook.id },
      assetFile: expect.objectContaining({ id: expect.any(String) }),
      ownerRecord: { kind: 'lookbookSheet', id: expect.any(String) },
    });

  });

  it('attaches a Cast Profile through the focused media command', async () => {
    const storageRoot = await initializeStorageRoot();
    const createExitCode = await createProject();
    if (isMissingSqliteBindings(createExitCode, stderr)) {
      return;
    }
    await openProjectAndCreateScreenplay();

    const castMemberId = (await createProjectDataService().listCastMembers({ homeDir }))[0]!.id;
    const assetPath =
      'generated/media/urban-profile.png';
    await fs.mkdir(path.dirname(path.join(storageRoot, 'constantinople', assetPath)), {
      recursive: true,
    });
    await fs.writeFile(
      path.join(storageRoot, 'constantinople', assetPath),
      'image bytes'
    );

    stdout = [];
    stderr = [];
    const importExitCode = await runRenkuCli(
      [
        'media',
        'import',
        '--project',
        'constantinople',
        '--purpose',
        'cast.profile',
        '--target',
        `cast:${castMemberId}`,
        '--source',
        assetPath,
        '--title',
        'Urban profile',
        '--json',
      ],
      { homeDir, io: captureIo(stdout, stderr) }
    );

    expect(importExitCode, stderr.join('\n') + stdout.join('\n')).toBe(0);
    expect(JSON.parse(stdout.join('\n'))).toMatchObject({
      valid: true,
      purpose: 'cast.profile',
      target: { kind: 'castMember', id: castMemberId },
      assetFile: {
        type: 'cast_profile',
        projectRelativePath: expect.any(String),
      },
      resourceKeys: [`surface:castMember:${castMemberId}`],
    });
    expect(stderr).toEqual([]);
  });

  it('attaches, lists, shows, and removes a Cast Voice through the CLI', async () => {
    const storageRoot = await initializeStorageRoot();
    const createExitCode = await createProject();
    if (isMissingSqliteBindings(createExitCode, stderr)) {
      return;
    }
    await openProjectAndCreateScreenplay();

    const castMemberId = (await createProjectDataService().listCastMembers({ homeDir }))[0]!.id;
    const samplePath = 'generated/audio/urban-normal.mp3';
    await fs.mkdir(path.dirname(path.join(storageRoot, 'constantinople', samplePath)), {
      recursive: true,
    });
    await fs.writeFile(
      path.join(storageRoot, 'constantinople', samplePath),
      'voice bytes'
    );

    const attachmentPath = path.join(homeDir, 'cast-voice-attachment.json');
    await fs.writeFile(
      attachmentPath,
      JSON.stringify(
        {
          kind: 'castVoiceFileAttachment',
          castMemberId,
          name: 'normal-voice',
          voiceIdentity: {
            provider: 'acme',
            voiceId: 'voice_urban_normal',
          },
          purpose: 'calm strategic baseline',
          sample: {
            sourceProjectRelativePath: samplePath,
            title: 'Urban normal voice sample',
            generationProvenance: {
              provider: 'acme',
              model: 'voice-basic',
              mediaKind: 'audio',
              prompt: 'Urban normal voice sample',
              request: { voice: 'voice_urban_normal' },
            },
          },
        },
        null,
        2
      ),
      'utf8'
    );

    stdout = [];
    stderr = [];
    const validateExitCode = await runRenkuCli(
      ['cast', 'voice', 'validate', '--project', 'constantinople', '--file', attachmentPath, '--json'],
      { homeDir, io: captureIo(stdout, stderr) }
    );
    expect(validateExitCode).toBe(0);
    expect(JSON.parse(stdout.join('\n'))).toEqual({ valid: true, warnings: [] });

    stdout = [];
    stderr = [];
    const attachExitCode = await runRenkuCli(
      ['cast', 'voice', 'attach', '--project', 'constantinople', '--file', attachmentPath, '--json'],
      { homeDir, io: captureIo(stdout, stderr) }
    );
    expect(attachExitCode).toBe(0);
    const attached = JSON.parse(stdout.join('\n')) as {
      voice: {
        id: string;
        name: string;
        sample: { id: string };
        isDefault: boolean;
        voiceIdentity: unknown;
      };
    };
    expect(attached).toMatchObject({
      voice: {
        name: 'normal-voice',
        isDefault: true,
        voiceIdentity: {
          provider: 'acme',
          voiceId: 'voice_urban_normal',
        },
        sample: {
          projectRelativePath: expect.stringMatching(/^cast\/urban\/normal-voice-[a-z0-9]+\.mp3$/),
        },
      },
    });

    stdout = [];
    stderr = [];
    const listExitCode = await runRenkuCli(
      ['cast', 'voice', 'list', '--project', 'constantinople', '--cast', castMemberId, '--json'],
      { homeDir, io: captureIo(stdout, stderr) }
    );
    expect(listExitCode).toBe(0);
    expect(JSON.parse(stdout.join('\n'))).toMatchObject({
      voices: [expect.objectContaining({ id: attached.voice.id })],
    });

    stdout = [];
    stderr = [];
    const showExitCode = await runRenkuCli(
      [
        'cast',
        'voice',
        'show',
        '--project',
        'constantinople',
        '--cast',
        castMemberId,
        '--voice',
        'normal-voice',
        '--json',
      ],
      { homeDir, io: captureIo(stdout, stderr) }
    );
    expect(showExitCode).toBe(0);
    expect(JSON.parse(stdout.join('\n'))).toMatchObject({
      voice: { id: attached.voice.id },
    });

    stdout = [];
    stderr = [];
    const removeExitCode = await runRenkuCli(
      [
        'cast',
        'voice',
        'remove',
        '--project',
        'constantinople',
        '--cast',
        castMemberId,
        '--voice',
        attached.voice.id,
        '--json',
      ],
      { homeDir, io: captureIo(stdout, stderr) }
    );
    expect(removeExitCode).toBe(0);
    expect(JSON.parse(stdout.join('\n'))).toMatchObject({
      removed: {
        voiceId: attached.voice.id,
        sampleAssetFileId: attached.voice.sample.id,
      },
    });
  });

  it('attaches a character sheet without adapter-owned reference metadata', async () => {
    const storageRoot = await initializeStorageRoot();
    const createExitCode = await createProject();
    if (isMissingSqliteBindings(createExitCode, stderr)) {
      return;
    }
    await openProjectAndCreateScreenplay();

    const projectData = createProjectDataService();
    const castMemberId = (await projectData.listCastMembers({ homeDir }))[0]!.id;
    const sourcePath = 'generated/media/urban-sheet.png';
    await fs.mkdir(path.dirname(path.join(storageRoot, 'constantinople', sourcePath)), {
      recursive: true,
    });
    await fs.writeFile(
      path.join(storageRoot, 'constantinople', sourcePath),
      'sheet bytes'
    );
    const sheetRoundId = await createCharacterSheetRound(projectData, castMemberId, sourcePath);

    stdout = [];
    stderr = [];
    const importExitCode = await runRenkuCli(
      [
        'media',
        'import',
        '--project',
        'constantinople',
        '--purpose',
        'cast.character-sheet',
        '--target',
        `casting-round:${sheetRoundId}`,
        '--casting-model',
        'acme-sheet',
        '--source',
        sourcePath,
        '--json',
      ],
      { homeDir, io: captureIo(stdout, stderr) }
    );
    expect(importExitCode).toBe(0);
    const imported = JSON.parse(stdout.join('\n'));
    expect(imported).toMatchObject({
      valid: true,
      purpose: 'cast.character-sheet',
      assetFile: {
        type: 'character_sheet',
        projectRelativePath: expect.any(String),
      },
    });

    stdout = [];
    stderr = [];
    const updateExitCode = await runRenkuCli(
      [
        'asset',
        'update',
        imported.assetFile.id,
        '--project',
        'constantinople',
        '--reference-name',
        'urban-siege-workshop-main',
        '--tag',
        'production',
        '--tag',
        'continuity',
        '--title',
        'Urban Workshop Main Character Sheet',
        '--json',
      ],
      { homeDir, io: captureIo(stdout, stderr) }
    );
    expect(updateExitCode).toBe(0);
    expect(JSON.parse(stdout.join('\n'))).toMatchObject({
      assetFile: {
        id: imported.assetFile.id,
        referenceName: 'urban-siege-workshop-main',
        tags: ['production', 'continuity'],
        title: 'Urban Workshop Main Character Sheet',
      },
      warnings: [],
    });
  });

  it('fails clearly when create is missing the project name or title', async () => {
    const missingName = await runRenkuCli(['create'], {
      homeDir,
      io: captureIo(stdout, stderr),
    });

    expect(missingName).toBe(1);
    expect(stderr.join('\n')).toContain('Missing required project name');

    stdout = [];
    stderr = [];
    const missingTitle = await runRenkuCli(['create', 'constantinople'], {
      homeDir,
      io: captureIo(stdout, stderr),
    });

    expect(missingTitle).toBe(1);
    expect(stderr.join('\n')).toContain('Missing required --title');
  });

  it('rejects file-based project creation and unsafe project names', async () => {
    const fileExitCode = await runRenkuCli(
      ['create', '--file', path.join(homeDir, 'project.yaml')],
      {
        homeDir,
        io: captureIo(stdout, stderr),
      }
    );

    expect(fileExitCode).toBe(1);
    expect(stderr.join('\n')).toContain('Project creation does not accept --file');

    const storageRoot = await initializeStorageRoot();
    expect(storageRoot).toBe(path.join(homeDir, 'movies'));
    stdout = [];
    stderr = [];
    const unsafeExitCode = await runRenkuCli(
      ['create', '../outside', '--title', 'Outside', '--json'],
      {
        homeDir,
        io: captureIo(stdout, stderr),
      }
    );

    expect(unsafeExitCode).toBe(1);
    expect(JSON.parse(stderr.join('\n'))).toMatchObject({
      valid: false,
      error: { code: 'PROJECT_DATA025' },
    });
  });

  it('prints structured JSON when screenplay create is run without a current authoring project', async () => {
    const screenplayPath = path.join(homeDir, 'screenplay.json');
    await fs.writeFile(
      screenplayPath,
      JSON.stringify(minimalScreenplayJson({ castMemberId: 'cast_missing', locationId: 'location_missing' }), null, 2),
      'utf8'
    );

    const exitCode = await runRenkuCli(
      ['screenplay', 'create', '--file', screenplayPath, '--json'],
      { homeDir, io: captureIo(stdout, stderr) }
    );

    expect(exitCode).toBe(1);
    expect(stdout).toEqual([]);
    expect(JSON.parse(stderr.join('\n'))).toMatchObject({
      valid: false,
      error: { code: 'PROJECT_DATA202' },
      errors: [
        expect.objectContaining({
          code: 'PROJECT_DATA202',
          suggestion:
            'Open an existing project with `renku project open <project-name>`, or create a new project with `renku create <project-name> --title <title>`.',
        }),
      ],
    });
  });

  it('prints structured JSON when screenplay show is run without a current authoring project', async () => {
    const exitCode = await runRenkuCli(['screenplay', 'show', '--json'], {
      homeDir,
      io: captureIo(stdout, stderr),
    });

    expect(exitCode).toBe(1);
    expect(stdout).toEqual([]);
    expect(JSON.parse(stderr.join('\n'))).toMatchObject({
      valid: false,
      error: { code: 'PROJECT_DATA202' },
      errors: [
        expect.objectContaining({
          code: 'PROJECT_DATA202',
          message: 'No current authoring project is open.',
          suggestion:
            'Open an existing project with `renku project open <project-name>`, or create a new project with `renku create <project-name> --title <title>`.',
        }),
      ],
    });
  });

  it('rejects unknown CLI flags before running a command', async () => {
    const exitCode = await runRenkuCli(
      ['create', 'constantinople', '--title', 'Title', '--unexpected-input=cover.png', '--json'],
      {
        homeDir,
        io: captureIo(stdout, stderr),
      }
    );

    expect(exitCode).toBe(1);
    expect(stdout).toEqual([]);
    const report = JSON.parse(stderr.join('\n'));
    expect(report).toMatchObject({
      valid: false,
      error: {
        code: 'CLI005',
      },
      errors: [
        expect.objectContaining({
          code: 'CLI005',
          message: 'Unknown flag: --unexpected-input=cover.png.',
        }),
      ],
    });
  });

  it('creates Scene Beats and imports storyboard images through the CLI', async () => {
    const storageRoot = await initializeStorageRoot();
    const createExitCode = await createProject();
    if (isMissingSqliteBindings(createExitCode, stderr)) {
      return;
    }
    await openProjectAndCreateScreenplay();

    const projectData = createProjectDataService();
    const project = await projectData.readProject({
      projectName: 'constantinople',
      homeDir,
    });
    const screenplay = await projectData.readScreenplayStructure({ projectName: project.projectName, homeDir });
    const scene = screenplay.screenplay.scenes[0]!;
    const sceneId = scene.id;
    const blockId = scene.blocks[0]!.id;
    const sceneReferences = screenplay.screenplay.references.filter((reference) =>
      'sceneId' in reference.target && reference.target.sceneId === sceneId
    );
    const castMemberId = sceneReferences.find((reference) => reference.subject.type === 'castMember')!.subject.id;
    const locationId = sceneReferences.find((reference) => reference.subject.type === 'location')!.subject.id;
    const sceneBeatsPath = path.join(homeDir, 'scene-beats.json');
    await fs.writeFile(
      sceneBeatsPath,
      JSON.stringify(
        {
          sceneId,
          beats: [
            {
              title: 'Urban studies the bronze',
              narrativeDevelopment: 'Urban studies the damaged material.',
              narrativePurpose: 'Establish attention and craft.',
              description: 'Urban stands beside the cracked bronze and studies the damaged seam.',
              castMemberIds: [castMemberId],
              locationIds: [locationId],
              propIds: [],
              screenplayBlockIds: [blockId],
            },
            {
              title: 'Mara watches the crack',
              narrativeDevelopment: 'Mara notices the damage Urban does not want named.',
              narrativePurpose: 'Give the scene a second narrative turn.',
              description: 'Mara studies the crack while Urban remains beside the bronze.',
              castMemberIds: [castMemberId],
              locationIds: [locationId],
              propIds: [],
              screenplayBlockIds: [blockId],
            },
          ],
        },
        null,
        2
      ),
      'utf8'
    );

    stdout = [];
    stderr = [];
    const createBeatsExitCode = await runRenkuCli(
      ['screenplay', 'beats', 'create', '--file', sceneBeatsPath, '--json'],
      { homeDir, io: captureIo(stdout, stderr) }
    );
    expect(createBeatsExitCode).toBe(0);
    const createBeatsReport = JSON.parse(stdout.join('\n'));
    expect(createBeatsReport).toMatchObject({
      valid: true,
      revision: { sceneId, id: expect.any(String) },
      activeRevisionId: expect.any(String),
    });
    const createdSceneBeats = await projectData.readSceneBeatsRevision({
      homeDir,
      revisionId: createBeatsReport.activeRevisionId,
    });
    const firstBeatId = createdSceneBeats.sceneBeats!.beats[0]!.id;
    const secondBeatId = createdSceneBeats.sceneBeats!.beats[1]!.id;

    stdout = [];
    stderr = [];
    const contextExitCode = await runRenkuCli(
      [
        'screenplay',
        'beats',
        'context',
        '--scene',
        sceneId,
        '--include-visual-references',
        '--json',
      ],
      { homeDir, io: captureIo(stdout, stderr) }
    );
    expect(contextExitCode).toBe(0);
    expect(JSON.parse(stdout.join('\n'))).toMatchObject({
      scene: { id: sceneId },
      activeRevision: { id: createBeatsReport.activeRevisionId },
    });

    stdout = [];
    stderr = [];
    const validateExitCode = await runRenkuCli(
      ['screenplay', 'beats', 'validate', '--file', sceneBeatsPath, '--json'],
      { homeDir, io: captureIo(stdout, stderr) }
    );
    expect(validateExitCode).toBe(0);
    expect(JSON.parse(stdout.join('\n'))).toMatchObject({ valid: true });

    const operationPath = path.join(homeDir, 'scene-beats-operations.json');
    await fs.writeFile(
      operationPath,
      JSON.stringify(
        {
          sceneId,
          baseRevisionId: createBeatsReport.activeRevisionId,
          activate: false,
          operations: [
            {
              operation: 'beats.insert',
              placement: { position: 'end' },
              beats: [
                {
                  title: 'The crack as evidence',
                  narrativeDevelopment: 'The material damage becomes undeniable.',
                  narrativePurpose: 'Clarify the object that changes the scene.',
                  description: 'Light catches the crack crossing the bronze surface.',
                  castMemberIds: [castMemberId],
                  locationIds: [locationId],
                  propIds: [],
                  screenplayBlockIds: [blockId],
                },
              ],
            },
          ],
        },
        null,
        2
      ),
      'utf8'
    );

    stdout = [];
    stderr = [];
    const validateOperationsExitCode = await runRenkuCli(
      [
        'screenplay',
        'beats',
        'validate-operations',
        '--file',
        operationPath,
        '--json',
      ],
      { homeDir, io: captureIo(stdout, stderr) }
    );
    expect(
      validateOperationsExitCode,
      stderr.join('\n') + stdout.join('\n')
    ).toBe(0);
    expect(JSON.parse(stdout.join('\n'))).toMatchObject({ valid: true });

    stdout = [];
    stderr = [];
    const dryRunApplyExitCode = await runRenkuCli(
      [
        'screenplay',
        'beats',
        'apply',
        '--file',
        operationPath,
        '--dry-run',
        '--json',
      ],
      { homeDir, io: captureIo(stdout, stderr) }
    );
    expect(dryRunApplyExitCode).toBe(0);
    expect(JSON.parse(stdout.join('\n'))).toMatchObject({
      baseRevisionId: createBeatsReport.activeRevisionId,
      createdRevisionId: `${createBeatsReport.activeRevisionId}_dry_run`,
    });

    stdout = [];
    stderr = [];
    const applyExitCode = await runRenkuCli(
      ['screenplay', 'beats', 'apply', '--file', operationPath, '--json'],
      { homeDir, io: captureIo(stdout, stderr) }
    );
    expect(applyExitCode, stderr.join('\n') + stdout.join('\n')).toBe(0);
    const applyReport = JSON.parse(stdout.join('\n'));
    expect(applyReport).toMatchObject({
      baseRevisionId: createBeatsReport.activeRevisionId,
      createdRevisionId: expect.any(String),
    });

    stdout = [];
    stderr = [];
    const storyboardStatusExitCode = await runRenkuCli(
      [
        'screenplay',
        'beats',
        'storyboard',
        'status',
        '--scene',
        sceneId,
        '--revision',
        applyReport.createdRevisionId,
        '--json',
      ],
      { homeDir, io: captureIo(stdout, stderr) }
    );
    expect(storyboardStatusExitCode).toBe(0);
    expect(JSON.parse(stdout.join('\n'))).toMatchObject({
      sceneBeatsRevisionId: applyReport.createdRevisionId,
      missingBeatIds: expect.any(Array),
    });

    stdout = [];
    stderr = [];
    const listExitCode = await runRenkuCli(
      ['screenplay', 'beats', 'list', '--scene', sceneId, '--json'],
      { homeDir, io: captureIo(stdout, stderr) }
    );
    expect(listExitCode).toBe(0);
    expect(JSON.parse(stdout.join('\n'))).toMatchObject({
      revisions: expect.arrayContaining([
        expect.objectContaining({
          id: createBeatsReport.activeRevisionId,
          isActive: true,
        }),
      ]),
    });

    stdout = [];
    stderr = [];
    const showActiveExitCode = await runRenkuCli(
      [
        'screenplay',
        'beats',
        'show',
        '--active',
        '--scene',
        sceneId,
        '--json',
      ],
      { homeDir, io: captureIo(stdout, stderr) }
    );
    expect(showActiveExitCode).toBe(0);
    expect(JSON.parse(stdout.join('\n'))).toMatchObject({
      revision: { id: createBeatsReport.activeRevisionId },
      sceneBeats: { sceneId },
    });

    stdout = [];
    stderr = [];
    const showByIdExitCode = await runRenkuCli(
      [
        'screenplay',
        'beats',
        'show',
        '--revision',
        createBeatsReport.activeRevisionId,
        '--json',
      ],
      { homeDir, io: captureIo(stdout, stderr) }
    );
    expect(showByIdExitCode).toBe(0);
    expect(JSON.parse(stdout.join('\n'))).toMatchObject({
      revision: { id: createBeatsReport.activeRevisionId },
    });

    stdout = [];
    stderr = [];
    const setActiveExitCode = await runRenkuCli(
      [
        'screenplay',
        'beats',
        'set-active',
        '--scene',
        sceneId,
        '--revision',
        createBeatsReport.activeRevisionId,
        '--json',
      ],
      { homeDir, io: captureIo(stdout, stderr) }
    );
    expect(setActiveExitCode).toBe(0);
    expect(JSON.parse(stdout.join('\n'))).toMatchObject({
      activeRevisionId: createBeatsReport.activeRevisionId,
    });

    const storyboardLookbookPath = path.join(homeDir, 'storyboard-lookbook.json');
    await fs.writeFile(
      storyboardLookbookPath,
      JSON.stringify(storyboardLookbookJson(), null, 2),
      'utf8'
    );
    stdout = [];
    stderr = [];
    const createStoryboardLookbookExitCode = await runRenkuCli(
      [
        'lookbook',
        'apply',
        '--file',
        storyboardLookbookPath,
        '--json',
      ],
      { homeDir, io: captureIo(stdout, stderr) }
    );
    expect(createStoryboardLookbookExitCode).toBe(0);
    const storyboardLookbookReport = JSON.parse(stdout.join('\n'));

    const storyboardLookbookSheetPath =
      'generated/media/graphite-storyboard-lookbook-sheet.png';
    await fs.mkdir(
      path.dirname(path.join(storageRoot, 'constantinople', storyboardLookbookSheetPath)),
      { recursive: true }
    );
    await fs.writeFile(
      path.join(storageRoot, 'constantinople', storyboardLookbookSheetPath),
      'storyboard sheet bytes'
    );
    stdout = [];
    stderr = [];
    const storyboardSheetImportExitCode = await runRenkuCli(
      [
        'media',
        'import',
        '--purpose',
        'lookbook.storyboard-sheet',
        '--target',
        `lookbook:${storyboardLookbookReport.lookbook.id}`,
        '--source',
        storyboardLookbookSheetPath,
        '--title',
        'Graphite Storyboard sheet',
        '--summary',
        'Storyboard style reference guide.',
        '--json',
      ],
      { homeDir, io: captureIo(stdout, stderr) }
    );
    expect(storyboardSheetImportExitCode).toBe(0);
    expect(JSON.parse(stdout.join('\n'))).toMatchObject({
      assetFile: { id: expect.any(String), projectRelativePath: expect.any(String) },
    });

    const importPath = path.join(homeDir, 'scene-storyboard-import.json');
    await fs.mkdir(path.join(storageRoot, 'constantinople', 'generated/media'), {
      recursive: true,
    });
    await fs.writeFile(
      path.join(storageRoot, 'constantinople', 'generated/media/beat.png'),
      'beat'
    );
    await fs.writeFile(
      importPath,
      JSON.stringify(
        {
          sceneBeatsRevisionId: createBeatsReport.activeRevisionId,
          select: true,
          beats: [{ beatId: firstBeatId, source: 'generated/media/beat.png' }],
        },
        null,
        2
      ),
      'utf8'
    );

    stdout = [];
    stderr = [];
    const importExitCode = await runRenkuCli(
      [
        'media',
        'import',
        '--purpose',
        'scene.storyboard-sheet',
        '--target',
        `scene:${sceneId}`,
        '--revision',
        createBeatsReport.activeRevisionId,
        '--file',
        importPath,
        '--json',
      ],
      { homeDir, io: captureIo(stdout, stderr) }
    );
    expect(importExitCode, stderr.join('\n') + stdout.join('\n')).toBe(0);
    expect(JSON.parse(stdout.join('\n'))).toMatchObject({
      purpose: 'scene.storyboard-sheet',
      imported: [expect.objectContaining({ type: 'scene_storyboard_image' })],
      files: [
        expect.objectContaining({
          role: 'storyboard_image',
          beatId: firstBeatId,
        }),
      ],
    });

    const multiImportPath = path.join(homeDir, 'scene-storyboard-multi-import.json');
    for (const filename of ['beat-1.png', 'beat-2.png']) {
      await fs.writeFile(
        path.join(storageRoot, 'constantinople', `generated/media/${filename}`),
        filename
      );
    }
    await fs.writeFile(
      multiImportPath,
      JSON.stringify(
        {
          sceneBeatsRevisionId: createBeatsReport.activeRevisionId,
          select: true,
          title: 'Foundry grouped storyboard',
          beats: [
            { beatId: firstBeatId, source: 'generated/media/beat-1.png' },
            { beatId: secondBeatId, source: 'generated/media/beat-2.png' },
          ],
        },
        null,
        2
      ),
      'utf8'
    );

    stdout = [];
    stderr = [];
    const multiImportExitCode = await runRenkuCli(
      [
        'media',
        'import',
        '--purpose',
        'scene.storyboard-sheet',
        '--target',
        `scene:${sceneId}`,
        '--revision',
        createBeatsReport.activeRevisionId,
        '--file',
        multiImportPath,
        '--json',
      ],
      { homeDir, io: captureIo(stdout, stderr) }
    );
    expect(multiImportExitCode).toBe(0);
    expect(JSON.parse(stdout.join('\n'))).toMatchObject({
      purpose: 'scene.storyboard-sheet',
      imported: [
        expect.objectContaining({ type: 'scene_storyboard_image' }),
        expect.objectContaining({ type: 'scene_storyboard_image' }),
      ],
      files: expect.arrayContaining([
        expect.objectContaining({ role: 'storyboard_image', beatId: firstBeatId }),
        expect.objectContaining({ role: 'storyboard_image', beatId: secondBeatId }),
      ]),
    });
  });

  it('reports current Scene Beat focus through studio current', async () => {
    await initializeStorageRoot();
    const createExitCode = await createProject();
    if (isMissingSqliteBindings(createExitCode, stderr)) {
      return;
    }
    await openProjectAndCreateScreenplay();

    const projectData = createProjectDataService();
    const screenplay = await projectData.readScreenplayStructure({
      projectName: 'constantinople',
      homeDir,
    });
    const scene = screenplay.screenplay.scenes[0]!;
    const sceneReferences = screenplay.screenplay.references.filter((reference) =>
      'sceneId' in reference.target && reference.target.sceneId === scene.id
    );
    const castMemberId = sceneReferences.find((reference) => reference.subject.type === 'castMember')!.subject.id;
    const locationId = sceneReferences.find((reference) => reference.subject.type === 'location')!.subject.id;
    const blockId = scene.blocks[0]!.id;
    await projectData.createSceneBeatsRevision({
      homeDir,
      document: {
        sceneId: scene.id as string,
        beats: [
          {
            title: 'Urban studies the bronze',
            narrativeDevelopment: 'Urban reads the cannon before anyone else does.',
            narrativePurpose: 'Show expertise before consequence.',
            description: 'Urban leans close to the bronze seam.',
            castMemberIds: [castMemberId],
            locationIds: [locationId],
            propIds: [],
            screenplayBlockIds: [blockId],
          },
          {
            title: 'Urban catches the reaction',
            narrativeDevelopment: 'Urban sees how the room responds.',
            narrativePurpose: 'Show the response to his expertise.',
            description: 'Urban turns from the bronze to the watching officials.',
            castMemberIds: [castMemberId],
            locationIds: [locationId],
            propIds: [],
            screenplayBlockIds: [blockId],
          },
        ],
      },
      idGenerator: createDeterministicIdGenerator(),
    });
    const project = await projectData.readProject({
      homeDir,
      projectName: 'constantinople',
    });
    const coordination = createStudioCoordinationService({ homeDir });
    const now = new Date();
    await claimStudioRuntimeDescriptor({
      homeDir,
      host: '127.0.0.1',
      port: 5173,
      serverUrl: 'http://127.0.0.1:5173',
      now,
    });
    await coordination.appendStudioEvent({
      type: 'studio.browserSessionActive',
      browserSessionId: 'studio_browser_test',
      source: { kind: 'studio', browserSessionId: 'studio_browser_test' },
      createdAt: now.toISOString(),
    });
    await coordination.appendStudioEvent({
      type: 'studio.focusChanged',
      projectRef: {
        name: project.projectName,
        id: project.id,
        storageRoot: path.join(homeDir, 'movies'),
      },
      focus: {
        screen: 'movieStudio',
        selection: {
          type: 'scene',
          id: scene.id as string,
          sceneTab: 'beats',
          beatId: 'beat_test0002',
        },
      },
      source: { kind: 'studio', browserSessionId: 'studio_browser_test' },
      createdAt: now.toISOString(),
    });

    stdout = [];
    stderr = [];
    const jsonExitCode = await runRenkuCli(['studio', 'current', '--json'], {
      homeDir,
      io: captureIo(stdout, stderr),
    });

    expect(jsonExitCode).toBe(0);
    const current = JSON.parse(stdout.join('\n'));
    expect(current.selection).toMatchObject({
      type: 'scene',
      sceneTab: 'beats',
      beatId: 'beat_test0002',
    });
    expect(current.context).toMatchObject({
      kind: 'scene',
      sceneTab: { id: 'beats', label: 'Beats' },
    });

    stdout = [];
    stderr = [];
    const textExitCode = await runRenkuCli(['studio', 'current'], {
      homeDir,
      io: captureIo(stdout, stderr),
    });

    expect(textExitCode).toBe(0);
    expect(stdout).toContain('Current Studio project: constantinople');
    expect(stdout.some((line) =>
      line.startsWith(`Focus: Scene ${scene.title} > Beats`)
    )).toBe(true);
    expect(stderr).toEqual([]);
  });

  it('reports missing Studio dev server status for agents', async () => {
    const exitCode = await runRenkuCli(
      ['studio', 'server', 'status', '--json'],
      {
        homeDir,
        io: captureIo(stdout, stderr),
      }
    );

    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout.join('\n'))).toMatchObject({
      server: {
        running: false,
        canonicalUrl: 'http://localhost:5173',
        descriptor: {
          present: false,
          fresh: false,
          matchesCanonical: false,
          hasCliNotificationToken: false,
        },
      },
      eventStore: {
        path: '~/.local/state/renku/studio-events.jsonl',
        lineCount: 0,
        invalidEventCount: 0,
        warningCount: 0,
      },
      agent: {
        serverPolicy: 'foreground',
        browserUrl: 'http://localhost:5173',
      },
    });
    expect(stderr).toEqual([]);
  });

  it('reports fresh canonical Studio dev server status without exposing tokens', async () => {
    await claimStudioRuntimeDescriptor({
      homeDir,
      host: 'localhost',
      port: 5173,
      serverUrl: 'http://localhost:5173',
      cliNotificationToken: 'notification-token-test',
    });
    const eventStorePath = resolveStudioEventStorePath({ homeDir });
    await fs.mkdir(path.dirname(eventStorePath), { recursive: true });
    await fs.writeFile(
      eventStorePath,
      [
        JSON.stringify({
          id: 'studio_event_unsupported',
          version: '0.1.0',
          createdAt: new Date().toISOString(),
          type: 'studio.focusChanged',
          projectRef: {
            name: 'constantinople',
            id: 'project_test0001',
            storageRoot: path.join(homeDir, 'movies'),
          },
          focus: {
            screen: 'movieStudio',
            selection: { type: 'storyboard' },
          },
          source: {
            kind: 'studio',
            browserSessionId: 'studio_browser_test',
          },
        }),
        '',
      ].join('\n'),
      'utf8'
    );

    const exitCode = await runRenkuCli(
      ['studio', 'server', 'status', '--json'],
      {
        homeDir,
        io: captureIo(stdout, stderr),
      }
    );

    const output = stdout.join('\n');
    expect(exitCode).toBe(0);
    expect(output).not.toContain('notification-token-test');
    expect(JSON.parse(output)).toMatchObject({
      server: {
        running: true,
        canonicalUrl: 'http://localhost:5173',
        descriptor: {
          present: true,
          fresh: true,
          host: 'localhost',
          port: 5173,
          serverUrl: 'http://localhost:5173',
          hasCliNotificationToken: true,
          matchesCanonical: true,
        },
      },
      eventStore: {
        lineCount: 1,
        invalidEventCount: 1,
        warningCount: 1,
      },
      agent: {
        serverPolicy: 'foreground',
        browserUrl: 'http://localhost:5173',
      },
    });
    expect(stderr).toEqual([]);
  });

  it('reports stale Studio dev server descriptors', async () => {
    await claimStudioRuntimeDescriptor({
      homeDir,
      host: 'localhost',
      port: 5173,
      serverUrl: 'http://localhost:5173',
      cliNotificationToken: 'notification-token-test',
      now: new Date('2000-01-01T00:00:00.000Z'),
    });

    const exitCode = await runRenkuCli(
      ['studio', 'server', 'status', '--json'],
      {
        homeDir,
        io: captureIo(stdout, stderr),
      }
    );

    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout.join('\n'))).toMatchObject({
      server: {
        running: false,
        descriptor: {
          present: true,
          fresh: false,
          matchesCanonical: true,
        },
      },
    });
    expect(stderr).toEqual([]);
  });

  it('reports fresh descriptors with dead processes as not running', async () => {
    const descriptorPath = resolveStudioRuntimeDescriptorPath({ homeDir });
    const now = new Date();
    await fs.mkdir(path.dirname(descriptorPath), { recursive: true });
    await fs.writeFile(
      descriptorPath,
      JSON.stringify(
        {
          version: '0.1.0',
          serverInstanceId: 'studio_server_dead_process',
          pid: 0,
          host: 'localhost',
          port: 5173,
          serverUrl: 'http://localhost:5173',
          startedAt: now.toISOString(),
          heartbeatAt: now.toISOString(),
          cliNotificationToken: 'notification-token-test',
        },
        null,
        2
      ),
      'utf8'
    );

    const exitCode = await runRenkuCli(
      ['studio', 'server', 'status', '--json'],
      {
        homeDir,
        io: captureIo(stdout, stderr),
      }
    );

    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout.join('\n'))).toMatchObject({
      server: {
        running: false,
        descriptor: {
          present: true,
          fresh: false,
          matchesCanonical: true,
        },
      },
    });
    expect(stderr).toEqual([]);
  });

  it('reports fresh non-canonical Studio dev server descriptors', async () => {
    await claimStudioRuntimeDescriptor({
      homeDir,
      host: 'localhost',
      port: 5174,
      serverUrl: 'http://localhost:5174',
      cliNotificationToken: 'notification-token-test',
    });

    const exitCode = await runRenkuCli(
      ['studio', 'server', 'status', '--json'],
      {
        homeDir,
        io: captureIo(stdout, stderr),
      }
    );

    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout.join('\n'))).toMatchObject({
      server: {
        running: true,
        canonicalUrl: 'http://localhost:5173',
        descriptor: {
          present: true,
          fresh: true,
          host: 'localhost',
          port: 5174,
          serverUrl: 'http://localhost:5174',
          matchesCanonical: false,
        },
      },
    });
    expect(stderr).toEqual([]);
  });

  it('prints JSON for director context on the current authoring project', async () => {
    await initializeStorageRoot();
    const createExitCode = await createProject();
    if (isMissingSqliteBindings(createExitCode, stderr)) {
      return;
    }
    expect(createExitCode).toBe(0);

    stdout = [];
    stderr = [];
    const directorExitCode = await runRenkuCli(
      ['director', 'context', '--json'],
      { homeDir, io: captureIo(stdout, stderr) }
    );

    expect(directorExitCode).toBe(0);
    expect(JSON.parse(stdout.join('\n'))).toMatchObject({
      valid: true,
      project: {
        name: 'constantinople',
        title: 'Preparation of the Siege',
      },
      screenplay: { exists: false },
      nextSteps: [expect.objectContaining({ id: 'draft-screenplay' })],
      diagnostics: [expect.objectContaining({ code: 'DIRECTOR_CONTEXT002' })],
    });
    expect(stderr).toEqual([]);

    stdout = [];
    stderr = [];
    const propSelectionExitCode = await runRenkuCli(
      [
        'director',
        'context',
        '--selection',
        JSON.stringify({ type: 'props' }),
        '--json',
      ],
      { homeDir, io: captureIo(stdout, stderr) }
    );

    expect(propSelectionExitCode).toBe(0);
    expect(JSON.parse(stdout.join('\n'))).toMatchObject({
      currentSelection: {
        valid: true,
        selection: { type: 'props' },
        context: { surface: 'props' },
      },
    });
    expect(stderr).toEqual([]);
  });

  async function initializeStorageRoot(): Promise<string> {
    const storageRoot = path.join(homeDir, 'movies');
    const exitCode = await runRenkuCli(['init', storageRoot], {
      homeDir,
      io: captureIo(stdout, stderr),
    });
    expect(exitCode).toBe(0);
    stdout = [];
    stderr = [];
    return storageRoot;
  }

  async function createProject(): Promise<number> {
    return await runRenkuCli(
      ['create', 'constantinople', '--title', 'Preparation of the Siege'],
      { homeDir, io: captureIo(stdout, stderr) }
    );
  }

  async function seedCliFacts(): Promise<{ castMemberId: string; locationId: string }> {
    const castPath = path.join(homeDir, 'cast-operations.json');
    await fs.writeFile(
      castPath,
      JSON.stringify(
        {
          kind: 'castOperations',
          operations: [
            {
              operation: 'castMember.add',
              castMember: {
                key: 'urban',
                handle: 'urban',
                name: 'Urban',
              },
            },
          ],
        },
        null,
        2
      ),
      'utf8'
    );
    stdout = [];
    stderr = [];
    const castExitCode = await runRenkuCli(
      ['cast', 'apply', '--file', castPath, '--json'],
      { homeDir, io: captureIo(stdout, stderr) }
    );
    expect(castExitCode).toBe(0);
    const castMemberId = JSON.parse(stdout.join('\n')).generatedIds[0].id as string;

    const locationPath = path.join(homeDir, 'location-operations.json');
    await fs.writeFile(
      locationPath,
      JSON.stringify(
        {
          kind: 'locationOperations',
          operations: [
            {
              operation: 'location.add',
              location: {
                key: 'foundry',
                handle: 'foundry',
                name: 'Foundry',
              },
            },
          ],
        },
        null,
        2
      ),
      'utf8'
    );
    stdout = [];
    stderr = [];
    const locationExitCode = await runRenkuCli(
      ['location', 'apply', '--file', locationPath, '--json'],
      { homeDir, io: captureIo(stdout, stderr) }
    );
    expect(locationExitCode).toBe(0);
    const locationId = JSON.parse(stdout.join('\n')).generatedIds[0].id as string;

    return { castMemberId, locationId };
  }

  async function openProjectAndCreateScreenplay(): Promise<void> {
    stdout = [];
    stderr = [];
    const openExitCode = await runRenkuCli(
      ['project', 'open', 'constantinople', '--json'],
      { homeDir, io: captureIo(stdout, stderr) }
    );
    expect(openExitCode).toBe(0);

    const facts = await seedCliFacts();
    const screenplayPath = path.join(homeDir, 'screenplay.json');
    await fs.writeFile(
      screenplayPath,
      JSON.stringify(minimalScreenplayJson(facts), null, 2),
      'utf8'
    );
    stdout = [];
    stderr = [];
    const screenplayExitCode = await runRenkuCli(
      ['screenplay', 'create', '--file', screenplayPath, '--json'],
      { homeDir, io: captureIo(stdout, stderr) }
    );
    expect(screenplayExitCode).toBe(0);
  }

  /** A character sheet belongs to a costume's casting round, and a costume's Look must be cast first. */
  async function createCharacterSheetRound(
    projectData: ReturnType<typeof createProjectDataService>,
    castMemberId: string,
    candidatePath: string
  ): Promise<string> {
    const project = { homeDir, projectName: 'constantinople' };
    const createRound = async (subject: { kind: 'castLook' | 'castCostume'; id: string }) =>
      (await projectData.createCastingRound({
        ...project,
        document: {
          kind: 'castingRoundCreate',
          subject,
          routes: [{ provider: 'acme', model: { key: 'acme-sheet', name: 'Acme Sheet' }, count: 1 }],
          maxConcurrentGenerations: 1,
          referenceAssetFileIds: [],
          estimatedCost: { amount: 0, currency: 'USD' },
        },
      })).round.id;
    const look = (await projectData.writeCastLooksPlan({
      ...project,
      document: { kind: 'castLooksPlan', castMemberId, looks: [{ name: 'Main', sceneIds: [] }] },
    })).looks[0]!;
    const candidate = await projectData.attachGenerationMedia({
      ...project,
      purpose: 'cast.casting-candidate',
      target: { kind: 'castingRound', id: await createRound({ kind: 'castLook', id: look.id }) },
      sourceProjectRelativePath: candidatePath,
      castingModelKey: 'acme-sheet',
      providerCatalog: FICTIONAL_PROVIDER_DESCRIPTORS,
    });
    await projectData.selectAssetFile({
      ...project,
      target: { kind: 'castLook', id: look.id },
      assetFileId: candidate.assetFile.id,
    });
    const costume = (await projectData.writeCastWardrobePlan({
      ...project,
      document: {
        kind: 'castWardrobePlan',
        castMemberId,
        costumes: [{ name: 'Workshop', lookId: look.id, wardrobe: ['Leather apron'], continuityNotes: [], sceneIds: [] }],
      },
    })).costumes[0]!;
    return await createRound({ kind: 'castCostume', id: costume.id });
  }
});

function captureIo(stdout: string[], stderr: string[]) {
  return {
    stdout: {
      log(message: string) {
        stdout.push(message);
      },
    },
    stderr: {
      error(message: string) {
        stderr.push(message);
      },
    },
  };
}

function minimalScreenplayJson(input: { castMemberId: string; locationId: string }) {
  return {
    opening: [],
    scenes: [
      {
        key: 'first-scene',
        heading: 'INT. FOUNDRY - NIGHT',
        title: 'Urban Enters The Foundry',
        blocks: [
          {
            key: 'first-action',
            type: 'action',
            text: 'Urban studies the cracked bronze.',
          },
        ],
      },
    ],
    sections: [
      { key: 'act-one', type: 'act', title: 'Act I' },
      { key: 'commission', type: 'sequence', title: 'The Commission' },
    ],
    structure: [
      {
        key: 'act-one-entry',
        content: { type: 'section', section: { key: 'act-one' } },
        position: 0,
      },
      {
        key: 'commission-entry',
        parentSection: { key: 'act-one' },
        content: { type: 'section', section: { key: 'commission' } },
        position: 0,
      },
      {
        key: 'first-scene-entry',
        parentSection: { key: 'commission' },
        content: { type: 'scene', scene: { key: 'first-scene' } },
        position: 0,
      },
    ],
    references: [
      {
        key: 'first-scene-cast',
        subject: { type: 'castMember', id: input.castMemberId },
        target: { type: 'scene', scene: { key: 'first-scene' } },
        role: 'presence',
      },
      {
        key: 'first-scene-location',
        subject: { type: 'location', id: input.locationId },
        target: { type: 'scene', scene: { key: 'first-scene' } },
        role: 'setting',
      },
    ],
  };
}

function threeActScreenplayJson(input: { castMemberId: string; locationId: string }) {
  const sceneDefinitions = [
    { act: 'act-one', actTitle: 'The Offer', sequence: 'commission', scene: 'commission-scene', sceneTitle: 'The Refusal' },
    { act: 'act-two', actTitle: 'The Patron', sequence: 'casting', scene: 'casting-scene', sceneTitle: 'The Bargain' },
    { act: 'act-three', actTitle: 'The Sound', sequence: 'siege', scene: 'siege-scene', sceneTitle: 'The Wall Answers' },
  ];
  return {
    opening: [],
    scenes: sceneDefinitions.map((definition) => ({
      key: definition.scene,
      heading: 'INT. FOUNDRY - NIGHT',
      title: definition.sceneTitle,
      blocks: [{
        key: `${definition.scene}-action`,
        type: 'action',
        text: 'Urban studies the cracked bronze and hears the city waiting.',
      }],
    })),
    sections: sceneDefinitions.flatMap((definition) => [
      { key: definition.act, type: 'act', title: definition.actTitle },
      { key: definition.sequence, type: 'sequence', title: definition.sceneTitle },
    ]),
    structure: sceneDefinitions.flatMap((definition, index) => [
      {
        key: `${definition.act}-entry`,
        content: { type: 'section', section: { key: definition.act } },
        position: index,
      },
      {
        key: `${definition.sequence}-entry`,
        parentSection: { key: definition.act },
        content: { type: 'section', section: { key: definition.sequence } },
        position: 0,
      },
      {
        key: `${definition.scene}-entry`,
        parentSection: { key: definition.sequence },
        content: { type: 'scene', scene: { key: definition.scene } },
        position: 0,
      },
    ]),
    references: sceneDefinitions.flatMap((definition) => [
      {
        key: `${definition.scene}-cast`,
        subject: { type: 'castMember', id: input.castMemberId },
        target: { type: 'scene', scene: { key: definition.scene } },
        role: 'presence',
      },
      {
        key: `${definition.scene}-location`,
        subject: { type: 'location', id: input.locationId },
        target: { type: 'scene', scene: { key: definition.scene } },
        role: 'setting',
      },
    ]),
  };
}

function screenplayAnalysisJson(context: {
  screenplay: {
    scenes: Array<{
      id: string;
      title?: string;
    }>;
  };
}) {
  const scenes = context.screenplay.scenes;
  return {
    structureModel: 'threeAct',
    title: 'Three-act screenplay analysis',
    summary:
      'Urban has a clear moral engine, but the opening can sharpen agency.',
    criteria: [
      {
        key: 'dramaticEnergy',
        label: 'Dramatic Energy',
        description: 'How strongly the moment pulls the audience forward.',
      },
      {
        key: 'stakes',
        label: 'Stakes',
        description:
          'How clearly the audience understands what can be lost or gained.',
      },
      {
        key: 'characterAgency',
        label: 'Character Agency',
        description: "How clearly a character's choice drives the story.",
      },
    ],
    actSegments: scenes.map((scene, index) => ({
      role: ['actOne', 'actTwo', 'actThree'][index],
      title: ['The Offer', 'The Patron', 'The Sound'][index],
      synopsis: 'The act presents pressure and moral consequence.',
      sceneIds: [scene.id],
      scoreByCriterion: {
        dramaticEnergy: 60,
        stakes: 55,
        characterAgency: 50,
      },
      critique: cliUsefulCritique(scene.id),
    })),
    keyBeats: [
      ['hook', 'Hook'],
      ['incitingIncident', 'Inciting Incident'],
      ['firstPlotPoint', 'First Plot Point'],
      ['firstPinchPoint', 'First Pinch Point'],
      ['midpoint', 'Midpoint'],
      ['secondPinchPoint', 'Second Pinch Point'],
      ['secondPlotPoint', 'Second Plot Point'],
      ['climax', 'Climax'],
      ['resolution', 'Resolution'],
    ].map(([key, label], index) => ({
      key,
      label,
      ...(index === 0 ? { sceneId: scenes[0]?.id } : {}),
      synopsis: 'The beat tracks the cost of Urban refusing limits.',
      scoreByCriterion: {
        dramaticEnergy: 70,
        stakes: 65,
        characterAgency: 55,
      },
      critique: cliUsefulCritique(scenes[0]?.id),
    })),
    sceneGroups: scenes.map((scene, index) => ({
      title: scene.title ?? `Scene ${index + 1}`,
      synopsis: 'The sequence advances pressure on Urban.',
      sceneIds: [scene.id],
      beatRole: index === 0 ? 'hook' : undefined,
      scoreByCriterion: {
        dramaticEnergy: 60,
        stakes: 58,
        characterAgency: 53,
      },
      critique: cliUsefulCritique(scene.id),
    })),
    sceneAnalyses: scenes.map((scene, index) => ({
      sceneId: scene.id,
      synopsis: 'The scene shows Urban under pressure.',
      beatRole: index === 0 ? 'hook' : undefined,
      scoreByCriterion: {
        dramaticEnergy: 64,
        stakes: 59,
        characterAgency: 51,
      },
      critique: cliUsefulCritique(scene.id),
    })),
    suggestedScenes: [
      {
        placement: { afterSceneId: scenes[0]?.id },
        title: 'The Maker Calculates',
        purpose: 'Give Urban a clearer active choice after the hook.',
        synopsis:
          'Urban privately weighs whether his craft can survive without patronage.',
        rationale:
          'The added beat would make the hook personal instead of only situational.',
        expectedCriterionChanges: [
          {
            criterionKey: 'characterAgency',
            direction: 'increase',
            reason: 'The audience sees Urban choose pressure.',
          },
        ],
      },
    ],
  };
}

function cliUsefulCritique(sceneId?: string) {
  return {
    summary: 'The dramatic pressure is clear, but the choice can be sharper.',
    strengths: ['The scene gives the audience concrete pressure.'],
    concerns: ['Urban reacts before the audience fully sees his want.'],
    evidence: [
      {
        sceneId,
        text: 'The scene emphasizes pressure before a fully active decision.',
      },
    ],
    suggestions: ['Make the decision point more visible on the page.'],
  };
}

function inspirationAnalysisJson(imageFile: string) {
  return {
    kind: 'inspirationAnalysis',
    analysis: {
      thesis: {
        statement: 'Reference images use quiet contrast. The visual logic is restrained and precise.',
        principles: ['Preserve motivated contrast.'],
        imageFiles: [imageFile],
      },
      palette: {
        description: 'Muted colors with disciplined warmth.',
        colors: [
          { hex: '#AABBCC', name: 'Cold dawn', meaning: 'Distance and control.' },
        ],
        observations: [{ text: 'Blue-gray dominates.', imageFiles: [imageFile] }],
      },
      toneMood: {
        tone: 'weathered restraint',
        moodTags: ['restrained'],
        description: 'Low saturation and soft contrast keep the images subdued.',
        imageFiles: [imageFile],
      },
      composition: {
        description: 'Frames favor stillness and pressure.',
        patterns: [
          {
            name: 'Centered pressure',
            description: 'Subjects hold center while negative space bears down.',
            imageFiles: [imageFile],
          },
        ],
      },
      lighting: {
        description: 'Light is motivated and directional.',
        patterns: [
          {
            name: 'Practical falloff',
            description: 'Faces fall away quickly from practical sources.',
            imageFiles: [imageFile],
          },
        ],
      },
      texture: {
        description: 'Surfaces feel tactile and worn.',
        observations: [{ text: 'Soft grain supports worn surfaces.', imageFiles: [imageFile] }],
      },
      inspiredBy: {
        description: 'Visual lineage is treated as affinity, not confirmed influence.',
        items: [
          {
            category: 'cinematographer',
            name: 'Roger Deakins',
            confidence: 'medium',
            why: 'Controlled contrast and disciplined negative space are visible affinities.',
            imageFiles: [imageFile],
          },
        ],
      },
    },
  };
}

function lookbookJson(sourceInspirationFolderIds: string[] = []) {
  return {
    kind: 'productionLookbook',
    productionLookbook: {
      name: 'Contaminated Tenderness',
      thesis: {
        statement:
          'The movie should feel tender and contaminated at once. Beauty is never clean, and threat is never purely hostile.',
        principles: ['Let attraction and danger share the same frame.'],
      },
      palette: {
        description:
          'Acid green marks contamination and tenderness, held against fleshy reds and clinic whites.',
        colors: [
          {
            hex: '#39FF75',
            name: 'Acid tenderness',
            meaning: 'A charged color for care that has become unstable.',
          },
        ],
        observations: [{ text: 'Green should feel alive rather than decorative.' }],
      },
      toneMood: {
        tone: 'surgical intimacy',
        moodTags: ['charged', 'bodily'],
        description: 'Clean surfaces should feel too bright and too close.',
      },
      composition: {
        description: 'Faces and bodies press into symmetrical frames.',
        patterns: [
          {
            id: 'composition-clinical-symmetry',
            name: 'Clinical symmetry',
            description: 'Use centered frames when a body becomes an argument.',
          },
        ],
      },
      lighting: {
        description: 'High-key institutional light breaks into colored threat.',
        patterns: [
          {
            id: 'lighting-contaminated-practicals',
            name: 'Contaminated practicals',
            description: 'Let green sources corrupt otherwise clean environments.',
          },
        ],
      },
      texture: {
        description: 'Skin, gloss, condensation, and plastic carry the image.',
        observations: [
          {
            id: 'texture-biological-clean-rooms',
            text: 'Texture should make clean rooms feel biological.',
          },
        ],
      },
      camera: {
        description: 'The camera is precise until bodily pressure breaks composure.',
        movement: [
          {
            name: 'Controlled drift',
            description: 'Move slowly when desire and unease merge.',
          },
        ],
        motion: [
          {
            name: 'Sudden rupture',
            description: 'Reserve abrupt motion for moments when control collapses.',
          },
        ],
        framing: [
          {
            name: 'Body as diagram',
            description: 'Frame bodies like evidence without losing empathy.',
          },
        ],
      },
    },
    sourceInspirationFolderIds,
  };
}

function storyboardLookbookJson() {
  return {
    kind: 'storyboardLookbook',
    storyboardLookbook: {
      name: 'Graphite Storyboard',
      styleBrief: { text: 'Graphite storyboard frames with clear staging.' },
      lineAndFinish: { text: 'Loose pencil construction with crisp ink accents.' },
      valueAndAccent: { text: 'Soft gray values with restrained warm accents.' },
      guardrails: { text: 'Avoid photoreal stills and decorative text inside panels.' },
    },
    sourceInspirationFolderIds: [],
  };
}

function isMissingSqliteBindings(exitCode: number, stderr: string[]): boolean {
  if (
    exitCode === 1 &&
    stderr.some((line) => line.includes('Could not locate the bindings file'))
  ) {
    console.warn('Skipping CLI create assertion because native bindings are not built.');
    return true;
  }
  return false;
}
