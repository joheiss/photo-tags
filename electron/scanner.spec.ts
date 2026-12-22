import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PhotoDatabase } from './db';
import { exifDateToIso, readCopyOrientation, readPhotoMeta, scanFolder } from './scanner';

const fixtures = path.join(__dirname, 'test-fixtures');

describe('exifDateToIso', () => {
  it('converts EXIF dates to zone-less ISO strings', () => {
    expect(exifDateToIso('2024:07:15 14:30:00')).toBe('2024-07-15T14:30:00');
  });
  it('rejects zeroed or malformed dates', () => {
    expect(exifDateToIso('0000:00:00 00:00:00')).toBeNull();
    expect(exifDateToIso('gestern')).toBeNull();
  });
});

describe('readPhotoMeta', () => {
  it('reads DateTimeOriginal', async () => {
    expect(await readPhotoMeta(path.join(fixtures, 'with-exif.jpg'))).toEqual({
      takenAt: '2024-07-15T14:30:00',
      orientation: 1,
    });
  });
  it('reads the orientation', async () => {
    expect((await readPhotoMeta(path.join(fixtures, 'rotated-90.jpg'))).orientation).toBe(6);
  });
  it('falls back to defaults without EXIF', async () => {
    expect(await readPhotoMeta(path.join(fixtures, 'no-exif.jpg'))).toEqual({
      takenAt: null,
      orientation: 1,
    });
  });
});

describe('readCopyOrientation', () => {
  it('uses the orientation of the copy, except for GIFs', async () => {
    const copy = path.join(fixtures, 'rotated-90.jpg');
    expect(await readCopyOrientation('/fotos/a.heic', copy)).toBe(6);
    expect(await readCopyOrientation('/fotos/a.GIF', copy)).toBe(1);
  });
});

