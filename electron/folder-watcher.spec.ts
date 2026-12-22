import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FolderWatcher, isRelevant } from './folder-watcher';

describe('isRelevant', () => {
  it('ignores hidden files and changes to other files', () => {
    expect(isRelevant('change', path.join('Urlaub', 'rom.HEIC'))).toBe(true);
    expect(isRelevant('rename', 'Urlaub')).toBe(true);
    expect(isRelevant('change', 'notizen.txt')).toBe(false);
    expect(isRelevant('rename', '.DS_Store')).toBe(false);
    expect(isRelevant('rename', path.join('.cache', 'a.jpg'))).toBe(false);
  });
});

describe('FolderWatcher', () => {
  let root: string;
  let watcher: FolderWatcher;
  const onChange = vi.fn();

  beforeEach(async () => {
    onChange.mockClear();
    root = mkdtempSync(path.join(tmpdir(), 'photo-tags-'));
    mkdirSync(path.join(root, 'Urlaub'));
    writeFileSync(path.join(root, 'Urlaub', 'a.jpg'), 'A');
    watcher = new FolderWatcher(onChange, 50);
    await watcher.watch(root);
  });
  afterEach(() => {
    watcher.close();
    rmSync(root, { recursive: true, force: true });
  });

  it('reports renamed and deleted photos in subfolders', async () => {
    renameSync(path.join(root, 'Urlaub', 'a.jpg'), path.join(root, 'Urlaub', 'b.jpg'));
    await vi.waitFor(() => expect(onChange).toHaveBeenCalled());
    onChange.mockClear();
    rmSync(path.join(root, 'Urlaub', 'b.jpg'));
    await vi.waitFor(() => expect(onChange).toHaveBeenCalled());
  });

  it('stops reporting after close', async () => {
    watcher.close();
    writeFileSync(path.join(root, 'neu.jpg'), 'N');
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(onChange).not.toHaveBeenCalled();
  });
});
