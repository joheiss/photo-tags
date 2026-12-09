import type { PhotoDto } from '../../shared/api';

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
    ...overrides,
  };
}
