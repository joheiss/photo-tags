import { app, BrowserWindow, dialog, ipcMain, nativeImage, net, protocol } from 'electron';
import path from 'node:path';
import { IPC_CHANNELS, PHOTO_PROTOCOL, type TagAssignment } from '../shared/api';
import { PhotoDatabase } from './db';
import { PhotoRequestHandler, type ResizeJpeg } from './photo-protocol';
import { scanFolder } from './scanner';

// Must happen before the app is ready.
protocol.registerSchemesAsPrivileged([
  { scheme: PHOTO_PROTOCOL, privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

/** Downscales with Chromium's decoder. EXIF orientation is not applied; the renderer rotates via CSS. */
const resizeJpeg: ResizeJpeg = (file, maxEdge) => {
  const image = nativeImage.createFromPath(file);
  if (image.isEmpty()) return null;
  const { width, height } = image.getSize();
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  const thumb =
    scale < 1
      ? image.resize({
          width: Math.round(width * scale),
          height: Math.round(height * scale),
          quality: 'good',
        })
      : image;
  return thumb.toJPEG(82);
};

const isDev = process.argv.includes('--dev');
const DEV_SERVER_URL = 'http://localhost:4200';

let db: PhotoDatabase;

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

  ipcMain.handle(IPC_CHANNELS.scanFolder, (_event, root: unknown) => {
    if (typeof root !== 'string' || root.length === 0) {
      throw new Error('Ungültiger Ordnerpfad');
    }
    return scanFolder(db, root);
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

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    title: 'Photo Tags',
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
  const photos = new PhotoRequestHandler(
    db,
    path.join(app.getPath('userData'), 'thumbnails'),
    resizeJpeg,
    (fileUrl) => net.fetch(fileUrl),
  );
  protocol.handle(PHOTO_PROTOCOL, (request) => photos.handle(request));
  registerIpcHandlers();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('will-quit', () => db?.close());
