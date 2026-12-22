import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PhotoDatabase } from './db';
import { PhotoRequestHandler, parsePhotoUrl } from './photo-protocol';

describe('parsePhotoUrl', () => {
  it('accepts full and thumb URLs', () => {
    expect(parsePhotoUrl('photo://full/12')).toEqual({ kind: 'full', id: 12 });
    expect(parsePhotoUrl('photo://thumb/3?v=99')).toEqual({ kind: 'thumb', id: 3 });
  });
  it('rejects everything else', () => {
    for (const url of [
      'photo://other/1',
      'photo://full/abc',
      'photo://full/0',
      'photo://full/../etc',
      'nonsense',
    ]) {
      expect(parsePhotoUrl(url)).toBeNull();
    }
  });
});

describe('PhotoRequestHandler', () => {
  let db: PhotoDatabase;
  let thumbDir: string;
  let resize: ReturnType<typeof vi.fn>;
  let fetchFile: ReturnType<typeof vi.fn>;
  let findDecodable: ReturnType<typeof vi.fn>;
  let handler: PhotoRequestHandler;
  let photoId: number;

  const base = { relPath: 'a.jpg', fileName: 'a.jpg', sizeBytes: 1, takenAt: null, orientation: 1 };

  beforeEach(() => {
    db = new PhotoDatabase(':memory:');
    db.upsertPhoto({ ...base, path: '/fotos/a.jpg', mtimeMs: 1 });
    photoId = db.listPhotos('/fotos')[0].id;
    thumbDir = mkdtempSync(path.join(tmpdir(), 'thumbs-'));
    resize = vi.fn(async () => Buffer.from('thumb'));
    findDecodable = vi.fn(async () => '/cache/x.jpg');
    fetchFile = vi.fn(async () => new Response('full'));
    handler = new PhotoRequestHandler(db, thumbDir, resize, findDecodable, fetchFile);
  });

  afterEach(() => {
    db.close();
    rmSync(thumbDir, { recursive: true, force: true });
  });

  const get = (url: string) => handler.handle(new Request(url));

  it('serves the original file for known photos', async () => {
    const res = await get(`photo://full/${photoId}`);
    expect(await res.text()).toBe('full');
    expect(fetchFile).toHaveBeenCalledWith('file:///fotos/a.jpg');
  });

  it('serves WebP as it is, but HEIC as a converted copy', async () => {
    db.upsertPhoto({ ...base, path: '/fotos/b.webp', mtimeMs: 1 });
    db.upsertPhoto({ ...base, path: '/fotos/c.HEIC', mtimeMs: 1 });
    const id = (p: string) => db.listPhotos('/fotos').find((x) => x.path === p)!.id;

    await get(`photo://full/${id('/fotos/b.webp')}`);
    expect(fetchFile).toHaveBeenLastCalledWith('file:///fotos/b.webp');
    await get(`photo://full/${id('/fotos/c.HEIC')}`);
    expect(fetchFile).toHaveBeenLastCalledWith('file:///cache/x.jpg');

    findDecodable.mockResolvedValue(null);
    expect((await get(`photo://full/${id('/fotos/c.HEIC')}`)).status).toBe(415);
  });

  it('returns 404 for unknown or missing photos and 400 for bad URLs', async () => {
    expect((await get('photo://full/999')).status).toBe(404);
    db.setMissing('/fotos/a.jpg', true);
    expect((await get(`photo://full/${photoId}`)).status).toBe(404);
    expect((await get('photo://full/x')).status).toBe(400);
  });

  it('creates a thumbnail once and serves it from the cache afterwards', async () => {
    expect(await (await get(`photo://thumb/${photoId}`)).text()).toBe('thumb');
    expect(await (await get(`photo://thumb/${photoId}`)).text()).toBe('thumb');
    expect(resize).toHaveBeenCalledTimes(1);
    expect(readdirSync(thumbDir)).toEqual([`${photoId}-1.jpg`]);
  });

  it('replaces the cached thumbnail when the file changes', async () => {
    await get(`photo://thumb/${photoId}`);
    db.upsertPhoto({ ...base, path: '/fotos/a.jpg', mtimeMs: 2 });
    await get(`photo://thumb/${photoId}`);
    expect(resize).toHaveBeenCalledTimes(2);
    expect(readdirSync(thumbDir)).toEqual([`${photoId}-2.jpg`]);
  });

  it('prunes thumbnails of photos that are gone', async () => {
    db.upsertPhoto({ ...base, path: '/fotos/b.jpg', mtimeMs: 1 });
    await get(`photo://thumb/${photoId}`);
    await get(`photo://thumb/${photoId + 1}`);
    await handler.prune(new Set([photoId]));
    expect(readdirSync(thumbDir)).toEqual([`${photoId}-1.jpg`]);
  });
});
