import { InjectionToken } from '@angular/core';
import type { PhotoTagsApi } from '../../shared/api';

declare global {
  interface Window {
    /** Exposed by electron/preload.ts. Undefined when running in a plain browser. */
    photoTags?: PhotoTagsApi;
  }
}

/** Bridge to the Electron main process. Swap it out in tests. */
export const PHOTO_TAGS_API = new InjectionToken<PhotoTagsApi>('PHOTO_TAGS_API', {
  providedIn: 'root',
  factory: () => {
    const api = window.photoTags;
    if (!api) {
      throw new Error('Photo Tags läuft nur in Electron (window.photoTags fehlt).');
    }
    return api;
  },
});
