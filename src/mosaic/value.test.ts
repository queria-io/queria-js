import { describe, expect, it } from "vitest";
import { splitTextValues, textValues } from "./value.js";
import { valueHtml } from "./kpi.js";

describe("textValues", () => {
  it("reads the directives as value inputs", () => {
    expect(textValues('人口は :value[約 140 万]{from=pop sql="sum(population)" unit=人 filterBy=$area} です。:value{from=t value=n compact=false}')).toEqual([
      { spec: { input: "value", from: "pop", value: { sql: "sum(population)" }, unit: "人", filterBy: "$area", placeholder: "約 140 万" } },
      { spec: { input: "value", from: "t", value: "n", compact: false } },
    ]);
  });
  it("leaves code out", () => {
    expect(textValues("`:value{from=a value=b}` と\n```\n:value{from=a value=b}\n```\n")).toEqual([]);
  });
  it("does not pair a lone backtick with one in a later paragraph", () => {
    expect(textValues("5` 円\n\n:value{from=t value=n}\n\n`code`")).toEqual([{ spec: { input: "value", from: "t", value: "n" } }]);
    expect(textValues("`a\n:value{from=t value=n}`")).toEqual([]);
  });
  it("says why a directive cannot be read", () => {
    expect(textValues(":value{value=n}")).toEqual([{ problem: ":value needs from" }]);
    expect(textValues(":value{from=t}")).toEqual([{ problem: ":value needs one of value and sql" }]);
    expect(textValues(":value{from=t value=n color=red}")[0].problem).toContain("color");
    expect(textValues(':value{from=t value="n}')[0].problem).toContain("cannot read");
  });
});

describe("splitTextValues", () => {
  it("puts the slots where the directives are, code left as it is", () => {
    expect(splitTextValues("a :value{from=t value=n} b `:value{x}` :value{from=t sql=1}", (i) => i)).toEqual(["a ", 0, " b `:value{x}` ", 1]);
    expect(splitTextValues(":value[**a**]{from=t value=n}", (_, raw) => raw)).toEqual([":value[**a**]{from=t value=n}"]);
  });
});

describe("valueHtml", () => {
  it("writes the number with its unit", () => {
    expect(valueHtml(1394000, { unit: "人" }, "ja")).toBe("139.4万人");
    expect(valueHtml(1394000, { compact: false }, "en")).toBe("1,394,000");
    expect(valueHtml(undefined, {}, "ja")).toBe("–");
  });
});
