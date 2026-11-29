import { describe, expect, test } from "vitest";
import { rowsTable } from "./map.js";

describe("rowsTable", () => {
  test("reads rows like a query's result", () => {
    const t = rowsTable([{ a: 1, b: "x" }, { a: 2 }]);
    expect(t.numRows).toBe(2);
    expect(Array.from(t.getChild("a")?.toArray() ?? [])).toEqual([1, 2]);
    expect(t.getChild("b")?.at(1)).toBeUndefined();
    expect(t.toArray()).toEqual([{ a: 1, b: "x" }, { a: 2 }]);
  });
});
