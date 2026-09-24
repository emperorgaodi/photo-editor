/**
 * Minimal ambient types for `utif` (no bundled types). Only the functions the
 * TIFF decoder uses (M6) are declared.
 */
declare module 'utif' {
  interface Ifd {
    width: number;
    height: number;
    [key: string]: unknown;
  }
  export function decode(buffer: ArrayBuffer | Uint8Array): Ifd[];
  export function decodeImage(buffer: ArrayBuffer | Uint8Array, ifd: Ifd): void;
  export function toRGBA8(ifd: Ifd): Uint8Array;
  export function encodeImage(
    rgba: Uint8Array | ArrayBuffer,
    width: number,
    height: number,
  ): ArrayBuffer;
}
