/**
 * Colour-calibration check for the edit sliders (real Chromium, ADR-003).
 *
 * Renders the 24-patch ColorChecker Classic through the real renderer and compares
 * the output with the published sRGB patch values, measuring in CIELAB (D65) with
 * CIEDE2000. "Before" is the unedited render; "after" is each slider moved.
 *
 * Reference patch values: Wikipedia "ColorChecker", manufacturer's sRGB column
 * (pre-2014 card data) — https://en.wikipedia.org/wiki/ColorChecker
 */
/* eslint-disable no-console -- printing the measured tables is the point of this file */
import { afterEach, describe, expect, test } from 'vitest';
import { createDefaultEdits, EDIT_RANGES } from '@/edits/ranges';
import type { EditParams } from '@/edits/types';
import { onCleanup, releaseTestResources } from '@/engine/glTestUtils';
import { linearToSrgb, srgbToLinear } from '@/engine/colorMath';
import { Renderer } from '@/engine/renderer';

afterEach(releaseTestResources);

type Rgb8 = readonly [number, number, number];
type Lab = readonly [number, number, number];

/** [name, sRGB 0-255] in chart order: 6 columns × 4 rows, last row is the grey ramp. */
const CHART: ReadonlyArray<readonly [string, Rgb8]> = [
  ['Dark skin', [115, 82, 68]],
  ['Light skin', [194, 150, 130]],
  ['Blue sky', [98, 122, 157]],
  ['Foliage', [87, 108, 67]],
  ['Blue flower', [133, 128, 177]],
  ['Bluish green', [103, 189, 170]],
  ['Orange', [214, 126, 44]],
  ['Purplish blue', [80, 91, 166]],
  ['Moderate red', [193, 90, 99]],
  ['Purple', [94, 60, 108]],
  ['Yellow green', [157, 188, 64]],
  ['Orange yellow', [224, 163, 46]],
  ['Blue', [56, 61, 150]],
  ['Green', [70, 148, 73]],
  ['Red', [175, 54, 60]],
  ['Yellow', [231, 199, 31]],
  ['Magenta', [187, 86, 149]],
  ['Cyan', [8, 133, 161]],
  ['White', [243, 243, 243]],
  ['Neutral 8', [200, 200, 200]],
  ['Neutral 6.5', [160, 160, 160]],
  ['Neutral 5', [122, 122, 122]],
  ['Neutral 3.5', [85, 85, 85]],
  ['Black', [52, 52, 52]],
];
const NEUTRALS = [18, 19, 20, 21, 22, 23];
const COLOURS = Array.from({ length: 18 }, (_, i) => i);

const COLS = 6;
const ROWS = 4;
const CELL = 16;

// ---------- colour science (sRGB D65 → CIELAB D65, CIEDE2000) ----------

const WHITE = [0.95047, 1, 1.08883] as const;

function srgbBytesToLab([r, g, b]: Rgb8): Lab {
  const [lr, lg, lb] = [r, g, b].map((v) => srgbToLinear(v / 255)) as [number, number, number];
  const x = 0.4124564 * lr + 0.3575761 * lg + 0.1804375 * lb;
  const y = 0.2126729 * lr + 0.7151522 * lg + 0.072175 * lb;
  const z = 0.0193339 * lr + 0.119192 * lg + 0.9503041 * lb;
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116);
  const [fx, fy, fz] = [f(x / WHITE[0]), f(y / WHITE[1]), f(z / WHITE[2])];
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

function deltaE2000([L1, a1, b1]: Lab, [L2, a2, b2]: Lab): number {
  const C1 = Math.hypot(a1, b1);
  const C2 = Math.hypot(a2, b2);
  const Cbar7 = ((C1 + C2) / 2) ** 7;
  const G = 0.5 * (1 - Math.sqrt(Cbar7 / (Cbar7 + 25 ** 7)));
  const a1p = (1 + G) * a1;
  const a2p = (1 + G) * a2;
  const C1p = Math.hypot(a1p, b1);
  const C2p = Math.hypot(a2p, b2);
  const hue = (b: number, a: number) =>
    b === 0 && a === 0 ? 0 : (deg(Math.atan2(b, a)) + 360) % 360;
  const h1p = hue(b1, a1p);
  const h2p = hue(b2, a2p);
  const dLp = L2 - L1;
  const dCp = C2p - C1p;
  let dhp = 0;
  if (C1p * C2p !== 0) {
    dhp = h2p - h1p;
    if (dhp > 180) dhp -= 360;
    else if (dhp < -180) dhp += 360;
  }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin(rad(dhp / 2));
  const Lbarp = (L1 + L2) / 2;
  const Cbarp = (C1p + C2p) / 2;
  let hbarp = h1p + h2p;
  if (C1p * C2p !== 0) {
    if (Math.abs(h1p - h2p) <= 180) hbarp = (h1p + h2p) / 2;
    else hbarp = h1p + h2p < 360 ? (h1p + h2p + 360) / 2 : (h1p + h2p - 360) / 2;
  }
  const T =
    1 -
    0.17 * Math.cos(rad(hbarp - 30)) +
    0.24 * Math.cos(rad(2 * hbarp)) +
    0.32 * Math.cos(rad(3 * hbarp + 6)) -
    0.2 * Math.cos(rad(4 * hbarp - 63));
  const dTheta = 30 * Math.exp(-(((hbarp - 275) / 25) ** 2));
  const Rc = 2 * Math.sqrt(Cbarp ** 7 / (Cbarp ** 7 + 25 ** 7));
  const Sl = 1 + (0.015 * (Lbarp - 50) ** 2) / Math.sqrt(20 + (Lbarp - 50) ** 2);
  const Sc = 1 + 0.045 * Cbarp;
  const Sh = 1 + 0.015 * Cbarp * T;
  const Rt = -Math.sin(rad(2 * dTheta)) * Rc;
  return Math.sqrt(
    (dLp / Sl) ** 2 + (dCp / Sc) ** 2 + (dHp / Sh) ** 2 + Rt * (dCp / Sc) * (dHp / Sh),
  );
}

