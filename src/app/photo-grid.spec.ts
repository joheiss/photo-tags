import { TestBed } from '@angular/core/testing';
import { PhotoGrid } from './photo-grid';
import { SelectionStore } from './selection.store';
import { PHOTO_TAGS_API } from './photo-tags-api';
import { fakeApi, testPhoto } from './test-photos';

describe('PhotoGrid', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [{ provide: PHOTO_TAGS_API, useValue: fakeApi([]) }],
    });
  });

  function render(
    photos = [testPhoto(1), testPhoto(2, { orientation: 6 }), testPhoto(3, { missing: true })],
  ) {
    const fixture = TestBed.createComponent(PhotoGrid);
    fixture.componentRef.setInput('photos', photos);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const opened: number[] = [];
    fixture.componentInstance.open.subscribe((i) => opened.push(i));
    return { fixture, el, opened, selection: TestBed.inject(SelectionStore) };
  }

  it('rotates thumbnails by EXIF orientation and shows a placeholder for missing files', () => {
    const { el } = render();
    const imgs = el.querySelectorAll('img');
    expect(imgs).toHaveLength(2);
    expect(imgs[1].style.transform).toBe('rotate(90deg)');
    expect(el.querySelector('.tile.missing')?.textContent).toContain('Datei fehlt');
  });

  it('shows a placeholder when a thumbnail cannot be loaded', () => {
    const { fixture, el } = render();
    el.querySelector('img')!.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(el.querySelectorAll('img')).toHaveLength(1);
    expect(el.querySelector('.tile')?.textContent).toContain('Nicht lesbar');
  });

  it('selects all with Ctrl/Cmd+A and clears with Escape', () => {
    const { el, selection } = render();
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, metaKey: true }));
    expect(selection.count()).toBe(3);
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(selection.count()).toBe(0);
  });

  it('clears the selection when clicking the empty background', () => {
    const { fixture, el, selection } = render();
    el.querySelector('.tile')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(selection.count()).toBe(1);
    el.dispatchEvent(new MouseEvent('click'));
    fixture.detectChanges();
    expect(selection.count()).toBe(0);
  });

  it('opens with Enter, but never for missing files', () => {
    const { el, opened, selection } = render();
    selection.selectAll([3]);
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    el.querySelectorAll('.tile')[2].dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(opened).toEqual([]);
    selection.selectAll([2, 3]);
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(opened).toEqual([1]);
  });
});
