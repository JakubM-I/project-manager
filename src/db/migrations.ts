import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SqliteDatabase } from './database.js';

export interface MigrationFile {
  readonly version: string;
  readonly fileName: string;
  readonly sql: string;
}

interface AppliedVersionRow {
  version: string;
}

const MIGRATION_FILE_PATTERN = /^(\d{3})_[a-z0-9_-]+\.sql$/;

/** Migration versions the application cannot start without. */
export const REQUIRED_MIGRATION_VERSIONS: readonly string[] = [
  '001',
  '002',
  '003',
  '004',
  '005',
  '006',
  '007',
  '008',
  '009',
  '010',
  '011',
  '012',
  '013',
  '014',
  '015',
];

const CREATE_REGISTRY_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS schema_migrations (
    version TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
`;

/**
 * Locates versioned SQL migrations. A built server reads the copy shipped next
 * to the compiled output; a source run reads the repository `migrations/`
 * directory.
 *
 * The two layouts are distinguished by the running module's own extension:
 * `.ts` means the source tree (`<root>/src/db`), `.js` means a build
 * (`<root>/dist/db`). A build never falls back to another directory, so a
 * missing or incomplete migration copy stops startup.
 */
export function resolveMigrationsDirectory(
  moduleDirectory: string = dirname(fileURLToPath(import.meta.url)),
  isCompiledModule: boolean = fileURLToPath(import.meta.url).endsWith('.js'),
): string {
  const moduleParent = resolve(moduleDirectory, '..');

  // `dist/db` at runtime after a build, `src/db` when run from source.
  const migrationsDirectory = isCompiledModule
    ? resolve(moduleParent, 'migrations')
    : resolve(moduleParent, '..', 'migrations');

  if (!existsSync(migrationsDirectory)) {
    throw new Error(
      `Migration directory is missing at "${migrationsDirectory}". Required migration ${REQUIRED_MIGRATION_VERSIONS.join(', ')} was not found. Run "npm run build" to ship the versioned migrations.`,
    );
  }

  return migrationsDirectory;
}

export function loadMigrations(directory: string): MigrationFile[] {
  const fileNames = readdirSync(directory)
    .filter((fileName) => fileName.endsWith('.sql'))
    .sort();

  const migrations: MigrationFile[] = [];
  const seenVersions = new Set<string>();

  for (const fileName of fileNames) {
    const match = MIGRATION_FILE_PATTERN.exec(fileName);
    if (match === null) {
      throw new Error(`Migration file "${fileName}" does not match NNN_description.sql.`);
    }

    const version = match[1] as string;
    if (seenVersions.has(version)) {
      throw new Error(`Duplicate migration version "${version}" in "${directory}".`);
    }

    seenVersions.add(version);
    migrations.push({
      version,
      fileName,
      sql: readFileSync(resolve(directory, fileName), 'utf8'),
    });
  }

  return migrations;
}

/**
 * Rejects a migration set missing a required version, so an incomplete build
 * cannot start against a schema that skipped its foundation.
 */
export function assertRequiredMigrations(
  migrations: readonly MigrationFile[],
  directory: string,
): void {
  const presentVersions = new Set(migrations.map((migration) => migration.version));

  for (const required of REQUIRED_MIGRATION_VERSIONS) {
    if (!presentVersions.has(required)) {
      throw new Error(
        `Required migration ${required} is missing from "${directory}". Found versions: ${[...presentVersions].join(', ') || 'none'}.`,
      );
    }
  }
}

/**
 * Loads and verifies the migration set for a run. Called before the database is
 * opened so an incomplete build fails without creating or touching any file.
 */
export function prepareMigrations(directory: string): MigrationFile[] {
  const migrations = loadMigrations(directory);
  assertRequiredMigrations(migrations, directory);
  return migrations;
}

/**
 * Applies every unregistered migration in version order and returns the
 * versions applied by this call.
 *
 * Required versions are verified during preparation, so a directory holding only
 * later versions can never apply them alone.
 *
 * Each migration runs in one write-locked transaction together with its
 * registry row: the version check happens after `BEGIN IMMEDIATE`, so a
 * concurrent or repeated start cannot apply the same version twice. A failure
 * rolls back both the DDL and the registry row, leaving an untouched schema.
 */
export function runMigrations(
  database: SqliteDatabase,
  migrations: readonly MigrationFile[],
): string[] {
  const appliedNow: string[] = [];

  for (const migration of migrations) {
    const apply = database.transaction(() => {
      database.exec(CREATE_REGISTRY_TABLE_SQL);

      const existing = database
        .prepare('SELECT version FROM schema_migrations WHERE version = ?')
        .get(migration.version) as AppliedVersionRow | undefined;

      if (existing !== undefined) {
        return;
      }

      database.exec(migration.sql);
      database
        .prepare('INSERT INTO schema_migrations (version, name) VALUES (?, ?)')
        .run(migration.version, migration.fileName);

      appliedNow.push(migration.version);
    });

    apply.immediate();
  }

  return appliedNow;
}
