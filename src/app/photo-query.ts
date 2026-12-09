import type { PhotoDto } from '../../shared/api';

/**
 * Which photos to show. A tag "matches" a photo if the photo carries the tag
 * itself or any tag below it, so "Urlaub" also matches "Urlaub › Italien".
 */
export type PhotoFilter =
  | { kind: 'untagged' }
  | {
      kind: 'tags';
      /** Tags to look for; empty means "all photos". */
      include: number[];
      /** and: every included tag must match; or: at least one. */
      mode: 'and' | 'or';
      /** None of these tags may match (NOT). */
      exclude: number[];
    };

export type TagsFilter = Extract<PhotoFilter, { kind: 'tags' }>;

export const ALL_PHOTOS: TagsFilter = { kind: 'tags', include: [], mode: 'or', exclude: [] };

export function isAllPhotos(f: PhotoFilter): boolean {
  return f.kind === 'tags' && f.include.length === 0 && f.exclude.length === 0;
}

/** `descendants` maps a tag to itself plus all tags below it. Unknown (deleted) tags are ignored. */
export function filterPhotos(
  photos: readonly PhotoDto[],
  filter: PhotoFilter,
  descendants: ReadonlyMap<number, ReadonlySet<number>>,
): PhotoDto[] {
  if (filter.kind === 'untagged') return photos.filter((p) => p.tagIds.length === 0);

  const include = filter.include.map((id) => descendants.get(id)).filter((s) => !!s);
  const exclude = filter.exclude.map((id) => descendants.get(id)).filter((s) => !!s);
  const matches = (photo: PhotoDto, wanted: ReadonlySet<number>) =>
    photo.tagIds.some((id) => wanted.has(id));

  return photos.filter((photo) => {
    if (exclude.some((set) => matches(photo, set))) return false;
    if (include.length === 0) return true;
    return filter.mode === 'and'
      ? include.every((set) => matches(photo, set))
      : include.some((set) => matches(photo, set));
  });
}

export type SortKey = 'name' | 'folder' | 'date' | 'tag';

export interface PhotoSort {
  key: SortKey;
  descending: boolean;
}

export const DEFAULT_SORT: PhotoSort = { key: 'folder', descending: false };

const collator = new Intl.Collator('de', { numeric: true, sensitivity: 'base' });

/**
 * Sorts a copy of `photos`. Photos lacking the sort value (no date, no tags)
 * always come last, whatever the direction. Ties are broken by folder path.
 * For 'tag', a photo is placed by its alphabetically first tag path.
 */
export function sortPhotos(
  photos: readonly PhotoDto[],
  sort: PhotoSort,
  tagPath: (id: number) => string,
): PhotoDto[] {
  const byFolder = (a: PhotoDto, b: PhotoDto) => collator.compare(a.relPath, b.relPath);
  const key = (p: PhotoDto): string | null => {
    switch (sort.key) {
      case 'name':
        return p.fileName;
      case 'folder':
        return p.relPath;
      case 'date':
        return p.takenAt;
      case 'tag':
        return p.tagIds.length ? p.tagIds.map(tagPath).sort(collator.compare)[0] : null;
    }
  };
  const dir = sort.descending ? -1 : 1;
  const keyed = photos.map((p) => ({ p, k: key(p) }));
  keyed.sort((a, b) => {
    if (a.k === null || b.k === null) {
      if (a.k !== b.k) return a.k === null ? 1 : -1;
      return byFolder(a.p, b.p);
    }
    // ISO dates compare correctly as plain strings; names need natural ordering.
    const c =
      sort.key === 'date' ? (a.k < b.k ? -1 : a.k > b.k ? 1 : 0) : collator.compare(a.k, b.k);
    return c !== 0 ? c * dir : byFolder(a.p, b.p);
  });
  return keyed.map((x) => x.p);
}