describe('scanFolder', () => {
  let root: string;
  let db: PhotoDatabase;

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'photo-tags-'));
    mkdirSync(path.join(root, 'Urlaub', 'Italien'), { recursive: true });
    mkdirSync(path.join(root, '.versteckt'));
    copyFileSync(
      path.join(fixtures, 'with-exif.jpg'),
      path.join(root, 'Urlaub', 'Italien', 'rom.JPG'),
    );
    copyFileSync(path.join(fixtures, 'no-exif.jpg'), path.join(root, 'start.jpeg'));
    copyFileSync(path.join(fixtures, 'no-exif.jpg'), path.join(root, '.versteckt', 'geheim.jpg'));
    writeFileSync(path.join(root, 'notizen.txt'), 'kein Foto');
    db = new PhotoDatabase(':memory:');
  });

  afterEach(() => {
    db.close();
    rmSync(root, { recursive: true, force: true });
  });

  it('finds JPEGs recursively, skipping hidden folders and other files', async () => {
    const result = await scanFolder(db, root);
    expect(result).toMatchObject({ added: 2, updated: 0, unchanged: 0, missing: 0, total: 2 });

    const photos = db.listPhotos(root);
    expect(photos.map((p) => p.relPath)).toEqual(['start.jpeg', 'Urlaub/Italien/rom.JPG']);
    expect(photos[1]).toMatchObject({
      fileName: 'rom.JPG',
      takenAt: '2024-07-15T14:30:00',
      missing: false,
    });
    expect(db.getSetting('libraryRoot')).toBe(root);
  });

  it('finds other photo formats, treating converted ones as upright', async () => {
    for (const name of ['a.PNG', 'b.webp', 'c.HEIC', 'd.tiff', 'e.dng', 'film.mov']) {
      copyFileSync(path.join(fixtures, 'rotated-90.jpg'), path.join(root, name));
    }
    await scanFolder(db, root);
    const found = db.listPhotos(root).filter((p) => /^[a-f]\w*\./.test(p.relPath));
    expect(found.map((p) => [p.fileName, p.orientation])).toEqual([
      ['a.PNG', 6],
      ['b.webp', 1],
      ['c.HEIC', 1],
      ['d.tiff', 1],
      ['e.dng', 1],
    ]);
  });

  it('re-scans incrementally and removes deleted files', async () => {
    await scanFolder(db, root);

    const changed = path.join(root, 'start.jpeg');
    utimesSync(changed, new Date(), new Date(Date.now() + 5000));
    rmSync(path.join(root, 'Urlaub', 'Italien', 'rom.JPG'));
    copyFileSync(path.join(fixtures, 'no-exif.jpg'), path.join(root, 'neu.jpg'));

    const result = await scanFolder(db, root);
    expect(result).toMatchObject({ added: 1, updated: 1, unchanged: 0, removed: 1, total: 2 });
    expect(db.listPhotos(root).map((p) => p.fileName)).toEqual(['neu.jpg', 'start.jpeg']);
  });

  describe('keeping entries in line with the files', () => {
    /** Relative path -> names of the tags. */
    const tagged = () => {
      const names = new Map(db.listTags().map((t) => [t.id, t.name]));
      return Object.fromEntries(
        db.listPhotos(root).map((p) => [p.relPath, p.tagIds.map((id) => names.get(id)).sort()]),
      );
    };
    const file = (...parts: string[]) => path.join(root, ...parts);
    const idOf = (relPath: string) => db.listPhotos(root).find((p) => p.relPath === relPath)!.id;
    const tag = (relPath: string, name: string) =>
      db.assignTags({ photoIds: [idOf(relPath)], tagIds: [db.createTag(name, null).id] });
    const exec = (sql: string) => (db as unknown as { db: { exec(s: string): void } }).db.exec(sql);
    /** Writes with a modification time in the past, different for each call. */
    let clock = Date.now() - 1_000_000;
    const write = (content: string, ...parts: string[]) => {
      writeFileSync(file(...parts), content);
      const time = new Date((clock += 1000));
      utimesSync(file(...parts), time, time);
    };

    beforeEach(async () => {
      write('A', 'a.jpg');
      write('B', 'b.jpg');
      await scanFolder(db, root);
      tag('a.jpg', 'TagA');
      tag('b.jpg', 'TagB');
      tag('Urlaub/Italien/rom.JPG', 'Rom');
    });

    it('removes deleted photos with their tag assignments, but keeps the tag', async () => {
      rmSync(file('a.jpg'));
      expect(await scanFolder(db, root)).toMatchObject({ removed: 1, moved: 0, missing: 0 });
      expect(tagged()).not.toHaveProperty('a.jpg');
      expect(db.listTags().map((t) => t.name)).toContain('TagA');
    });

    it('keeps id and tags of renamed and moved photos', async () => {
      const id = idOf('a.jpg');
      renameSync(file('a.jpg'), file('neu.jpg'));
      renameSync(file('b.jpg'), file('Urlaub', 'b.jpg'));
      expect(await scanFolder(db, root)).toMatchObject({ added: 0, removed: 0, moved: 2 });
      expect(tagged()).toMatchObject({ 'neu.jpg': ['TagA'], 'Urlaub/b.jpg': ['TagB'] });
      expect(idOf('neu.jpg')).toBe(id);
      expect(Object.keys(tagged())).toHaveLength(4);
    });

    it('follows a renamed folder', async () => {
      renameSync(file('Urlaub'), file('Reisen'));
      await scanFolder(db, root);
      expect(tagged()).toMatchObject({ 'Reisen/Italien/rom.JPG': ['Rom'] });
      expect(tagged()).not.toHaveProperty('Urlaub/Italien/rom.JPG');
    });

    it('recognises a moved file by content if its modification time changed', async () => {
      rmSync(file('a.jpg'));
      write('A', 'Urlaub', 'x.jpg');
      expect(await scanFolder(db, root)).toMatchObject({ moved: 1 });
      expect(tagged()).toMatchObject({ 'Urlaub/x.jpg': ['TagA'] });
    });

    it('handles swapped names', async () => {
      renameSync(file('a.jpg'), file('tmp'));
      renameSync(file('b.jpg'), file('a.jpg'));
      renameSync(file('tmp'), file('b.jpg'));
      await scanFolder(db, root);
      expect(tagged()).toMatchObject({ 'a.jpg': ['TagB'], 'b.jpg': ['TagA'] });
    });

    it('handles a photo taking the name of a deleted one', async () => {
      renameSync(file('b.jpg'), file('a.jpg'));
      expect(await scanFolder(db, root)).toMatchObject({ moved: 1, removed: 1 });
      expect(tagged()).toMatchObject({ 'a.jpg': ['TagB'] });
      expect(tagged()).not.toHaveProperty('b.jpg');
    });

    it('keeps tags on both files if a photo was copied and then edited', async () => {
      write('A', 'a Kopie.jpg');
      write('A bearbeitet', 'a.jpg');
      await scanFolder(db, root);
      expect(tagged()).toMatchObject({ 'a.jpg': ['TagA'], 'a Kopie.jpg': ['TagA'] });
    });

    it('keeps the names apart when identical photos move together', async () => {
      write('gleich', 'c.jpg');
      write('gleich', 'd.jpg');
      await scanFolder(db, root);
      tag('c.jpg', 'TagC');
      tag('d.jpg', 'TagD');
      renameSync(file('c.jpg'), file('Urlaub', 'c.jpg'));
      renameSync(file('d.jpg'), file('Urlaub', 'd.jpg'));
      await scanFolder(db, root);
      expect(tagged()).toMatchObject({ 'Urlaub/c.jpg': ['TagC'], 'Urlaub/d.jpg': ['TagD'] });
    });

    it('recognises moved photos from databases without hashes', async () => {
      exec('UPDATE photos SET content_hash = NULL');
      renameSync(file('a.jpg'), file('neu.jpg'));
      expect(await scanFolder(db, root)).toMatchObject({ moved: 1, removed: 0, unchanged: 3 });
      expect(tagged()).toMatchObject({ 'neu.jpg': ['TagA'] });
      expect(db.knownPhotos().every((p) => p.contentHash)).toBe(true);
    });

    it('hands over tags of entries an earlier version left as missing', async () => {
      const { mtimeMs } = db.knownPhotos().find((p) => p.path === file('a.jpg'))!;
      db.upsertPhoto({
        path: file('alt.jpg'),
        relPath: 'alt.jpg',
        fileName: 'alt.jpg',
        sizeBytes: 1,
        mtimeMs,
        takenAt: null,
        orientation: 1,
      });
      db.setMissing(file('alt.jpg'), true);
      tag('alt.jpg', 'Alt');
      exec('UPDATE photos SET content_hash = NULL');
      await scanFolder(db, root);
      expect(tagged()).toMatchObject({ 'a.jpg': ['Alt', 'TagA'] });
      expect(tagged()).not.toHaveProperty('alt.jpg');
    });

    it('changes nothing if the folder is not reachable', async () => {
      const before = tagged();
      renameSync(root, `${root}-weg`);
      await expect(scanFolder(db, root)).rejects.toThrow('nicht erreichbar');
      renameSync(`${root}-weg`, root);
      expect(tagged()).toEqual(before);
      expect(await scanFolder(db, root)).toMatchObject({ unchanged: 4, removed: 0 });
    });

    it('keeps the entries of an empty folder until told otherwise', async () => {
      const before = tagged();
      renameSync(root, `${root}-weg`);
      mkdirSync(root);
      expect(await scanFolder(db, root)).toMatchObject({ missing: 4, removed: 0, total: 0 });
      expect(db.listPhotos(root).every((p) => p.missing)).toBe(true);

      rmSync(root, { recursive: true });
      renameSync(`${root}-weg`, root);
      expect(await scanFolder(db, root)).toMatchObject({ missing: 0, unchanged: 4 });
      expect(tagged()).toEqual(before);
      expect(db.listPhotos(root).some((p) => p.missing)).toBe(false);

      rmSync(root, { recursive: true });
      mkdirSync(root);
      expect(await scanFolder(db, root, true)).toMatchObject({ removed: 4 });
      expect(db.listPhotos(root)).toEqual([]);
    });

    it('takes the tags along if the library folder itself was renamed', async () => {
      const before = tagged();
      const oldRoot = root;
      root = `${root}-neu`;
      renameSync(oldRoot, root);
      expect(await scanFolder(db, root)).toMatchObject({ moved: 4, added: 0 });
      expect(tagged()).toEqual(before);
      expect(db.listPhotos(oldRoot)).toEqual([]);
    });

    it('does not take entries from another folder that still exists', async () => {
      const other = mkdtempSync(path.join(tmpdir(), 'photo-tags-'));
      copyFileSync(file('a.jpg'), path.join(other, 'a.jpg'));
      expect(await scanFolder(db, other)).toMatchObject({ added: 1, moved: 0 });
      rmSync(other, { recursive: true });
      expect(tagged()).toMatchObject({ 'a.jpg': ['TagA'] });
    });

    it('runs overlapping scans one after the other', async () => {
      renameSync(file('a.jpg'), file('neu.jpg'));
      const results = await Promise.all([scanFolder(db, root), scanFolder(db, root)]);
      expect(results.map((r) => r.moved)).toEqual([1, 0]);
      expect(tagged()).toMatchObject({ 'neu.jpg': ['TagA'] });
    });
  });
});