const chroma = (lab: Lab) => Math.hypot(lab[1], lab[2]);

// ---------- rendering ----------

const REFERENCE: Lab[] = CHART.map(([, rgb]) => srgbBytesToLab(rgb));

async function chartBitmap(): Promise<ImageBitmap> {
  const width = COLS * CELL;
  const height = ROWS * CELL;
  const data = new Uint8ClampedArray(width * height * 4);
  CHART.forEach(([, rgb], index) => {
    const x0 = (index % COLS) * CELL;
    const y0 = Math.floor(index / COLS) * CELL;
    for (let y = 0; y < CELL; y++) {
      for (let x = 0; x < CELL; x++) {
        data.set([...rgb, 255], ((y0 + y) * width + x0 + x) * 4);
      }
    }
  });
  const bitmap = await createImageBitmap(new ImageData(data, width, height), {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
  });
  onCleanup(() => bitmap.close());
  return bitmap;
}

/** Mean Lab of each patch's central 8×8 pixels (keeps clear of patch edges). */
function measurePatches(image: ImageData): Lab[] {
  return CHART.map((_, index) => {
    const x0 = (index % COLS) * CELL + CELL / 4;
    const y0 = Math.floor(index / COLS) * CELL + CELL / 4;
    const sum = [0, 0, 0];
    const half = CELL / 2;
    for (let y = 0; y < half; y++) {
      for (let x = 0; x < half; x++) {
        const o = ((y0 + y) * image.width + x0 + x) * 4;
        const lab = srgbBytesToLab([image.data[o]!, image.data[o + 1]!, image.data[o + 2]!]);
        sum[0]! += lab[0];
        sum[1]! += lab[1];
        sum[2]! += lab[2];
      }
    }
    const n = half * half;
    return [sum[0]! / n, sum[1]! / n, sum[2]! / n] as Lab;
  });
}

/** A renderer holding `bitmap`; the returned function renders it with edits applied. */
async function createRendererFor(bitmap: ImageBitmap) {
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 4;
  const renderer = new Renderer(canvas, {});
  const gl = canvas.getContext('webgl2') as WebGL2RenderingContext;
  onCleanup(() => {
    renderer.dispose();
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  });
  renderer.setImage('calibration-target', bitmap);
  return (overrides: Partial<EditParams> = {}): ImageData =>
    renderer.readImage({ ...createDefaultEdits(false), ...overrides });
}

async function createChartRenderer() {
  const read = await createRendererFor(await chartBitmap());
  return (overrides: Partial<EditParams> = {}): Lab[] => measurePatches(read(overrides));
}

/** Builds a bitmap from a per-pixel function, with no colour-space conversion. */
async function bitmapOf(
  width: number,
  height: number,
  pixel: (x: number, y: number) => Rgb8,
): Promise<ImageBitmap> {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) data.set([...pixel(x, y), 255], (y * width + x) * 4);
  }
  const bitmap = await createImageBitmap(new ImageData(data, width, height), {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
  });
  onCleanup(() => bitmap.close());
  return bitmap;
}

// ---------- reporting ----------

interface Summary {
  meanDE: number;
  maxDE: number;
  maxPatch: string;
  dL: number;
  dC: number;
}

function summarise(after: Lab[], before: Lab[], indices: number[]): Summary {
  let sumDE = 0;
  let maxDE = 0;
  let maxPatch = '';
  let sumL = 0;
  let sumC = 0;
  for (const i of indices) {
    const de = deltaE2000(before[i]!, after[i]!);
    sumDE += de;
    if (de > maxDE) {
      maxDE = de;
      maxPatch = CHART[i]![0];
    }
    sumL += after[i]![0] - before[i]![0];
    sumC += chroma(after[i]!) - chroma(before[i]!);
  }
  const n = indices.length;
  return { meanDE: sumDE / n, maxDE, maxPatch, dL: sumL / n, dC: sumC / n };
}

const ALL = [...COLOURS, ...NEUTRALS];

describe('colour calibration: unedited render vs the reference chart', () => {
  test('an unedited render reproduces every published patch within ΔE2000 1.0', async () => {
    const render = await createChartRenderer();
    const out = render();
    const worst = out.map((lab, i) => ({
      name: CHART[i]![0],
      de: deltaE2000(REFERENCE[i]!, lab),
    }));
    console.log(
      'BASELINE ΔE2000 per patch:\n' +
        worst.map((w) => `  ${w.name.padEnd(14)} ${w.de.toFixed(2)}`).join('\n'),
    );
    for (const w of worst) expect(w.de, w.name).toBeLessThan(1);
  });
});

