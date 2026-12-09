import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { TagDto } from '../../shared/api';
import { FilterBar } from './filter-bar';
import { PHOTO_TAGS_API } from './photo-tags-api';
import { TagStore } from './tag.store';
import { fakeApi } from './test-photos';
import { ViewStore } from './view.store';

const TAGS: TagDto[] = [
  { id: 1, name: 'Urlaub', parentId: null },
  { id: 2, name: 'Italien', parentId: 1 },
  { id: 3, name: 'Familie', parentId: null },
];

describe('FilterBar', () => {
  let fixture: ComponentFixture<FilterBar>;
  let el: HTMLElement;
  let view: ViewStore;

  beforeEach(async () => {
    localStorage.removeItem('photo-tags.sort');
    TestBed.configureTestingModule({
      providers: [{ provide: PHOTO_TAGS_API, useValue: fakeApi([], TAGS) }],
    });
    await TestBed.inject(TagStore).load();
    view = TestBed.inject(ViewStore);
    fixture = TestBed.createComponent(FilterBar);
    el = fixture.nativeElement;
    fixture.detectChanges();
  });

  const choose = (label: string, value: string) => {
    const select = el.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!;
    select.value = value;
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  };

  it('offers all tags with their full path', () => {
    const options = [
      ...el.querySelectorAll('select[aria-label="Tag zum Filter hinzufügen"] option'),
    ].map((o) => o.textContent?.trim());
    expect(options.slice(1)).toEqual(['Familie', 'Urlaub', 'Urlaub › Italien']);
  });

  it('builds an AND/OR filter with exclusions', () => {
    choose('Tag zum Filter hinzufügen', '1');
    expect(el.querySelector('.segmented')).toBeNull(); // only one tag: no AND/OR yet
    choose('Tag zum Filter hinzufügen', '3');
    expect(view.includedTags()).toEqual([1, 3]);
    expect(el.querySelector('.op')?.textContent).toContain('oder');

    [...el.querySelectorAll<HTMLButtonElement>('.segmented button')]
      .find((b) => b.textContent?.includes('allen'))!
      .click();
    fixture.detectChanges();
    expect(view.mode()).toBe('and');
    expect(el.querySelector('.op')?.textContent).toContain('und');

    choose('Tag ausschließen', '2');
    expect(view.excludedTags()).toEqual([2]);
    expect(el.querySelector('.chip.exclude')?.textContent).toContain('Urlaub › Italien');

    el.querySelector<HTMLButtonElement>('.reset')!.click();
    fixture.detectChanges();
    expect(view.includedTags()).toEqual([]);
    expect(el.querySelector('.reset')).toBeNull();
  });

  it('changes sort key and direction', () => {
    const select = el.querySelector<HTMLSelectElement>('#sort-key')!;
    select.value = 'date';
    select.dispatchEvent(new Event('change'));
    el.querySelector<HTMLButtonElement>('.direction')!.click();
    fixture.detectChanges();
    expect(view.sort()).toEqual({ key: 'date', descending: true });
    expect(el.querySelector('.direction')?.textContent).toContain('↓');
  });
});
