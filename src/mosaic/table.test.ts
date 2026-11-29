// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { Table } from "@uwdata/mosaic-inputs";
import type { MosaicClient } from "@uwdata/mosaic-core";
import { cellText, isCodeColumn, isLink, queriaTable } from "./table.js";

describe("cellText", () => {
  it("groups digits, writes objects as JSON and NULL as empty", () => {
    expect(cellText(1234567)).toBe((1234567).toLocaleString());
    expect(cellText({ a: [1], b: 2n })).toBe('{"a":[1],"b":"2"}');
    expect(cellText(2020)).toBe("2020");
    expect(cellText(null)).toBe("");
    expect(cellText("x")).toBe("x");
  });

  it("keeps every decimal digit", () => {
    expect(cellText(0.0004)).toBe("0.0004");
    expect(cellText(1 / 3)).toBe("0.3333333333333333");
    expect(cellText(1234567.891)).toBe((1234567).toLocaleString() + ".891");
  });

  it("keeps the exponent of very small and very large numbers", () => {
    expect(cellText(1e-7)).toBe("1e-7");
    expect(cellText(1.5e21)).toBe("1.5e+21");
  });

  it("writes bigints with every digit, and does not group codes", () => {
    expect(cellText(12345678901234567890n)).toBe((12345678901234567890n).toLocaleString());
    expect(cellText(202401, false)).toBe("202401");
    expect(cellText(13101n, false)).toBe("13101");
  });

  it("writes dates in ISO 8601, a day without its time", () => {
    expect(cellText(new Date(Date.UTC(2024, 0, 31)))).toBe("2024-01-31");
    expect(cellText(new Date(Date.UTC(2024, 0, 31, 9, 30)))).toBe("2024-01-31T09:30:00Z");
  });
});

it("reads codes, IDs and dates from the column name", () => {
  const codes = ["lg_code", "survey_year", "cityCode", "yyyymm", "id", "年月", "市区町村コード", "年", "年度"];
  const quantities = ["population", "count", "code_count", "2020年", "人口", "average"];
  expect(codes.filter(isCodeColumn)).toEqual(codes);
  expect(quantities.filter(isCodeColumn)).toEqual([]);
});

it("takes http and https addresses without spaces as links", () => {
  const links = ["https://gikai.team-mir.ai/bills/1", "http://example.com"];
  const others = ["gikai.team-mir.ai", "https://a b", "ftp://example.com", "see https://example.com", 1, null];
  expect(links.filter(isLink)).toEqual(links);
  expect(others.filter(isLink)).toEqual([]);
});

it("is Mosaic's table input with Queria's text for each column", () => {
  const clients: MosaicClient[] = [];
  const el = queriaTable({ connect: (c) => clients.push(c) }, { from: "t" });
  const table = clients[0];
  expect(table).toBeInstanceOf(Table);
  expect(el.className).toBe("queria-table");
  const format = (table as unknown as { format: Record<string, (v: unknown) => unknown> }).format;
  expect("lg_code" in format).toBe(true);
  expect(format.lg_code(13101)).toBe("13101");
  expect(format.population(13101)).toBe((13101).toLocaleString());
  const a = format.url("https://example.com/a");
  expect(a).toBeInstanceOf(HTMLAnchorElement);
  const text = format.note("a\nb") as HTMLElement;
  expect(text.textContent).toBe("a\nb");
  expect(text.title).toBe("a\nb");
});

it("keeps a format function the options give, and Queria's text for the other columns", () => {
  const clients: MosaicClient[] = [];
  queriaTable({ connect: (c) => clients.push(c) }, { from: "t", format: { pop: () => "own" } });
  const format = (clients[0] as unknown as { format: Record<string, (v: unknown) => unknown> }).format;
  expect(format.pop(1)).toBe("own");
  expect(format.lg_code(13101)).toBe("13101");
  expect(format.constructor(1)).toBe("1");
});

it("queries from the first row again unless it is fetching the next batch", () => {
  const clients: MosaicClient[] = [];
  queriaTable({ connect: (c) => clients.push(c) }, { from: "t" });
  const table = clients[0] as Table;
  table.schema = [{ column: "a" }] as never;
  table.offset = 200;
  expect(String(table.query([]))).not.toMatch(/OFFSET 200/);
  expect(table.offset).toBe(0);
  table.isPending = true;
  table.offset = 100;
  expect(String(table.query([]))).toMatch(/OFFSET 100/);
});

it("writes numbers in the locale it is given", () => {
  expect(cellText(1234567.5, true, "de-DE")).toBe("1.234.567,5");
  const clients: MosaicClient[] = [];
  queriaTable({ connect: (c) => clients.push(c) }, { from: "t" }, "de-DE");
  const format = (clients[0] as unknown as { format: Record<string, (v: unknown) => unknown> }).format;
  expect(format.population(1234567)).toBe("1.234.567");
});

