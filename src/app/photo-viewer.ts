import {
  Component,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  input,
  model,
  output,
  signal,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import type { PhotoDto } from '../../shared/api';
import { fullUrl } from './photo-url';
import { TagStore } from './tag.store';

/** Full-size view of one photo, with arrow-key navigation through the list. */
@Component({
  selector: 'app-photo-viewer',
  imports: [DatePipe],
  templateUrl: './photo-viewer.html',
  styleUrl: './photo-viewer.scss',
  host: {
    tabindex: '-1',
    role: 'dialog',
    'aria-modal': 'true',
    '[attr.aria-label]': 'photo().fileName',
    '(keydown)': 'onKeydown($event)',
  },
})
export class PhotoViewer {
  readonly photos = input.required<PhotoDto[]>();
  readonly index = model.required<number>();
  readonly closed = output<void>();

  protected readonly photo = computed(() => this.photos()[this.index()]);
  protected readonly fullUrl = fullUrl;
  /** Photo that could not be shown; a changed or moved file gets another try. */
  protected readonly failed = signal<string | null>(null);
  protected readonly failKey = computed(() => `${fullUrl(this.photo())} ${this.photo().path}`);
  private readonly tagStore = inject(TagStore);
  protected readonly tagPaths = computed(() =>
    this.photo()
      .tagIds.map((id) => this.tagStore.path(id))
      .sort((a, b) => a.localeCompare(b)),
  );
  protected readonly hasPrev = computed(() => this.index() > 0);
  protected readonly hasNext = computed(() => this.index() < this.photos().length - 1);

  constructor() {
    const host = inject(ElementRef<HTMLElement>);
    afterNextRender(() => host.nativeElement.focus());
  }

  protected prev(): void {
    if (this.hasPrev()) this.index.update((i) => i - 1);
  }

  protected next(): void {
    if (this.hasNext()) this.index.update((i) => i + 1);
  }

  protected onKeydown(event: KeyboardEvent): void {
    switch (event.key) {
      case 'ArrowLeft':
        this.prev();
        break;
      case 'ArrowRight':
        this.next();
        break;
      case 'Escape':
        this.closed.emit();
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
  }
}
