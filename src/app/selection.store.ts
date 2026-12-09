import { Injectable, computed, signal } from '@angular/core';

export interface ClickModifiers {
  /** Shift: select the range from the last clicked photo. */
  range: boolean;
  /** Cmd (macOS) / Ctrl: add or remove a single photo. */
  toggle: boolean;
}

/** Multi-selection of photos, following the usual Finder conventions. */
@Injectable({ providedIn: 'root' })
export class SelectionStore {
  private readonly ids = signal<ReadonlySet<number>>(new Set());
  private anchor: number | null = null;

  readonly selected = this.ids.asReadonly();
  readonly count = computed(() => this.ids().size);

  isSelected(id: number): boolean {
    return this.ids().has(id);
  }

  /** `order` is the photo ids in display order, needed for range selection. */
  click(id: number, order: readonly number[], mods: ClickModifiers): void {
    if (mods.range && this.anchor !== null && order.includes(this.anchor)) {
      const [from, to] = [order.indexOf(this.anchor), order.indexOf(id)].sort((a, b) => a - b);
      const range = order.slice(from, to + 1);
      // Cmd+Shift extends the existing selection; plain Shift replaces it.
      this.ids.set(new Set(mods.toggle ? [...this.ids(), ...range] : range));
      return; // the anchor stays put so the range can be adjusted
    }
    if (mods.toggle) {
      const next = new Set(this.ids());
      next.has(id) ? next.delete(id) : next.add(id);
      this.ids.set(next);
    } else {
      this.ids.set(new Set([id]));
    }
    this.anchor = id;
  }

  selectAll(order: readonly number[]): void {
    this.ids.set(new Set(order));
  }

  clear(): void {
    this.ids.set(new Set());
    this.anchor = null;
  }

  /** Drops ids that no longer exist, e.g. after switching folders. */
  retain(existing: readonly number[]): void {
    const keep = new Set(existing);
    const current = this.ids();
    if ([...current].every((id) => keep.has(id))) return;
    this.ids.set(new Set([...current].filter((id) => keep.has(id))));
    if (this.anchor !== null && !keep.has(this.anchor)) this.anchor = null;
  }
}
