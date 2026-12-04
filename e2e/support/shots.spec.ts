import { expect, test } from '@playwright/test';
import { changedArea } from './shots';
import type { Shot } from './shots';

function solidShot(scale: number, level: number): Shot {
  const width = 12 * scale;
  const height = 6 * scale;
  return {
    png: Buffer.alloc(0),
    data: Buffer.alloc(width * height * 4, level),
    width,
    height,
    scale,
    origin: { x: 27, y: 51 },
  };
}

test('pixel comparisons measure the same CSS area after a render resolution change', () => {
  const box = { x: 27, y: 51, width: 12, height: 6 };
  expect(changedArea(solidShot(1, 0), solidShot(2, 120), box)).toBe(72);
  expect(changedArea(solidShot(2, 0), solidShot(1, 120), box)).toBe(72);
  expect(changedArea(solidShot(2, 120), solidShot(1, 120), box)).toBe(0);
});
