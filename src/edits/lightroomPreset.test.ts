// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { parseLightroomXmp } from '@/edits/lightroomPreset';

// A trimmed real preset ("x garden vibes dark") covering tone, HSL, split-toning.
const SAMPLE = `<x:xmpmeta xmlns:x="adobe:ns:meta/">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about="" xmlns:crs="http://ns.adobe.com/camera-raw-settings/1.0/"
   crs:WhiteBalance="Custom" crs:Temperature="5185" crs:Tint="+22"
   crs:Exposure2012="+0.64" crs:Contrast2012="+26" crs:Highlights2012="-90"
   crs:Shadows2012="+70" crs:Whites2012="-21" crs:Blacks2012="+5"
   crs:Clarity2012="-30" crs:Dehaze="-21" crs:Vibrance="-10" crs:Saturation="+9"
   crs:HueAdjustmentOrange="-20" crs:SaturationAdjustmentYellow="+38"
   crs:LuminanceAdjustmentYellow="+18"
   crs:SplitToningShadowHue="192" crs:SplitToningShadowSaturation="0"
   crs:SplitToningHighlightHue="41" crs:SplitToningHighlightSaturation="9"
   crs:ConvertToGrayscale="False" crs:HasSettings="True">
   <crs:Name><rdf:Alt><rdf:li xml:lang="x-default">x garden vibes dark</rdf:li></rdf:Alt></crs:Name>
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>`;

describe('parseLightroomXmp', () => {
  it('reads the preset name', () => {
    expect(parseLightroomXmp(SAMPLE).name).toBe('x garden vibes dark');
  });

  it('maps the Basic tone sliders 1:1', () => {
    const { params } = parseLightroomXmp(SAMPLE);
    expect(params.exposure).toBeCloseTo(0.64);
    expect(params.contrast).toBe(26);
    expect(params.highlights).toBe(-90);
    expect(params.shadows).toBe(70);
    expect(params.whites).toBe(-21);
    expect(params.blacks).toBe(5);
    expect(params.clarity).toBe(-30);
    expect(params.dehaze).toBe(-21);
    expect(params.vibrance).toBe(-10);
    expect(params.saturation).toBe(9);
  });

  it('scales tint from Lightroom -150..150', () => {
    expect(parseLightroomXmp(SAMPLE).params.tint).toBeCloseTo(22 * (100 / 150), 1);
  });

  it('maps HSL per-band adjustments', () => {
    const { params } = parseLightroomXmp(SAMPLE);
    expect(params.hslHueOrange).toBe(-20);
    expect(params.hslSatYellow).toBe(38);
    expect(params.hslLumYellow).toBe(18);
  });

  it('falls back to split-toning for colour grading', () => {
    const { params } = parseLightroomXmp(SAMPLE);
    expect(params.gradeShadowHue).toBe(192);
    expect(params.gradeHighHue).toBe(41);
    expect(params.gradeHighSat).toBe(9);
  });

  it('skips white-balance temperature (Kelvin does not map)', () => {
    expect(parseLightroomXmp(SAMPLE).params.temperature).toBeUndefined();
  });

  it('omits unmapped fields rather than defaulting them', () => {
    const { params } = parseLightroomXmp(SAMPLE);
    expect('look' in params).toBe(false);
  });
});
