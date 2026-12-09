import { fullUrl, orientationTransform, thumbUrl } from './photo-url';

describe('photo-url', () => {
  const photo = {
    id: 7,
    path: '/a.jpg',
    relPath: 'a.jpg',
    fileName: 'a.jpg',
    sizeBytes: 1,
    takenAt: null,
    orientation: 1,
    version: 123,
    missing: false,
    tagIds: [],
  };

  it('builds versioned URLs', () => {
    expect(thumbUrl(photo)).toBe('photo://thumb/7?v=123');
    expect(fullUrl(photo)).toBe('photo://full/7?v=123');
  });

  it('rotates sideways photos and leaves upright ones alone', () => {
    expect(orientationTransform(1)).toBeNull();
    expect(orientationTransform(6)).toBe('rotate(90deg)');
    expect(orientationTransform(8)).toBe('rotate(-90deg)');
  });
});
