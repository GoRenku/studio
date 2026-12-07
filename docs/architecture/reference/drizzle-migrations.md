# Drizzle Migrations

Migration 0104 is a Kit-generated custom migration (plan 0271, ADR 0147). It
clears every saved Screenplay Analysis and the active selection, because
analyses now record turns, a story line and audience questions instead of
0–100 scores, and the old documents cannot be converted: those are judgments
only the analyst can make by reading the Scenes again. It advances
`project_store_schema.generation` to 84. No other table changes; Character
Arcs are stored separately and stay. Local Projects keep the old analyses in
the pre-migration backup file. Renku Cloud makes no backup file and relies on
Durable Object point-in-time restore.

Migration 0103 makes `casting_candidate.model_key` nullable (ADR 0143) with
Drizzle Kit's generated table rebuild. No table references
`casting_candidate`, so the rebuild needs no foreign-key workaround. The only
custom addition advances `project_store_schema.generation` to 83, because
round views now read a null model key. Existing rows are copied unchanged.

Migration 0102 adds the one-row `project_store_schema` table (plan 0261) with
Drizzle Kit's schema generation. The only custom addition inserts its row at
generation 82:
`INSERT INTO project_store_schema (singleton_id, generation) VALUES (1, 82);`.
From this migration on, the project store schema generation lives in that
table instead of `PRAGMA user_version`, because Durable Object SQLite refuses
`PRAGMA user_version`. Older migrations keep their `PRAGMA user_version`
statements as history; nothing reads that value any more. Every existing
Project, Urban Basilica included, gains the table when it next opens. No
existing data changes.

Migration 0101 adds the `generation_job` table (plan 0258, recorded provider
jobs) with Drizzle Kit's schema generation. The only custom addition advances
`user_version` to 81, so every existing Project, Urban Basilica included, gains
the table when it next opens. No existing data changes.

Migration 0099 adds the `shot_plan_staging` table and the nullable JSON columns
`location.set_layout`, `cast_member.stand_in` and `prop.stand_in` with Drizzle
Kit's schema generation (ADR 0131). The only custom addition advances
`user_version` to 79 because Shot Plan and staging reads now query them. No
existing data changes.

Migration 0097 gives `casting_round` one subject (a Look or a costume) using
Drizzle Kit's generated table rebuild with two documented custom edits: the
generated copy selected the new `cast_costume_id` column from the old table,
so the copy writes `NULL` (every existing round is a Look round), and the
`casting_candidate` rows are copied aside and restored around the rebuild
because the transaction ignores the generated `PRAGMA foreign_keys=OFF`.
Custom migration 0098 moves Project Settings to version 10
(`casting.candidateRoutes`, new `casting.characterSheetRoutes`), clears every
`castCostume` selection because no existing sheet belongs to a costume round,
and sets `user_version` to 78.

Migration 0090 adds the nullable internal image-edit source Asset File id using
Drizzle Kit schema generation. The only custom addition advances `user_version`
to 72 because Asset File reads require the new column. Core writes the exact
validated source in the attachment transaction. Existing files and provenance
are preserved; no parent relationship is guessed or backfilled from references.
The relationship is a weak id so collecting a source does not delete its edits.

Migration 0088 adds revision-scoped raw clips and takes without assigning existing
media. Its generation guard advances to 70 because Previs projections query these
tables. Existing Assets and files are preserved unchanged.

Migration 0086 adds the nullable indexed weak Asset `previs_revision_id` column
using Drizzle Kit's schema generation. Kit-generated custom migration 0087 sets
`user_version` to 69 because Asset reads now require that column. It performs no
backfill, ownership change or foreign-key operation. Apply through the existing
Project migration command before opening the updated application.

Date: 2026-05-12

Status: current

Role: reference

Renku Studio uses Drizzle for project-local SQLite databases. The migration
workflow must follow Drizzle Kit's documented codebase-first migration flow.

For installed-package behavior, including what users receive in the distributed
package and how new project creation and release upgrades use the shipped
migration files, see `../project-database-distribution.md`.

