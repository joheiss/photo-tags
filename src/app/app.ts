import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FilterBar } from './filter-bar';
import { LibraryStore } from './library.store';
import { PhotoGrid } from './photo-grid';
import { PhotoViewer } from './photo-viewer';
import { ResizeDialog } from './resize-dialog';
import { SelectionStore } from './selection.store';
import { SettingsDialog } from './settings-dialog';
import { TagSidebar } from './tag-sidebar';
import { TagStore } from './tag.store';
import { ViewStore } from './view.store';

@Component({
  selector: 'app-root',
  imports: [FilterBar, PhotoGrid, PhotoViewer, ResizeDialog, SettingsDialog, TagSidebar],
  host: {
    // Cmd+, (Ctrl+, elsewhere) opens the settings, as usual on macOS.
    '(document:keydown)': 'onKeydown($event)',
  },
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App implements OnInit {
  protected readonly library = inject(LibraryStore);
  protected readonly selection = inject(SelectionStore);
  protected readonly view = inject(ViewStore);
  private readonly tags = inject(TagStore);

  protected readonly thumbSize = signal(180);
  /** Id of the photo shown large, or null when the viewer is closed. */
  protected readonly viewerId = signal<number | null>(null);
  /** Its current position; null (viewer closed) also if the photo is gone. */
  protected readonly viewerIndex = computed(() => {
    const id = this.viewerId();
    const index = id === null ? -1 : this.view.visiblePhotos().findIndex((p) => p.id === id);
    return index < 0 ? null : index;
  });
  protected readonly resizeOpen = signal(false);
  protected readonly settingsOpen = signal(false);

  ngOnInit(): void {
    void this.tags.load();
    void this.library.init();
  }

  protected openViewer(index: number): void {
    this.viewerId.set(this.view.visiblePhotos()[index]?.id ?? null);
  }

  protected onKeydown(event: KeyboardEvent): void {
    if ((event.metaKey || event.ctrlKey) && event.key === ',') this.openSettings(event);
  }

  protected openSettings(event?: Event): void {
    event?.preventDefault();
    this.settingsOpen.set(true);
  }

  protected onThumbSize(event: Event): void {
    this.thumbSize.set(Number((event.target as HTMLInputElement).value));
  }
}
