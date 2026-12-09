import { SelectionStore } from './selection.store';

describe('SelectionStore', () => {
  const order = [1, 2, 3, 4, 5];
  const plain = { range: false, toggle: false };
  const shift = { range: true, toggle: false };
  const cmd = { range: false, toggle: true };
  let s: SelectionStore;
  const ids = () => [...s.selected()].sort();

  beforeEach(() => (s = new SelectionStore()));

  it('selects a single photo on plain click', () => {
    s.click(2, order, plain);
    s.click(4, order, plain);
    expect(ids()).toEqual([4]);
  });

  it('toggles photos with Cmd', () => {
    s.click(2, order, plain);
    s.click(4, order, cmd);
    expect(ids()).toEqual([2, 4]);
    s.click(2, order, cmd);
    expect(ids()).toEqual([4]);
  });

  it('selects ranges with Shift in both directions, keeping the anchor', () => {
    s.click(3, order, plain);
    s.click(5, order, shift);
    expect(ids()).toEqual([3, 4, 5]);
    s.click(1, order, shift);
    expect(ids()).toEqual([1, 2, 3]);
  });

  it('extends the selection with Cmd+Shift', () => {
    s.click(1, order, plain);
    s.click(4, order, cmd);
    s.click(5, order, { range: true, toggle: true });
    expect(ids()).toEqual([1, 4, 5]);
  });

  it('treats Shift without an anchor as a plain click', () => {
    s.click(3, order, shift);
    expect(ids()).toEqual([3]);
  });

  it('selects all, clears and retains', () => {
    s.selectAll(order);
    expect(s.count()).toBe(5);
    s.retain([2, 3, 9]);
    expect(ids()).toEqual([2, 3]);
    s.clear();
    expect(s.count()).toBe(0);
  });
});
