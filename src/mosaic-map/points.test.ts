import { expect, it } from "vitest";
import { gridRows, meshOf } from "./points.js";

it("the grid uses the 1st, 2nd and 3rd level of the grid square codes as the map zooms in", () => {
  expect(meshOf(4)).toEqual([2 / 3, 1]);
  expect(meshOf(8)).toEqual([1 / 12, 1 / 8]);
  expect(meshOf(12)).toEqual([1 / 120, 1 / 80]);
});

it("grid rows become the squares of the grid square codes", () => {
  // 5339 is the 1st level square of central Tokyo: 35°20' to 36°N, 139° to 140°E
  const [r] = gridRows([{ iy: 53, ix: 139, count: 3 }], meshOf(4));
  expect(r.count).toBe(3);
  expect((r.geometry as { coordinates: number[][][] }).coordinates[0][0]).toEqual([139, 35.333333]);
});
