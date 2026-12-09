import { Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { LibraryStore } from './library.store';
import { SelectionStore } from './selection.store';
import { TagStore, type TagNode } from './tag.store';
import { isAllPhotos } from './photo-query';
import { ViewStore } from './view.store';

/** Drag payloads: a tag being moved, or photos being tagged. */
export const TAG_DRAG_TYPE = 'application/x-photo-tags-tag';
export const PHOTOS_DRAG_TYPE = 'application/x-photo-tags-photos';

type Editing = { mode: 'rename'; id: number } | { mode: 'create'; parentId: number | null } | null;

@Component({
  selector: 'app-tag-sidebar',
  imports: [NgTemplateOutlet],
  templateUrl: './tag-sidebar.html',
  styleUrl: './tag-sidebar.scss',
})
export class TagSidebar {
  protected readonly tags = inject(TagStore);
  protected readonly view = inject(ViewStore);
  protected readonly library = inject(LibraryStore);
  protected readonly selection = inject(SelectionStore);

  protected readonly collapsed = signal<ReadonlySet<number>>(new Set());
  protected readonly editing = signal<Editing>(null);
  protected readonly confirmDelete = signal<number | null>(null);
  /** Tag (or 'root') currently under the mouse while dragging. */
  protected readonly dropTarget = signal<number | 'root' | null>(null);

  protected readonly hasSelection = computed(() => this.selection.count() > 0);
  private readonly editInput = viewChild<ElementRef<HTMLInputElement>>('editInput');

  // ---- Filter ----

  protected readonly showingAll = computed(() => isAllPhotos(this.view.filter()));
  protected readonly showingUntagged = computed(() => this.view.filter().kind === 'untagged');
  protected readonly included = computed(() => new Set(this.view.includedTags()));
  protected readonly excluded = computed(() => new Set(this.view.excludedTags()));

  /**
   * Click: show only this tag (click again to show all).
   * Cmd/Ctrl+click: add to or remove from the filter. Alt+click: exclude (NOT).
   */
  protected onTagClick(event: MouseEvent, id: number): void {
    if (event.altKey) {
      this.view.toggleExclude(id);
    } else if (event.metaKey || event.ctrlKey) {
      this.view.toggleInclude(id);
    } else if (
      this.included().has(id) &&
      this.included().size === 1 &&
      this.excluded().size === 0
    ) {
      this.view.showAll();
    } else {
      this.view.showOnly(id);
    }
  }

  // ---- Expand / collapse ----

  protected toggleCollapsed(id: number): void {
    const next = new Set(this.collapsed());
    next.has(id) ? next.delete(id) : next.add(id);
    this.collapsed.set(next);
  }

  // ---- Create / rename ----

  protected startCreate(parentId: number | null): void {
    if (parentId !== null) {
      const next = new Set(this.collapsed());
      next.delete(parentId);
      this.collapsed.set(next);
    }
    this.startEditing({ mode: 'create', parentId });
  }

  protected startRename(id: number): void {
    this.startEditing({ mode: 'rename', id });
  }

  private startEditing(editing: Editing): void {
    this.confirmDelete.set(null);
    this.editing.set(editing);
    setTimeout(() => {
      const input = this.editInput()?.nativeElement;
      input?.focus();
      input?.select();
    });
  }

  protected isCreatingUnder(parentId: number | null): boolean {
    const e = this.editing();
    return e?.mode === 'create' && e.parentId === parentId;
  }

  protected isRenaming(id: number): boolean {
    const e = this.editing();
    return e?.mode === 'rename' && e.id === id;
  }

  protected async commitEdit(value: string): Promise<void> {
    const editing = this.editing();
    if (!editing) return;
    const name = value.trim();
    if (!name) {
      this.editing.set(null);
      return;
    }
    if (editing.mode === 'create') {
      const tag = await this.tags.create(name, editing.parentId);
      // Creating a tag while photos are selected tags them right away.
      if (tag && this.hasSelection())
        await this.tags.assign([...this.selection.selected()], [tag.id]);
      if (tag) this.editing.set(null);
    } else {
      if (await this.tags.rename(editing.id, name)) this.editing.set(null);
    }
  }

  protected onEditKeydown(event: KeyboardEvent, input: HTMLInputElement): void {
    event.stopPropagation();
    if (event.key === 'Enter') void this.commitEdit(input.value);
    if (event.key === 'Escape') this.editing.set(null);
  }

  // ---- Delete ----

  protected async remove(id: number): Promise<void> {
    this.confirmDelete.set(null);
    const removed = this.tags.descendants().get(id) ?? new Set([id]);
    if (await this.tags.remove(id)) {
      for (const tagId of removed) this.view.removeFromFilter(tagId);
    }
  }

  // ---- Drag & drop: move tags, drop photos onto tags ----

  protected onTagDragStart(event: DragEvent, id: number): void {
    event.dataTransfer?.setData(TAG_DRAG_TYPE, String(id));
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
  }

  protected onDragOver(event: DragEvent, target: number | 'root'): void {
    const types = event.dataTransfer?.types ?? [];
    const isTag = types.includes(TAG_DRAG_TYPE);
    const isPhotos = types.includes(PHOTOS_DRAG_TYPE);
    if (!isTag && !(isPhotos && target !== 'root')) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = isTag ? 'move' : 'copy';
    this.dropTarget.set(target);
  }

  protected onDragLeave(target: number | 'root'): void {
    if (this.dropTarget() === target) this.dropTarget.set(null);
  }

  protected async onDrop(event: DragEvent, target: number | 'root'): Promise<void> {
    event.preventDefault();
    event.stopPropagation();
    this.dropTarget.set(null);
    const tagId = Number(event.dataTransfer?.getData(TAG_DRAG_TYPE));
    if (tagId) {
      const parentId = target === 'root' ? null : target;
      if (tagId !== parentId && this.tags.byId().get(tagId)?.parentId !== parentId) {
        await this.tags.move(tagId, parentId);
      }
      return;
    }
    const photos = event.dataTransfer?.getData(PHOTOS_DRAG_TYPE);
    if (photos && target !== 'root') {
      await this.tags.assign(photos.split(',').map(Number), [target]);
    }
  }

  protected trackNode = (_: number, node: TagNode) => node.tag.id;
}
