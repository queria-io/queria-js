import { expect, it } from "vitest";
import { gridRows, gridStep } from "./points.js";

it("grid cells are 1, 2 or 5 times a power of ten and shrink as the map zooms in", () => {
  expect(gridStep(4)).toBe(1);
  expect(gridStep(10)).toBe(0.02);
  expect(gridStep(11)).toBeLessThan(gridStep(10));
});

it("grid rows become squares", () => {
  const [r] = gridRows([{ gx: 1395, gy: 356, count: 3 }], 0.1);
  expect(r.count).toBe(3);
  expect((r.geometry as { coordinates: number[][][] }).coordinates[0][0]).toEqual([139.5, 35.6]);
});
