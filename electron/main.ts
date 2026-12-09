import { app, BrowserWindow, dialog, ipcMain, nativeImage, net, protocol } from 'electron';
import path from 'node:path';
import { IPC_CHANNELS, PHOTO_PROTOCOL } from '../shared/api';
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