Decision history:

- `../../decisions/0011-use-drizzle-kit-for-project-sqlite-migrations.md`

## Source Of Truth

The Drizzle TypeScript schema is the source of truth for table structure:

```text
packages/core/src/server/schema/index.ts
```

Application code must not define table structure in a second place. In
particular, do not create TypeScript arrays of migration SQL and do not copy SQL
from generated migration files into runtime code.

## Generated Migrations

Generated migration files live in:

```text
packages/core/drizzle/
```

They are generated by Drizzle Kit from the schema:

```bash
pnpm drizzle-kit generate --config drizzle.config.ts --name <migration_name>
```

Run that command from:

```text
packages/core
```

The package script is:

```bash
pnpm --filter @gorenku/studio-core db:generate
```

Use the direct Drizzle Kit command when a migration name is needed, because
Drizzle Kit owns the `--name` option.

Generated files include Drizzle's migration journal and schema snapshots. Those
files are part of the migration history and should be committed together with
the SQL migration.

Migration 0079 is an intentional custom-precondition exception around generated
Drizzle SQL. Drizzle Kit generated the table rebuild that removes
`project.cover_file`; the migration adds a leading temporary CHECK-table guard
that aborts before mutation when any legacy value is non-null. This preserves
the rule that a breaking cutover must not silently discard cover data. The
generated rebuild and snapshots remain otherwise unchanged.

## Applying Migrations In Development

Each Renku project owns its own SQLite database:

```text
<storageRoot>/<projectName>/.renku/project.sqlite
```

Core owns Project readiness in installed and development runtimes. Opening a
valid older Project runs the backed-up Drizzle operation before returning a
usable session. CLI and HTTP handlers call Core; they must not decide upgrade
eligibility, apply SQL, or implement historical readers themselves.

Apply migrations to a known project by project name:

```bash
renku project migrate <projectName>
```

For example:

```bash
renku project migrate constantinople
```

This command resolves the configured storage root, finds the project-local
SQLite database, and runs the package-owned Drizzle Kit migration operation.

Before applying migrations to an existing, non-empty project database, core
creates a verified SQLite backup beside the project database:

```text
<storageRoot>/<projectName>/.renku/project-database-backups/
```

Backup filenames include the source schema generation, target schema
generation, UTC timestamp, and a short random suffix. A database that predates
the `project_store_schema` table records no generation, so its backup names
the source generation `unknown` and its report has `sourceSchemaGeneration:
null`:

```text
project-before-migration-from-generation-34-to-35-20260702T132455123Z-8f31c2.sqlite
project-before-migration-from-generation-34-to-35-20260702T132455123Z-8f31c2.json
```

The `.sqlite` file is created with SQLite `VACUUM INTO`, flushed through a writable
non-truncating `r+` file handle, and verified by opening
the backup read-only and running `PRAGMA quick_check`. The `.json` sidecar
records the source database path, backup path, source and target schema
generations, file sizes, and verification result. Migration starts only after
the backup and metadata have been written successfully.

Source SQLite connections and verification connections remain read-only. The
writable flush handle is essential on Windows: `FlushFileBuffers` requires write
access. Core flushes the files on all supported native platforms. macOS also
flushes the containing directory, except for explicit unsupported-operation
errors (`EINVAL`/`ENOTSUP`). Windows Node cannot open that directory handle, so
directory-entry persistence across power loss is not guaranteed there. Process
interruption tests prove process-crash recovery, not literal power-loss durability.
Other I/O errors still block upgrade writes. These results do not establish a
support contract for network, removable, or cloud-synced filesystems.

The core migration report includes:

```ts
{
  projectName: string;
  projectPath: string;
  databasePath: string;
  preMigrationBackup: {
    backupPath: string;
    metadataPath: string;
    createdAt: string;
    sourceSchemaGeneration: number | null;
    targetSchemaGeneration: number;
    sourceDatabaseSizeBytes: number;
    backupDatabaseSizeBytes: number;
  } | null;
}
```

