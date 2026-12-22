import { contextBridge, ipcRenderer } from 'electron';
import { IPC_CHANNELS, LIBRARY_CHANGED_EVENT, type PhotoTagsApi } from '../shared/api';

const invoke =
  <K extends keyof typeof IPC_CHANNELS>(name: K) =>
  (...args: Parameters<PhotoTagsApi[K]>) =>
    ipcRenderer.invoke(IPC_CHANNELS[name], ...args);

const api = {
  ...Object.fromEntries(
    (Object.keys(IPC_CHANNELS) as (keyof typeof IPC_CHANNELS)[]).map((name) => [
      name,
      invoke(name),
    ]),
  ),
  onLibraryChanged: (callback) => {
    ipcRenderer.on(LIBRARY_CHANGED_EVENT, () => callback());
  },
} as PhotoTagsApi;

contextBridge.exposeInMainWorld('photoTags', api);
