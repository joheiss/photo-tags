import { DatabaseSync } from 'node:sqlite';
import type { PhotoDto } from '../shared/api';

/** Each entry upgrades the schema by one version. Never edit an entry once released. */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE photos (
    id         INTEGER PRIMARY KEY,
    path       TEXT    NOT NULL UNIQUE,
    rel_path   TEXT    NOT NULL,
    file_name  TEXT    NOT NULL,
    size_bytes INTEGER NOT NULL,
    mtime_ms   INTEGER NOT NULL,
    taken_at   TEXT,
    missing    INTEGER NOT NULL DEFAULT 0,
    added_at   TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );

  CREATE TABLE tags (
    id        INTEGER PRIMARY KEY,
    name      TEXT    NOT NULL,
    parent_id INTEGER REFERENCES tags(id) ON DELETE CASCADE
  );
  -- Sibling names must be unique; COALESCE makes this work for root tags (parent_id NULL).
  CREATE UNIQUE INDEX tags_unique_sibling ON tags (COALESCE(parent_id, 0), name COLLATE NOCASE);

  CREATE TABLE photo_tags (
    photo_id INTEGER NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
    tag_id   INTEGER NOT NULL REFERENCES tags(id)   ON DELETE CASCADE,
    PRIMARY KEY (photo_id, tag_id)
  );
  CREATE INDEX photo_tags_by_tag ON photo_tags (tag_id);
  `,
  `
  ALTER TABLE photos ADD COLUMN orientation INTEGER NOT NULL DEFAULT 1;
  -- Force the next scan to re-read EXIF so existing rows get their orientation.
  UPDATE photos SET mtime_ms = -1;
  `,
];

export interface PhotoFileInfo {
  path: string;
  relPath: string;
  fileName: string;
  sizeBytes: number;
  mtimeMs: number;
  takenAt: string | null;
  orientation: number;
}

interface PhotoRow {
  id: number;
  path: string;
  rel_path: string;
  file_name: string;
  size_bytes: number;
  taken_at: string | null;
  orientation: number;
  mtime_ms: number;
  missing: number;
}

export class PhotoDatabase {
  private readonly db: DatabaseSync;

  constructor(filename: string) {
    this.db = new DatabaseSync(filename);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
    this.migrate();
  }

  close(): void {
    this.db.close();
  }

  get schemaVersion(): number {
    const row = this.db.prepare('PRAGMA user_version').get() as { user_version: number };
    return row.user_version;
  }

  private migrate(): void {
    for (let v = this.schemaVersion; v < MIGRATIONS.length; v++) {
      this.transaction(() => {
        this.db.exec(MIGRATIONS[v]);
        this.db.exec(`PRAGMA user_version = ${v + 1}`);
      });
    }
  }

  transaction<T>(fn: () => T): T {
    this.db.exec('BEGIN');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  getSetting(key: string): string | null {
    const row = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as
      { value: string } | undefined;
    return row?.value ?? null;
  }

  setSetting(key: string, value: string): void {
    this.db
      .prepare(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      )
      .run(key, value);
  }

  /** Map of absolute path -> mtime for every known photo below `root`. */
  knownPhotos(root: string): Map<string, number> {
    const rows = this.db
      .prepare("SELECT path, mtime_ms FROM photos WHERE path LIKE ? ESCAPE '\\'")
      .all(likePrefix(root)) as { path: string; mtime_ms: number }[];
    return new Map(rows.map((r) => [r.path, r.mtime_ms]));
  }

  upsertPhoto(info: PhotoFileInfo): void {
    this.db
      .prepare(
        `INSERT INTO photos (path, rel_path, file_name, size_bytes, mtime_ms, taken_at, orientation, missing)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0)
         ON CONFLICT(path) DO UPDATE SET
           rel_path = excluded.rel_path,
           file_name = excluded.file_name,
           size_bytes = excluded.size_bytes,
           mtime_ms = excluded.mtime_ms,
           taken_at = excluded.taken_at,
           orientation = excluded.orientation,
           missing = 0`,
      )
      .run(
        info.path,
        info.relPath,
        info.fileName,
        info.sizeBytes,
        info.mtimeMs,
        info.takenAt,
        info.orientation,
      );
  }

  setMissing(path: string, missing: boolean): void {
    this.db.prepare('UPDATE photos SET missing = ? WHERE path = ?').run(missing ? 1 : 0, path);
  }

  listPhotos(root: string): PhotoDto[] {
    const rows = this.db
      .prepare(
        `SELECT id, path, rel_path, file_name, size_bytes, taken_at, orientation, mtime_ms, missing
         FROM photos WHERE path LIKE ? ESCAPE '\\'
         ORDER BY rel_path COLLATE NOCASE`,
      )
      .all(likePrefix(root)) as unknown as PhotoRow[];
    return rows.map((r) => ({
      id: r.id,
      path: r.path,
      relPath: r.rel_path,
      fileName: r.file_name,
      sizeBytes: r.size_bytes,
      takenAt: r.taken_at,
      orientation: r.orientation,
      version: r.mtime_ms,
      missing: r.missing === 1,
    }));
  }

  /** Location and version of a known photo, or null if the id is unknown. */
  getPhotoFile(id: number): { path: string; version: number; missing: boolean } | null {
    const row = this.db
      .prepare('SELECT path, mtime_ms, missing FROM photos WHERE id = ?')
      .get(id) as { path: string; mtime_ms: number; missing: number } | undefined;
    return row ? { path: row.path, version: row.mtime_ms, missing: row.missing === 1 } : null;
  }
}

/** LIKE pattern matching every path inside `dir` (escapes %, _ and \). */
function likePrefix(dir: string): string {
  const sep = dir.includes('\\') && !dir.includes('/') ? '\\' : '/';
  const withSep = dir.endsWith(sep) ? dir : dir + sep;
  return withSep.replace(/[\\%_]/g, (c) => '\\' + c) + '%';
}