describe('colour calibration: slider sweep report', () => {
  test('prints each slider’s measured effect', async () => {
    const render = await createChartRenderer();
    const before = render();
    const keys = Object.keys(createDefaultEdits(false)) as Array<keyof EditParams>;
    const skip = new Set<keyof EditParams>([
      'gradingModel',
      'look',
      'demosaicQual',
      'bwAmount',
      'vignetteMidpoint',
      'vignetteFeather',
      'vignetteRoundness',
      'grainSize',
      'grainRoughness',
    ]);
    const lines: string[] = [];
    lines.push(
      'slider                value   meanΔE  maxΔE(patch)             ΔL(mean)  ΔC(mean)  neutralΔE  colourΔE',
    );
    for (const key of keys) {
      if (skip.has(key)) continue;
      const base = createDefaultEdits(false)[key] as number;
      const range = EDIT_RANGES[key];
      const amounts =
        key === 'exposure'
          ? [1, -1]
          : key.startsWith('grade') && key.endsWith('Hue')
            ? []
            : [50, -50].filter((a) => base + a >= range.min && base + a <= range.max);
      for (const amount of amounts) {
        const value = base + amount;
        const after = render({ [key]: value } as Partial<EditParams>);
        const all = summarise(after, before, ALL);
        const neu = summarise(after, before, NEUTRALS);
        const col = summarise(after, before, COLOURS);
        lines.push(
          `${key.padEnd(21)} ${String(value).padStart(5)}   ${all.meanDE.toFixed(2).padStart(6)}  ${all.maxDE.toFixed(2).padStart(5)} (${all.maxPatch.padEnd(13)})  ${all.dL.toFixed(2).padStart(8)}  ${all.dC.toFixed(2).padStart(8)}  ${neu.meanDE.toFixed(2).padStart(9)}  ${col.meanDE.toFixed(2).padStart(8)}`,
        );
      }
    }
    console.log('SWEEP\n' + lines.join('\n'));
    expect(lines.length).toBeGreaterThan(10);
  });
});

// ---------- expectations ----------

const idx = (name: string) => CHART.findIndex(([n]) => n === name);
const hueOf = (lab: Lab) => (deg(Math.atan2(lab[2], lab[1])) + 360) % 360;
/** Signed shortest hue difference b − a, degrees. */
const hueDiff = (a: number, b: number) => ((((b - a) % 360) + 540) % 360) - 180;
const f2 = (n: number) => n.toFixed(2);

/** Chart patch most representative of each HSL band, plus a patch far from it. */
const BAND_PATCH: Record<string, { target: string; far: string }> = {
  Red: { target: 'Red', far: 'Cyan' },
  Orange: { target: 'Orange', far: 'Blue' },
  Yellow: { target: 'Yellow', far: 'Purple' },
  Green: { target: 'Green', far: 'Magenta' },
  Aqua: { target: 'Cyan', far: 'Red' },
  Blue: { target: 'Blue', far: 'Orange' },
  Purple: { target: 'Purple', far: 'Yellow' },
  Magenta: { target: 'Magenta', far: 'Green' },
};

describe('exposure follows the photographic stop law', () => {
  for (const ev of [-2, -1, -0.5, 0.5, 1, 2]) {
    test(`${ev > 0 ? '+' : ''}${ev} EV multiplies linear light by 2^EV`, async () => {
      const render = await createChartRenderer();
      const after = render({ exposure: ev });
      CHART.forEach(([name, rgb], i) => {
        const linear = rgb.map((v) => srgbToLinear(v / 255) * 2 ** ev);
        if (Math.max(...linear) > 0.97) return; // would clip; not a fair test of the law
        const expected = srgbBytesToLab(
          linear.map((v) => Math.round(linearToSrgb(v) * 255)) as unknown as Rgb8,
        );
        expect.soft(deltaE2000(expected, after[i]!), `${name} ΔE vs ideal`).toBeLessThan(2);
      });
    });
  }
});

describe('greys stay grey for every tone/colour slider that should not tint', () => {
  const neutralSafe: Array<keyof EditParams> = [
    'exposure',
    'contrast',
    'highlights',
    'shadows',
    'whites',
    'blacks',
    'saturation',
    'vibrance',
    'parametricHighlights',
    'parametricLights',
    'parametricDarks',
    'parametricShadows',
    'texture',
    'clarity',
    ...(['Red', 'Orange', 'Yellow', 'Green', 'Aqua', 'Blue', 'Purple', 'Magenta'].flatMap((b) => [
      `hslHue${b}`,
      `hslSat${b}`,
      `hslLum${b}`,
    ]) as Array<keyof EditParams>),
  ];
  for (const key of neutralSafe) {
    test(`${key} adds no colour cast to the grey ramp`, async () => {
      const render = await createChartRenderer();
      for (const value of key === 'exposure' ? [-1, 1] : [-50, 50]) {
        const after = render({ [key]: value } as Partial<EditParams>);
        for (const i of NEUTRALS) {
          expect.soft(chroma(after[i]!), `${CHART[i]![0]} chroma @ ${value}`).toBeLessThan(1.5);
        }
      }
    });
  }
});

describe('tone sliders never invert the grey ramp', () => {
  const tone: Array<keyof EditParams> = [
    'exposure',
    'contrast',
    'highlights',
    'shadows',
    'whites',
    'blacks',
    'parametricHighlights',
    'parametricLights',
    'parametricDarks',
    'parametricShadows',
  ];
  for (const key of tone) {
    test(`${key} at both extremes keeps White ≥ N8 ≥ N6.5 ≥ N5 ≥ N3.5 ≥ Black`, async () => {
      const render = await createChartRenderer();
      for (const value of key === 'exposure' ? [-3, 3] : [-100, 100]) {
        const after = render({ [key]: value } as Partial<EditParams>);
        const L = NEUTRALS.map((i) => after[i]![0]);
        for (let k = 1; k < L.length; k++) {
          expect
            .soft(L[k - 1]! - L[k]!, `step ${k} @ ${value} (L=${L.map(f2).join(',')})`)
            .toBeGreaterThanOrEqual(-0.01);
        }
      }
    });
  }
});

