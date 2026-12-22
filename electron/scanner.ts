import { promises as fs } from 'node:fs';
import path from 'node:path';
import exifr from 'exifr';
import type { ScanResult } from '../shared/api';
import type { PhotoDatabase, PhotoFileInfo } from './db';
import { isNativelyDecodable, isPhotoFile } from './formats';

/** Recursively yields absolute paths of photo files, skipping hidden files and folders. */
export async function* findPhotos(dir: string): AsyncGenerator<string> {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      yield* findPhotos(full);
    } else if (entry.isFile() && isPhotoFile(entry.name)) {
      yield full;
    }
  }
}

export interface PhotoMeta {
  /** Zone-less ISO string, see exifDateToIso. */
  takenAt: string | null;
  /** EXIF orientation 1–8; 1 if absent or invalid. */
  orientation: number;
}

/**
 * Reads capture time and orientation from EXIF. EXIF stores local time without
 * a zone, so we keep it as a zone-less ISO string ("2024-07-15T14:30:00")
 * instead of shifting it through the machine's time zone.
 */
export async function readPhotoMeta(file: string): Promise<PhotoMeta> {
  try {
    const exif = await exifr.parse(file, {
      pick: ['DateTimeOriginal', 'CreateDate', 'Orientation'],
      reviveValues: false,
      translateValues: false,
    });
    const raw: unknown = exif?.DateTimeOriginal ?? exif?.CreateDate;
    const o: unknown = exif?.Orientation;
    return {
      takenAt: typeof raw === 'string' ? exifDateToIso(raw) : null,
      orientation: typeof o === 'number' && o >= 1 && o <= 8 ? o : 1,
    };
  } catch {
    return { takenAt: null, orientation: 1 };
  }
}

/**
 * Orientation of a decodable copy (see PhotoConverter). GIF has no EXIF
 * orientation, but sips copies one from its XMP data although the pixels are
 * already upright, so it must be ignored there.
 */
export async function readCopyOrientation(original: string, copy: string): Promise<number> {
  if (path.extname(original).toLowerCase() === '.gif') return 1;
  return (await readPhotoMeta(copy)).orientation;
}

/** "2024:07:15 14:30:00" -> "2024-07-15T14:30:00"; null for malformed or zeroed dates. */
export function exifDateToIso(raw: string): string | null {
  const m = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(raw.trim());
  if (!m || m[1] === '0000') return null;
  return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`;
}

/**
 * Brings the database in line with the folder on disk: new files are added,
 * changed files (different mtime) re-read, vanished files flagged as missing.
 * Tags of missing photos are kept so nothing is lost if the file comes back.
 */
export async function scanFolder(db: PhotoDatabase, root: string): Promise<ScanResult> {
  const absRoot = path.resolve(root);
  const known = db.knownPhotos(absRoot);
  const seen = new Set<string>();
  const changed: PhotoFileInfo[] = [];
  let added = 0;
  let updated = 0;
  let unchanged = 0;

  for await (const file of findPhotos(absRoot)) {
    seen.add(file);
    const stat = await fs.stat(file);
    const mtimeMs = Math.floor(stat.mtimeMs);
    const previous = known.get(file);
    if (previous === mtimeMs) {
      unchanged++;
      continue;
    }
    previous === undefined ? added++ : updated++;
    const meta = await readPhotoMeta(file);
    // Thumbnails made from a converted copy are already upright.
    if (!isNativelyDecodable(file)) meta.orientation = 1;
    changed.push({
      path: file,
      relPath: path.relative(absRoot, file).split(path.sep).join('/'),
      fileName: path.basename(file),
      sizeBytes: stat.size,
      mtimeMs,
      ...meta,
    });
  }

  const vanished = [...known.keys()].filter((p) => !seen.has(p));

  db.transaction(() => {
    for (const info of changed) db.upsertPhoto(info);
    // Unchanged files may have been flagged missing before; clear that.
    for (const p of seen) db.setMissing(p, false);
    for (const p of vanished) db.setMissing(p, true);
    db.setSetting('libraryRoot', absRoot);
  });

  return {
    root: absRoot,
    added,
    updated,
    unchanged,
    missing: vanished.length,
    total: seen.size,
  };
}
