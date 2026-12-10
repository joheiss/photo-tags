import {
  Component,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  output,
  signal,
} from '@angular/core';
import { RESIZE_WIDTHS, type ResizeResult, type ResizeSkipReason } from '../../shared/api';
import { LibraryStore } from './library.store';
import { PHOTO_TAGS_API } from './photo-tags-api';
import { SelectionStore } from './selection.store';
import { TagStore } from './tag.store';

const REASONS: Record<ResizeSkipReason, string> = {
  exists: 'Datei existiert bereits',
  'too-small': 'Original ist schmaler',
  missing: 'Original fehlt',
  unreadable: 'Original nicht lesbar',
};

/** Popup to save the selected photos in one or more smaller widths. */
@Component({
  selector: 'app-resize-dialog',
  templateUrl: './resize-dialog.html',
  styleUrl: './resize-dialog.scss',
  host: {
    role: 'dialog',
    'aria-modal': 'true',
    'aria-labelledby': 'resize-title',
    '(keydown.escape)': 'close()',
    '(click)': 'onBackdrop($event)',
  },
})
export class ResizeDialog {
  readonly closed = output<void>();

  private readonly api = inject(PHOTO_TAGS_API);
  private readonly library = inject(LibraryStore);
  private readonly tags = inject(TagStore);
  protected readonly selection = inject(SelectionStore);
  private readonly host = inject(ElementRef<HTMLElement>);

  protected readonly widths = RESIZE_WIDTHS;
  protected readonly chosen = signal<ReadonlySet<number>>(new Set());
  protected readonly running = signal(false);
  protected readonly result = signal<ResizeResult | null>(null);
  protected readonly skipped = computed(() =>
    (this.result()?.skipped ?? []).map((s) => ({ ...s, reason: REASONS[s.reason] })),
  );

  constructor() {
    afterNextRender(() => this.host.nativeElement.querySelector('input')?.focus());
  }

  protected toggle(width: number): void {
    const next = new Set(this.chosen());
    next.has(width) ? next.delete(width) : next.add(width);
    this.chosen.set(next);
  }

  protected async submit(): Promise<void> {
    if (this.chosen().size === 0 || this.running()) return;
    this.running.set(true);
    try {
      const result = await this.library.run(() =>
        this.api.resizePhotos({
          photoIds: [...this.selection.selected()],
          widths: [...this.chosen()],
        }),
      );
      if (!result) {
        this.closed.emit(); // the error is shown in the main window
        return;
      }
      this.result.set(result);
      // The new files were added to the library and got a width tag.
      if (result.created.length) await Promise.all([this.library.rescan(), this.tags.load()]);
    } finally {
      this.running.set(false);
    }
  }

  protected close(): void {
    if (!this.running()) this.closed.emit();
  }

  protected onBackdrop(event: MouseEvent): void {
    if (event.target === this.host.nativeElement) this.close();
  }
}