`preMigrationBackup` is `null` only when there was no existing non-empty
database to protect, such as the initial migration during new project creation.

When a direct database path is needed, use the lower-level package command:

```bash
RENKU_PROJECT_DATABASE_PATH=/absolute/path/to/project.sqlite \
  pnpm drizzle-kit migrate --config drizzle.project-migrate.config.ts
```

The package script is:

```bash
RENKU_PROJECT_DATABASE_PATH=/absolute/path/to/project.sqlite \
  pnpm --filter @gorenku/studio-core db:migrate:project
```

`packages/core` owns this migration operation. CLI and Studio call Core's focused
commands and consume its reports and structured diagnostics.

The lower-level `drizzle.project-migrate.config.ts` is protected by the same
core backup gate. If it receives
`RENKU_PROJECT_DATABASE_PRE_MIGRATION_BACKUP_PATH`, it validates the backup and
sidecar metadata before exposing the database URL to Drizzle Kit. If the
environment variable is absent and the target database already exists, the
config creates the backup itself and writes the created backup path to stderr.

## Changing Project Schema

When changing the project SQLite schema:

1. Edit the Drizzle schema in `packages/core/src/server/schema/index.ts`.
2. Generate a migration from `packages/core`:

   ```bash
   pnpm drizzle-kit generate --config drizzle.config.ts --name <migration_name>
   ```

3. Decide whether current runtime code requires a new schema generation.

   A change requires a new schema generation when current reads or writes need
   the new shape to avoid raw SQLite errors or incorrect behavior. Examples:
   renaming a column, removing a table, adding a required column, or adding a
   table that `readProject` now queries unconditionally.

4. If a new schema generation is required:

   - add the documented custom statement
     `UPDATE project_store_schema SET generation = <generation>;`
     to the migration, never `PRAGMA user_version`.
   - choose the next generation after the latest generation that the ordered
     Drizzle migrations insert into or update in `project_store_schema`.

5. Apply migrations to development projects:

   ```bash
   renku project migrate constantinople
   ```

If a migration does not change the schema generation, do not update
`project_store_schema`.

## Config Files

Use separate Drizzle Kit configs for separate jobs:

- `packages/core/drizzle.config.ts` is for generating migrations from the
  TypeScript schema.
- `packages/core/drizzle.project-migrate.config.ts` is for applying migrations
  to one project-local SQLite database and requires
  `RENKU_PROJECT_DATABASE_PATH`.

This separation keeps generation independent from any specific project database
while making runtime migration target selection explicit.

## Custom Migrations

Only use custom migrations when Drizzle Kit cannot express the required
database change from the schema diff.

Before adding a custom migration:

- document why it is needed;
- keep the custom SQL in Drizzle's migration folder;
- run it through Drizzle Kit's migration flow;
- do not create a parallel application-level migration runner.

`0074_backfill_missing_project_base_language.sql` is a narrow data migration
for pre-customer project databases created without the required locale row. It
inserts the canonical `en-US` / `English` base locale only when the database
already has a Project row and `project_locale` is empty. It leaves every
non-empty locale table unchanged, does not run from project open or read paths,
and does not change the schema shape or `user_version`. Drizzle Kit's generated
`0074_snapshot.json` records that unchanged shape. New database creation is
unaffected because migrations run before the Project row is inserted; normal
Core creation then writes the same canonical default.

`0053_drop-obsolete-shot-media-inputs.sql` contains one documented custom
preservation step around Drizzle Kit's generated Take-table rebuild. Drizzle
runs SQLite migrations inside a transaction, so its generated
`PRAGMA foreign_keys=OFF` cannot prevent `DROP TABLE` from cascading into the
current Take Shot-membership and final-video child tables. The migration copies
both child tables to temporary tables before the generated rebuild and restores
them afterward. A transaction-level regression test executes the SQL with
foreign keys enabled and proves that active and discarded child rows survive.

