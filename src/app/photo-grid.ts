import { Component, computed, inject, input, output } from '@angular/core';
import type { PhotoDto } from '../../shared/api';
import { orientationTransform, thumbUrl } from './photo-url';
import { SelectionStore } from './selection.store';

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
  protected readonly thumbUrl = thumbUrl;
  protected readonly orientationTransform = orientationTransform;

  private readonly order = computed(() => this.photos().map((p) => p.id));

  protected onPhotoClick(event: MouseEvent, photo: PhotoDto): void {
    event.stopPropagation();
    this.selection.click(photo.id, this.order(), {
      range: event.shiftKey,
      toggle: isMac ? event.metaKey : event.ctrlKey,
    });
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
