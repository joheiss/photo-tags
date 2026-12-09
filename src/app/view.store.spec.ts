import { TestBed } from '@angular/core/testing';
import type { TagDto } from '../../shared/api';
import { LibraryStore } from './library.store';
import { PHOTO_TAGS_API } from './photo-tags-api';
import { SelectionStore } from './selection.store';
import { TagStore } from './tag.store';
import { fakeApi, testPhoto } from './test-photos';
import { ViewStore } from './view.store';

// Urlaub (1) › Italien (2) › Rom (3); Familie (4)
const TAGS: TagDto[] = [
  { id: 1, name: 'Urlaub', parentId: null },
  { id: 2, name: 'Italien', parentId: 1 },
  { id: 3, name: 'Rom', parentId: 2 },
  { id: 4, name: 'Familie', parentId: null },
];

async function setup() {
  const api = fakeApi(
    [
      testPhoto(1, { tagIds: [3] }), // Rom
      testPhoto(2, { tagIds: [1, 4] }), // Urlaub + Familie
      testPhoto(3, { tagIds: [4] }), // Familie
      testPhoto(4), // untagged
    ],
    TAGS,
  );
  TestBed.configureTestingModule({ providers: [{ provide: PHOTO_TAGS_API, useValue: api }] });
  const tags = TestBed.inject(TagStore);
  const library = TestBed.inject(LibraryStore);
  await Promise.all([tags.load(), library.init()]);
  return {
    api,
    tags,
    library,
    view: TestBed.inject(ViewStore),
    selection: TestBed.inject(SelectionStore),
  };
}

const ids = (photos: { id: number }[]) => photos.map((p) => p.id);

describe('TagStore', () => {
  it('builds the tree, paths and descendants', async () => {
    const { tags } = await setup();
    expect(tags.tree().map((n) => n.tag.name)).toEqual(['Familie', 'Urlaub']);
    expect(tags.tree()[1].children[0].children[0].tag.name).toBe('Rom');
    expect(tags.path(3)).toBe('Urlaub › Italien › Rom');
    expect([...tags.descendants().get(1)!].sort()).toEqual([1, 2, 3]);
  });
});

describe('ViewStore', () => {
  it('filters by a tag including all tags below it', async () => {
    const { view } = await setup();
    view.showOnly(1);
    expect(ids(view.visiblePhotos())).toEqual([1, 2]);
    view.showOnly(2);
    expect(ids(view.visiblePhotos())).toEqual([1]);
    view.showUntagged();
    expect(ids(view.visiblePhotos())).toEqual([4]);
    view.showAll();
    expect(view.visiblePhotos()).toHaveLength(4);
  });

  it('combines tags with AND/OR and excludes tags with NOT', async () => {
    const { view } = await setup();
    view.toggleInclude(1);
    view.toggleInclude(4);
    expect(ids(view.visiblePhotos())).toEqual([1, 2, 3]); // OR is the default
    view.setMode('and');
    expect(ids(view.visiblePhotos())).toEqual([2]);
    view.setMode('or');
    view.toggleExclude(3); // Rom
    expect(ids(view.visiblePhotos())).toEqual([2, 3]);
    expect(view.includedTags()).toEqual([1, 4]);
    expect(view.excludedTags()).toEqual([3]);
    view.toggleInclude(3); // moving a tag from NOT to the include list
    expect(view.excludedTags()).toEqual([]);
    view.removeFromFilter(1);
    view.removeFromFilter(3);
    expect(view.includedTags()).toEqual([4]);
  });

  it('sorts the visible photos and remembers the sort order', async () => {
    const { view } = await setup();
    view.sort.set({ key: 'tag', descending: false });
    // Familie (2, 3), Urlaub (2 has Urlaub too but Familie sorts first), Urlaub › Italien › Rom (1), untagged (4)
    expect(ids(view.visiblePhotos())).toEqual([2, 3, 1, 4]);
    TestBed.tick();
    expect(JSON.parse(localStorage.getItem('photo-tags.sort')!)).toEqual({
      key: 'tag',
      descending: false,
    });
    localStorage.removeItem('photo-tags.sort');
  });

  it('counts photos per tag including sub-tags, each photo once', async () => {
    const { view } = await setup();
    expect(view.tagCounts().get(1)).toBe(2);
    expect(view.tagCounts().get(2)).toBe(1);
    expect(view.tagCounts().get(4)).toBe(2);
    expect(view.untaggedCount()).toBe(1);
  });

  it('reports whether all or some selected photos carry a tag', async () => {
    const { view, selection } = await setup();
    selection.selectAll([2, 3]);
    expect(view.selectionTagState().get(4)).toBe('all');
    expect(view.selectionTagState().get(1)).toBe('some');
    expect(view.selectionTagState().has(3)).toBe(false);
  });

  it('toggles a tag on the selection: adds it to all, or removes it if all have it', async () => {
    const { view, selection, library } = await setup();
    selection.selectAll([2, 3, 4]);
    await view.toggleTagOnSelection(4); // only 2 and 3 have it -> add to 4 as well
    expect(library.photos().find((p) => p.id === 4)?.tagIds).toEqual([4]);
    await view.toggleTagOnSelection(4); // now all have it -> remove from all
    expect(
      library
        .photos()
        .filter((p) => p.tagIds.includes(4))
        .map((p) => p.id),
    ).toEqual([]);
  });

  it('drops hidden photos from the selection when the filter changes', async () => {
    const { view, selection } = await setup();
    selection.selectAll([1, 2, 3, 4]);
    view.showOnly(4);
    TestBed.tick();
    expect([...selection.selected()].sort()).toEqual([2, 3]);
  });
});