`0068_remove_stale_shot_video_scaffolding.sql` contains the same narrowly
documented preservation pattern for `shot`. Drizzle Kit rebuilds `shot_plan` to
remove its obsolete nullable GenerationSpec foreign key. Because `shot`
references `shot_plan` with `ON DELETE CASCADE`, the migration temporarily
copies all active and discarded Shot rows before the generated parent-table
rebuild and restores them afterward. Its focused transaction-level regression
test runs with foreign keys enabled and proves that Shot rows and unrelated
generation and Asset data survive.

`0073_preserve_screenplay_artifact_history.sql` removes reverse Scene foreign
keys from the former Beat-history/state tables and Dialogue Audio. Drizzle Kit rebuilds the
parent tables, so the migration snapshots the active Beat-revision pointers and
Dialogue Audio Takes before the generated drops, then restores them afterward.
Its focused transaction-level regression test proves that the history, active
pointers, audio setups, and Takes survive both migration and later Scene
deletion with foreign keys enabled.

`0077_asset_tags.sql` is generated from the direct `asset.purpose` to
`asset.tags` schema cutover. Drizzle Kit cannot infer scalar text to JSON-array
data conversion, so the generated migration has one documented custom in-place
conversion: add `tags`, populate null as JSON `[]`, pass every non-null value
through SQLite `json_array(purpose)` to preserve quotes, backslashes, case, and
Unicode as one exact tag, then drop `purpose`. The in-place shape is required
because Drizzle runs migrations inside a transaction and a populated Asset
table cannot be dropped while Asset files, memberships, and selections
reference it. The migration advances project-store schema generation to 62.

`0080_provider_skill_media_provenance.sql` adds a custom conversion before its
generated destructive drops. It projects every attached legacy request into
safe Asset-level generation provenance, aborts on conflicting compound-Asset
sources or unsafe transport data, migrates Project Settings, and then removes
the retired request lifecycle tables. Because Drizzle Kit runs inside a
transaction, its generated `foreign_keys=OFF` statement cannot make an
`asset_file` parent-table rebuild safe. The custom migration instead drops the
obsolete nullable source column in place, preserving retained dialogue and
screenplay children. Its transaction-level regression test proves a retained
child row survives with foreign keys enabled.

`0081_pika_provider_settings.sql` is a data-only custom migration for Project
Settings version 4. It aborts when an existing singleton is not the accepted
version-3 document, changes only `$.version` through `json_set`, preserves every
other JSON value exactly, succeeds for a fresh database with no Settings row,
and does not change `PRAGMA user_version`.

`0092_sectioned_profile_descriptions.sql` (plan 0239) is a data-only custom
migration. It changes no tables or columns:

- It rewrites each non-blank `cast_member`, `location` and `prop`
  `description` to `json_object('overview', <existing text>)`, keeping the
  text word for word.
- Blank or whitespace-only text becomes `NULL`, using the full ECMAScript
  whitespace set recognized by the description schema's `\S` pattern.
- It never guesses sections from the existing text.
- It sets `PRAGMA user_version = 74`, because runtime reads now require the
  sectioned shape.

`0094_casting_looks_costumes_rounds.sql` (plan 0242) is generated by Drizzle
Kit and creates the Cast Look, Cast Costume, Casting Round and Casting
Candidate tables. `0095_casting_data_carry_over.sql` is the custom data
migration that follows it, because the conversions are JSON document
rewrites:

- Each Cast Member whose active Cast Design has costume variants gets one
  "Main" Look, and each variant becomes a `cast_costume` under it in order,
  keeping its label, wardrobe and continuity notes word for word. Variants
  scoped to scenes keep those scenes on the costume and the Look.
- `costume.variants` is removed from every Cast Design revision.
- Shared arcs (`characterArcReference`) are cleared, and the turning point
  field `lookAssetFileId` becomes `characterSheetAssetFileId`.
- Project Settings version 7 becomes version 8 with empty casting defaults;
  the migration aborts when the stored document is not version 7.
- It sets `PRAGMA user_version = 76`, because runtime reads now require these
  shapes and the casting tables.

