/**
 * Contract between the Electron main process and the Angular renderer.
 * Shared by both sides so IPC calls stay type-safe.
 */

export interface PhotoDto {
  id: number;
  /** Absolute path on disk. */
  path: string;
  /** Path relative to the library root, using forward slashes. */
  relPath: string;
  fileName: string;
  sizeBytes: number;
  /** Local capture time from EXIF (ISO 8601 without zone, e.g. "2024-07-15T14:30:00"), if present. */
  takenAt: string | null;
  /** EXIF orientation 1–8 (1 = upright). Thumbnails are served unrotated; see photo-url.ts. */
  orientation: number;
  /** Changes whenever the file changes; use it to bust image caches. */
  version: number;
  /** True if the file was not found during the last scan. */
  missing: boolean;
}

/** Custom protocol serving photo files to the renderer: photo://full/<id>, photo://thumb/<id>. */
export const PHOTO_PROTOCOL = 'photo';

export interface ScanResult {
  root: string;
  added: number;
  updated: number;
  unchanged: number;
  missing: number;
  total: number;
}

export interface PhotoTagsApi {
  /** Opens a native folder picker. Resolves to null if the user cancels. */
  chooseFolder(): Promise<string | null>;
  /** The library root used last time, or null on first start. */
  getLibraryRoot(): Promise<string | null>;
  /** Scans the folder recursively for JPEGs and stores it as the library root. */
  scanFolder(root: string): Promise<ScanResult>;
  /** All photos below the current library root. */
  listPhotos(): Promise<PhotoDto[]>;
}

export const IPC_CHANNELS = {
  chooseFolder: 'library:choose-folder',
  getLibraryRoot: 'library:get-root',
  scanFolder: 'library:scan',
  listPhotos: 'photos:list',
} as const satisfies Record<keyof PhotoTagsApi, string>;
