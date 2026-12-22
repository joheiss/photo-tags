import type { PhotoDto, PhotoTagsApi, TagDto } from '../../shared/api';

/** Builds PhotoDtos for tests. */
export function testPhoto(id: number, overrides: Partial<PhotoDto> = {}): PhotoDto {
  return {
    id,
    path: `/fotos/${id}.jpg`,
    relPath: `${id}.jpg`,
    fileName: `${id}.jpg`,
    sizeBytes: 1000,
    takenAt: null,
    orientation: 1,
    version: 1,
    missing: false,
    tagIds: [],
    ...overrides,
  };
}

/** In-memory stand-in for the Electron main process. */
export function fakeApi(
  initialPhotos: PhotoDto[],
  initialTags: TagDto[] = [],
  overrides: Partial<PhotoTagsApi> = {},
): PhotoTagsApi & { photos: PhotoDto[]; tags: TagDto[] } {
  const photos = initialPhotos.map((p) => ({ ...p, tagIds: [...p.tagIds] }));
  const tags = initialTags.map((t) => ({ ...t }));
  let nextId = Math.max(0, ...tags.map((t) => t.id)) + 1;
  const sorted = () => [...tags].sort((a, b) => a.name.localeCompare(b.name));
  const subtree = (id: number): number[] => [
    id,
    ...tags.filter((t) => t.parentId === id).flatMap((t) => subtree(t.id)),
  ];

  return {
    photos,
    tags,
    chooseFolder: async () => null,
    getLibraryRoot: async () => '/fotos',
    scanFolder: async () => ({
      root: '/fotos',
      added: photos.length,
      updated: 0,
      moved: 0,
      removed: 0,
      unchanged: 0,
      missing: 0,
      total: photos.length,
    }),
    onLibraryChanged: () => undefined,
    listPhotos: async () => photos.map((p) => ({ ...p, tagIds: [...p.tagIds] })),
    listTags: async () => sorted().map((t) => ({ ...t })),
    createTag: async (name, parentId) => {
      if (
        tags.some(
          (t) => t.parentId === parentId && t.name.toLowerCase() === name.trim().toLowerCase(),
        )
      ) {
        throw new Error(
          "Error invoking remote method 'tags:create': Error: Auf dieser Ebene gibt es schon ein Tag mit diesem Namen.",
        );
      }
      const tag = { id: nextId++, name: name.trim(), parentId };
      tags.push(tag);
      return { ...tag };
    },
    renameTag: async (id, name) => {
      tags.find((t) => t.id === id)!.name = name.trim();
    },
    moveTag: async (id, parentId) => {
      tags.find((t) => t.id === id)!.parentId = parentId;
    },
    deleteTag: async (id) => {
      const gone = new Set(subtree(id));
      tags.splice(0, tags.length, ...tags.filter((t) => !gone.has(t.id)));
      for (const p of photos) p.tagIds = p.tagIds.filter((t) => !gone.has(t));
    },
    assignTags: async ({ photoIds, tagIds }) => {
      for (const p of photos)
        if (photoIds.includes(p.id)) p.tagIds = [...new Set([...p.tagIds, ...tagIds])];
    },
    unassignTags: async ({ photoIds, tagIds }) => {
      for (const p of photos)
        if (photoIds.includes(p.id)) p.tagIds = p.tagIds.filter((t) => !tagIds.includes(t));
    },
    resizePhotos: async () => ({ created: [], skipped: [] }),
    getTheme: async () => 'system',
    setTheme: async () => undefined,
    ...overrides,
  };
}
