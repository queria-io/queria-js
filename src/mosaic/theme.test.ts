import { describe, expect, it } from "vitest";
import { formatOf, hashOf, usedData, withLook } from "./theme.js";

describe("formatOf", () => {
  it("writes 万 and 億, and numbers under 10,000 in full", () => {
    const f = formatOf("ja-compact");
    expect([f(13000), f(250000000), f(2020), f("a")]).toEqual(["1.3万", "2.5億", "2020", "a"]);
  });
});

describe("withLook", () => {
  it("grays marks, makes highlighted ones purple, and names formats", () => {
    const spec = withLook({
      plot: [{ mark: "barX", x: "a" }, { select: "toggleY", as: "$c" }, { select: "highlight", by: "$c" }, { mark: "ruleX", x: 0 }, { mark: "dot", fill: "k" }],
      xTickFormat: "ja-compact",
    });
    const [bar, , highlight, rule, dot] = spec.plot as Record<string, unknown>[];
    expect(bar.fill).toBe("#7846be");
    expect(highlight.fill).toBe("#a1a1aa");
    expect(rule.stroke).toBe("#a1a1aa");
    expect(dot.fill).toBe("k");
    expect(typeof spec.xTickFormat).toBe("function");
  });
  it("makes the map an input, inside concats too", () => {
    expect(withLook({ hconcat: [{ map: [{ mark: "dot" }], height: 300 }] })).toEqual({ hconcat: [{ input: "queriaMap", entries: [{ mark: "dot" }], height: 300 }] });
  });
});

describe("usedData", () => {
  it("keeps the data the specs read, and the data their SQL reads", () => {
    const data = { a: { query: "SELECT 1" }, b: { query: "SELECT * FROM a" }, check: { query: "SELECT 2" } };
    expect(Object.keys(usedData(data, [{ plot: [{ mark: "dot", data: { from: "b" } }] }]))).toEqual(["a", "b"]);
  });

  it("reads no data from the rows a mark is given", () => {
    const data = { a: { query: "SELECT 1" } };
    expect(usedData(data, [{ map: [{ mark: "arrow", data: [{ from: "a", to: "b" }] }] }])).toEqual({});
  });
});

it("hashOf is stable and short", () => {
  expect(hashOf("x")).toBe(hashOf("x"));
  expect(hashOf("x")).not.toBe(hashOf("y"));
  expect(hashOf("x")).toMatch(/^[0-9a-z]{14}$/);
});
