import { expect, it } from "vitest";
import { legendSvg } from "./image.js";

it("draws a legend of categories and of a range of numbers", () => {
  const svg = legendSvg(
    [
      { name: "種類", kind: "point", color: "#000", legend: { column: "kind", items: [{ label: "店舗", color: "#3a9" }] } },
      { name: "人口", kind: "fill", color: "#000", legend: { column: "pop", min: 1.5, max: 14, colors: ["#fff", "#00f"] } },
    ],
    "light",
    { maxWidth: 300 },
  );
  expect(svg).toContain(">種類</text>");
  expect(svg).toContain('<circle cx="21"');
  expect(svg).toContain("linearGradient");
  expect(svg).toContain(">14</text>");
});

it("draws nothing for a single layer without a color column", () => {
  expect(legendSvg([{ name: "店舗", kind: "point", color: "#000", legend: null }], "light", { maxWidth: 300 })).toBe("");
});
