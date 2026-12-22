import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PhotoDatabase } from './db';
import {
  applyOrientation,
  flattenOnWhite,
  resizePhotos,
  resizedPath,
  type Bitmap,
  type ImageCodec,
} from './resizer';

/** A bitmap whose pixels are labelled with letters, row by row. */
function labelled(width: number, height: number, labels: string): Bitmap {
  const data = Buffer.alloc(width * height * 4);
  [...labels].forEach((c, i) => data.writeUInt8(c.charCodeAt(0), i * 4));
  return { data, width, height };
}
const labels = (b: Bitmap) =>
  Array.from({ length: b.width * b.height }, (_, i) => String.fromCharCode(b.data[i * 4])).join('');

describe('resizedPath', () => {
  it('appends _<width> before the extension', () => {
    expect(resizedPath('/fotos/Urlaub/rom.jpg', 1024)).toBe('/fotos/Urlaub/rom_1024.jpg');
    expect(resizedPath('/fotos/a.b.JPEG', 32)).toBe('/fotos/a.b_32.JPEG');
  });
  it('uses .jpg for copies of other formats', () => {
    expect(resizedPath('/fotos/rom.HEIC', 1024)).toBe('/fotos/rom_1024.jpg');
    expect(resizedPath('/fotos/rom.png', 32)).toBe('/fotos/rom_32.jpg');
  });
});

describe('flattenOnWhite', () => {
  it('turns transparent areas white and keeps opaque pixels', () => {
    const data = Buffer.from([0, 0, 0, 0, 10, 20, 30, 255, 50, 0, 0, 128]);
    const out = flattenOnWhite({ data, width: 3, height: 1 });
    expect([...out.data]).toEqual([255, 255, 255, 255, 10, 20, 30, 255, 177, 127, 127, 255]);
  });
});

describe('applyOrientation', () => {
  // ab
  // cd
  // ef   (2 wide, 3 high)
  const src = labelled(2, 3, 'abcdef');
  const cases: [number, number, string][] = [
    [1, 2, 'abcdef'],
    [2, 2, 'badcfe'],
    [3, 2, 'fedcba'],
    [4, 2, 'efcdab'],
    [5, 3, 'acebdf'],
    [6, 3, 'ecafdb'],
    [7, 3, 'fdbeca'],
    [8, 3, 'bdface'],
  ];
  it.each(cases)('orientation %i', (orientation, width, expected) => {
    const out = applyOrientation(src, orientation);
    expect(out.width).toBe(width);
    expect(out.height).toBe(6 / width);
    expect(labels(out)).toBe(expected);
  });
});