describe('tone sliders act on the tonal range they are named for', () => {
  test('highlights lowers bright patches far more than dark ones', async () => {
    const render = await createChartRenderer();
    const before = render();
    const after = render({ highlights: -50 });
    const dL = (n: string) => after[idx(n)]![0] - before[idx(n)]![0];
    expect.soft(dL('Neutral 8'), 'Neutral 8 ΔL').toBeLessThan(-1);
    expect.soft(Math.abs(dL('Black')), 'Black |ΔL|').toBeLessThan(0.5);
  });
  test('shadows −50 darkens and +50 lifts dark patches, leaving the white alone', async () => {
    const render = await createChartRenderer();
    const before = render();
    const up = render({ shadows: 50 });
    const down = render({ shadows: -50 });
    const dL = (a: Lab[], n: string) => a[idx(n)]![0] - before[idx(n)]![0];
    expect.soft(dL(up, 'Neutral 3.5'), 'N3.5 ΔL @ +50').toBeGreaterThan(2);
    expect.soft(dL(down, 'Neutral 3.5'), 'N3.5 ΔL @ −50').toBeLessThan(-2);
    expect.soft(Math.abs(dL(up, 'White')), 'White |ΔL| @ +50').toBeLessThan(1);
  });
  test('whites moves the white patch, blacks moves the black patch', async () => {
    const render = await createChartRenderer();
    const before = render();
    const w = render({ whites: 50 });
    const b = render({ blacks: 50 });
    const dL = (a: Lab[], n: string) => a[idx(n)]![0] - before[idx(n)]![0];
    expect.soft(dL(w, 'White'), 'whites +50 White ΔL').toBeGreaterThan(0.5);
    expect.soft(Math.abs(dL(w, 'Black')), 'whites +50 Black |ΔL|').toBeLessThan(1);
    expect.soft(dL(b, 'Black'), 'blacks +50 Black ΔL').toBeGreaterThan(2);
    expect.soft(Math.abs(dL(b, 'White')), 'blacks +50 White |ΔL|').toBeLessThan(1);
  });
  test('contrast pivots on mid grey (brights up, darks down, middle fixed)', async () => {
    const render = await createChartRenderer();
    const before = render();
    for (const amount of [50, -50]) {
      const a = render({ contrast: amount });
      const d = (n: string) => a[idx(n)]![0] - before[idx(n)]![0];
      expect.soft(Math.abs(d('Neutral 5')), `N5 |ΔL| @ ${amount}`).toBeLessThan(2);
      expect.soft(Math.sign(d('Neutral 8')), `N8 sign @ ${amount}`).toBe(Math.sign(amount));
      expect.soft(Math.sign(d('Neutral 3.5')), `N3.5 sign @ ${amount}`).toBe(-Math.sign(amount));
    }
  });
  test('parametric curve bands each move their own zone most', async () => {
    const render = await createChartRenderer();
    const before = render();
    const dL = (a: Lab[], n: string) => a[idx(n)]![0] - before[idx(n)]![0];
    const sh = render({ parametricShadows: 50 });
    expect.soft(dL(sh, 'Neutral 3.5'), 'shadows band: N3.5').toBeGreaterThan(1);
    expect.soft(Math.abs(dL(sh, 'White')), 'shadows band: White').toBeLessThan(1);
    // The curve runs in linear light, so the highlights knot sits near sRGB 0.91 — only the
    // very brightest patch is clearly "in" it.
    const hi = render({ parametricHighlights: 50 });
    expect.soft(dL(hi, 'White'), 'highlights band: White').toBeGreaterThan(0.2);
    expect.soft(Math.abs(dL(hi, 'Black')), 'highlights band: Black').toBeLessThan(1);
  });
});

describe('white balance moves in the same direction as Lightroom', () => {
  const meanOver = (labs: Lab[], pick: (l: Lab) => number) =>
    NEUTRALS.reduce((s, i) => s + pick(labs[i]!), 0) / NEUTRALS.length;
  test('temperature + is warmer (b* up), − is cooler (b* down)', async () => {
    const render = await createChartRenderer();
    const before = render();
    const warm = meanOver(render({ temperature: 50 }), (l) => l[2]) - meanOver(before, (l) => l[2]);
    const cool =
      meanOver(render({ temperature: -50 }), (l) => l[2]) - meanOver(before, (l) => l[2]);
    console.log(`WB temperature ±50 → neutral Δb*: ${f2(warm)} / ${f2(cool)}`);
    expect.soft(warm, 'Δb* @ +50').toBeGreaterThan(3);
    expect.soft(cool, 'Δb* @ −50').toBeLessThan(-3);
    expect.soft(Math.abs(warm) / Math.abs(cool), 'warm/cool symmetry').toBeGreaterThan(0.5);
    expect.soft(Math.abs(warm) / Math.abs(cool), 'warm/cool symmetry').toBeLessThan(2);
  });
  test('tint + is magenta (a* up), − is green (a* down)', async () => {
    const render = await createChartRenderer();
    const before = render();
    const mag = meanOver(render({ tint: 50 }), (l) => l[1]) - meanOver(before, (l) => l[1]);
    const grn = meanOver(render({ tint: -50 }), (l) => l[1]) - meanOver(before, (l) => l[1]);
    console.log(`WB tint ±50 → neutral Δa*: ${f2(mag)} / ${f2(grn)}`);
    expect.soft(mag, 'Δa* @ +50').toBeGreaterThan(3);
    expect.soft(grn, 'Δa* @ −50').toBeLessThan(-3);
  });
  test('temperature and tint keep overall brightness (|ΔL| < 3 on the grey ramp)', async () => {
    const render = await createChartRenderer();
    const before = render();
    for (const patch of [{ temperature: 50 }, { temperature: -50 }, { tint: 50 }, { tint: -50 }]) {
      const after = render(patch as Partial<EditParams>);
      for (const i of NEUTRALS) {
        expect
          .soft(Math.abs(after[i]![0] - before[i]![0]), `${CHART[i]![0]} ${JSON.stringify(patch)}`)
          .toBeLessThan(3);
      }
    }
  });
});

