import { TestBed } from '@angular/core/testing';
import type { PhotoDto, PhotoTagsApi, ScanResult } from '../../shared/api';
import { LibraryStore, userMessage } from './library.store';
import { PHOTO_TAGS_API } from './photo-tags-api';
import { SelectionStore } from './selection.store';
import { fakeApi } from './test-photos';

const photo = (id: number, missing = false): PhotoDto => ({
  id,
  path: `/fotos/${id}.jpg`,
  relPath: `${id}.jpg`,
  fileName: `${id}.jpg`,
  sizeBytes: 1000,
  takenAt: null,
  orientation: 1,
  version: 1,
  missing,
  tagIds: [],
});

const scanResult: ScanResult = {
  root: '/fotos',
  added: 2,
  updated: 0,
  unchanged: 0,
  missing: 1,
  total: 2,
};

function setup(overrides: Partial<PhotoTagsApi> = {}) {
  const api: PhotoTagsApi = {
    ...fakeApi([]),
    chooseFolder: vi.fn(async () => '/fotos'),
    getLibraryRoot: vi.fn(async () => null),
    scanFolder: vi.fn(async () => scanResult),
    listPhotos: vi.fn(async () => [photo(1), photo(2), photo(3, true)]),
    ...overrides,
  };
  TestBed.configureTestingModule({ providers: [{ provide: PHOTO_TAGS_API, useValue: api }] });
  return { api, store: TestBed.inject(LibraryStore) };
}

describe('LibraryStore', () => {
  it('does nothing on first start without a library', async () => {
    const { api, store } = setup();
    await store.init();
    expect(store.root()).toBeNull();
    expect(api.scanFolder).not.toHaveBeenCalled();
  });

  it('restores and rescans the last library on start', async () => {
    const { api, store } = setup({ getLibraryRoot: vi.fn(async () => '/fotos') });
    await store.init();
    expect(api.scanFolder).toHaveBeenCalledWith('/fotos');
    expect(store.root()).toBe('/fotos');
    expect(store.photos()).toHaveLength(3);
    expect(store.missingCount()).toBe(1);
    expect(store.lastScan()).toEqual(scanResult);
    expect(store.scanning()).toBe(false);
  });

  it('scans the folder the user picks', async () => {
    const { api, store } = setup();
    await store.chooseFolder();
    expect(api.scanFolder).toHaveBeenCalledWith('/fotos');
    expect(store.root()).toBe('/fotos');
  });

  it('does not scan when the picker is cancelled', async () => {
    const { api, store } = setup({ chooseFolder: vi.fn(async () => null) });
    await store.chooseFolder();
    expect(api.scanFolder).not.toHaveBeenCalled();
  });

  it('drops selected photos that disappeared', async () => {
    const { api, store } = setup();
    const selection = TestBed.inject(SelectionStore);
    selection.selectAll([1, 2, 42]);
    await store.chooseFolder();
    expect(api.listPhotos).toHaveBeenCalled();
    expect([...selection.selected()].sort()).toEqual([1, 2]);
  });

  it("strips Electron's prefix from error messages", () => {
    expect(
      userMessage(new Error("Error invoking remote method 'tags:create': UserError: Name fehlt")),
    ).toBe('Name fehlt');
    expect(userMessage(new Error('Plain'))).toBe('Plain');
  });

  it('shows errors from the main process', async () => {
    const { store } = setup({
      scanFolder: vi.fn(async () => {
        throw new Error('Zugriff verweigert');
      }),
    });
    await store.chooseFolder();
    expect(store.error()).toBe('Zugriff verweigert');
    expect(store.scanning()).toBe(false);
  });
});
