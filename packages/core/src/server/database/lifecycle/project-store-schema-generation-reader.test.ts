import { describe, expect, it } from 'vitest';
import {
  ProjectStoreSchemaGenerationResolutionError,
  projectStoreSchemaGenerationFromMigrations,
} from './project-store-schema-generation-reader.js';

function journal(...tags: string[]) {
  return { entries: tags.map((tag) => ({ tag })) };
}

describe('projectStoreSchemaGenerationFromMigrations', () => {
  it('reads the generation the table-creating migration inserts', () => {
    expect(projectStoreSchemaGenerationFromMigrations({
      journal: journal('0000_first', '0001_generation_table', '0002_index'),
      migrationSqlByTag: {
        '0000_first': 'CREATE TABLE `project` (`id` text PRIMARY KEY NOT NULL);',
        '0001_generation_table': [
          'CREATE TABLE `project_store_schema` (`singleton_id` integer PRIMARY KEY NOT NULL, `generation` integer NOT NULL);',
          '--> statement-breakpoint',
          'INSERT INTO `project_store_schema` (`singleton_id`, `generation`) VALUES (1, 82);',
        ].join('\n'),
        '0002_index': 'CREATE INDEX `project_title_idx` ON `project` (`title`);',
      },
    })).toBe(82);
  });

  it('reads the newest migration that updates the generation', () => {
    expect(projectStoreSchemaGenerationFromMigrations({
      journal: journal('0001_generation_table', '0002_breaking_change', '0003_index'),
      migrationSqlByTag: {
        '0001_generation_table': 'INSERT INTO `project_store_schema` (`singleton_id`, `generation`) VALUES (1, 82);',
        '0002_breaking_change': 'ALTER TABLE `project` ADD `title` text;--> statement-breakpoint\nUPDATE `project_store_schema` SET `generation` = 83;',
        '0003_index': 'CREATE INDEX `project_title_idx` ON `project` (`title`);',
      },
    })).toBe(83);
  });

  it('uses the last generation statement inside one migration', () => {
    expect(projectStoreSchemaGenerationFromMigrations({
      journal: journal('0001_generation_table'),
      migrationSqlByTag: {
        '0001_generation_table': [
          'INSERT INTO project_store_schema (singleton_id, generation) VALUES (1, 82);',
          'update project_store_schema set generation = 84;',
        ].join('\n'),
      },
    })).toBe(84);
  });

  it('fails when a journal migration has no SQL', () => {
    expect(() => projectStoreSchemaGenerationFromMigrations({
      journal: journal('0001_generation_table', '0002_missing'),
      migrationSqlByTag: {
        '0001_generation_table': 'INSERT INTO `project_store_schema` (`singleton_id`, `generation`) VALUES (1, 82);',
      },
    })).toThrow(ProjectStoreSchemaGenerationResolutionError);
  });

  it('fails when no migration sets a generation', () => {
    expect(() => projectStoreSchemaGenerationFromMigrations({
      journal: journal('0000_first'),
      migrationSqlByTag: { '0000_first': 'CREATE TABLE `project` (`id` text PRIMARY KEY NOT NULL);' },
    })).toThrow(expect.objectContaining({ code: 'PROJECT_DATA045' }));
  });
});
