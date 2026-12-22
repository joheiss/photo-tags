import { TestBed } from '@angular/core/testing';
import type { PhotoTagsApi } from '../../shared/api';
import { App } from './app';
import { LibraryStore } from './library.store';
import { PHOTO_TAGS_API } from './photo-tags-api';
import { fakeApi, testPhoto } from './test-photos';

describe('App', () => {
  let api: PhotoTagsApi;

  beforeEach(async () => {
    api = fakeApi(
      [
        testPhoto(1, {
          relPath: 'Urlaub/rom.jpg',
          fileName: 'rom.jpg',
          takenAt: '2024-07-15T14:30:00',
          tagIds: [2],
        }),
        testPhoto(2, { fileName: 'start.jpg', relPath: 'Zuhause/start.jpg' }),
      ],
      [
        { id: 1, name: 'Urlaub', parentId: null },
        { id: 2, name: 'Italien', parentId: 1 },
      ],
    );
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [{ provide: PHOTO_TAGS_API, useValue: api }],
    }).compileComponents();
  });

  async function render() {
    const fixture = TestBed.createComponent(App);
    const el = fixture.nativeElement as HTMLElement;
    await vi.waitFor(() => {
      fixture.detectChanges();
      if (el.querySelectorAll('.tile').length !== 2) throw new Error('no tiles yet');
    });
    return { fixture, el };
  }

  it('shows the photos of the last library as thumbnails', async () => {
    const { el } = await render();
    const img = el.querySelector<HTMLImageElement>('.tile img');
    expect(img?.getAttribute('src')).toBe('photo://thumb/1?v=1');
    expect(el.querySelector('.statusbar')?.textContent).toContain('2 Fotos');
  });

  it('opens the viewer on double click and closes it with Escape', async () => {
    const { fixture, el } = await render();
    el.querySelector('.tile')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    fixture.detectChanges();
    const viewer = el.querySelector('app-photo-viewer');
    expect(viewer?.textContent).toContain('rom.jpg');
    expect(viewer?.textContent).toContain('15.07.2024 14:30');
    expect(viewer?.querySelector('img')?.getAttribute('src')).toBe('photo://full/1?v=1');

    viewer!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    fixture.detectChanges();
    expect(el.querySelector('app-photo-viewer')?.textContent).toContain('start.jpg');

    el.querySelector('app-photo-viewer')!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    fixture.detectChanges();
    expect(el.querySelector('app-photo-viewer')).toBeNull();
  });

  it('keeps showing the same photo when the list changes, and closes when it is gone', async () => {
    const { fixture, el } = await render();
    const library = TestBed.inject(LibraryStore);
    el.querySelectorAll('.tile')[1].dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    fixture.detectChanges();
    expect(el.querySelector('app-photo-viewer')?.textContent).toContain('start.jpg');

    library.photos.update((photos) => photos.filter((p) => p.id === 2));
    fixture.detectChanges();
    expect(el.querySelector('app-photo-viewer')?.textContent).toContain('start.jpg');

    library.photos.set([]);
    fixture.detectChanges();
    expect(el.querySelector('app-photo-viewer')).toBeNull();
  });

  it('counts selected photos in the status bar', async () => {
    const { fixture, el } = await render();
    const tiles = el.querySelectorAll('.tile');
    tiles[0].dispatchEvent(new MouseEvent('click', { bubbles: true }));
    tiles[1].dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
    fixture.detectChanges();
    expect(el.querySelectorAll('.tile.selected')).toHaveLength(2);
    expect(el.querySelector('.statusbar .selected')?.textContent).toContain('2 ausgewählt');
  });

  it('filters the grid by a parent tag and shows tag chips', async () => {
    const { fixture, el } = await render();
    expect(el.querySelector('.tile .chip')?.textContent).toContain('Italien');
    const urlaub = [...el.querySelectorAll('app-tag-sidebar .name')].find(
      (n) => n.textContent?.trim() === 'Urlaub',
    )!;
    urlaub.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    fixture.detectChanges();
    expect([...el.querySelectorAll('.tile figcaption')].map((f) => f.textContent?.trim())).toEqual([
      'rom.jpg',
    ]);
    expect(el.querySelector('.statusbar')?.textContent).toContain('1 angezeigt');
  });
});
