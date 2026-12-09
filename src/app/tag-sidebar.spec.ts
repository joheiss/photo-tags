import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { TagDto } from '../../shared/api';
import { LibraryStore } from './library.store';
import { PHOTO_TAGS_API } from './photo-tags-api';
import { SelectionStore } from './selection.store';
import { TagSidebar } from './tag-sidebar';
import { TagStore } from './tag.store';
import { fakeApi, testPhoto } from './test-photos';
import { ViewStore } from './view.store';

const TAGS: TagDto[] = [
  { id: 1, name: 'Urlaub', parentId: null },
  { id: 2, name: 'Italien', parentId: 1 },
];

describe('TagSidebar', () => {
  let fixture: ComponentFixture<TagSidebar>;
  let el: HTMLElement;
  let api: ReturnType<typeof fakeApi>;

  beforeEach(async () => {
    api = fakeApi([testPhoto(1, { tagIds: [2] }), testPhoto(2)], TAGS);
    TestBed.configureTestingModule({ providers: [{ provide: PHOTO_TAGS_API, useValue: api }] });
    await Promise.all([TestBed.inject(TagStore).load(), TestBed.inject(LibraryStore).init()]);
    fixture = TestBed.createComponent(TagSidebar);
    el = fixture.nativeElement;
    fixture.detectChanges();
  });

  const rows = () => [...el.querySelectorAll('.row')];
  const row = (name: string) =>
    rows().find((r) => r.querySelector('.name')?.textContent?.trim() === name)!;
  const click = (target: Element | null) =>
    target!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  const settle = async () => {
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r));
    fixture.detectChanges();
  };

  it('shows the tag tree with inclusive counts', () => {
    expect(rows().map((r) => r.querySelector('.name')?.textContent?.trim())).toEqual([
      'Urlaub',
      'Italien',
    ]);
    expect(row('Urlaub').querySelector('.count')?.textContent).toBe('1');
    expect(el.querySelector('.filters')?.textContent).toContain('Ohne Tags');
  });

  it('collapses and expands children', () => {
    click(row('Urlaub').querySelector('.twisty'));
    fixture.detectChanges();
    expect(rows()).toHaveLength(1);
  });

  it('filters by clicking a tag; Cmd-click adds, Alt-click excludes, a second click resets', () => {
    const view = TestBed.inject(ViewStore);
    const name = (n: string) => row(n).querySelector('.name')!;
    click(name('Urlaub'));
    fixture.detectChanges();
    expect(view.includedTags()).toEqual([1]);
    expect(row('Urlaub').classList).toContain('active');

    name('Italien').dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: true }));
    expect(view.includedTags()).toEqual([1, 2]);
    name('Italien').dispatchEvent(new MouseEvent('click', { bubbles: true, altKey: true }));
    fixture.detectChanges();
    expect(view.excludedTags()).toEqual([2]);
    expect(row('Italien').classList).toContain('excluded');

    click(name('Urlaub')); // plain click: only Urlaub
    click(name('Urlaub')); // again: back to all photos
    expect(view.includedTags()).toEqual([]);
    expect(view.excludedTags()).toEqual([]);
  });

  it('creates a sub-tag inline', async () => {
    click(row('Urlaub').querySelector('[aria-label="Unter-Tag anlegen"]'));
    fixture.detectChanges();
    const input = el.querySelector<HTMLInputElement>('li.new input')!;
    input.value = 'Spanien';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await settle();
    expect(api.tags.find((t) => t.name === 'Spanien')?.parentId).toBe(1);
    expect(row('Spanien')).toBeTruthy();
  });

  it('shows an error and keeps editing when the name exists', async () => {
    click(el.querySelector('.tags-header button'));
    fixture.detectChanges();
    const input = el.querySelector<HTMLInputElement>('li.new input')!;
    input.value = 'urlaub';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await settle();
    expect(TestBed.inject(LibraryStore).error()).toBe(
      'Auf dieser Ebene gibt es schon ein Tag mit diesem Namen.',
    );
    expect(el.querySelector('li.new input')).toBeTruthy();
  });

  it('deletes a tag after inline confirmation', async () => {
    click(row('Urlaub').querySelector('[aria-label="Löschen"]'));
    fixture.detectChanges();
    expect(row('Urlaub').textContent).toContain('Löschen?');
    click(row('Urlaub').querySelector('.confirm .danger'));
    await settle();
    expect(rows()).toHaveLength(0);
    expect(api.photos[0].tagIds).toEqual([]);
  });

  it('shows tri-state checkboxes for the selection and toggles tags with them', async () => {
    TestBed.inject(SelectionStore).selectAll([1, 2]);
    fixture.detectChanges();
    const box = () => row('Italien').querySelector<HTMLInputElement>('input[type=checkbox]')!;
    expect(box().indeterminate).toBe(true);
    click(box());
    await settle();
    expect(api.photos.map((p) => p.tagIds)).toEqual([[2], [2]]);
    expect(box().checked).toBe(true);
  });
});
