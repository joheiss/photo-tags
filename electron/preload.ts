import { contextBridge, ipcRenderer } from 'electron';
import { IPC_CHANNELS, type PhotoTagsApi } from '../shared/api';

const api: PhotoTagsApi = {
  chooseFolder: () => ipcRenderer.invoke(IPC_CHANNELS.chooseFolder),
  getLibraryRoot: () => ipcRenderer.invoke(IPC_CHANNELS.getLibraryRoot),
  scanFolder: (root) => ipcRenderer.invoke(IPC_CHANNELS.scanFolder, root),
  listPhotos: () => ipcRenderer.invoke(IPC_CHANNELS.listPhotos),
};

contextBridge.exposeInMainWorld('photoTags', api);