it("keeps its rows and stops loading on scroll when a query fails", () => {
  const clients: MosaicClient[] = [];
  queriaTable({ connect: (c) => clients.push(c) }, { from: "t" });
  const table = clients[0] as unknown as { isPending: boolean; loaded: boolean; queryError: (e: Error) => unknown };
  table.isPending = true;
  table.queryError(new Error("No recorded answer"));
  expect(table.isPending).toBe(false);
  expect(table.loaded).toBe(true);
});

it("shows the first rows from tableAnswers without a database", async () => {
  const { Coordinator } = await import("@uwdata/mosaic-core");
  const { replayConnector } = await import("./connector.js");
  const { tableAnswers } = await import("./table.js");
  const columns = [
    { name: "lg_code", type: "VARCHAR" },
    { name: "population", type: "BIGINT" },
    { name: "day", type: "DATE" },
  ];
  const rows = [
    { lg_code: "13101", population: 66000, day: "2024-01-31" },
    { lg_code: "13102", population: null, day: null },
  ];
  const answers = tableAnswers("db.main.t", columns, rows);
  const missed: string[] = [];
  const connector = replayConnector(answers, {
    fallback: { query: async ({ sql }: { sql: string }) => (missed.push(sql), Promise.reject(new Error(sql))) } as never,
  });
  const coordinator = new Coordinator(connector, { logger: null });
  const el = queriaTable(coordinator, { from: "db.main.t", columns: columns.map((c) => c.name) });
  for (let i = 0; i < 50 && el.querySelectorAll("tbody tr").length === 0; i++) await new Promise((r) => setTimeout(r, 10));
  expect(missed).toEqual([]);
  // jsdom keeps innerText, which Mosaic sets for plain text, apart from the cell's text
  const cells = [...el.querySelectorAll("tbody tr")].map((tr) => [...tr.querySelectorAll("td")].map((td) => td.textContent || td.innerText));
  expect(cells).toEqual([
    ["13101", (66000).toLocaleString(), "2024-01-31"],
    ["13102", "", ""],
  ]);
});

it("asks for the next rows on a wheel when the rows do not fill the table", async () => {
  const { Coordinator } = await import("@uwdata/mosaic-core");
  const { replayConnector } = await import("./connector.js");
  const { tableAnswers } = await import("./table.js");
  const columns = [{ name: "id", type: "BIGINT" }];
  const rows = Array.from({ length: 10 }, (_, id) => ({ id }));
  const asked: string[] = [];
  const connector = replayConnector(tableAnswers("t", columns, rows, { rowBatch: 10 }), {
    fallback: { query: async ({ sql }: { sql: string }) => (asked.push(sql), new Promise(() => {})) } as never,
  });
  const el = queriaTable(new Coordinator(connector, { logger: null }), { from: "t", columns: ["id"], rowBatch: 10 });
  for (let i = 0; i < 50 && el.querySelectorAll("tbody tr").length === 0; i++) await new Promise((r) => setTimeout(r, 10));
  expect(asked).toEqual([]);
  el.dispatchEvent(new WheelEvent("wheel", { deltaY: -100 }));
  await new Promise((r) => setTimeout(r, 50));
  expect(asked).toEqual([]);
  el.dispatchEvent(new WheelEvent("wheel", { deltaY: 100 }));
  for (let i = 0; i < 50 && asked.length === 0; i++) await new Promise((r) => setTimeout(r, 10));
  expect(asked.some((sql) => /LIMIT 10 OFFSET 10/.test(sql))).toBe(true);
});

it("sends the dates and times of tableAnswers as DuckDB gives them, and lists as text", async () => {
  const { decodeIPC } = await import("@uwdata/mosaic-core");
  const { tableAnswers } = await import("./table.js");
  const columns = [
    { name: "ts", type: "TIMESTAMP" },
    { name: "day", type: "DATE" },
    { name: "ids", type: "INTEGER[]" },
  ];
  const answers = tableAnswers("t", columns, [{ ts: "2024-01-31 10:00:00", day: Date.UTC(2024, 0, 31), ids: [1, 2] }]);
  const select = Object.keys(answers).find((sql) => sql.startsWith("SELECT"))!;
  const [row] = decodeIPC(Uint8Array.from(atob(answers[select]), (c) => c.charCodeAt(0))).toArray();
  expect(row).toEqual({ ts: new Date("2024-01-31T10:00:00Z"), day: new Date("2024-01-31T00:00:00Z"), ids: "[1,2]" });
});
