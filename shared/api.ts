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
  /** True if the file was not found, but the entry was kept to be safe; see ScanResult.missing. */
  missing: boolean;
  /** Tags assigned directly to this photo (not their parents). */
  tagIds: number[];
}

export interface TagDto {
  id: number;
  name: string;
  /** null for top-level tags. */
  parentId: number | null;
}

/** Changes the tags of several photos at once. */
export interface TagAssignment {
  photoIds: number[];
  tagIds: number[];
}

/** Custom protocol serving photo files to the renderer: photo://full/<id>, photo://thumb/<id>. */
export const PHOTO_PROTOCOL = 'photo';

export interface ScanResult {
  root: string;
  added: number;
  updated: number;
  /** Photos that were renamed or moved; they keep their tags. */
  moved: number;
  /** Photos whose files are gone and that were removed from the database. */
  removed: number;
  unchanged: number;
  /**
   * Photos not found but kept in the database, because it looks as if the
   * files are only out of reach (e.g. the whole folder is suddenly empty).
   */
  missing: number;
  total: number;
}

/** Target widths offered when resizing photos (pixels). */
export const RESIZE_WIDTHS = [2048, 1024, 768, 512, 256, 128, 64, 32] as const;

export interface ResizeRequest {
  photoIds: number[];
  /** Target widths in pixels; the height follows proportionally. */
  widths: number[];
}

export type ResizeSkipReason = 'exists' | 'too-small' | 'missing' | 'unreadable';

export interface ResizeResult {
  /** Absolute paths of the files written. */
  created: string[];
  skipped: { fileName: string; width: number; reason: ResizeSkipReason }[];
}

/** Appearance setting: follow macOS, or force light/dark. */
export const THEMES = ['system', 'light', 'dark'] as const;
export type Theme = (typeof THEMES)[number];

export function isTheme(value: unknown): value is Theme {
  return (THEMES as readonly unknown[]).includes(value);
}

export interface PhotoTagsApi {
  /** Opens a native folder picker. Resolves to null if the user cancels. */
  chooseFolder(): Promise<string | null>;
  /** The library root used last time, or null on first start. */
  getLibraryRoot(): Promise<string | null>;
  /**
   * Scans the folder recursively for photos and stores it as the library root.
   * `removeMissing` removes entries even if the folder contains no photo at all.
   */
  scanFolder(root: string, removeMissing?: boolean): Promise<ScanResult>;
  /** Calls back whenever something changed in the scanned folder. */
  onLibraryChanged(callback: () => void): void;
  /** All photos below the current library root. */
  listPhotos(): Promise<PhotoDto[]>;

  listTags(): Promise<TagDto[]>;
  createTag(name: string, parentId: number | null): Promise<TagDto>;
  renameTag(id: number, name: string): Promise<void>;
  /** Moves a tag (with its children) below another tag, or to the top level with null. */
  moveTag(id: number, parentId: number | null): Promise<void>;
  /** Deletes a tag, its children and all their assignments. */
  deleteTag(id: number): Promise<void>;
  assignTags(assignment: TagAssignment): Promise<void>;
  unassignTags(assignment: TagAssignment): Promise<void>;

  /**
   * Writes scaled copies of the photos next to the originals, named
   * "<name>_<width>.jpg". Never overwrites files and never upscales.
   */
  resizePhotos(request: ResizeRequest): Promise<ResizeResult>;

  /** The saved appearance setting ("system" until the user changes it). */
  getTheme(): Promise<Theme>;
  /** Saves the appearance setting and applies it to all windows. */
  setTheme(theme: Theme): Promise<void>;
}

export const IPC_CHANNELS = {
  chooseFolder: 'library:choose-folder',
  getLibraryRoot: 'library:get-root',
  scanFolder: 'library:scan',
  listPhotos: 'photos:list',
  listTags: 'tags:list',
  createTag: 'tags:create',
  renameTag: 'tags:rename',
  moveTag: 'tags:move',
  deleteTag: 'tags:delete',
  assignTags: 'tags:assign',
  unassignTags: 'tags:unassign',
  resizePhotos: 'photos:resize',
  getTheme: 'settings:get-theme',
  setTheme: 'settings:set-theme',
} as const satisfies Record<Exclude<keyof PhotoTagsApi, 'onLibraryChanged'>, string>;

/** Sent by the main process when files in the library folder changed. */
export const LIBRARY_CHANGED_EVENT = 'library:changed';
