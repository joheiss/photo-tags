import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  nativeImage,
  nativeTheme,
  net,
  protocol,
} from 'electron';
import path from 'node:path';
import {
  IPC_CHANNELS,
  isTheme,
  LIBRARY_CHANGED_EVENT,
  PHOTO_PROTOCOL,
  RESIZE_WIDTHS,
  type ResizeRequest,
  type TagAssignment,
  type Theme,
} from '../shared/api';
import { PhotoConverter } from './converter';
import { PhotoDatabase } from './db';
import { isNativelyDecodable } from './formats';
import { FolderWatcher } from './folder-watcher';
import { PhotoRequestHandler, type MakeThumbnail } from './photo-protocol';
import {
  applyOrientation,
  flattenOnWhite,
  resizePhotos,
  type Bitmap,
  type ImageCodec,
} from './resizer';
import { readCopyOrientation, scanFolder } from './scanner';

// Must happen before the app is ready.
protocol.registerSchemesAsPrivileged([
  { scheme: PHOTO_PROTOCOL, privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

let converter: PhotoConverter;

/** Chromium's decoder/encoder via nativeImage; no native modules needed. */
const imageCodec: ImageCodec = {
  async decode(file) {
    const source = await converter.decodable(file);
    if (!source) return null;
    const image = nativeImage.createFromPath(source);
    if (image.isEmpty()) return null;
    const { width, height } = image.getSize();
    return {
      width,
      height,
      orientation: await readCopyOrientation(file, source),
      scaleTo: (w, h) => {
        const scaled =
          w === width && h === height
            ? image
            : image.resize({ width: w, height: h, quality: 'best' });
        const size = scaled.getSize();
        return { data: scaled.toBitmap(), width: size.width, height: size.height };
      },
    };
  },
  encodeJpeg: (bitmap) => encodeJpeg(bitmap, 90),
};

function encodeJpeg(bitmap: Bitmap, quality: number): Buffer {
  const { data, width, height } = flattenOnWhite(bitmap);
  return nativeImage.createFromBitmap(data, { width, height }).toJPEG(quality);
}

/**
 * JPEG/PNG thumbnails keep the stored orientation and are rotated via CSS in
 * the renderer. Those from converted copies are made upright here, since it
 * depends on the converter whether the copy is already rotated.
 */
const makeThumbnail: MakeThumbnail = async (file, maxEdge) => {
  const image = await imageCodec.decode(file);
  if (!image) return null;
  const scale = Math.min(1, maxEdge / Math.max(image.width, image.height));
  const thumb = image.scaleTo(
    Math.max(1, Math.round(image.width * scale)),
    Math.max(1, Math.round(image.height * scale)),
  );
  const orientation = isNativelyDecodable(file) ? 1 : image.orientation;
  return encodeJpeg(applyOrientation(thumb, orientation), 82);
};

const isDev = process.argv.includes('--dev');
const DEV_SERVER_URL = 'http://localhost:4200';

let db: PhotoDatabase;
let photos: PhotoRequestHandler;

const watcher = new FolderWatcher(() => {
  for (const win of BrowserWindow.getAllWindows()) win.webContents.send(LIBRARY_CHANGED_EVENT);
});

function savedTheme(): Theme {
  const value = db.getSetting('theme');
  return isTheme(value) ? value : 'system';
}

/** nativeTheme also drives prefers-color-scheme in the renderer, so the CSS follows. */
function applyTheme(theme: Theme): void {
  nativeTheme.themeSource = theme;
}

/** Window background shown before the page has painted, to avoid a white flash. */
function windowBackground(): string {
  return nativeTheme.shouldUseDarkColors ? '#18181b' : '#ffffff';
}

/** Deletes previews and converted copies of photos that are gone. */
async function pruneCaches(): Promise<void> {
  const known = db.knownPhotos();
  try {
    await photos.prune(new Set(known.map((p) => p.id)));
    await converter.prune(known.map((p) => p.path));
  } catch (err) {
    console.warn('Zwischenspeicher konnte nicht aufgeräumt werden', err);
  }
}

function registerIpcHandlers(): void {
  ipcMain.handle(IPC_CHANNELS.chooseFolder, async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const options: Electron.OpenDialogOptions = {
      title: 'Fotoordner wählen',
      properties: ['openDirectory'],
    };
    const result = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options);
    return result.canceled ? null : (result.filePaths[0] ?? null);
  });

  ipcMain.handle(IPC_CHANNELS.getLibraryRoot, () => db.getSetting('libraryRoot'));

  ipcMain.handle(IPC_CHANNELS.scanFolder, async (_event, root: unknown, removeMissing: unknown) => {
    if (typeof root !== 'string' || root.length === 0) {
      throw new Error('Ungültiger Ordnerpfad');
    }
    // Watch first, so that changes made during the scan are noticed.
    await watcher.watch(root);
    const result = await scanFolder(db, root, removeMissing === true);
    if (result.removed || result.moved) await pruneCaches();
    return result;
  });

  ipcMain.handle(IPC_CHANNELS.listPhotos, () => {
    const root = db.getSetting('libraryRoot');
    return root ? db.listPhotos(root) : [];
  });

  ipcMain.handle(IPC_CHANNELS.listTags, () => db.listTags());
  ipcMain.handle(IPC_CHANNELS.createTag, (_e, name: unknown, parentId: unknown) =>
    db.createTag(asString(name), asOptionalId(parentId)),
  );
  ipcMain.handle(IPC_CHANNELS.renameTag, (_e, id: unknown, name: unknown) =>
    db.renameTag(asId(id), asString(name)),
  );
  ipcMain.handle(IPC_CHANNELS.moveTag, (_e, id: unknown, parentId: unknown) =>
    db.moveTag(asId(id), asOptionalId(parentId)),
  );
  ipcMain.handle(IPC_CHANNELS.deleteTag, (_e, id: unknown) => db.deleteTag(asId(id)));
  ipcMain.handle(IPC_CHANNELS.assignTags, (_e, a: unknown) => db.assignTags(asAssignment(a)));
  ipcMain.handle(IPC_CHANNELS.unassignTags, (_e, a: unknown) => db.unassignTags(asAssignment(a)));
  ipcMain.handle(IPC_CHANNELS.resizePhotos, (_e, r: unknown) =>
    resizePhotos(db, asResizeRequest(r), imageCodec),
  );

  ipcMain.handle(IPC_CHANNELS.getTheme, () => savedTheme());
  ipcMain.handle(IPC_CHANNELS.setTheme, (_e, theme: unknown) => {
    if (!isTheme(theme)) throw new Error('Ungültiges Theme');
    db.setSetting('theme', theme);
    applyTheme(theme);
  });
}

// ---- Validation of values coming from the renderer ----

function asString(value: unknown): string {
  if (typeof value !== 'string') throw new Error('Text erwartet');
  return value;
}

function asId(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0)
    throw new Error('Ungültige ID');
  return value;
}