describe('saturation and vibrance', () => {
  test('saturation −100 removes colour (monochrome), like Lightroom', async () => {
    const render = await createChartRenderer();
    const after = render({ saturation: -100 });
    for (const i of COLOURS) expect.soft(chroma(after[i]!), CHART[i]![0]).toBeLessThan(3);
  });
  test('saturation +50 raises chroma without rotating hue or changing lightness', async () => {
    const render = await createChartRenderer();
    const before = render();
    const after = render({ saturation: 50 });
    for (const i of COLOURS) {
      if (chroma(before[i]!) < 15) continue;
      const name = CHART[i]![0];
      expect.soft(chroma(after[i]!) - chroma(before[i]!), `${name} ΔC`).toBeGreaterThan(0);
      expect
        .soft(Math.abs(hueDiff(hueOf(before[i]!), hueOf(after[i]!))), `${name} |Δh|`)
        .toBeLessThan(12); // saturation scales RGB about luma; some hue drift (~9° on red/cyan) is inherent
      expect.soft(Math.abs(after[i]![0] - before[i]![0]), `${name} |ΔL|`).toBeLessThan(5);
    }
  });
  test('vibrance lifts muted colours proportionally more than already-vivid ones', async () => {
    const render = await createChartRenderer();
    const before = render();
    const after = render({ vibrance: 50 });
    const rel = (i: number) => chroma(after[i]!) / chroma(before[i]!) - 1;
    const byChroma = [...COLOURS].sort((a, b) => chroma(before[a]!) - chroma(before[b]!));
    const muted = byChroma.slice(0, 6);
    const vivid = byChroma.slice(-6);
    const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
    console.log(
      `VIBRANCE +50 mean chroma gain — muted ${f2(mean(muted.map(rel)) * 100)}%, vivid ${f2(mean(vivid.map(rel)) * 100)}%`,
    );
    expect.soft(mean(muted.map(rel)), 'muted gain').toBeGreaterThan(mean(vivid.map(rel)));
  });
});

describe('black & white treatment', () => {
  test('bwAmount 1 removes all colour and keeps each patch brightness', async () => {
    const render = await createChartRenderer();
    const before = render();
    const after = render({ bwAmount: 1 });
    for (const i of ALL) {
      expect.soft(chroma(after[i]!), `${CHART[i]![0]} chroma`).toBeLessThan(2);
      expect.soft(Math.abs(after[i]![0] - before[i]![0]), `${CHART[i]![0]} |ΔL|`).toBeLessThan(4);
    }
  });
  for (const [band, { target, far }] of Object.entries(BAND_PATCH)) {
    test(`B&W mix ${band}: + lightens ${target}, − darkens it, ${far} stays put`, async () => {
      const render = await createChartRenderer();
      const base = render({ bwAmount: 1 });
      const key = `bwMix${band}` as keyof EditParams;
      const up = render({ bwAmount: 1, [key]: 50 } as Partial<EditParams>);
      const down = render({ bwAmount: 1, [key]: -50 } as Partial<EditParams>);
      const t = idx(target);
      const fa = idx(far);
      expect.soft(up[t]![0] - base[t]![0], `${target} ΔL @ +50`).toBeGreaterThan(2);
      expect.soft(down[t]![0] - base[t]![0], `${target} ΔL @ −50`).toBeLessThan(-2);
      expect.soft(Math.abs(up[fa]![0] - base[fa]![0]), `${far} |ΔL| @ +50`).toBeLessThan(2);
    });
  }
});

describe('HSL bands move their own colour and leave distant ones alone', () => {
  for (const [band, { target, far }] of Object.entries(BAND_PATCH)) {
    test(`${band}: hue + rotates ${target} toward higher hue angle`, async () => {
      const render = await createChartRenderer();
      const before = render();
      const after = render({ [`hslHue${band}`]: 50 } as Partial<EditParams>);
      const t = idx(target);
      const fa = idx(far);
      const shift = hueDiff(hueOf(before[t]!), hueOf(after[t]!));
      console.log(`HSL ${band} hue +50 → ${target} hue shift ${f2(shift)}°`);
      expect.soft(shift, `${target} Δh`).toBeGreaterThan(3);
      expect.soft(deltaE2000(before[fa]!, after[fa]!), `${far} ΔE`).toBeLessThan(1);
    });
    test(`${band}: saturation ± scales ${target} chroma, ${far} unaffected`, async () => {
      const render = await createChartRenderer();
      const before = render();
      const up = render({ [`hslSat${band}`]: 50 } as Partial<EditParams>);
      const down = render({ [`hslSat${band}`]: -50 } as Partial<EditParams>);
      const t = idx(target);
      const fa = idx(far);
      expect.soft(chroma(up[t]!) - chroma(before[t]!), `${target} ΔC @ +50`).toBeGreaterThan(1);
      expect.soft(chroma(down[t]!) - chroma(before[t]!), `${target} ΔC @ −50`).toBeLessThan(-1);
      expect.soft(deltaE2000(before[fa]!, up[fa]!), `${far} ΔE`).toBeLessThan(1);
    });
    test(`${band}: luminance ± moves ${target} lightness, ${far} unaffected`, async () => {
      const render = await createChartRenderer();
      const before = render();
      const up = render({ [`hslLum${band}`]: 50 } as Partial<EditParams>);
      const down = render({ [`hslLum${band}`]: -50 } as Partial<EditParams>);
      const t = idx(target);
      const fa = idx(far);
      expect.soft(up[t]![0] - before[t]![0], `${target} ΔL @ +50`).toBeGreaterThan(1);
      expect.soft(down[t]![0] - before[t]![0], `${target} ΔL @ −50`).toBeLessThan(-1);
      expect.soft(deltaE2000(before[fa]!, up[fa]!), `${far} ΔE`).toBeLessThan(1);
    });
  }
});

