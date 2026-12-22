import { Component, computed, inject, input, output, signal } from '@angular/core';
import type { PhotoDto } from '../../shared/api';
import { orientationTransform, thumbUrl } from './photo-url';
import { SelectionStore } from './selection.store';
import { PHOTOS_DRAG_TYPE } from './tag-sidebar';
import { TagStore } from './tag.store';

const isMac = typeof navigator !== 'undefined' && /Mac/.test(navigator.platform);

@Component({
  selector: 'app-photo-grid',
  templateUrl: './photo-grid.html',
  styleUrl: './photo-grid.scss',
  host: {
    tabindex: '0',
    '[style.--thumb-size.px]': 'thumbSize()',
    '(keydown)': 'onKeydown($event)',
    '(click)': 'onBackgroundClick($event)',
  },
})
export class PhotoGrid {
  readonly photos = input.required<PhotoDto[]>();
  readonly thumbSize = input(180);
  /** Emits the index of the photo to show large. */
  readonly open = output<number>();

  protected readonly selection = inject(SelectionStore);
  private readonly tags = inject(TagStore);
  protected readonly thumbUrl = thumbUrl;
  protected readonly orientationTransform = orientationTransform;

  /** Photos that could not be loaded; a changed or moved file gets another try. */
  protected readonly failed = signal<ReadonlySet<string>>(new Set());

  private readonly order = computed(() => this.photos().map((p) => p.id));

  protected failKey(photo: PhotoDto): string {
    return `${thumbUrl(photo)} ${photo.path}`;
  }

  protected onImageError(photo: PhotoDto): void {
    this.failed.update((urls) => new Set(urls).add(this.failKey(photo)));
  }

  protected onPhotoClick(event: MouseEvent, photo: PhotoDto): void {
    event.stopPropagation();
    this.selection.click(photo.id, this.order(), {
      range: event.shiftKey,
      toggle: isMac ? event.metaKey : event.ctrlKey,
    });
  }

  /** Tag names shown on a tile, at most `max`, sorted by name. */
  protected tagNames(photo: PhotoDto, max = 3): { shown: string[]; more: number } {
    const byId = this.tags.byId();
    const names = photo.tagIds
      .map((id) => byId.get(id)?.name)
      .filter((n): n is string => !!n)
      .sort((a, b) => a.localeCompare(b));
    return { shown: names.slice(0, max), more: Math.max(0, names.length - max) };
  }

  protected tagTitle(photo: PhotoDto): string {
    return photo.tagIds
      .map((id) => this.tags.path(id))
      .sort()
      .join('\n');
  }

  /** Dragging photos onto a tag in the sidebar tags them. */
  protected onDragStart(event: DragEvent, photo: PhotoDto): void {
    if (!this.selection.isSelected(photo.id)) {
      this.selection.click(photo.id, this.order(), { range: false, toggle: false });
    }
    const ids = this.photos()
      .filter((p) => this.selection.isSelected(p.id))
      .map((p) => p.id);
    event.dataTransfer?.setData(PHOTOS_DRAG_TYPE, ids.join(','));
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'copy';
  }

  protected onPhotoDblClick(index: number): void {
    if (!this.photos()[index].missing) this.open.emit(index);
  }

  protected onBackgroundClick(event: MouseEvent): void {
    if (!event.shiftKey && !event.metaKey && !event.ctrlKey) this.selection.clear();
  }

  protected onKeydown(event: KeyboardEvent): void {
    const cmd = isMac ? event.metaKey : event.ctrlKey;
    if (cmd && event.key.toLowerCase() === 'a') {
      event.preventDefault();
      this.selection.selectAll(this.order());
    } else if (event.key === 'Escape') {
      this.selection.clear();
    } else if (event.key === 'Enter' || event.key === ' ') {
      const index = this.photos().findIndex((p) => this.selection.isSelected(p.id) && !p.missing);
      if (index >= 0) {
        event.preventDefault();
        this.open.emit(index);
      }
    }
  }
}
