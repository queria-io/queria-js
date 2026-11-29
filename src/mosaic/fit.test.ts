import { describe, expect, it } from "vitest";
import { fittedMargins } from "./fit.js";

describe("fittedMargins", () => {
  const figure = { left: 100, right: 740 };
  const margins = { left: 40, right: 20 };
  it("keeps the margins that hold the labels", () => {
    expect(fittedMargins(figure, [{ left: 105, right: 136 }], margins)).toBeNull();
  });
  it("widens the left margin by what the widest label spills over", () => {
    expect(fittedMargins(figure, [{ left: 90, right: 136 }, { left: 80.5, right: 136 }], margins)).toEqual({ left: 64, right: 20 });
  });
  it("widens the right margin for labels of an axis on the right", () => {
    expect(fittedMargins(figure, [{ left: 700, right: 750 }], margins)).toEqual({ left: 40, right: 34 });
  });
});