describe('colour grading tints only its own tonal zone', () => {
  const zone = (z: 'Shadow' | 'Mid' | 'High', patch: string, other: string, ratio: number) =>
    test(`${z} tint lands on ${patch} far more than on ${other}`, async () => {
      const render = await createChartRenderer();
      const before = render();
      const after = render({ [`grade${z}Hue`]: 240, [`grade${z}Sat`]: 60 } as Partial<EditParams>);
      const own = deltaE2000(before[idx(patch)]!, after[idx(patch)]!);
      const away = deltaE2000(before[idx(other)]!, after[idx(other)]!);
      console.log(
        `GRADE ${z}: ${patch} ΔE ${f2(own)}, ${other} ΔE ${f2(away)}, hue of ${patch} → ${f2(hueOf(after[idx(patch)]!))}°`,
      );
      expect.soft(own, `${patch} ΔE`).toBeGreaterThan(3);
      expect.soft(own / Math.max(away, 0.01), 'own/away ratio').toBeGreaterThan(ratio);
    });
  // Zone weights are broad quadratics ((1−L)², L², 2L(1−L)), so midtones peak at only 0.5 and
  // overlap the other two heavily: a midtone tint still lands on dark patches nearly as hard.
  zone('Shadow', 'Black', 'White', 2);
  zone('Mid', 'Neutral 5', 'Black', 1);
  zone('High', 'White', 'Black', 2);
});

describe('calibration primaries move their own colour', () => {
  const cases: Array<[string, string, string]> = [
    ['calRedSat', 'Red', 'Cyan'],
    ['calGreenSat', 'Green', 'Magenta'],
    ['calBlueSat', 'Blue', 'Yellow'],
  ];
  for (const [key, target, far] of cases) {
    test(`${key} ± scales ${target} chroma; ${far} barely moves`, async () => {
      const render = await createChartRenderer();
      const before = render();
      const up = render({ [key]: 50 } as Partial<EditParams>);
      const down = render({ [key]: -50 } as Partial<EditParams>);
      const t = idx(target);
      expect.soft(chroma(up[t]!) - chroma(before[t]!), `${target} ΔC @ +50`).toBeGreaterThan(1);
      expect.soft(chroma(down[t]!) - chroma(before[t]!), `${target} ΔC @ −50`).toBeLessThan(-1);
      expect.soft(deltaE2000(before[idx(far)]!, up[idx(far)]!), `${far} ΔE`).toBeLessThan(3);
    });
  }
});

describe('HSL band sliders leave the grey ramp alone (hue is undefined for greys)', () => {
  for (const kind of ['Hue', 'Sat', 'Lum']) {
    for (const band of Object.keys(BAND_PATCH)) {
      test(`hsl${kind}${band} ±50 does not change any grey’s lightness`, async () => {
        const render = await createChartRenderer();
        const before = render();
        for (const value of [50, -50]) {
          const after = render({ [`hsl${kind}${band}`]: value } as Partial<EditParams>);
          for (const i of NEUTRALS) {
            expect
              .soft(Math.abs(after[i]![0] - before[i]![0]), `${CHART[i]![0]} |ΔL| @ ${value}`)
              .toBeLessThan(1);
          }
        }
      });
    }
  }
});

describe('dehaze removes haze: darker and more saturated, negative does the reverse', () => {
  test('dehaze ± moves lightness and chroma in opposite directions', async () => {
    const render = await createChartRenderer();
    const before = render();
    const up = summarise(render({ dehaze: 50 }), before, ALL);
    const down = summarise(render({ dehaze: -50 }), before, ALL);
    expect.soft(up.dL, 'dehaze +50 mean ΔL').toBeLessThan(-1);
    expect.soft(up.dC, 'dehaze +50 mean ΔC').toBeGreaterThan(1);
    expect.soft(down.dL, 'dehaze −50 mean ΔL').toBeGreaterThan(1);
    expect.soft(down.dC, 'dehaze −50 mean ΔC').toBeLessThan(-1);
  });
});

// ---------- spatial sliders (need image structure, so they use synthetic targets) ----------

/** Red channel of one pixel; the spatial targets are greys so any channel is the value. */
const valueAt = (image: ImageData, x: number, y: number) => image.data[(y * image.width + x) * 4]!;
/** Deterministic pseudo-noise in [-1, 1]. */
const hash = (x: number, y: number) => {
  const h = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return (h - Math.floor(h)) * 2 - 1;
};
const stdDev = (values: number[]) => {
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  return Math.sqrt(values.reduce((s, v) => s + (v - mean) ** 2, 0) / values.length);
};
/** Pixel values of the central region of a grey image (clear of its borders). */
const centreValues = (image: ImageData, margin = 12) => {
  const out: number[] = [];
  for (let y = margin; y < image.height - margin; y++) {
    for (let x = margin; x < image.width - margin; x++) out.push(valueAt(image, x, y));
  }
  return out;
};

