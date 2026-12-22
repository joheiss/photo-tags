import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ResizeRequest, ResizeResult } from '../shared/api';
import type { PhotoDatabase } from './db';
import { isJpeg } from './formats';
import { scanFolder } from './scanner';

/** A raw 4-bytes-per-pixel bitmap. The channel order does not matter here. */
export interface Bitmap {
  data: Buffer;
  width: number;
  height: number;
}

/** A decoded source image; injected so tests need no Electron. */
export interface DecodedImage {
  width: number;
  height: number;
  /** EXIF orientation of the decoded data, which may be a converted copy. */
  orientation: number;
  /** Scales the image (as stored, without EXIF rotation) to exactly this size. */
  scaleTo(width: number, height: number): Bitmap;
}

export interface ImageCodec {
  decode(file: string): Promise<DecodedImage | null>;
  encodeJpeg(bitmap: Bitmap): Buffer;
}

type Written = { file: string; width: number; sourceId: number };

/** "/a/foto.jpg", 1024 -> "/a/foto_1024.jpg"; copies of other formats become .jpg, too. */
export function resizedPath(file: string, width: number): string {
  const ext = path.extname(file);
  return path.join(
    path.dirname(file),
    `${path.basename(file, ext)}_${width}${isJpeg(file) ? ext : '.jpg'}`,
  );
}

/**
 * Puts a bitmap with premultiplied alpha on a white background, because JPEG
 * has no transparency and would show those areas in black.
 */
export function flattenOnWhite(bitmap: Bitmap): Bitmap {
  const data = Buffer.from(bitmap.data);
  for (let i = 0; i < data.length; i += 4) {
    const rest = 255 - data[i + 3];
    if (rest === 0) continue;
    for (let c = i; c < i + 3; c++) data[c] = Math.min(255, data[c] + rest);
    data[i + 3] = 255;
  }
  return { ...bitmap, data };
}

/** EXIF orientations 5–8 swap width and height when displayed. */
export function swapsAxes(orientation: number): boolean {
  return orientation >= 5 && orientation <= 8;
}

/** For each EXIF orientation: which source pixel ends up at (x, y) of the upright image. */
const SOURCE_PIXEL: Record<
  number,
  (x: number, y: number, W: number, H: number) => [number, number]
> = {
  2: (x, y, W) => [W - 1 - x, y], // mirrored horizontally
  3: (x, y, W, H) => [W - 1 - x, H - 1 - y], // rotated 180°
  4: (x, y, _W, H) => [x, H - 1 - y], // mirrored vertically
  5: (x, y) => [y, x], // transposed
  6: (x, y, _W, H) => [y, H - 1 - x], // needs 90° clockwise
  7: (x, y, W, H) => [W - 1 - y, H - 1 - x], // transverse
  8: (x, y, W) => [W - 1 - y, x], // needs 90° counter-clockwise
};

/**
 * Rotates/mirrors a bitmap so that it looks upright without EXIF orientation,
 * which the encoder does not write. Works on whole 4-byte pixels.
 */
export function applyOrientation(src: Bitmap, orientation: number): Bitmap {
  if (orientation < 2 || orientation > 8) return src;
  const { width: W, height: H, data } = src;
  const swap = swapsAxes(orientation);
  const w = swap ? H : W;
  const h = swap ? W : H;
  const out = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [sx, sy] = SOURCE_PIXEL[orientation](x, y, W, H);
      data.copy(out, (y * w + x) * 4, (sy * W + sx) * 4, (sy * W + sx) * 4 + 4);
    }
  }
  return { data: out, width: w, height: h };
}

/**
 * Writes one scaled copy per photo and width next to the original.
 * The width leads, the height follows proportionally (as displayed, i.e. after
 * EXIF rotation). Existing files are left alone, and photos narrower than the
 * target width are skipped instead of being blown up.
 */
export async function resizePhotos(
  db: PhotoDatabase,
  request: ResizeRequest,
  codec: ImageCodec,
): Promise<ResizeResult> {
  const result: ResizeResult = { created: [], skipped: [] };
  const written: Written[] = [];
  const widths = [...new Set(request.widths)].sort((a, b) => b - a);

  for (const id of request.photoIds) {
    const photo = db.getPhotoFile(id);
    if (!photo) continue;
    const fileName = path.basename(photo.path);
    const skip = (width: number, reason: ResizeResult['skipped'][number]['reason']) =>
      result.skipped.push({ fileName, width, reason });

    if (photo.missing) {
      widths.forEach((w) => skip(w, 'missing'));
      continue;
    }
    const image = await codec.decode(photo.path);
    if (!image) {
      widths.forEach((w) => skip(w, 'unreadable'));
      continue;
    }

    const swap = swapsAxes(image.orientation);
    const shownWidth = swap ? image.height : image.width;
    const shownHeight = swap ? image.width : image.height;

    for (const width of widths) {
      if (width > shownWidth) {
        skip(width, 'too-small');
        continue;
      }
      const height = Math.max(1, Math.round((shownHeight * width) / shownWidth));
      const scaled = swap ? image.scaleTo(height, width) : image.scaleTo(width, height);
      const jpeg = codec.encodeJpeg(applyOrientation(scaled, image.orientation));
      const target = resizedPath(photo.path, width);
      try {
        await writeFile(target, jpeg, { flag: 'wx' }); // wx: fail instead of overwriting
        result.created.push(target);
        written.push({ file: target, width, sourceId: id });
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
        skip(width, 'exists');
      }
      // Let other IPC/protocol requests through between images.
      await new Promise((resolve) => setImmediate(resolve));
    }
  }

  if (written.length) await tagCreatedFiles(db, written);
  return result;
}

/** Parent tag under which the width tags ("1024", …) are created. */
export const SIZE_TAG_PARENT = 'Größe';

/**
 * Adds the new files to the library (they live in its folders) and tags each
 * one with its width, e.g. "Größe > 1024", plus all tags of the original that
 * are not size tags. Tags are created on first use.
 */
async function tagCreatedFiles(db: PhotoDatabase, files: Written[]): Promise<void> {
  const root = db.getSetting('libraryRoot');
  if (!root) return;
  await scanFolder(db, root);
  const photos = db.listPhotos(root);
  const idByPath = new Map(photos.map((p) => [p.path, p.id]));
  const tagsById = new Map(photos.map((p) => [p.id, p.tagIds]));
  const parent = ensureTag(db, SIZE_TAG_PARENT, null);
  const sizeTags = subtree(db, parent);

  for (const { file, width, sourceId } of files) {
    const id = idByPath.get(file);
    if (id === undefined) continue; // e.g. outside the current library folder
    const inherited = (tagsById.get(sourceId) ?? []).filter((t) => !sizeTags.has(t));
    const sizeTag = ensureTag(db, String(width), parent);
    db.assignTags({ photoIds: [id], tagIds: [...inherited, sizeTag] });
  }
}

/** The tag and all its descendants. */
function subtree(db: PhotoDatabase, rootId: number): Set<number> {
  const tags = db.listTags();
  const ids = new Set([rootId]);
  for (let grew = true; grew;) {
    grew = false;
    for (const t of tags)
      if (t.parentId !== null && ids.has(t.parentId) && !ids.has(t.id)) {
        ids.add(t.id);
        grew = true;
      }
  }
  return ids;
}

function ensureTag(db: PhotoDatabase, name: string, parentId: number | null): number {
  const existing = db
    .listTags()
    .find((t) => t.parentId === parentId && t.name.toLowerCase() === name.toLowerCase());
  return existing?.id ?? db.createTag(name, parentId).id;
}
