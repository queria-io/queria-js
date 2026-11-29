import { describe, expect, it } from "vitest";
import { fontOf, toneOf } from "./look.js";

describe("toneOf", () => {
  it("is dark for light text", () => {
    expect(toneOf("rgb(250, 250, 250)")).toBe("dark");
    expect(toneOf("rgb(10, 10, 10)")).toBe("light");
    expect(toneOf("")).toBe("light");
  });

  it("reads colors the page wrote in other spaces", () => {
    expect(toneOf("oklch(0.985 0 0)")).toBe("dark");
    expect(toneOf("oklch(0.145 0 0)")).toBe("light");
    expect(toneOf("color(srgb 0.98 0.98 0.98)")).toBe("dark");
    expect(toneOf("color(display-p3 0.1 0.1 0.1)")).toBe("light");
    expect(toneOf("lab(98 0 0)")).toBe("dark");
  });
});

describe("fontOf", () => {
  it("keeps the page's font but not the default serif", () => {
    expect(fontOf("Geist, sans-serif")).toBe("Geist, sans-serif");
    expect(fontOf('"Times New Roman"')).toBeUndefined();
    expect(fontOf("")).toBeUndefined();
    expect(fontOf("-webkit-standard")).toBeUndefined();
  });
});
