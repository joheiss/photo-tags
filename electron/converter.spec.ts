import { mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { copyFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PhotoConverter, type ConvertFile } from './converter';

describe('PhotoConverter', () => {
  let dir: string;
  let cache: string;
  let heic: string;
  const convert = vi.fn<ConvertFile>();
  let converter: PhotoConverter;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'convert-'));
    cache = path.join(dir, 'cache');
    heic = path.join(dir, 'a.HEIC');
    writeFileSync(heic, 'v1');
    convert.mockReset().mockImplementation((source, target) => copyFile(source, target));
    converter = new PhotoConverter(cache, convert);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(dir, { recursive: true, force: true });
  });

  it('uses JPEG and PNG files as they are', async () => {
    expect(await converter.decodable('/fotos/a.JPG')).toBe('/fotos/a.JPG');
    expect(await converter.decodable('/fotos/a.png')).toBe('/fotos/a.png');
    expect(convert).not.toHaveBeenCalled();
  });

  it('converts once, even for simultaneous requests, and again after a change', async () => {
    const [a, b] = await Promise.all([converter.decodable(heic), converter.decodable(heic)]);
    expect(a).toBe(b);
    expect(await converter.decodable(heic)).toBe(a);
    expect(convert).toHaveBeenCalledTimes(1);

    writeFileSync(heic, 'v2');
    utimesSync(heic, new Date(), new Date(Date.now() + 5000));
    const changed = await converter.decodable(heic);
    expect(readFileSync(changed!, 'utf8')).toBe('v2');
    expect(readdirSync(cache)).toEqual([path.basename(changed!)]);
  });

  it('keeps transparency by converting WebP to PNG, but HEIC to JPEG', async () => {
    const webp = path.join(dir, 'a.webp');
    writeFileSync(webp, 'x');
    expect(await converter.decodable(webp)).toMatch(/\.png$/);
    expect(await converter.decodable(heic)).toMatch(/\.jpg$/);
  });

  it('returns null for unreadable or vanished files and leaves nothing behind', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    convert.mockImplementationOnce(async (_source, target) => {
      await writeFile(target, 'half');
      throw new Error('kaputt');
    });
    expect(await converter.decodable(heic)).toBeNull();
    convert.mockImplementationOnce(async () => {}); // "success" without output
    expect(await converter.decodable(heic)).toBeNull();
    expect(await converter.decodable(path.join(dir, 'weg.heic'))).toBeNull();
    expect(readdirSync(cache)).toEqual([]);
  });

  it('runs at most three conversions at a time', async () => {
    let active = 0;
    let peak = 0;
    convert.mockImplementation(async (_source, target) => {
      peak = Math.max(peak, ++active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active--;
      await writeFile(target, 'x');
    });
    const files = Array.from({ length: 8 }, (_, i) => path.join(dir, `${i}.heic`));
    files.forEach((f) => writeFileSync(f, 'x'));
    const results = await Promise.all(files.map((f) => converter.decodable(f)));
    expect(new Set(results).size).toBe(8);
    expect(peak).toBe(3);
  });

  it('prunes copies of files that are gone', async () => {
    const other = path.join(dir, 'b.heic');
    writeFileSync(other, 'x');
    const kept = await converter.decodable(heic);
    await converter.decodable(other);
    await converter.prune([heic]);
    expect(readdirSync(cache)).toEqual([path.basename(kept!)]);
  });
});
