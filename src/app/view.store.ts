import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import type { PhotoDto } from '../../shared/api';
import { LibraryStore } from './library.store';
import { SelectionStore } from './selection.store';
import { TagStore } from './tag.store';

export type PhotoFilter = { kind: 'all' } | { kind: 'untagged' } | { kind: 'tag'; tagId: number };

/** What the grid shows: the photo list after filtering, and per-tag statistics. */
@Injectable({ providedIn: 'root' })
export class ViewStore {
  private readonly library = inject(LibraryStore);
  private readonly tags = inject(TagStore);
  private readonly selection = inject(SelectionStore);

  readonly filter = signal<PhotoFilter>({ kind: 'all' });

  readonly visiblePhotos = computed<PhotoDto[]>(() => {
    const photos = this.library.photos();
    const filter = this.filter();
    if (filter.kind === 'untagged') return photos.filter((p) => p.tagIds.length === 0);
    if (filter.kind === 'tag') {
      // Filtering by a tag includes everything below it ("Urlaub" finds "Urlaub › Italien").
      const wanted = this.tags.descendants().get(filter.tagId);
      if (!wanted) return photos; // tag was deleted
      return photos.filter((p) => p.tagIds.some((id) => wanted.has(id)));
    }
    return photos;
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

  constructor() {
    // Hidden photos must not stay selected, or bulk tagging would hit photos the user can't see.
    effect(() => {
      const ids = this.visiblePhotos().map((p) => p.id);
      untracked(() => this.selection.retain(ids));
    });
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
