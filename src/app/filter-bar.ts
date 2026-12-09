import { Component, computed, inject } from '@angular/core';
import type { SortKey } from './photo-query';
import { TagStore } from './tag.store';
import { ViewStore } from './view.store';

/** Filter builder (AND/OR plus NOT) and sort controls above the grid. */
@Component({
  selector: 'app-filter-bar',
  templateUrl: './filter-bar.html',
  styleUrl: './filter-bar.scss',
})
export class FilterBar {
  protected readonly view = inject(ViewStore);
  protected readonly tags = inject(TagStore);

  protected readonly sortOptions: { key: SortKey; label: string }[] = [
    { key: 'folder', label: 'Ordner' },
    { key: 'name', label: 'Dateiname' },
    { key: 'date', label: 'Aufnahmedatum' },
    { key: 'tag', label: 'Tag' },
  ];

  /** All tags as "Urlaub › Italien", alphabetically, for the add menus. */
  protected readonly tagOptions = computed(() =>
    this.tags
      .tags()
      .map((t) => ({ id: t.id, path: this.tags.path(t.id) }))
      .sort((a, b) => a.path.localeCompare(b.path, 'de')),
  );

  protected readonly untagged = computed(() => this.view.filter().kind === 'untagged');
  protected readonly hasConditions = computed(
    () =>
      this.untagged() || this.view.includedTags().length > 0 || this.view.excludedTags().length > 0,
  );

  protected available(exclude: number[]) {
    const taken = new Set(exclude);
    return this.tagOptions().filter((o) => !taken.has(o.id));
  }

  protected onAdd(select: HTMLSelectElement, list: 'include' | 'exclude'): void {
    const id = Number(select.value);
    select.value = '';
    if (!id) return;
    if (list === 'include') this.view.toggleInclude(id);
    else this.view.toggleExclude(id);
  }

  protected onSortKey(select: HTMLSelectElement): void {
    this.view.sort.update((s) => ({ ...s, key: select.value as SortKey }));
  }

  protected toggleDirection(): void {
    this.view.sort.update((s) => ({ ...s, descending: !s.descending }));
  }
}
