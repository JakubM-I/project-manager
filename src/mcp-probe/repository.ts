import type { SqliteDatabase } from '../db/database.js';

export interface ProbeMarker {
  readonly probeId: string;
  readonly writtenAt: string;
}

interface MarkerRow {
  probeId: string;
  writtenAt: string;
}

/**
 * The probe's own schema. It is intentionally unrelated to the application
 * migrations: the probe database is a throwaway file created per run.
 */
const CREATE_MARKERS_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS probe_markers (
    probe_id TEXT PRIMARY KEY NOT NULL,
    written_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
`;

const SELECT_MARKER_SQL =
  'SELECT probe_id AS probeId, written_at AS writtenAt FROM probe_markers WHERE probe_id = ?';

const INSERT_MARKER_SQL = 'INSERT OR IGNORE INTO probe_markers (probe_id) VALUES (?)';

/** Reads and writes the single synthetic marker table of the probe database. */
export class ProbeRepository {
  private readonly database: SqliteDatabase;

  constructor(database: SqliteDatabase) {
    this.database = database;
  }

  /** Creates the probe schema. Called before the process starts listening. */
  prepareSchema(): void {
    this.database.exec(CREATE_MARKERS_TABLE_SQL);
  }

  findMarker(probeId: string): ProbeMarker | undefined {
    const row = this.database.prepare(SELECT_MARKER_SQL).get(probeId) as MarkerRow | undefined;
    return row === undefined ? undefined : { probeId: row.probeId, writtenAt: row.writtenAt };
  }

  /**
   * Stores the marker at most once for an identifier and returns the persisted
   * row, so a repeated call can return the previous write instead of a new one.
   */
  recordMarker(probeId: string): ProbeMarker {
    const write = this.database.transaction((id: string): ProbeMarker => {
      this.database.prepare(INSERT_MARKER_SQL).run(id);
      const row = this.database.prepare(SELECT_MARKER_SQL).get(id) as MarkerRow | undefined;
      if (row === undefined) {
        throw new Error(`Probe marker "${id}" could not be stored.`);
      }
      return { probeId: row.probeId, writtenAt: row.writtenAt };
    });

    return write.immediate(probeId);
  }
}
