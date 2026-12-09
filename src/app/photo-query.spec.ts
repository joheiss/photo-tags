import {
  ALL_PHOTOS,
  DEFAULT_SORT,
  filterPhotos,
  isAllPhotos,
  sortPhotos,
  type PhotoFilter,
} from './photo-query';
import { testPhoto } from './test-photos';

// Urlaub(1) › Italien(2), Urlaub(1) › Spanien(3); Familie(4); Natur(5)
const descendants = new Map<number, Set<number>>([
  [1, new Set([1, 2, 3])],
  [2, new Set([2])],
  [3, new Set([3])],
  [4, new Set([4])],
  [5, new Set([5])],
]);

const photos = [
  testPhoto(1, { tagIds: [2, 4] }), // Italien + Familie
  testPhoto(2, { tagIds: [3] }), // Spanien
  testPhoto(3, { tagIds: [4, 5] }), // Familie + Natur
  testPhoto(4, { tagIds: [1] }), // Urlaub directly
  testPhoto(5), // untagged
];

const run = (f: Partial<Extract<PhotoFilter, { kind: 'tags' }>>) =>
  filterPhotos(photos, { ...ALL_PHOTOS, ...f } as PhotoFilter, descendants).map((p) => p.id);

describe('filterPhotos', () => {
  it('shows everything without conditions', () => {
    expect(run({})).toEqual([1, 2, 3, 4, 5]);
    expect(isAllPhotos(ALL_PHOTOS)).toBe(true);
  });

  it('OR: at least one tag, including sub-tags', () => {
    expect(run({ include: [1] })).toEqual([1, 2, 4]);
    expect(run({ include: [2, 5], mode: 'or' })).toEqual([1, 3]);
  });

  it('AND: every tag must match', () => {
    expect(run({ include: [1, 4], mode: 'and' })).toEqual([1]);
    expect(run({ include: [2, 3], mode: 'and' })).toEqual([]);
  });

  it('NOT: excluded tags (and their sub-tags) remove photos', () => {
    expect(run({ exclude: [4] })).toEqual([2, 4, 5]);
    expect(run({ include: [1], exclude: [2] })).toEqual([2, 4]);
    expect(run({ include: [4], mode: 'and', exclude: [1] })).toEqual([3]);
  });

  it('ignores deleted tags', () => {
    expect(run({ include: [99] })).toEqual([1, 2, 3, 4, 5]);
    expect(run({ include: [2, 99], mode: 'and' })).toEqual([1]);
  });

  it('finds untagged photos', () => {
    expect(filterPhotos(photos, { kind: 'untagged' }, descendants).map((p) => p.id)).toEqual([5]);
  });
});

describe('sortPhotos', () => {
  const list = [
    testPhoto(1, {
      fileName: 'b10.jpg',
      relPath: 'Z/b10.jpg',
      takenAt: '2024-05-01T10:00:00',
      tagIds: [4],
    }),
    testPhoto(2, { fileName: 'b9.jpg', relPath: 'A/b9.jpg', takenAt: null, tagIds: [] }),
    testPhoto(3, {
      fileName: 'a.jpg',
      relPath: 'M/a.jpg',
      takenAt: '2023-01-01T08:00:00',
      tagIds: [2, 5],
    }),
  ];
  const paths: Record<number, string> = { 2: 'Urlaub › Italien', 4: 'Familie', 5: 'Natur' };
  const sort = (key: 'name' | 'folder' | 'date' | 'tag', descending = false) =>
    sortPhotos(list, { key, descending }, (id) => paths[id]).map((p) => p.id);

  it('sorts by folder path by default', () => {
    expect(sortPhotos(list, DEFAULT_SORT, (id) => paths[id]).map((p) => p.id)).toEqual([2, 3, 1]);
  });

  it('sorts file names naturally (b9 before b10)', () => {
    expect(sort('name')).toEqual([3, 2, 1]);
    expect(sort('name', true)).toEqual([1, 2, 3]);
  });

  it('sorts by date with undated photos last in both directions', () => {
    expect(sort('date')).toEqual([3, 1, 2]);
    expect(sort('date', true)).toEqual([1, 3, 2]);
  });

  it('sorts by the first tag path with untagged photos last', () => {
    expect(sort('tag')).toEqual([1, 3, 2]); // Familie < Natur
    expect(sort('tag', true)).toEqual([3, 1, 2]);
  });

  it('does not modify the input', () => {
    sort('name');
    expect(list.map((p) => p.id)).toEqual([1, 2, 3]);
  });
});
