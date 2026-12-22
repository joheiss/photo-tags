import { Injectable, computed, inject, signal } from '@angular/core';
import type { PhotoDto, ScanResult } from '../../shared/api';
import { PHOTO_TAGS_API } from './photo-tags-api';
import { SelectionStore } from './selection.store';

/** Holds the current library (root folder and its photos) as signals. */
@Injectable({ providedIn: 'root' })
export class LibraryStore {
  private readonly api = inject(PHOTO_TAGS_API);
  private readonly selection = inject(SelectionStore);

  readonly root = signal<string | null>(null);
  readonly photos = signal<PhotoDto[]>([]);
  readonly scanning = signal(false);
  readonly lastScan = signal<ScanResult | null>(null);
  readonly error = signal<string | null>(null);

  readonly missingCount = computed(() => this.photos().filter((p) => p.missing).length);
  /** The folder is suddenly empty: the entries are kept until the user confirms. */
  readonly allMissing = computed(
    () => this.photos().length > 0 && this.missingCount() === this.photos().length,
  );

  /** Files changed while a scan was running, so another one is needed. */
  private changedMeanwhile = false;

  /** Restores the last library and refreshes it from disk. */
  async init(): Promise<void> {
    this.api.onLibraryChanged(() => void this.syncChanges());
    const root = await this.run(() => this.api.getLibraryRoot());
    if (root) {
      this.root.set(root);
      await this.loadPhotos();
      await this.scan(root);
    }
  }

  async chooseFolder(): Promise<void> {
    const folder = await this.run(() => this.api.chooseFolder());
    if (folder) await this.scan(folder);
  }

  async rescan(): Promise<void> {
    const root = this.root();
    if (root) await this.scan(root);
  }

  /** Removes the entries that were kept because the folder is empty. */
  async removeMissing(): Promise<void> {
    const root = this.root();
    if (root) await this.scan(root, { removeMissing: true });
  }

  /** Called when files in the folder were changed outside the app. */
  private async syncChanges(): Promise<void> {
    const root = this.root();
    if (!root) return;
    if (this.scanning()) this.changedMeanwhile = true;
    else await this.scan(root, { background: true });
  }

  private async scan(
    root: string,
    { removeMissing = false, background = false } = {},
  ): Promise<void> {
    this.scanning.set(true);
    try {
      const result = await this.run(() => this.api.scanFolder(root, removeMissing));
      if (!result) return;
      this.root.set(result.root);
      // An automatic scan without news must not replace the last summary.
      const news =
        result.added + result.updated + result.moved + result.removed + result.missing > 0;
      if (news || !background || this.lastScan()?.missing) this.lastScan.set(result);
      await this.loadPhotos();
    } finally {
      this.scanning.set(false);
    }
    if (this.changedMeanwhile) {
      this.changedMeanwhile = false;
      await this.syncChanges();
    }
  }

  /** Reloads the photo list from the database (e.g. after tags changed). */
  async loadPhotos(): Promise<void> {
    const photos = (await this.run(() => this.api.listPhotos())) ?? [];
    this.photos.set(photos);
    this.selection.retain(photos.map((p) => p.id));
  }

  /** Runs an API call; on failure shows the error and resolves to undefined. */
  async run<T>(fn: () => Promise<T>): Promise<T | undefined> {
    try {
      this.error.set(null);
      return await fn();
    } catch (err) {
      this.error.set(userMessage(err));
      return undefined;
    }
  }
}

/** Strips Electron's "Error invoking remote method 'x': Error: " prefix. */
export function userMessage(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  return message.replace(/^Error invoking remote method '[^']*': (?:\w*Error: )?/, '');
}
