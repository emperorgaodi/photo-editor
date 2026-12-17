import { describe, expect, it } from 'vitest';
import { pointToHueSat } from '@/app/ColorWheels';

describe('pointToHueSat', () => {
  it('maps wheel positions to hue (clockwise from right) and saturation', () => {
    expect(pointToHueSat(50, 0, 50)).toEqual({ hue: 0, sat: 100 });
    expect(pointToHueSat(0, 25, 50)).toEqual({ hue: 90, sat: 50 });
    expect(pointToHueSat(-50, 0, 50)).toEqual({ hue: 180, sat: 100 });
    expect(pointToHueSat(0, -200, 50)).toEqual({ hue: 270, sat: 100 });
    expect(pointToHueSat(0, 0, 50).sat).toBe(0);
  });
});