describe('resizePhotos', () => {
  let dir: string;
  let db: PhotoDatabase;
  const sizes = new Map<string, { width: number; height: number; orientation: number }>();
  const scaleCalls: [number, number][] = [];
  const codec: ImageCodec = {
    async decode(file) {
      const size = sizes.get(path.basename(file));
      if (!size) return null;
      return {
        ...size,
        scaleTo: (width, height) => {
          scaleCalls.push([width, height]);
          return { data: Buffer.alloc(width * height * 4), width, height };
        },
      };
    },
    encodeJpeg: (b) => Buffer.from(`${b.width}x${b.height}`),
  };

  function addPhoto(name: string, width: number, height: number, orientation = 1): number {
    const file = path.join(dir, name);
    writeFileSync(file, 'original');
    sizes.set(name, { width, height, orientation });
    db.upsertPhoto({
      path: file,
      relPath: name,
      fileName: name,
      sizeBytes: 8,
      mtimeMs: 1,
      takenAt: null,
      orientation,
    });
    return db.listPhotos(dir).find((p) => p.fileName === name)!.id;
  }

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'resize-'));
    db = new PhotoDatabase(':memory:');
    db.setSetting('libraryRoot', dir);
    sizes.clear();
    scaleCalls.length = 0;
  });
  afterEach(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('writes one file per width with proportional height', async () => {
    const id = addPhoto('rom.jpg', 4000, 3000);
    const result = await resizePhotos(db, { photoIds: [id], widths: [1024, 256] }, codec);

    expect(result.skipped).toEqual([]);
    expect(result.created).toEqual([path.join(dir, 'rom_1024.jpg'), path.join(dir, 'rom_256.jpg')]);
    expect(readFileSync(path.join(dir, 'rom_1024.jpg'), 'utf8')).toBe('1024x768');
    expect(readFileSync(path.join(dir, 'rom_256.jpg'), 'utf8')).toBe('256x192');
    expect(readFileSync(path.join(dir, 'rom.jpg'), 'utf8')).toBe('original');
  });

  it('adds the new files to the library and tags them with their width', async () => {
    const a = addPhoto('a.jpg', 2000, 1000);
    const b = addPhoto('b.jpg', 2000, 1000);
    db.createTag('Größe', null); // reused, not duplicated
    await resizePhotos(db, { photoIds: [a, b], widths: [1024, 512] }, codec);
    await resizePhotos(db, { photoIds: [a], widths: [256] }, codec);

    const tags = db.listTags();
    const parent = tags.find((t) => t.name === 'Größe' && t.parentId === null)!;
    const widthTag = (w: number) => tags.find((t) => t.name === String(w))!;
    expect(
      tags
        .filter((t) => t.parentId === parent.id)
        .map((t) => t.name)
        .sort(),
    ).toEqual(['1024', '256', '512']);
    const tagsOf = Object.fromEntries(db.listPhotos(dir).map((p) => [p.fileName, p.tagIds]));
    expect(tagsOf).toEqual({
      'a.jpg': [],
      'a_1024.jpg': [widthTag(1024).id],
      'a_256.jpg': [widthTag(256).id],
      'a_512.jpg': [widthTag(512).id],
      'b.jpg': [],
      'b_1024.jpg': [widthTag(1024).id],
      'b_512.jpg': [widthTag(512).id],
    });
  });

  it('copies the non-size tags of the original', async () => {
    const urlaub = db.createTag('Urlaub', null);
    const italien = db.createTag('Italien', urlaub.id);
    const id = addPhoto('rom.jpg', 2000, 1000);
    db.assignTags({ photoIds: [id], tagIds: [italien.id] });
    await resizePhotos(db, { photoIds: [id], widths: [1024] }, codec);

    // Resizing a copy again must not carry its "Größe > 1024" over to the new one.
    const copy = db.listPhotos(dir).find((p) => p.fileName === 'rom_1024.jpg')!;
    sizes.set('rom_1024.jpg', { width: 1024, height: 512, orientation: 1 });
    await resizePhotos(db, { photoIds: [copy.id], widths: [512] }, codec);

    const tags = db.listTags();
    const widthTag = (w: number) => tags.find((t) => t.name === String(w))!.id;
    const tagsOf = Object.fromEntries(
      db.listPhotos(dir).map((p) => [p.fileName, [...p.tagIds].sort((a, b) => a - b)]),
    );
    expect(tagsOf['rom.jpg']).toEqual([italien.id]);
    expect(tagsOf['rom_1024.jpg']).toEqual([italien.id, widthTag(1024)].sort((a, b) => a - b));
    expect(tagsOf['rom_1024_512.jpg']).toEqual([italien.id, widthTag(512)].sort((a, b) => a - b));
  });

  it('uses the displayed width for rotated photos and writes them upright', async () => {
    // Stored 4000x3000 landscape, displayed as 3000x4000 portrait (orientation 6).
    const id = addPhoto('hoch.jpg', 4000, 3000, 6);
    await resizePhotos(db, { photoIds: [id], widths: [768] }, codec);

    expect(scaleCalls).toEqual([[1024, 768]]);
    expect(readFileSync(path.join(dir, 'hoch_768.jpg'), 'utf8')).toBe('768x1024');
  });

  it('does not upscale and does not overwrite existing files', async () => {
    const id = addPhoto('klein.jpg', 600, 400);
    writeFileSync(path.join(dir, 'klein_512.jpg'), 'keep me');
    const result = await resizePhotos(db, { photoIds: [id], widths: [1024, 512, 256] }, codec);

    expect(result.created).toEqual([path.join(dir, 'klein_256.jpg')]);
    expect(result.skipped).toEqual([
      { fileName: 'klein.jpg', width: 1024, reason: 'too-small' },
      { fileName: 'klein.jpg', width: 512, reason: 'exists' },
    ]);
    expect(readFileSync(path.join(dir, 'klein_512.jpg'), 'utf8')).toBe('keep me');
  });

  it('reports missing and unreadable photos', async () => {
    const gone = addPhoto('weg.jpg', 100, 100);
    db.setMissing(path.join(dir, 'weg.jpg'), true);
    const broken = addPhoto('kaputt.jpg', 100, 100);
    sizes.delete('kaputt.jpg');

    const result = await resizePhotos(db, { photoIds: [gone, broken], widths: [64] }, codec);
    expect(result.created).toEqual([]);
    expect(result.skipped.map((s) => s.reason)).toEqual(['missing', 'unreadable']);
    expect(readdirSync(dir).sort()).toEqual(['kaputt.jpg', 'weg.jpg']);
  });
});
