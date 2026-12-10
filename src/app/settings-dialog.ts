import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  inject,
  output,
  signal,
} from '@angular/core';
import type { Theme } from '../../shared/api';
import { LibraryStore } from './library.store';
import { PHOTO_TAGS_API } from './photo-tags-api';

const THEME_OPTIONS: { value: Theme; label: string; hint: string }[] = [
  { value: 'system', label: 'System', hint: 'folgt der Einstellung von macOS' },
  { value: 'light', label: 'Hell', hint: '' },
  { value: 'dark', label: 'Dunkel', hint: '' },
];

/** App settings. Changes apply and are saved immediately. */
@Component({
  selector: 'app-settings-dialog',
  templateUrl: './settings-dialog.html',
  styleUrl: './settings-dialog.scss',
  host: {
    role: 'dialog',
    'aria-modal': 'true',
    'aria-labelledby': 'settings-title',
    '(keydown.escape)': 'close()',
    '(click)': 'onBackdrop($event)',
  },
})
export class SettingsDialog {
  readonly closed = output<void>();

  private readonly api = inject(PHOTO_TAGS_API);
  private readonly library = inject(LibraryStore);
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly injector = inject(Injector);
  private destroyed = false;

  protected readonly themes = THEME_OPTIONS;
  protected readonly theme = signal<Theme | null>(null);

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.destroyed = true));
    void this.api.getTheme().then((theme) => {
      if (this.destroyed) return;
      this.theme.set(theme);
      afterNextRender(
        () =>
          (this.host.nativeElement as HTMLElement)
            .querySelector<HTMLInputElement>('input:checked')
            ?.focus(),
        { injector: this.injector },
      );
    });
  }

  protected async choose(theme: Theme): Promise<void> {
    const previous = this.theme();
    this.theme.set(theme);
    const ok = await this.library.run(() => this.api.setTheme(theme).then(() => true));
    if (!ok) this.theme.set(previous);
  }

  protected close(): void {
    this.closed.emit();
  }

  protected onBackdrop(event: MouseEvent): void {
    if (event.target === this.host.nativeElement) this.close();
  }
}
