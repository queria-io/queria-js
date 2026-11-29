import { expect, it } from "vitest";
import { clausePoints, Selection } from "@uwdata/mosaic-core";
import { setValues, splitValues, valueRows } from "./selection-value.js";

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

it("takes the value out of a Selection that is not single once a view sets it", async () => {
  const s = Selection.intersect();
  setValues(new Map([["cat", s]]), { cat: { pref: ["東京都"] } });
  expect(s.clauses).toHaveLength(1);
  const view = { reset: () => undefined };
  s.update(clausePoints(["pref"], [["大阪府"]], { source: view }));
  await new Promise((done) => setTimeout(done, 0));
  expect(s.clauses.map((c) => c.source)).toEqual([view]);
});
