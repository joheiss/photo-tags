import { TestBed } from '@angular/core/testing';
import type { PhotoTagsApi } from '../../shared/api';
import { App } from './app';
import { PHOTO_TAGS_API } from './photo-tags-api';

describe('App', () => {
  const api: PhotoTagsApi = {
    chooseFolder: async () => null,
    getLibraryRoot: async () => '/fotos',
    scanFolder: async () => ({ root: '/fotos', added: 1, updated: 0, unchanged: 0, missing: 0, total: 1 }),
    listPhotos: async () => [
      {
        id: 1,
        path: '/fotos/Urlaub/rom.jpg',
        relPath: 'Urlaub/rom.jpg',
        fileName: 'rom.jpg',
        sizeBytes: 2048,
        takenAt: '2024-07-15T14:30:00',
        missing: false,
      },
    ],
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [{ provide: PHOTO_TAGS_API, useValue: api }],
    }).compileComponents();
  });

  it('lists the photos of the last library', async () => {
    const fixture = TestBed.createComponent(App);
    const row = await vi.waitFor(() => {
      fixture.detectChanges();
      const tr = (fixture.nativeElement as HTMLElement).querySelector('tbody tr');
      if (!tr) throw new Error('no rows yet');
      return tr;
    });
    expect(row?.textContent).toContain('rom.jpg');
    expect(row?.textContent).toContain('Urlaub');
    expect(row?.textContent).toContain('15.07.2024 14:30');
  });
});
