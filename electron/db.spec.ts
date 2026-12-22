import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PhotoDatabase } from './db';

describe('PhotoDatabase', () => {
  let db: PhotoDatabase;

  beforeEach(() => {
    db = new PhotoDatabase(':memory:');
  });
  afterEach(() => db.close());

  it('applies all migrations on a fresh database', () => {
    expect(db.schemaVersion).toBe(3);
  });

  it('stores and overwrites settings', () => {
    expect(db.getSetting('libraryRoot')).toBeNull();
    db.setSetting('libraryRoot', '/a');
    db.setSetting('libraryRoot', '/b');
    expect(db.getSetting('libraryRoot')).toBe('/b');
  });

  it('lists only photos below the given root, sorted by relative path', () => {
    const base = { sizeBytes: 1, mtimeMs: 1, takenAt: null, orientation: 1 };
    db.upsertPhoto({ ...base, path: '/fotos/b.jpg', relPath: 'b.jpg', fileName: 'b.jpg' });
    db.upsertPhoto({ ...base, path: '/fotos/A/a.jpg', relPath: 'A/a.jpg', fileName: 'a.jpg' });
    db.upsertPhoto({ ...base, path: '/fotos-alt/c.jpg', relPath: 'c.jpg', fileName: 'c.jpg' });

    expect(db.listPhotos('/fotos').map((p) => p.relPath)).toEqual(['A/a.jpg', 'b.jpg']);
  });

  it('treats % and _ in the root path literally', () => {
    const base = {
      sizeBytes: 1,
      mtimeMs: 1,
      takenAt: null,
      orientation: 1,
      relPath: 'x.jpg',
      fileName: 'x.jpg',
    };
    db.upsertPhoto({ ...base, path: '/100%_fotos/x.jpg' });
    db.upsertPhoto({ ...base, path: '/100abfotos/x.jpg' });
    expect(db.listPhotos('/100%_fotos')).toHaveLength(1);
  });

  it('looks up the file of a photo by id', () => {
    db.upsertPhoto({
      path: '/fotos/a.jpg',
      relPath: 'a.jpg',
      fileName: 'a.jpg',
      sizeBytes: 1,
      mtimeMs: 42,
      takenAt: null,
      orientation: 6,
    });
    const [photo] = db.listPhotos('/fotos');
    expect(photo).toMatchObject({ orientation: 6, version: 42 });
    expect(db.getPhotoFile(photo.id)).toEqual({
      path: '/fotos/a.jpg',
      version: 42,
      missing: false,
      orientation: 6,
    });
    expect(db.getPhotoFile(999)).toBeNull();
  });

  it('does not reuse the id of a deleted photo', () => {
    const base = { relPath: '', fileName: '', sizeBytes: 1, mtimeMs: 1, takenAt: null };
    db.upsertPhoto({ ...base, orientation: 1, path: '/f/a.jpg' });
    const [a] = db.listPhotos('/f');
    db.deletePhotos([a.id]);
    db.upsertPhoto({ ...base, orientation: 1, path: '/f/b.jpg' });
    expect(db.listPhotos('/f')[0].id).toBeGreaterThan(a.id);
  });

  it('enforces unique tag names among siblings, case-insensitively', () => {
    const exec = (sql: string) => (db as unknown as { db: { exec(s: string): void } }).db.exec(sql);
    exec("INSERT INTO tags (id, name) VALUES (1, 'Urlaub')");
    exec("INSERT INTO tags (name, parent_id) VALUES ('Italien', 1)");
    expect(() => exec("INSERT INTO tags (name) VALUES ('urlaub')")).toThrow();
    expect(() => exec("INSERT INTO tags (name, parent_id) VALUES ('italien', 1)")).toThrow();
    // Same name under a different parent is fine.
    exec("INSERT INTO tags (name) VALUES ('Italien')");
  });
});
