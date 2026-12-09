import { PHOTO_PROTOCOL, type PhotoDto } from '../../shared/api';

export const thumbUrl = (p: PhotoDto) => `${PHOTO_PROTOCOL}://thumb/${p.id}?v=${p.version}`;
export const fullUrl = (p: PhotoDto) => `${PHOTO_PROTOCOL}://full/${p.id}?v=${p.version}`;

/**
 * CSS transform that displays an unrotated image (our thumbnails carry no EXIF)
 * the right way up. The full-size original needs none: Chromium honours its EXIF.
 */
export function orientationTransform(orientation: number): string | null {
  switch (orientation) {
    case 2:
      return 'scaleX(-1)';
    case 3:
      return 'rotate(180deg)';
    case 4:
      return 'scaleY(-1)';
    case 5:
      return 'rotate(-90deg) scaleX(-1)';
    case 6:
      return 'rotate(90deg)';
    case 7:
      return 'rotate(90deg) scaleX(-1)';
    case 8:
      return 'rotate(-90deg)';
    default:
      return null;
  }
}