function asOptionalId(value: unknown): number | null {
  return value === null || value === undefined ? null : asId(value);
}

function asAssignment(value: unknown): TagAssignment {
  const a = value as Partial<TagAssignment> | null;
  if (!a || !Array.isArray(a.photoIds) || !Array.isArray(a.tagIds))
    throw new Error('Ungültige Zuweisung');
  return { photoIds: a.photoIds.map(asId), tagIds: a.tagIds.map(asId) };
}

function asResizeRequest(value: unknown): ResizeRequest {
  const r = value as Partial<ResizeRequest> | null;
  if (!r || !Array.isArray(r.photoIds) || !Array.isArray(r.widths))
    throw new Error('Ungültige Anfrage');
  const allowed: readonly number[] = RESIZE_WIDTHS;
  if (r.widths.length === 0 || !r.widths.every((w) => allowed.includes(w)))
    throw new Error('Ungültige Breite');
  return { photoIds: r.photoIds.map(asId), widths: r.widths as number[] };
}

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    title: 'Photo Tags',
    backgroundColor: windowBackground(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });

  if (isDev) {
    void win.loadURL(DEV_SERVER_URL);
    win.webContents.openDevTools({ mode: 'detach' });
  } else {
    void win.loadFile(path.join(app.getAppPath(), 'dist', 'photo-tags', 'browser', 'index.html'));
  }
}

app.whenReady().then(() => {
  db = new PhotoDatabase(path.join(app.getPath('userData'), 'photo-tags.sqlite'));
  converter = new PhotoConverter(path.join(app.getPath('userData'), 'converted'));
  photos = new PhotoRequestHandler(
    db,
    path.join(app.getPath('userData'), 'thumbnails'),
    makeThumbnail,
    (file) => converter.decodable(file),
    (fileUrl) => net.fetch(fileUrl),
  );
  protocol.handle(PHOTO_PROTOCOL, (request) => photos.handle(request));
  applyTheme(savedTheme());
  nativeTheme.on('updated', () => {
    for (const win of BrowserWindow.getAllWindows()) win.setBackgroundColor(windowBackground());
  });
  registerIpcHandlers();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('will-quit', () => {
  watcher.close();
  db?.close();
});