## Project Store Schema Generation

Renku Studio project databases keep the project-store schema generation in the
one-row `project_store_schema` table (`singleton_id` is always 1). Migration
0102 creates the table and inserts its row; local and cloud Projects both read
it.

This value is not the latest migration number. It records the breaking schema
generation that the current runtime is written for:

- breaking schema changes must increment the core runtime schema generation
  with a documented custom
  `UPDATE project_store_schema SET generation = <new generation>;`
  statement in the migration;
- non-breaking migrations must not update `project_store_schema`;
- runtime project opens must check the table's generation and fail with a
  structured project data error when it does not match the current runtime
  generation.

A database without the `project_store_schema` table predates migration 0102,
so it is older than the current generation. Core treats it like any other
older Project: opening it runs the backed-up migration.

The ordered Drizzle migrations are the source of truth for the current runtime
schema generation. Runtime code derives the expected generation from the newest
migration that inserts or updates the `project_store_schema` row; do not add a
parallel hardcoded runtime constant or test fixture value. The matching runs
over Drizzle Kit's journal and the migration SQL texts without reading files,
so a build that bundles the migrations can derive the same generation.

A schema change is breaking when current runtime reads or writes require the new
shape to avoid raw SQLite errors or incorrect behavior. For example, renaming a
column, removing a table, or adding a table that `readProject` now queries
unconditionally is breaking. Adding an unused optional column or an index is not.

Use Drizzle Kit's custom migration workflow for generation-only updates:

```bash
pnpm drizzle-kit generate --config drizzle.config.ts --custom --name <name>
```

Then add the
`UPDATE project_store_schema SET generation = <generation>;` statement to
the generated SQL file and apply it through the normal Drizzle Kit migration
command.

Migration 0058 has one documented custom preservation step after schema generation.
Drizzle Kit must rebuild `scene_shot_video_take` to remove its self-referencing
`regenerated_from_take_id` column, and SQLite cascades that parent drop into the Take
Shot/image/video child rows even when the generated migration requests foreign keys
off inside the transaction. The migration snapshots all three child tables before
the generated rebuild and restores them afterward. A direct `DROP COLUMN` is not
valid because the retired column participates in a foreign key. The preservation
step is verified on a backup copy with row counts, `foreign_key_check`, and
`quick_check` before any real-project migration.

## Migrations In Renku Cloud