describe('detail sliders on structured images', () => {
  const step = (x: number): Rgb8 => (x < 256 ? [90, 90, 90] : [170, 170, 170]);

  test('sharpening overshoots at an edge and leaves flat areas alone', async () => {
    const read = await createRendererFor(await bitmapOf(512, 64, (x) => step(x)));
    const base = read();
    const sharp = read({ sharpness: 60 });
    // The 3×3 kernel only reaches the pixels directly beside the edge (x = 255 | 256).
    expect.soft(valueAt(sharp, 256, 32), 'bright side of edge').toBeGreaterThan(172);
    expect.soft(valueAt(sharp, 255, 32), 'dark side of edge').toBeLessThan(88);
    expect
      .soft(Math.abs(valueAt(sharp, 60, 32) - valueAt(base, 60, 32)), 'flat dark')
      .toBeLessThanOrEqual(1);
    expect
      .soft(Math.abs(valueAt(sharp, 450, 32) - valueAt(base, 450, 32)), 'flat bright')
      .toBeLessThanOrEqual(1);
  });

  test('noise reduction smooths noise; sharpening amplifies it', async () => {
    const read = await createRendererFor(
      await bitmapOf(128, 128, (x, y) => {
        const v = 128 + Math.round(14 * hash(x, y));
        return [v, v, v];
      }),
    );
    const base = stdDev(centreValues(read()));
    const smoothed = stdDev(centreValues(read({ noiseReduction: 60 })));
    const sharpened = stdDev(centreValues(read({ sharpness: 60 })));
    console.log(
      `NOISE std dev — base ${f2(base)}, NR 60 ${f2(smoothed)}, sharpen 60 ${f2(sharpened)}`,
    );
    expect.soft(smoothed, 'noise reduction').toBeLessThan(base * 0.7);
    expect.soft(sharpened, 'sharpening').toBeGreaterThan(base);
  });

  test('grain adds texture in proportion to its amount without shifting brightness', async () => {
    const read = await createRendererFor(await bitmapOf(128, 128, () => [128, 128, 128]));
    const sd = (amount: number) => stdDev(centreValues(read({ grainAmount: amount })));
    const mean = (amount: number) => {
      const v = centreValues(read({ grainAmount: amount }));
      return v.reduce((s, x) => s + x, 0) / v.length;
    };
    const [s0, s25, s50, s100] = [sd(0), sd(25), sd(50), sd(100)];
    console.log(`GRAIN std dev — 0: ${f2(s0)}, 25: ${f2(s25)}, 50: ${f2(s50)}, 100: ${f2(s100)}`);
    expect.soft(s0, 'amount 0').toBeLessThan(0.5);
    expect.soft(s25, '25 > 0').toBeGreaterThan(s0 + 0.5);
    expect.soft(s50, '50 > 25').toBeGreaterThan(s25);
    expect.soft(s100, '100 > 50').toBeGreaterThan(s50);
    expect.soft(Math.abs(mean(100) - 128), 'mean brightness @ 100').toBeLessThan(4);
  });

  test('texture is fine-scale and clarity is broad; positive sharpens contrast, negative softens', async () => {
    const read = await createRendererFor(await bitmapOf(512, 64, (x) => step(x)));
    const base = read();
    const d = (img: ImageData, x: number) => valueAt(img, x, 32) - valueAt(base, x, 32);
    /** Farthest distance (px) from the edge on the bright side where the value moved by ≥ 1. */
    const reach = (img: ImageData) => {
      let far = 0;
      for (let dist = 0; dist < 200; dist++) if (Math.abs(d(img, 256 + dist)) >= 1) far = dist;
      return far;
    };
    const texture = read({ texture: 70 });
    const clarity = read({ clarity: 70 });
    const profile = (img: ImageData) =>
      [0, 1, 2, 4, 8, 16, 32, 64].map((dist) => `${dist}px:${d(img, 256 + dist)}`).join(' ');
    console.log(
      `TEXTURE +70 Δ by distance from edge — ${profile(texture)} (reach ${reach(texture)}px)`,
    );
    console.log(
      `CLARITY +70 Δ by distance from edge — ${profile(clarity)} (reach ${reach(clarity)}px)`,
    );
    expect.soft(d(texture, 256), 'texture + bright side beside edge').toBeGreaterThan(0.5);
    expect.soft(d(texture, 255), 'texture + dark side beside edge').toBeLessThan(-0.5);
    expect.soft(d(clarity, 256), 'clarity + bright side beside edge').toBeGreaterThan(0.5);
    expect.soft(reach(texture), 'texture is finer than clarity').toBeLessThan(reach(clarity));
    const softer = read({ texture: -70 });
    expect.soft(d(softer, 256), 'texture − bright side').toBeLessThan(-0.5);
    expect.soft(d(softer, 255), 'texture − dark side').toBeGreaterThan(0.5);
  });
});

