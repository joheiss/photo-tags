import { Injectable, computed, inject, signal } from '@angular/core';
import type { TagDto } from '../../shared/api';
import { LibraryStore } from './library.store';
import { PHOTO_TAGS_API } from './photo-tags-api';

export interface TagNode {
  tag: TagDto;
  children: TagNode[];
}

/** The tag hierarchy, plus the operations that change it. */
@Injectable({ providedIn: 'root' })
export class TagStore {
  private readonly api = inject(PHOTO_TAGS_API);
  private readonly library = inject(LibraryStore);

  readonly tags = signal<TagDto[]>([]);

  readonly byId = computed(() => new Map(this.tags().map((t) => [t.id, t])));

  /** Top-level nodes; children sorted by name (the API already sorts). */
  readonly tree = computed<TagNode[]>(() => {
    const nodes = new Map(this.tags().map((t) => [t.id, { tag: t, children: [] as TagNode[] }]));
    const roots: TagNode[] = [];
    for (const node of nodes.values()) {
      const parent = node.tag.parentId === null ? undefined : nodes.get(node.tag.parentId);
      (parent ? parent.children : roots).push(node);
    }
    return roots;
  });

  /** For each tag: the tag itself plus all tags below it. */
  readonly descendants = computed(() => {
    const result = new Map<number, Set<number>>();
    const collect = (node: TagNode): Set<number> => {
      const set = new Set([node.tag.id]);
      for (const child of node.children) for (const id of collect(child)) set.add(id);
      result.set(node.tag.id, set);
      return set;
    };
    this.tree().forEach(collect);
    return result;
  });

  /** For each tag: the tag itself plus all tags above it. */
  readonly ancestors = computed(() => {
    const byId = this.byId();
    const result = new Map<number, number[]>();
    for (const tag of this.tags()) {
      const chain: number[] = [];
      for (
        let t: TagDto | undefined = tag;
        t && chain.length <= byId.size;
        t = t.parentId === null ? undefined : byId.get(t.parentId)
      ) {
        chain.push(t.id);
      }
      result.set(tag.id, chain);
    }
    return result;
  });

  /** "Urlaub › Italien" */
  path(id: number): string {
    const byId = this.byId();
    return (this.ancestors().get(id) ?? [])
      .map((a) => byId.get(a)?.name ?? '')
      .reverse()
      .join(' › ');
  }

  async load(): Promise<void> {
    this.tags.set((await this.library.run(() => this.api.listTags())) ?? this.tags());
  }

  /** Resolves to the new tag, or undefined if it failed (the error is shown). */
  async create(name: string, parentId: number | null): Promise<TagDto | undefined> {
    const tag = await this.library.run(() => this.api.createTag(name, parentId));
    if (tag) await this.load();
    return tag;
  }

  async rename(id: number, name: string): Promise<boolean> {
    return this.change(() => this.api.renameTag(id, name));
  }

  async move(id: number, parentId: number | null): Promise<boolean> {
    return this.change(() => this.api.moveTag(id, parentId));
  }

  async remove(id: number): Promise<boolean> {
    const ok = await this.change(() => this.api.deleteTag(id));
    if (ok) await this.library.loadPhotos();
    return ok;
  }

  /** Runs a change and reloads the tags. On failure the error stays visible. */
  private async change(fn: () => Promise<void>): Promise<boolean> {
    const ok = (await this.library.run(() => fn().then(() => true))) ?? false;
    if (ok) await this.load();
    return ok;
  }

  async assign(photoIds: number[], tagIds: number[]): Promise<void> {
    if (!photoIds.length || !tagIds.length) return;
    const ok = await this.library.run(() =>
      this.api.assignTags({ photoIds, tagIds }).then(() => true),
    );
    if (ok) await this.library.loadPhotos();
  }

  async unassign(photoIds: number[], tagIds: number[]): Promise<void> {
    if (!photoIds.length || !tagIds.length) return;
    const ok = await this.library.run(() =>
      this.api.unassignTags({ photoIds, tagIds }).then(() => true),
    );
    if (ok) await this.library.loadPhotos();
  }
}