Renku Cloud keeps each Project's database in the SQLite storage of the
Project's Durable Object, its ProjectObject, and runs the same Drizzle Kit
migrations there with Drizzle's `durable-sqlite` migrator
([cloud edition](../cloud-edition.md#database)). Every new migration must
therefore run on Durable Object SQLite as well as on local SQLite.

### Rules For New Migrations

Durable Object SQLite refuses some statements that local SQLite accepts. New
migrations must not use:

- `PRAGMA user_version`, which Durable Object SQLite refuses
  (`SQLITE_AUTH`). The schema generation lives in `project_store_schema`; see
  [Project Store Schema Generation](#project-store-schema-generation).
- `CREATE TEMP TABLE`, or any other temporary table, view or trigger
  (`SQLITE_AUTH`). A preservation step that copies rows aside uses an ordinary
  table that the migration creates and drops itself.
- `BEGIN`, `COMMIT`, `END`, `ROLLBACK`, `SAVEPOINT` or `RELEASE`. Durable
  Object SQLite refuses transaction statements sent through `sql.exec()`; the
  migrator applies every pending migration inside one `transactionSync`.
- a compound `SELECT` of more than 5 terms, such as a long `UNION ALL` chain.
  Wrangler's local runtime refuses the sixth term ("too many terms in compound
  SELECT"); local SQLite allows 500.

Foreign keys are on and enforced in Durable Object SQLite, as in Core's local
sessions, and a migration cannot turn them off: it runs inside a transaction,
where `PRAGMA foreign_keys=OFF` has no effect. A table rebuild that drops a
parent table therefore cascades into its child rows; preserve them as
migrations 0053, 0058 and 0068 do (copy aside, rebuild, restore), with an
ordinary table in place of a temporary one. `PRAGMA defer_foreign_keys`,
`pragma_foreign_key_check` and `pragma_quick_check` work there.

Migrations before 0102 are history and stay as they are. The cloud never
replays them: the oldest database a cloud Project can have is at 0102, which
creates `project_store_schema`.

### Checks Before Deploy

- **The generator refuses.** `generate-project-database.mjs` stops with
  `CLOUD_PROJECT_MIGRATION_REFUSED` when a migration after 0102 holds a
  statement of the list above that Durable Object SQLite refuses (`PRAGMA
  user_version`, a temporary table, view or trigger, a transaction
  statement), naming each migration file and statement number. The rules live
  in `packages/cloud/scripts/durable-sqlite-rules.ts`; the Node stand-in for
  Durable Object storage refuses the same statements.
- **The migrations run in a Durable Object.** The local end-to-end check
  (`pnpm --filter @gorenku/studio-cloud test:end-to-end`) makes a database at
  migration 0102 with Drizzle Kit, loads it into a Durable Object in
  Wrangler's local runtime (`scripts/durable-migration-check-worker.ts`) and
  brings it to the bundled schema as a ProjectObject's start does, so the
  compound-SELECT limit and any refusal the rules do not list fail there. It
  also proves that a newer migration applies and that one Durable Object
  SQLite refuses fails with `PROJECT_DATA042` naming it.

### The Cloud's Template And Bundled Migrations

`packages/cloud/scripts/generate-project-database.mjs` runs before the cloud
package's dev, test and deploy, after Core is built. It writes into the
git-ignored `packages/cloud/generated/`:

- `project-migrations.js`: Core's Drizzle Kit journal and each migration's
  SQL, keyed `m0000`, `m0001`, … as Drizzle's `durable-sqlite` migrator takes
  them, with the schema generation they set, derived by
  `projectStoreSchemaGenerationFromMigrations` as Core derives it;
- `project-template.json`: an empty Project database at that schema, created
  with Core's local lifecycle (Drizzle Kit) in a temporary folder and exported
  as each table's create statement and rows, then its indexes, triggers and
  views. Template values are text, numbers and null only.

The Worker bundles both:

- a new cloud Project starts from the template in one transaction, checked to
  be at the bundled schema generation; no migration runs;
- when a ProjectObject starts, before it serves a request, it refuses a
  database whose generation is newer than the bundled one (`PROJECT_DATA044`),
  applies the bundled migrations newer than the database's
  `__drizzle_migrations` rows in one transaction, and checks the generation.
  A statement Durable Object SQLite refuses rolls the whole step back and
  fails with `PROJECT_DATA042`, naming SQLite's reason;
- there is no backup file: `migrateProject` reports `preMigrationBackup:
  null`, because the object's point-in-time restore covers its database;
- a Project moved in with `renku cloud upload` arrives at the current schema,
  because the command migrates the local database first and Renku Cloud
  refuses another schema before anything is sent; its rows are written with
  the bundled schema at the finish, so no migration runs then;
- the sample film's published rows arrive at the schema of the Renku that
  published them, and the bundled migrations newer than that apply when it is
  placed.

The cloud package's tests load the template and apply migrations in a Node
stand-in for Durable Object storage (`packages/cloud/src/testing/sqlite-durable-storage.ts`):
an in-memory `better-sqlite3` database that enforces foreign keys, runs one
statement per `exec`, and refuses the statements of
`scripts/durable-sqlite-rules.ts` as Durable Object SQLite does. The
compound-SELECT limit is only checked in the Durable Object of the local
end-to-end check.

## Shipped Project Upgrades

Once Renku Studio is used for durable user projects, projects created by a
previous app release may need to move forward to the current schema generation.

The current Core Project-open path automatically upgrades a valid older Project
database through the same backed-up Drizzle migration operation used by
`renku project migrate`. The explicit command remains available:

```text
project database from previous release -> Drizzle migration -> current schema generation
```

`openProjectStore` owns schema readiness before publishing or caching a session.
Migration failures include the verified backup location and do not publish a
usable partial session. Normal runtime does not maintain historical readers.

Studio must not keep readers for historical table shapes in normal runtime
paths.

### Plan 0222 Preservation Exception

The accepted implementation request for plan 0222 requires a custom preservation
step when merging retained Project media into `asset_file`. A structural schema
diff cannot copy authored metadata and ownership from the parent, map parent IDs
to existing file IDs, or convert kind-specific Trash restoration envelopes.
The exact relationship and envelope inventory lives in
[`plans/active/0222-conversion-inventory.md`](../../../plans/active/0222-conversion-inventory.md).

Generate the final schema snapshot with Drizzle Kit. Documented preservation SQL
must validate unambiguous cardinality, normalized paths, ownership, and lifecycle
before destructive operations; preserve dependent rows with foreign keys
enabled; and translate only known application-owned identity fields. Keep file
bytes, authored creative artifacts, provider requests, and historical receipts
unchanged. Any separate data-only migration must be created with
`drizzle-kit generate --custom` and applied through the existing Kit workflow.
No application-level SQL runner or migration registry is authorized.

## Error Behavior

Migration failures must fail fast through core's structured project data error
mechanism.

Do not add implicit schema creation, historical schema readers, or silent defaults.
If the migration config, migration files, project database path, or Drizzle Kit
command is invalid, the operation should fail with a clear core error code.

Backup-specific failures use the project data namespace:

- `PROJECT_DATA046`: pre-migration backup could not be created.
- `PROJECT_DATA047`: pre-migration backup could not be verified.
- `PROJECT_DATA048`: pre-migration backup metadata could not be written.

Errors retain operation, path and available native error details. Cleanup failures
are secondary issues; they do not replace the original cause. A verified published
backup remains on disk if later metadata publication fails. Core clears unrelated
inherited supplied-backup environment before starting its migration child.

After a backup exists, migration and registration failures retain its location
and the failed stage. A cached store is closed before explicit migration. Core
does not cache or return a new usable session until generation validation and
reference registration succeed. A registration transaction failure leaves its
completion marker pending so a repaired Project can be retried.

## Manual Recovery From A Failed Migration

Automatic restore is intentionally not part of the migration lifecycle. A failed
migration may have partially changed the live database, and silently restoring
could hide what happened.

To recover manually:

1. Stop Studio and any CLI process using the project.
2. Locate the backup path from the failed command output or from
   `.renku/project-database-backups/`.
3. Preserve the failed `project.sqlite` together with any `project.sqlite-wal`,
   `project.sqlite-shm`, or `project.sqlite-journal` in one evidence directory.
   Do not remove sidecars while any process still uses the database.
4. Independently open the selected standalone backup read-only, run
   `PRAGMA quick_check`, and confirm its generation and expected saved work.
5. Restore the verified backup into a clean Project copy with a fresh `.renku`
   database location. Copy the Project media separately; the database backup does
   not contain media files. Never combine it with the failed database's sidecars.
6. Use the matching original runtime to inspect the restored copy. Fix the
   migration or storage issue before retrying with the new runtime. Retain the
   failed database, sidecars, backup and metadata until recovery is confirmed.


`0084_shot_plan_previs.sql` adds the Shot Plan type and procedural revision table.
A Kit-generated custom migration, `0085_previs_schema_generation.sql`, advances
`user_version` to 68 because current Shot Plan reads require the new type column.
The generation guard must require migration before those reads; the custom SQL
changes only the guard value and does not transform creative content or identities.

The unified-file upgrade completes bounded reference registration before a
Project session becomes available. `project.asset_file_backfill_version = 1`
marks completion. Discovery covers flat registered Inspiration folders and
recursive research files; the current matching collected folder discard is
excluded. Failure leaves registration and the marker pending for the next open.
A verified database backup precedes all upgrade writes. Completed opens do not
repeat discovery or hashing. New Projects begin complete.