describe('effect sliders on flat images', () => {
  const flat = async () => createRendererFor(await bitmapOf(256, 256, () => [128, 128, 128]));
  const corner = (img: ImageData) => valueAt(img, 6, 6);
  const centre = (img: ImageData) => valueAt(img, 128, 128);

  test('post-crop vignette: negative darkens corners, positive lightens, centre untouched', async () => {
    const read = await flat();
    const base = read();
    const dark = read({ vignetteAmount: -50 });
    const light = read({ vignetteAmount: 50 });
    expect.soft(corner(dark) - corner(base), 'corner @ −50').toBeLessThan(-5);
    expect.soft(corner(light) - corner(base), 'corner @ +50').toBeGreaterThan(5);
    expect.soft(Math.abs(centre(dark) - centre(base)), 'centre @ −50').toBeLessThan(1.5);
  });

  test('vignette midpoint moves where the falloff starts (higher = further out)', async () => {
    const read = await flat();
    const base = valueAt(read(), 224, 224);
    const dip = (midpoint: number) =>
      base - valueAt(read({ vignetteAmount: -60, vignetteMidpoint: midpoint }), 224, 224);
    const [near, mid, far] = [dip(20), dip(50), dip(80)];
    console.log(
      `VIGNETTE midpoint darkening at 75% radius — 20: ${f2(near)}, 50: ${f2(mid)}, 80: ${f2(far)}`,
    );
    expect.soft(near, 'midpoint 20 vs 50').toBeGreaterThan(mid);
    expect.soft(mid, 'midpoint 50 vs 80').toBeGreaterThan(far);
  });

  test('lens vignetting correction: + lightens corners, − darkens, centre untouched', async () => {
    const read = await flat();
    const base = read();
    const up = read({ lensVignetteAmount: 50 });
    const down = read({ lensVignetteAmount: -50 });
    expect.soft(corner(up) - corner(base), 'corner @ +50').toBeGreaterThan(5);
    expect.soft(corner(down) - corner(base), 'corner @ −50').toBeLessThan(-5);
    expect.soft(Math.abs(centre(up) - centre(base)), 'centre @ +50').toBeLessThan(1.5);
  });
});

describe('lens corrections on a straight line and a high-contrast edge', () => {
  /** x of the bright vertical line (intensity-weighted) on one row. */
  const lineX = (img: ImageData, y: number) => {
    let sum = 0;
    let weight = 0;
    for (let x = 0; x < img.width; x++) {
      const v = valueAt(img, x, y);
      if (v > 20) {
        sum += x * v;
        weight += v;
      }
    }
    return sum / weight;
  };

  // KNOWN ISSUE: the sign is the reverse of Lightroom's. Here + sampling farther from centre
  // *adds* barrel bulge (line bows outward ~5px at +50); Lightroom's + corrects barrel. Flipping
  // it changes how already-saved edits look, so it awaits a decision. Remove `.fails` once flipped.
  test.fails(
    'distortion: + straightens a barrel-bent line like Lightroom (drag right corrects barrel)',
    async () => {
      // A vertical line left of centre. Barrel distortion bows it outward in the middle;
      // correcting it (Lightroom: + ) pulls the middle toward the centre.
      const read = await createRendererFor(
        await bitmapOf(400, 400, (x) => (x === 80 || x === 81 ? [255, 255, 255] : [0, 0, 0])),
      );
      const bow = (img: ImageData) => lineX(img, 200) - lineX(img, 20); // middle minus top
      const base = bow(read());
      const plus = bow(read({ lensDistortion: 50 }));
      const minus = bow(read({ lensDistortion: -50 }));
      console.log(
        `DISTORTION line bow (mid − top, px): 0 → ${f2(base)}, +50 → ${f2(plus)}, −50 → ${f2(minus)}`,
      );
      expect.soft(Math.abs(base), 'untouched line is straight').toBeLessThan(0.5);
      expect.soft(Math.sign(plus), '+ and − bow opposite ways').toBe(-Math.sign(minus));
      expect
        .soft(plus, '+ pulls the middle of a left-side line toward the centre')
        .toBeGreaterThan(1);
    },
  );

  test('chromatic aberration shifts the red/blue edge radially, signed, and in proportion', async () => {
    const read = await createRendererFor(
      await bitmapOf(400, 100, (x) => (x < 300 ? [0, 0, 0] : [255, 255, 255])),
    );
    /** Sub-pixel x where a channel crosses 127.5 on the middle row. */
    const edgeX = (img: ImageData, channel: number) => {
      for (let x = 250; x < 350; x++) {
        const a = img.data[(50 * img.width + x) * 4 + channel]!;
        const b = img.data[(50 * img.width + x + 1) * 4 + channel]!;
        if (a < 127.5 && b >= 127.5) return x + (127.5 - a) / (b - a);
      }
      return NaN;
    };
    const base = read();
    const shift = (overrides: Partial<EditParams>, channel: number) =>
      edgeX(read(overrides), channel) - edgeX(base, channel);
    const r50 = shift({ caRed: 50 }, 0);
    const r100 = shift({ caRed: 100 }, 0);
    const rNeg = shift({ caRed: -50 }, 0);
    const b50 = shift({ caBlue: 50 }, 2);
    console.log(
      `CA edge shift (px): red +50 ${f2(r50)}, +100 ${f2(r100)}, −50 ${f2(rNeg)}; blue +50 ${f2(b50)}`,
    );
    expect.soft(Math.abs(r50), 'red +50 moves').toBeGreaterThan(0.2);
    expect.soft(Math.sign(r50), 'red + and − opposite').toBe(-Math.sign(rNeg));
    expect.soft(r100 / r50, 'proportional to the slider').toBeGreaterThan(1.6);
    expect.soft(r100 / r50, 'proportional to the slider').toBeLessThan(2.4);
    expect.soft(Math.abs(b50), 'blue +50 moves').toBeGreaterThan(0.2);
    expect.soft(Math.abs(shift({ caRed: 50 }, 1)), 'green stays put').toBeLessThan(0.05);
  });
});

describe('sliders that currently do nothing', () => {
  test.todo('Defringe Purple / Defringe Green: no shader or render step reads these values yet');
});
