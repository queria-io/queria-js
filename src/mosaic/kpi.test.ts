import { describe, expect, it } from "vitest";
import { changeRate, kpiHtml, kpiNumber, kpiQuery } from "./kpi.js";

describe("kpiQuery", () => {
  it("selects the aggregates of the rows the filter lets through", () => {
    expect(String(kpiQuery({ from: "t", value: { sum: "pop" }, compare: { count: null } }, []))).toBe(
      'SELECT sum("pop") AS "value", count(*) AS "compare" FROM "t" LIMIT 1',
    );
  });
  it("reads the first value of a column next to an aggregate", () => {
    expect(String(kpiQuery({ from: "t", value: "pop", compare: { sum: "prev" } }, []))).toBe(
      'SELECT first("pop") AS "value", sum("prev") AS "compare" FROM "t" LIMIT 1',
    );
    expect(String(kpiQuery({ from: "t", value: "pop", compare: "prev" }, []))).toBe('SELECT "pop" AS "value", "prev" AS "compare" FROM "t" LIMIT 1');
  });
  it("writes the Params in the SQL", () => {
    const params = (sql: string) => sql.replace("$rate", "0.5");
    expect(String(kpiQuery({ from: "t", value: { sql: "sum(pop) * $rate" } }, [], params))).toBe('SELECT sum(pop) * 0.5 AS "value" FROM "t" LIMIT 1');
  });
  it("needs a value", () => {
    expect(() => kpiQuery({ from: "t" } as never, [])).toThrow('needs "value"');
  });
});

describe("kpiHtml", () => {
  const options = { from: "t", value: { sum: "pop" }, label: "人口", unit: "人" };
  it("writes the number large with its change", () => {
    const html = kpiHtml(1394000, 1381000, options, "ja");
    expect(html).toContain("人口");
    expect(html).toContain("139.4万");
    expect(html).toContain("前年比");
    expect(html).toContain("+0.9% (+1.3万人)");
  });
  it("writes a change of a percentage in points", () => {
    expect(kpiHtml(12.5, 10, { ...options, unit: "%" }, "ja")).toContain("+2.5pt");
  });
  it("shows a dash without a number and no change without the other", () => {
    const html = kpiHtml(undefined, 10, options, "en");
    expect(html).toContain("–");
    expect(html).not.toContain("vs previous year");
  });
});

describe("kpiNumber", () => {
  it("writes 万 and 億 from 10,000 on Japanese pages", () => {
    expect(kpiNumber(1234567, "ja")).toBe("123.5万");
    expect(kpiNumber(123456789, "ja")).toBe("1.235億");
    expect(kpiNumber(1234, "ja")).toBe("1,234");
    expect(kpiNumber(1234567, "ja", false)).toBe("1,234,567");
    expect(kpiNumber(1234567, "en")).toBe("1.235M");
  });
});

describe("changeRate", () => {
  it("writes the rate with its sign", () => {
    expect(changeRate(110, 100)).toBe("+10.0%");
    expect(changeRate(90, 100)).toBe("−10.0%");
    expect(changeRate(-90, -100)).toBe("+10.0%");
    expect(changeRate(1, 0)).toBeUndefined();
  });
});
