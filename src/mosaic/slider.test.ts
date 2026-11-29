// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { clausePoints, Param, Selection, type MosaicClient } from "@uwdata/mosaic-core";
import { keptSlider } from "./slider.js";

const draw = (options: Parameters<typeof keptSlider>[1]) => {
  let client: (MosaicClient & { queryResult(d: unknown): unknown }) | undefined;
  const el = keptSlider({ connect: (c) => (client = c as typeof client) }, { from: "t", column: "year", ...options });
  client?.queryResult([{ min: 2000, max: 2020 }]);
  const [input, label] = [el.querySelector("input"), el.querySelector<HTMLElement>("label.value")];
  // jsdom has no innerText of its own: Mosaic sets it as a plain property.
  return [input?.value, label?.innerText];
};

describe("keptSlider", () => {
  it("keeps the value given until the range comes from the data", () => {
    expect(draw({ value: 2020, step: 5 })).toEqual(["2020", "2020"]);
  });
  it("takes the value of its Param", () => {
    expect(draw({ as: Param.value(2015), step: 5 })).toEqual(["2015", "2015"]);
  });
  it("takes the first value of a Selection", () => {
    const as = Selection.single();
    as.update(clausePoints(["year"], [[2010]], { source: { reset: () => undefined } }));
    expect(draw({ as, step: 5 })).toEqual(["2010", "2010"]);
  });
});
