import { Component, OnInit, inject, signal } from '@angular/core';
import { LibraryStore } from './library.store';
import { PhotoGrid } from './photo-grid';
import { PhotoViewer } from './photo-viewer';
import { SelectionStore } from './selection.store';

@Component({
  selector: 'app-root',
  imports: [PhotoGrid, PhotoViewer],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App implements OnInit {
  protected readonly library = inject(LibraryStore);
  protected readonly selection = inject(SelectionStore);

  protected readonly thumbSize = signal(180);
  /** Index of the photo shown large, or null when the viewer is closed. */
  protected readonly viewerIndex = signal<number | null>(null);

  ngOnInit(): void {
    void this.library.init();
  }

  protected onThumbSize(event: Event): void {
    this.thumbSize.set(Number((event.target as HTMLInputElement).value));
  }
}
