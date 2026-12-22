import path from 'node:path';

/** Formats that nativeImage can decode. */
const JPEG = ['.jpg', '.jpeg'];
const PNG = ['.png'];
/** Chromium shows these in an <img>, but nativeImage cannot decode them. */
const BROWSER_ONLY = ['.webp', '.gif', '.bmp', '.avif'];
/** Neither Chromium nor nativeImage can read these; macOS can. */
const MAC_ONLY = [
  '.heic',
  '.heif',
  '.tif',
  '.tiff',
  // Camera RAW
  '.dng',
  '.cr2',
  '.cr3',
  '.nef',
  '.arw',
  '.raf',
  '.orf',
  '.rw2',
  '.pef',
  '.srw',
];

const NATIVE = new Set([...JPEG, ...PNG]);
const DISPLAYABLE = new Set([...JPEG, ...PNG, ...BROWSER_ONLY]);
const SUPPORTED = new Set([...DISPLAYABLE, ...MAC_ONLY]);

const extension = (file: string) => path.extname(file).toLowerCase();

export const isPhotoFile = (file: string): boolean => SUPPORTED.has(extension(file));
export const isJpeg = (file: string): boolean => JPEG.includes(extension(file));
/** Can be decoded by nativeImage as it is, without a converted copy. */
export const isNativelyDecodable = (file: string): boolean => NATIVE.has(extension(file));
/** Can be shown by the renderer as it is, without a converted copy. */
export const isDisplayable = (file: string): boolean => DISPLAYABLE.has(extension(file));
