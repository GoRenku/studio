import { describe, expect, it } from 'vitest';
import { readRenkuCommandTarget } from './command-target.js';

describe('what a renku command needs to run', () => {
  it.each([
    [['cast', 'list', '--json'], { kind: 'currentProject' }],
    [['cast', 'list', '--project', 'harbor', '--json'], { kind: 'namedProject', projectName: 'harbor' }],
    [['--project=harbor', 'info', 'show'], { kind: 'namedProject', projectName: 'harbor' }],
    [['media', 'import', '--file', 'tmp/imports.json'], { kind: 'currentProject' }],
    [['generation', 'context', '--purpose', 'cast.profile', '--target', 'cast:ada'], { kind: 'currentProject' }],
    [['project', 'open', 'harbor'], { kind: 'namedProject', projectName: 'harbor' }],
    [['project', 'migrate', 'harbor'], { kind: 'namedProject', projectName: 'harbor' }],
    [['project', 'current', '--json'], { kind: 'account' }],
    [['project', 'list', '--json'], { kind: 'account' }],
    [['project', 'close'], { kind: 'account' }],
    [['create', 'harbor', '--title', 'Harbor'], { kind: 'newProject', projectName: 'harbor' }],
    [['studio', 'current', '--json'], { kind: 'focusedProject' }],
    [['generation', 'models', 'list', '--json'], { kind: 'account' }],
    [['generation', 'price', 'record', '--provider', 'acme', '--model', 'm', '--file', 'tmp/price.json'], { kind: 'account' }],
    [['generation', 'default-models', 'link', '--file', 'skill:media-producer/references/default-models.json'], { kind: 'account' }],
    [['about'], { kind: 'account' }],
    [['--help'], { kind: 'account' }],
    [['not-a-command'], { kind: 'account' }],
  ])('%j needs %j', (args, target) => {
    expect(readRenkuCommandTarget(args)).toEqual(target);
  });

  it('leaves a command that names no Project where one is required to the account, where it fails with its usual answer', () => {
    expect(readRenkuCommandTarget(['project', 'open'])).toEqual({ kind: 'account' });
    expect(readRenkuCommandTarget(['create'])).toEqual({ kind: 'account' });
  });
});
