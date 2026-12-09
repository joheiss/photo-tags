import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import type { PhotoDto } from '../../shared/api';
import { LibraryStore } from './library.store';
import { SelectionStore } from './selection.store';
import { TagStore } from './tag.store';
import {
  ALL_PHOTOS,
  DEFAULT_SORT,
  filterPhotos,
  sortPhotos,
  type PhotoFilter,
  type PhotoSort,
  type TagsFilter,
} from './photo-query';

export type { PhotoFilter } from './photo-query';

const SORT_STORAGE_KEY = 'photo-tags.sort';

/** What the grid shows: the photo list after filtering, and per-tag statistics. */
@Injectable({ providedIn: 'root' })
export class ViewStore {
  private readonly library = inject(LibraryStore);
  private readonly tags = inject(TagStore);
  private readonly selection = inject(SelectionStore);

  readonly filter = signal<PhotoFilter>(ALL_PHOTOS);
  readonly sort = signal<PhotoSort>(loadSort());

  readonly visiblePhotos = computed<PhotoDto[]>(() => {
    const filtered = filterPhotos(this.library.photos(), this.filter(), this.tags.descendants());
    return sortPhotos(filtered, this.sort(), (id) => this.tags.path(id));
  });

  readonly untaggedCount = computed(
    () => this.library.photos().filter((p) => p.tagIds.length === 0).length,
  );

  /** Photos per tag, counting photos tagged with any tag below it once. */
  readonly tagCounts = computed(() => {
    const ancestors = this.tags.ancestors();
    const counts = new Map<number, number>();
    for (const photo of this.library.photos()) {
      const hit = new Set<number>();
      for (const id of photo.tagIds) for (const a of ancestors.get(id) ?? []) hit.add(a);
      for (const id of hit) counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    return counts;
  });

  /** For each tag directly on some selected photo: whether all or only some of them have it. */
  readonly selectionTagState = computed(() => {
    const selected = this.selection.selected();
    const counts = new Map<number, number>();
    for (const photo of this.library.photos()) {
      if (!selected.has(photo.id)) continue;
      for (const id of photo.tagIds) counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    const state = new Map<number, 'all' | 'some'>();
    for (const [id, n] of counts) state.set(id, n === selected.size ? 'all' : 'some');
    return state;
  });

  /** Tags in the filter that still exist (deleted ones drop out). */
  readonly includedTags = computed(() => this.existing(this.tagsFilter().include));
  readonly excludedTags = computed(() => this.existing(this.tagsFilter().exclude));
  readonly mode = computed(() => this.tagsFilter().mode);

  constructor() {
    effect(() => localStorage.setItem(SORT_STORAGE_KEY, JSON.stringify(this.sort())));
    // Hidden photos must not stay selected, or bulk tagging would hit photos the user can't see.
    effect(() => {
      const ids = this.visiblePhotos().map((p) => p.id);
      untracked(() => this.selection.retain(ids));
    });
  }

  // ---- Filter changes ----

  showAll(): void {
    this.filter.set(ALL_PHOTOS);
  }

  showUntagged(): void {
    this.filter.set({ kind: 'untagged' });
  }

  /** Plain click on a tag: show only photos with this tag. */
  showOnly(tagId: number): void {
    this.filter.set({ ...ALL_PHOTOS, include: [tagId] });
  }

  /** Adds the tag to the "must match" list, or removes it from there. */
  toggleInclude(tagId: number): void {
    const f = this.tagsFilter();
    this.filter.set({
      ...f,
      include: f.include.includes(tagId)
        ? f.include.filter((id) => id !== tagId)
        : [...f.include, tagId],
      exclude: f.exclude.filter((id) => id !== tagId),
    });
  }

  /** Adds the tag to the "must not match" list, or removes it from there. */
  toggleExclude(tagId: number): void {
    const f = this.tagsFilter();
    this.filter.set({
      ...f,
      include: f.include.filter((id) => id !== tagId),
      exclude: f.exclude.includes(tagId)
        ? f.exclude.filter((id) => id !== tagId)
        : [...f.exclude, tagId],
    });
  }

  removeFromFilter(tagId: number): void {
    const f = this.tagsFilter();
    this.filter.set({
      ...f,
      include: f.include.filter((id) => id !== tagId),
      exclude: f.exclude.filter((id) => id !== tagId),
    });
  }

  setMode(mode: 'and' | 'or'): void {
    this.filter.set({ ...this.tagsFilter(), mode });
  }

  /** The current filter as a tag filter ("Ohne Tags" turns into "all photos"). */
  private tagsFilter(): TagsFilter {
    const f = this.filter();
    return f.kind === 'tags' ? f : ALL_PHOTOS;
  }

  private existing(ids: number[]): number[] {
    const byId = this.tags.byId();
    return ids.filter((id) => byId.has(id));
  }

  /** Gives the selected photos the tag, or removes it if all of them have it already. */
  async toggleTagOnSelection(tagId: number): Promise<void> {
    const photoIds = [...this.selection.selected()];
    if (this.selectionTagState().get(tagId) === 'all') {
      await this.tags.unassign(photoIds, [tagId]);
    } else {
      await this.tags.assign(photoIds, [tagId]);
    }
  }
}

function loadSort(): PhotoSort {
  try {
    const saved = JSON.parse(localStorage.getItem(SORT_STORAGE_KEY) ?? 'null') as PhotoSort | null;
    if (saved && ['name', 'folder', 'date', 'tag'].includes(saved.key)) {
      return { key: saved.key, descending: !!saved.descending };
    }
  } catch {
    // ignore broken storage
  }
  return DEFAULT_SORT;
}
