import { copyFileSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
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

  it('re-scans incrementally and flags deleted files as missing', async () => {
    await scanFolder(db, root);

    const changed = path.join(root, 'start.jpeg');
    utimesSync(changed, new Date(), new Date(Date.now() + 5000));
    rmSync(path.join(root, 'Urlaub', 'Italien', 'rom.JPG'));
    copyFileSync(path.join(fixtures, 'no-exif.jpg'), path.join(root, 'neu.jpg'));

    const result = await scanFolder(db, root);
    expect(result).toMatchObject({ added: 1, updated: 1, unchanged: 0, missing: 1, total: 2 });
    const rom = db.listPhotos(root).find((p) => p.fileName === 'rom.JPG');
    expect(rom?.missing).toBe(true);
  });

  it('clears the missing flag when a file comes back', async () => {
    const file = path.join(root, 'start.jpeg');
    await scanFolder(db, root);
    const mtime = new Date(Math.floor(Date.now() / 1000) * 1000 - 60_000);
    utimesSync(file, mtime, mtime);
    await scanFolder(db, root);

    rmSync(file);
    await scanFolder(db, root);
    copyFileSync(path.join(fixtures, 'no-exif.jpg'), file);
    utimesSync(file, mtime, mtime);

    const result = await scanFolder(db, root);
    expect(result.unchanged).toBe(2);
    expect(db.listPhotos(root).every((p) => !p.missing)).toBe(true);
  });
});
