import { createHash } from 'node:crypto';
import { createReadStream, promises as fs } from 'node:fs';
import path from 'node:path';
import exifr from 'exifr';
import type { ScanResult } from '../shared/api';
import { UserError, type KnownPhoto, type PhotoDatabase, type PhotoFileInfo } from './db';
import { isNativelyDecodable, isPhotoFile } from './formats';

/** Recursively yields absolute paths of photo files, skipping hidden files and folders. */
export async function* findPhotos(dir: string): AsyncGenerator<string> {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      try {
        yield* findPhotos(full);
      } catch (err) {
        // Deleted or renamed while we were looking; scanFolder looks twice.
        if (!isNotFound(err)) throw err;
      }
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

/** A photo file on disk that is new or whose content changed. */
type FoundFile = PhotoFileInfo & { contentHash: string | null };

interface FolderState {
  files: string[];
  /** Files without an entry, or whose content differs from their entry. */
  fresh: FoundFile[];
  /** Same content, but another modification time. */
  touched: FoundFile[];
  unchanged: number;
  /** Hashes for entries written before hashes were stored. */
  hashes: Map<string, string>;
}

const running = new WeakMap<PhotoDatabase, Promise<unknown>>();

/**
 * Brings the database in line with the folder on disk: new files are added,
 * changed files re-read, renamed and moved files keep their entry (and tags),
 * entries of deleted files are removed.
 *
 * Removing loses tags, so it does not happen if the folder cannot be read, and
 * an entirely empty folder only counts as such with `removeMissing`; until
 * then its photos are flagged as missing.
 */
export function scanFolder(
  db: PhotoDatabase,
  root: string,
  removeMissing = false,
): Promise<ScanResult> {
  // One at a time: each scan relies on the entries it read at the start.
  const previous = running.get(db) ?? Promise.resolve();
  const scan = previous.catch(() => undefined).then(() => runScan(db, root, removeMissing));
  running.set(db, scan);
  return scan;
}

const MAX_ATTEMPTS = 3;

async function runScan(
  db: PhotoDatabase,
  root: string,
  removeMissing: boolean,
): Promise<ScanResult> {
  const absRoot = path.resolve(root);
  const inRoot = (p: string) =>
    p.startsWith(absRoot.endsWith(path.sep) ? absRoot : absRoot + path.sep);
  const all = db.knownPhotos();
  const known = new Map(all.filter((p) => inRoot(p.path)).map((p) => [p.path, p]));

  for (let attempt = 1; ; attempt++) {
    const state = await readFolder(absRoot, known);
    const present = new Set(state.files);
    const vanished = [...known.values()].filter((p) => !present.has(p.path));

    // A file moved while we were looking may be missed in both places, so make
    // sure that nothing changed before removing anything. This also notices a
    // drive that was disconnected in the meantime.
    let stable = true;
    if (vanished.length) {
      const again = await listFiles(absRoot);
      stable = again.length === state.files.length && again.every((f) => present.has(f));
      if (!stable && attempt < MAX_ATTEMPTS) continue;
    }
    const mayRemove = stable && (state.files.length > 0 || removeMissing);

    const freshPaths = new Set(state.fresh.map((f) => f.path));
    const replaced = [...known.values()].filter((p) => freshPaths.has(p.path));
    const { moves, copies } = matchFiles(state.fresh, vanished, replaced);
    const movedTo = new Set([...moves.keys()].map((f) => f.path));
    const movedIds = new Set([...moves.values()].map((p) => p.id));

    // The library folder itself may have been renamed or moved.
    const elsewhere = all.filter((p) => !inRoot(p.path));
    const added = state.fresh.filter((f) => !movedTo.has(f.path) && !known.has(f.path));
    for (const [file, photo] of matchFiles(added, elsewhere, []).moves) {
      if (!(await isGone(photo.path))) continue;
      moves.set(file, photo);
      movedTo.add(file.path);
      movedIds.add(photo.id);
    }

    const rest = state.fresh.filter((f) => !movedTo.has(f.path));
    // Gone, or replaced by another known photo.
    const lost = [...vanished, ...replaced.filter((p) => movedTo.has(p.path))].filter(
      (p) => !movedIds.has(p.id),
    );
    const removed = mayRemove ? lost : lost.filter((p) => present.has(p.path));
    const missing = mayRemove ? [] : lost.filter((p) => !present.has(p.path));

    // Earlier versions kept the old entry of a renamed file as "missing" and
    // added a second one. Hand the tags over before the old entry goes.
    const byKey = new Map<string, string>();
    for (const p of known.values()) {
      if (!present.has(p.path) || freshPaths.has(p.path)) continue;
      for (const key of keysOf({
        ...p,
        contentHash: p.contentHash ?? state.hashes.get(p.path) ?? null,
      }))
        byKey.set(key, p.path);
    }
    const handOver = removed
      .filter((p) => p.missing)
      .map((p) => ({ id: p.id, to: byKey.get(keyOf(p)) }));

    db.transaction(() => {
      for (const { id, to } of handOver) if (to) db.copyTags(id, to);
      db.deletePhotos(removed.map((p) => p.id));
      db.relocatePhotos([...moves].map(([info, photo]) => ({ id: photo.id, info })));
      for (const info of [...rest, ...state.touched]) db.upsertPhoto(info);
      for (const [file, photo] of copies) db.copyTags(photo.id, file.path);
      for (const [p, hash] of state.hashes) db.setContentHash(known.get(p)!.id, hash);
      // Unchanged files may have been flagged missing before; clear that.
      for (const p of state.files) db.setMissing(p, false);
      for (const p of missing) db.setMissing(p.path, true);
      db.setSetting('libraryRoot', absRoot);
    });

    const updated = rest.filter((f) => known.has(f.path)).length;
    return {
      root: absRoot,
      added: rest.length - updated,
      updated: updated + state.touched.length,
      moved: moves.size,
      removed: removed.length,
      unchanged: state.unchanged,
      missing: missing.length,
      total: state.files.length,
    };
  }
}

/** Lists all photos, with an understandable error if a folder cannot be read. */
async function listFiles(root: string): Promise<string[]> {
  const files: string[] = [];
  try {
    for await (const file of findPhotos(root)) files.push(file);
  } catch (err) {
    const folder = (err as NodeJS.ErrnoException).path ?? root;
    throw new UserError(
      `Der Ordner „${folder}“ ist nicht erreichbar oder nicht lesbar. Die Einträge und Tags bleiben unverändert.`,
    );
  }
  return files;
}

async function readFolder(
  root: string,
  known: ReadonlyMap<string, KnownPhoto>,
): Promise<FolderState> {
  const state: FolderState = {
    files: [],
    fresh: [],
    touched: [],
    unchanged: 0,
    hashes: new Map(),
  };
  for (const file of await listFiles(root)) {
    let stat;
    try {
      stat = await fs.stat(file);
    } catch (err) {
      if (isNotFound(err)) continue; // gone since it was listed
      throw err;
    }
    state.files.push(file);
    const mtimeMs = Math.floor(stat.mtimeMs);
    const entry = known.get(file);
    const same = entry?.mtimeMs === mtimeMs && entry.sizeBytes === stat.size;
    if (same && entry.contentHash) {
      state.unchanged++;
      continue;
    }
    const contentHash = await hashFile(file);
    if (same) {
      state.unchanged++;
      if (contentHash) state.hashes.set(file, contentHash);
      continue;
    }
    const meta = await readPhotoMeta(file);
    // Thumbnails made from a converted copy are already upright.
    if (!isNativelyDecodable(file)) meta.orientation = 1;
    const info: FoundFile = {
      path: file,
      relPath: path.relative(root, file).split(path.sep).join('/'),
      fileName: path.basename(file),
      sizeBytes: stat.size,
      mtimeMs,
      contentHash,
      ...meta,
    };
    const touched = contentHash !== null && entry?.contentHash === contentHash;
    (touched ? state.touched : state.fresh).push(info);
  }
  return state;
}

type Content = Pick<KnownPhoto, 'sizeBytes' | 'mtimeMs' | 'contentHash'>;

/** Entries written before hashes were stored are recognised by size and modification time. */
const statKey = (c: Content) => `${c.sizeBytes}:${c.mtimeMs}`;
const keyOf = (c: Content) => c.contentHash ?? statKey(c);
const keysOf = (c: Content) => (c.contentHash ? [c.contentHash, statKey(c)] : [statKey(c)]);

/**
 * Finds out which photo each new or changed file is, by content.
 *
 * `vanished` are photos whose path is gone, `replaced` those whose path now has
 * other content. The latter either moved away, with another photo taking their
 * place (e.g. two swapped names), or were edited in place after making a copy.
 * If no known photo took the place it is treated as an edit, and the copy gets
 * the same tags (`copies`), so tags are not lost either way.
 */
export function matchFiles<F extends FoundFile>(
  files: F[],
  vanished: KnownPhoto[],
  replaced: KnownPhoto[],
): { moves: Map<F, KnownPhoto>; copies: Map<F, KnownPhoto> } {
  const moves = new Map<F, KnownPhoto>();
  const copies = new Map<F, KnownPhoto>();
  const taken = new Set<number>();

  for (const photos of [vanished, replaced]) {
    const byKey = new Map<string, KnownPhoto[]>();
    for (const p of photos) byKey.set(keyOf(p), [...(byKey.get(keyOf(p)) ?? []), p]);
    // Among identical files prefer the same name (moved), then the same folder (renamed).
    const rules: ((f: F, p: KnownPhoto) => boolean)[] = [
      (f, p) => path.basename(p.path) === f.fileName,
      (f, p) => path.dirname(p.path) === path.dirname(f.path),
      () => true,
    ];
    for (const fits of rules) {
      for (const file of files) {
        if (moves.has(file)) continue;
        const photo = keysOf(file)
          .flatMap((key) => byKey.get(key) ?? [])
          .find((p) => !taken.has(p.id) && fits(file, p));
        if (!photo) continue;
        moves.set(file, photo);
        taken.add(photo.id);
      }
    }
  }

  const replacedIds = new Set(replaced.map((p) => p.id));
  for (let changed = true; changed;) {
    changed = false;
    const occupied = new Set([...moves.keys()].map((f) => f.path));
    for (const [file, photo] of moves) {
      if (!replacedIds.has(photo.id) || occupied.has(photo.path)) continue;
      moves.delete(file);
      copies.set(file, photo);
      changed = true;
    }
  }
  return { moves, copies };
}

/** SHA-256 of the content; null if the file cannot be read. */
async function hashFile(file: string): Promise<string | null> {
  const hash = createHash('sha256');
  try {
    for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer);
    return hash.digest('hex');
  } catch {
    return null;
  }
}

function isNotFound(err: unknown): boolean {
  const code = (err as NodeJS.ErrnoException).code;
  return code === 'ENOENT' || code === 'ENOTDIR';
}

/** True if the file does not exist; false if only its drive is not connected. */
async function isGone(file: string): Promise<boolean> {
  const missing = (p: string) =>
    fs.stat(p).then(
      () => false,
      (err: unknown) => isNotFound(err),
    );
  const volume = /^\/Volumes\/[^/]+/.exec(file)?.[0];
  if (volume && (await missing(volume))) return false;
  return missing(file);
}
