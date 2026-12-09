import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PhotoDatabase, UserError } from './db';

describe('PhotoDatabase tags', () => {
  let db: PhotoDatabase;

  beforeEach(() => {
    db = new PhotoDatabase(':memory:');
  });
  afterEach(() => db.close());

  const addPhoto = (name: string) => {
    db.upsertPhoto({
      path: `/fotos/${name}`,
      relPath: name,
      fileName: name,
      sizeBytes: 1,
      mtimeMs: 1,
      takenAt: null,
      orientation: 1,
    });
    return db.listPhotos('/fotos').find((p) => p.fileName === name)!.id;
  };

  it('creates nested tags and lists them sorted by name', () => {
    const urlaub = db.createTag('  Urlaub ', null);
    const italien = db.createTag('Italien', urlaub.id);
    db.createTag('Familie', null);
    expect(urlaub.name).toBe('Urlaub');
    expect(db.listTags()).toEqual([
      expect.objectContaining({ name: 'Familie', parentId: null }),
      { id: italien.id, name: 'Italien', parentId: urlaub.id },
      { id: urlaub.id, name: 'Urlaub', parentId: null },
    ]);
  });

  it('rejects empty names, unknown parents and duplicate siblings with readable errors', () => {
    const urlaub = db.createTag('Urlaub', null);
    expect(() => db.createTag('   ', null)).toThrow(UserError);
    expect(() => db.createTag('X', 999)).toThrow('gibt es nicht mehr');
    expect(() => db.createTag('urlaub', null)).toThrow('schon ein Tag mit diesem Namen');
    const other = db.createTag('Andere', null);
    expect(() => db.renameTag(other.id, 'URLAUB')).toThrow(UserError);
    db.createTag('Urlaub', urlaub.id); // same name one level down is fine
  });

  it('renames tags', () => {
    const t = db.createTag('Urlaub', null);
    db.renameTag(t.id, 'Reisen');
    expect(db.listTags()[0].name).toBe('Reisen');
  });

  it('moves tags with their children and prevents cycles', () => {
    const a = db.createTag('A', null);
    const b = db.createTag('B', a.id);
    const c = db.createTag('C', b.id);
    const d = db.createTag('D', null);

    db.moveTag(b.id, d.id);
    expect(db.descendantIds(d.id).sort()).toEqual([b.id, c.id, d.id].sort());

    expect(() => db.moveTag(b.id, c.id)).toThrow('unter sich selbst');
    expect(() => db.moveTag(b.id, b.id)).toThrow(UserError);

    db.moveTag(b.id, null);
    expect(db.listTags().find((t) => t.id === b.id)?.parentId).toBeNull();
  });

  it('assigns and unassigns tags for many photos at once, ignoring duplicates', () => {
    const p1 = addPhoto('1.jpg');
    const p2 = addPhoto('2.jpg');
    const t1 = db.createTag('T1', null);
    const t2 = db.createTag('T2', null);

    db.assignTags({ photoIds: [p1, p2], tagIds: [t1.id, t2.id] });
    db.assignTags({ photoIds: [p1], tagIds: [t1.id] });
    db.unassignTags({ photoIds: [p2], tagIds: [t1.id] });

    const byId = new Map(db.listPhotos('/fotos').map((p) => [p.id, p.tagIds.sort()]));
    expect(byId.get(p1)).toEqual([t1.id, t2.id].sort());
    expect(byId.get(p2)).toEqual([t2.id]);
  });

  it('deleting a tag removes its children and their assignments', () => {
    const p = addPhoto('1.jpg');
    const urlaub = db.createTag('Urlaub', null);
    const italien = db.createTag('Italien', urlaub.id);
    const familie = db.createTag('Familie', null);
    db.assignTags({ photoIds: [p], tagIds: [italien.id, familie.id] });

    db.deleteTag(urlaub.id);

    expect(db.listTags().map((t) => t.name)).toEqual(['Familie']);
    expect(db.listPhotos('/fotos')[0].tagIds).toEqual([familie.id]);
  });
});
