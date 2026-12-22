import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { PhotoDatabase } from './db';
import { isDisplayable } from './formats';

export type PhotoRequest = { kind: 'full' | 'thumb'; id: number };

/** Parses photo://full/12 or photo://thumb/12?v=… ; null for anything else. */
export function parsePhotoUrl(url: string): PhotoRequest | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const kind = parsed.hostname;
  const id = Number(parsed.pathname.replace(/^\//, ''));
  if ((kind !== 'full' && kind !== 'thumb') || !Number.isInteger(id) || id <= 0) return null;
  return { kind, id };
}

/** Turns a photo into a small JPEG; injected so it can be faked in tests. */
export type MakeThumbnail = (file: string, maxEdge: number) => Promise<Buffer | null>;
/** Finds a JPEG/PNG version of a photo, null if it cannot be read; see PhotoConverter. */
export type FindDecodable = (file: string) => Promise<string | null>;

export const THUMB_EDGE = 400;

/**
 * Serves photo:// requests. Only photos known to the database can be read,
 * so the renderer cannot use this to read arbitrary files.
 */
export class PhotoRequestHandler {
  constructor(
    private readonly db: PhotoDatabase,
    private readonly thumbDir: string,
    private readonly makeThumbnail: MakeThumbnail,
    private readonly findDecodable: FindDecodable,
    private readonly fetchFile: (fileUrl: string) => Promise<Response> = (u) => fetch(u),
  ) {}

  async handle(request: Request): Promise<Response> {
    const req = parsePhotoUrl(request.url);
    if (!req) return new Response('Bad request', { status: 400 });
    const photo = this.db.getPhotoFile(req.id);
    if (!photo || photo.missing) return new Response('Not found', { status: 404 });

    if (req.kind === 'full') {
      const file = isDisplayable(photo.path) ? photo.path : await this.findDecodable(photo.path);
      if (!file) return new Response('Unsupported', { status: 415 });
      return this.fetchFile(pathToFileURL(file).toString());
    }

    const thumb = await this.thumbnail(req.id, photo.path, photo.version);
    if (!thumb) return new Response('Not found', { status: 404 });
    return new Response(new Uint8Array(thumb), {
      headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'max-age=31536000, immutable' },
    });
  }

  /** Returns a cached thumbnail, creating it on first use. Old versions are removed. */
  private async thumbnail(id: number, file: string, version: number): Promise<Buffer | null> {
    const cacheFile = path.join(this.thumbDir, `${id}-${version}.jpg`);
    try {
      return await readFile(cacheFile);
    } catch {
      // not cached yet
    }
    const data = await this.makeThumbnail(file, THUMB_EDGE);
    if (!data) return null;
    await mkdir(this.thumbDir, { recursive: true });
    await this.removeOldVersions(id);
    await writeFile(cacheFile, data);
    return data;
  }

  /** Deletes thumbnails of photos that are no longer known. */
  async prune(knownIds: ReadonlySet<number>): Promise<void> {
    for (const name of await readdir(this.thumbDir).catch(() => [])) {
      const id = /^(\d+)-/.exec(name)?.[1];
      if (id && !knownIds.has(Number(id))) {
        await rm(path.join(this.thumbDir, name), { force: true });
      }
    }
  }

  private async removeOldVersions(id: number): Promise<void> {
    const prefix = `${id}-`;
    for (const name of await readdir(this.thumbDir)) {
      if (name.startsWith(prefix)) await rm(path.join(this.thumbDir, name), { force: true });
    }
  }
}
