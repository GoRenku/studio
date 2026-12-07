import fs from 'node:fs/promises';
import path from 'node:path';
import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';

describe('migration 0104 clears scored Screenplay Analyses', () => {
  it('clears every saved analysis and the active selection, and moves to generation 84', async () => {
    const sqlite = createDatabase();
    try {
      sqlite.exec(`
        insert into screenplay_analysis values ('analysis_1', 'threeAct', '{"title":"Scored"}', 'created', 'updated');
        insert into screenplay_analysis values ('analysis_2', 'threeAct', '{"title":"Scored again"}', 'created', 'updated');
        insert into screenplay_analysis_state values ('screenplay-analysis-state', 'analysis_2', 'created', 'updated');
      `);

      sqlite.exec((await migrationSql()).replaceAll('--> statement-breakpoint', ''));

      expect(sqlite.prepare('select count(*) from screenplay_analysis').pluck().get()).toBe(0);
      expect(sqlite.prepare('select * from screenplay_analysis_state').all()).toEqual([
        { id: 'screenplay-analysis-state', active_analysis_id: null, created_at: 'created', updated_at: 'updated' },
      ]);
      expect(sqlite.prepare('select generation from project_store_schema').pluck().get()).toBe(84);
      expect(sqlite.pragma('foreign_key_check')).toEqual([]);
    } finally {
      sqlite.close();
    }
  });
});

function createDatabase(): Database.Database {
  const sqlite = new Database(':memory:');
  sqlite.pragma('foreign_keys = ON');
  sqlite.exec(`
    create table project_store_schema (singleton_id integer primary key, generation integer not null);
    insert into project_store_schema values (1, 83);
    create table screenplay_analysis (id text primary key, structure_model text not null, document text not null, created_at text not null, updated_at text not null);
    create table screenplay_analysis_state (
      id text primary key,
      active_analysis_id text references screenplay_analysis(id) on delete set null,
      created_at text not null,
      updated_at text not null
    );
  `);
  return sqlite;
}

async function migrationSql(): Promise<string> {
  return fs.readFile(path.join(process.cwd(), 'drizzle', '0104_clear_scored_screenplay_analyses.sql'), 'utf8');
}
