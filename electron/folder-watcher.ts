import { watch, type FSWatcher } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { isPhotoFile } from './formats';

/** Several files are often changed at once, so wait until it is quiet. */
const QUIET_MS = 1000;

/** Reports changes to photos and folders below a folder. */
export class FolderWatcher {
  private watcher: FSWatcher | null = null;
  /** Path and identity of the watched folder; the same path may be another folder later. */
  private watched = '';
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly onChange: () => void,
    private readonly quietMs = QUIET_MS,
  ) {}

  /** Starts watching the folder instead of the previous one. Does nothing if it is watched already. */
  async watch(root: string): Promise<void> {
    let identity: string;
    try {
      const { dev, ino } = await stat(root);
      identity = `${root}|${dev}|${ino}`;
    } catch {
      return; // the scan reports unreachable folders
    }
    if (this.watcher && this.watched === identity) return;
    this.close();
    try {
      const watcher = watch(root, { recursive: true }, (type, name) => {
        if (isRelevant(type, name)) this.schedule();
      });
      watcher.on('error', (err) => {
        console.warn('Ordner wird nicht mehr beobachtet', err);
        watcher.close();
        if (this.watcher === watcher) this.watcher = null;
        this.schedule();
      });
      this.watcher = watcher;
      this.watched = identity;
    } catch (err) {
      console.warn('Ordner kann nicht beobachtet werden', err);
    }
  }

  close(): void {
    clearTimeout(this.timer);
    this.watcher?.close();
    this.watcher = null;
  }

  private schedule(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(this.onChange, this.quietMs);
  }
}

/** Photos, and anything that appeared or disappeared and may be a folder. Hidden files never count. */
export function isRelevant(type: string, name: string | null): boolean {
  if (name === null) return true;
  if (name.split(path.sep).some((part) => part.startsWith('.'))) return false;
  return isPhotoFile(name) || type === 'rename';
}
