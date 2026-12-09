import { contextBridge, ipcRenderer } from 'electron';
import { IPC_CHANNELS, type PhotoTagsApi } from '../shared/api';

const invoke =
  <K extends keyof PhotoTagsApi>(name: K) =>
  (...args: Parameters<PhotoTagsApi[K]>) =>
    ipcRenderer.invoke(IPC_CHANNELS[name], ...args);

const api = Object.fromEntries(
  (Object.keys(IPC_CHANNELS) as (keyof PhotoTagsApi)[]).map((name) => [name, invoke(name)]),
) as unknown as PhotoTagsApi;

contextBridge.exposeInMainWorld('photoTags', api);
