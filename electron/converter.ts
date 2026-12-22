import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { access, mkdir, readdir, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { isDisplayable, isNativelyDecodable } from './formats';

export type TargetFormat = 'jpeg' | 'png';
/** Converts an image file; injected so tests do not need macOS. */
export type ConvertFile = (source: string, target: string, format: TargetFormat) => Promise<void>;

/** Uses macOS' own image tool, which reads HEIC, TIFF, camera RAW and more. */
export const convertWithSips: ConvertFile = async (source, target, format) => {
  const quality = format === 'jpeg' ? ['-s', 'formatOptions', '90'] : [];
  await promisify(execFile)(
    '/usr/bin/sips',
    ['-s', 'format', format, ...quality, source, '--out', target],
    { timeout: 60_000 },
  );
};

/** Decoding large HEIC/RAW files is expensive, so only a few run at a time. */
const MAX_PARALLEL = 3;

/**
 * Provides JPEG/PNG versions of photos in other formats. They are created on
 * first use and cached outside the photo folder; originals are never touched.
 */
export class PhotoConverter {
  private readonly pending = new Map<string, Promise<string | null>>();
  private readonly waiting: (() => void)[] = [];
  private running = 0;

  constructor(
    private readonly cacheDir: string,
    private readonly convert: ConvertFile = convertWithSips,
  ) {}

  /**
   * Path of a JPEG/PNG with the photo's content: the file itself if possible,
   * otherwise a cached copy. The copy may carry its own EXIF orientation.
   * Null if the file cannot be read.
   */
  async decodable(file: string): Promise<string | null> {
    if (isNativelyDecodable(file)) return file;
    let mtimeMs: number;
    try {
      mtimeMs = Math.floor((await stat(file)).mtimeMs);
    } catch {
      return null;
    }
    // PNG keeps the transparency that WebP, GIF and AVIF may have.
    const format: TargetFormat = isDisplayable(file) ? 'png' : 'jpeg';
    const prefix = cachePrefix(file);
    const name = `${prefix}${mtimeMs}.${format === 'png' ? 'png' : 'jpg'}`;

    let job = this.pending.get(name);
    if (!job) {
      job = this.cachedCopy(file, prefix, name, format).finally(() => this.pending.delete(name));
      this.pending.set(name, job);
    }
    return job;
  }

  /** Deletes copies of all files other than the given ones. */
  async prune(files: string[]): Promise<void> {
    const known = new Set(files.map(cachePrefix));
    for (const name of await readdir(this.cacheDir).catch(() => [])) {
      const prefix = /^[0-9a-f]{32}-/.exec(name)?.[0];
      if (prefix && !known.has(prefix)) await rm(path.join(this.cacheDir, name), { force: true });
    }
  }

  private async cachedCopy(
    file: string,
    prefix: string,
    name: string,
    format: TargetFormat,
  ): Promise<string | null> {
    const target = path.join(this.cacheDir, name);
    if (await exists(target)) return target;

    await this.acquire();
    // Written under a temporary name first, so an aborted run leaves no broken copy behind.
    const temp = path.join(this.cacheDir, `tmp-${randomUUID()}${path.extname(name)}`);
    try {
      await mkdir(this.cacheDir, { recursive: true });
      await this.convert(file, temp, format);
      for (const old of await readdir(this.cacheDir)) {
        if (old.startsWith(prefix)) await rm(path.join(this.cacheDir, old), { force: true });
      }
      await rename(temp, target); // also fails if the tool reported success but wrote nothing
      return target;
    } catch (err) {
      console.warn(`Foto konnte nicht umgewandelt werden: ${file}`, err);
      await rm(temp, { force: true });
      return null;
    } finally {
      this.release();
    }
  }

  private async acquire(): Promise<void> {
    if (this.running < MAX_PARALLEL) this.running++;
    else await new Promise<void>((resolve) => this.waiting.push(resolve));
  }

  private release(): void {
    const next = this.waiting.shift();
    if (next)
      next(); // hands over the slot
    else this.running--;
  }
}

/** Start of the names of all cached copies of a file. */
function cachePrefix(file: string): string {
  return `${createHash('sha256').update(file).digest('hex').slice(0, 32)}-`;
}

async function exists(file: string): Promise<boolean> {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}
