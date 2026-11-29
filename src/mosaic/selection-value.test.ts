import { expect, it } from "vitest";
import { splitValues, valueRows } from "./selection-value.js";

it("takes the values out of the Selections only", () => {
  const { params, values } = splitValues({ hl: { select: "single", value: { pref: ["東京都"] } }, r: 1000, f: { select: "crossfilter" } });
  expect(params).toEqual({ hl: { select: "single" }, r: 1000, f: { select: "crossfilter" } });
  expect(values).toEqual({ hl: { pref: ["東京都"] } });
});

it("reads a value as rows of its columns", () => {
  expect(valueRows({ a: [1, 2], b: ["x", "y"] })).toEqual([
    [1, "x"],
    [2, "y"],
  ]);
  expect(valueRows({ pref: "東京都" })).toEqual([["東京都"]]);
});
