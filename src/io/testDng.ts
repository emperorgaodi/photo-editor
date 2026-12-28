/** Builds a small camera RAW file for tests, so no photo has to live in the repo. */

export const DNG_SIZE = 64;

/**
 * A DNG of one flat colour, given in linear light, from a camera whose own colours are
 * exactly linear sRGB. What comes out must be that colour, sRGB-encoded.
 */
export function makeDng([red, green, blue]: readonly [number, number, number]): ArrayBuffer {
  const xyzToSrgb = [3.2406, -1.5372, -0.4986, -0.9689, 1.8758, 0.0415, 0.0557, -0.204, 1.057];
  const ascii = (text: string) => [...text, '\0'].map((char) => char.charCodeAt(0));
  const [BYTE, ASCII, SHORT, LONG, RATIONAL, SRATIONAL] = [1, 2, 3, 4, 5, 10];
  const pixelsAt = 1024;
  const tags: [tag: number, type: number, values: number[]][] = [
    [254, LONG, [0]],
    [256, LONG, [DNG_SIZE]],
    [257, LONG, [DNG_SIZE]],
    [258, SHORT, [16]],
    [259, SHORT, [1]],
    [262, SHORT, [32803]], // Colour filter array
    [271, ASCII, ascii('Test')],
    [272, ASCII, ascii('Camera')],
    [273, LONG, [pixelsAt]],
    [274, SHORT, [1]],
    [277, SHORT, [1]],
    [278, LONG, [DNG_SIZE]],
    [279, LONG, [DNG_SIZE * DNG_SIZE * 2]],
    [33421, SHORT, [2, 2]],
    [33422, BYTE, [0, 1, 1, 2]], // RGGB
    [50706, BYTE, [1, 4, 0, 0]],
    [50708, ASCII, ascii('Test Camera')],
    [50714, LONG, [0]],
    [50717, LONG, [65535]],
    [50721, SRATIONAL, xyzToSrgb],
    [50728, RATIONAL, [1, 1, 1]],
    [50778, SHORT, [21]], // D65
  ];
  const view = new DataView(new ArrayBuffer(pixelsAt + DNG_SIZE * DNG_SIZE * 2));
  view.setUint16(0, 0x4949, true);
  view.setUint16(2, 42, true);
  view.setUint32(4, 8, true);
  view.setUint16(8, tags.length, true);
  let extra = 10 + tags.length * 12 + 4;
  tags.forEach(([tag, type, values], index) => {
    const entry = 10 + index * 12;
    const size = { [BYTE!]: 1, [ASCII!]: 1, [SHORT!]: 2, [LONG!]: 4 }[type] ?? 8;
    view.setUint16(entry, tag, true);
    view.setUint16(entry + 2, type, true);
    view.setUint32(entry + 4, values.length, true);
    let at = entry + 8;
    if (size * values.length > 4) {
      view.setUint32(at, extra, true);
      at = extra;
      extra += size * values.length + ((size * values.length) % 2);
    }
    for (const value of values) {
      if (size === 1) view.setUint8(at, value);
      else if (size === 2) view.setUint16(at, value, true);
      else if (size === 4) view.setUint32(at, value, true);
      else {
        view.setInt32(at, Math.round(value * 10000), true);
        view.setInt32(at + 4, 10000, true);
      }
      at += size;
    }
  });
  for (let y = 0; y < DNG_SIZE; y++) {
    for (let x = 0; x < DNG_SIZE; x++) {
      const value = y % 2 === 0 ? (x % 2 === 0 ? red : green) : x % 2 === 0 ? green : blue;
      view.setUint16(pixelsAt + (y * DNG_SIZE + x) * 2, Math.round(value * 65535), true);
    }
  }
  return view.buffer;
}
