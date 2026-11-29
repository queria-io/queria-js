import { expect, it } from "vitest";
import { wkbToWkt } from "./wkb.js";

const hex = (s: string) => Uint8Array.from(s.match(/../g) ?? [], (b) => parseInt(b, 16));
const f64 = (...xs: number[]) => new Uint8Array(new Float64Array(xs).buffer);
const u32 = (...xs: number[]) => new Uint8Array(new Uint32Array(xs).buffer);
const concat = (...parts: Uint8Array[]) => Uint8Array.from(parts.flatMap((p) => [...p]));
const head = (type: number) => concat(Uint8Array.of(1), u32(type));

it("reads a point as DuckDB sends it", () => {
  // ST_Point(139.7, 35.6) from DuckDB WASM
  expect(wkbToWkt(hex("01010000006666666666766140cdcccccccccc4140"))).toBe("POINT (139.7 35.6)");
});

it("reads polygons and multi geometries", () => {
  expect(wkbToWkt(concat(head(3), u32(1, 4), f64(0, 0, 1, 0, 1, 1, 0, 0)))).toBe("POLYGON ((0 0, 1 0, 1 1, 0 0))");
  const line = (a: number, b: number) => concat(head(2), u32(2), f64(a, a, b, b));
  expect(wkbToWkt(concat(head(5), u32(2), line(0, 1), line(2, 3)))).toBe("MULTILINESTRING ((0 0, 1 1), (2 2, 3 3))");
});

it("writes Z and M after the type name, and EMPTY for an empty geometry", () => {
  expect(wkbToWkt(concat(head(1001), f64(1, 2, 3)))).toBe("POINT Z (1 2 3)");
  expect(wkbToWkt(concat(head(0xc0000001), f64(1, 2, 3, 4)))).toBe("POINT ZM (1 2 3 4)");
  expect(wkbToWkt(concat(head(2), u32(0)))).toBe("LINESTRING EMPTY");
  expect(wkbToWkt(concat(head(1), f64(NaN, NaN)))).toBe("POINT EMPTY");
});

it("reads no geometry from bytes that are not one whole geometry", () => {
  expect(wkbToWkt(Uint8Array.of(0x78))).toBeUndefined();
  expect(wkbToWkt(concat(head(99), f64(0, 0)))).toBeUndefined();
  expect(wkbToWkt(concat(head(1), f64(0, 0), Uint8Array.of(0)))).toBeUndefined();
});
