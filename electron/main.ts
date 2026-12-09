import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import path from 'node:path';
import { IPC_CHANNELS } from '../shared/api';
import { PhotoDatabase } from './db';
import { scanFolder } from './scanner';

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
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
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
