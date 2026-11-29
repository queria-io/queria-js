// Mosaic's table input with Queria's cell text and stylesheet. Rows are fetched as they scroll into view (LIMIT and
// OFFSET) and a click on a header sorts by its column (ORDER BY): both are Mosaic's.
import type { MosaicClient } from "@uwdata/mosaic-core";
import { Table } from "@uwdata/mosaic-inputs";
import { Query } from "@uwdata/mosaic-sql";
import { bool, dateDay, float64, tableFromArrays, tableToIPC, timestamp, utf8, type DataType } from "@uwdata/flechette";
import { base64, type Answers } from "./connector.js";

// The last word of a column name that holds codes, IDs or dates written as integers (13101, 202401).
const CODE_WORDS = new Set(["code", "cd", "id", "no", "year", "yyyy", "month", "ym", "yyyymm", "ymd", "yyyymmdd", "fy", "nendo", "date"]);

/**
 * Whether a column holds codes, IDs or dates rather than quantities, by its name: the last word is one of
 * code, id, no, year, month, ym, yyyymm, date and the like (lg_code, survey_year, cityCode), or the name ends in
 * コード, 番号, 年月, 年度 or ID, or is 年 or 月. Integers in these columns are written without digit grouping.
 */
export const isCodeColumn = (name: string): boolean =>
  /(コード|番号|年月日?|年度|ID)$|^[年月]$/.test(name) ||
  CODE_WORDS.has(name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").split(/[_\s.-]+/).pop()?.toLowerCase() ?? "");

const bigintSafe = (_: string, x: unknown) => (typeof x === "bigint" ? x.toString() : x);

// Every digit of the shortest text that reads back as the same number, grouped in the locale. Numbers that
// JavaScript writes with an exponent (under 1e-6, 1e21 and over) keep it, as do ones with more decimals than Intl
// takes.
const numberText = (v: number, grouping: boolean, locale: string | undefined): string => {
  const plain = String(v);
  const decimals = plain.split(".")[1]?.length ?? 0;
  return /[eE]|NaN|Infinity/.test(plain) || decimals > 20
    ? plain
    : v.toLocaleString(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: grouping });
};

// A date at midnight UTC as its day, other times in ISO 8601.
const dateText = (d: Date): string => {
  const iso = d.toISOString();
  return iso.endsWith("T00:00:00.000Z") ? iso.slice(0, 10) : iso.replace(".000Z", "Z");
};

/**
 * A cell's text: numbers with every digit and with digit grouping, dates in ISO 8601, objects as JSON, NULL as empty.
 * Integers under 10,000 are not grouped, so years read as written; pass grouping false for a column of codes
 * (see isCodeColumn).
 */
export const cellText = (v: unknown, grouping = true, locale?: string): string =>
  v === null || v === undefined
    ? ""
    : typeof v === "number"
      ? numberText(v, grouping && !(Number.isInteger(v) && Math.abs(v) < 10000), locale)
      : typeof v === "bigint"
        ? v.toLocaleString(locale, { useGrouping: grouping && (v >= 10000n || v <= -10000n) })
        : v instanceof Date
          ? dateText(v)
          : typeof v === "object" ? JSON.stringify(v, bigintSafe) : String(v);

/** Whether a value is a web address that a cell shows as a link: http or https, with no spaces. */
export const isLink = (v: unknown): v is string => typeof v === "string" && /^https?:\/\/\S+$/i.test(v);

const link = (url: string): HTMLElement =>
  Object.assign(document.createElement("a"), { href: url, textContent: url, title: url, target: "_blank", rel: "noopener noreferrer" });

/** The options of Mosaic's table input, as a spec writes them */
export type TableOptions = NonNullable<ConstructorParameters<typeof Table>[0]>;

type Format = (v: unknown) => string | HTMLElement;

const cellOf = (column: string, locale: string | undefined): Format => {
  const grouping = !isCodeColumn(column);
  return (v) => {
    if (isLink(v)) return link(v);
    const text = cellText(v, grouping, locale);
    // Mosaic sets a string with innerText, which turns line breaks into <br>. Text and JSON go in a span instead, so
    // they stay on one line, and its title shows the whole value where the cell ends it with an ellipsis.
    return typeof v === "string" || (typeof v === "object" && !(v instanceof Date))
      ? Object.assign(document.createElement("span"), { textContent: text, title: text })
      : text;
  };
};

/**
 * Mosaic's format for every column by its name: Mosaic asks `column in format`, then takes `format[column]`. A
 * function the options give for a column is kept; the other columns get Queria's text.
 */
const formatOf = (own: TableOptions["format"], locale: string | undefined): Record<string, Format> =>
  new Proxy({} as Record<string, Format>, {
    has: () => true,
    get: (_, key) => {
      const column = String(key);
      const f = own && Object.hasOwn(own, column) ? own[column] : undefined;
      return typeof f === "function" ? f : cellOf(column, locale);
    },
  });

// Mosaic's table queries from the offset it last scrolled to, also when a selection or a param asks for the rows
// again, and then shows that batch as the first rows. A query that is not the next batch starts from the first row.
class QueriaTableInput extends Table {
  override query(filter?: Parameters<Table["query"]>[0]): ReturnType<Table["query"]> {
    if (!this.isPending) this.offset = 0;
    return super.query(filter);
  }

  // The first rows are fetched without the next batch, so a table answered from a record (tableAnswers) starts no
  // database until it is scrolled or sorted.
  override requestData(offset = 0): void {
    if (offset > 0) return super.requestData(offset);
    this.offset = 0;
    this.requestQuery(this.query(this.filterBy?.predicate(this)));
  }

  // Rows that do not fill the table give no scroll to load more on, such as a short record (tableAnswers with a
  // small rowBatch). The next rows are then fetched when the reader wheels or swipes over the table.
  override update(): this {
    super.update();
    const el = this.element;
    // One pair of listeners at a time: the ones of an earlier batch go before the next are added.
    const stop = () => {
      if (!this.loadMore) return;
      el.removeEventListener("wheel", this.loadMore);
      el.removeEventListener("touchmove", this.loadMore);
      this.loadMore = undefined;
    };
    stop();
    if (!this.loaded && el.scrollHeight <= el.clientHeight) {
      this.loadMore = (event: Event) => {
        // A wheel up or sideways asks for no more rows
        if (event instanceof WheelEvent && event.deltaY <= 0) return;
        stop();
        if (this.loaded || this.isPending) return;
        this.isPending = true;
        this.requestData(this.offset + this.limit);
      };
      el.addEventListener("wheel", this.loadMore, { passive: true });
      el.addEventListener("touchmove", this.loadMore, { passive: true });
    }
    return this;
  }

  private loadMore: ((event: Event) => void) | undefined;

  // A query that fails, such as a sort that a record without a fallback cannot answer, keeps the rows shown and stops
  // loading more on scroll until the rows are asked for again.
  override queryError(error: Parameters<Table["queryError"]>[0]): this {
    this.isPending = false;
    this.loaded = true;
    return super.queryError(error);
  }
}

const muted = "var(--queria-table-muted,color-mix(in srgb,currentColor 55%,transparent))";
const STYLE = `
.queria-table{font:var(--queria-table-font,14px/1.5 system-ui,sans-serif)}
.queria-table table{border-collapse:separate;border-spacing:0}
.queria-table th,.queria-table td{box-sizing:border-box;padding:6px 12px;border-bottom:1px solid var(--queria-table-border,color-mix(in srgb,currentColor 15%,transparent));white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:var(--queria-table-cell-width,24em);vertical-align:top}
.queria-table th{position:sticky;top:0;z-index:1;font-weight:600;text-align:left;cursor:pointer;background:var(--queria-table-header-background,Canvas)}
.queria-table th>span{color:${muted}}
.queria-table tbody tr:nth-child(even){background:var(--queria-table-stripe,color-mix(in srgb,currentColor 4%,transparent))}
.queria-table td:empty::after{content:var(--queria-table-null,"");color:${muted}}
.queria-table a{color:var(--queria-table-link,LinkText)}`;

/**
 * Mosaic's table input ({"input": "table", "from", ...}) with Queria's look. Numbers keep every decimal digit and are
 * grouped from 10,000, except in columns named as codes, IDs or dates (isCodeColumn); http and https addresses are
 * links. The colors follow the page; --queria-table-border, --queria-table-muted, --queria-table-header-background,
 * --queria-table-stripe and --queria-table-link change them, --queria-table-font the font, --queria-table-null the
 * text of NULL (a CSS string, empty by default) and --queria-table-cell-width the widest a cell gets (24em). Numbers
 * are written in `locale`, the browser's by default.
 */
export const queriaTable = (coordinator: { connect(c: MosaicClient): unknown }, options: TableOptions, locale?: string): HTMLElement => {
  const element = Object.assign(document.createElement("div"), { className: "queria-table" });
  element.append(Object.assign(document.createElement("style"), { textContent: STYLE }));
  coordinator.connect(new QueriaTableInput({ ...options, format: formatOf(options.format, locale), element }));
  return element;
};

// The Arrow type a value of a DuckDB type is sent as. Mosaic reads every number as a JavaScript number and every date
// as a Date, so these are enough to show the same cells as DuckDB's answer.
// Lists, arrays and structs of these types (INTEGER[], TIMESTAMP[3]) are sent as text, as JSON.
const arrowType = (sqlType: string): DataType =>
  /^(TINYINT|SMALLINT|INTEGER|BIGINT|HUGEINT|UTINYINT|USMALLINT|UINTEGER|UBIGINT|UHUGEINT|FLOAT|REAL|DOUBLE|DECIMAL(\(\d+,\s*\d+\))?)$/.test(sqlType)
    ? float64()
    : sqlType === "BOOLEAN"
      ? bool()
      : sqlType === "DATE"
        ? dateDay()
        : /^TIMESTAMP(_S|_MS|_NS| WITH TIME ZONE)?$/.test(sqlType)
          ? timestamp()
          : utf8();

// A date or time as DuckDB writes it: a Date, milliseconds since 1970 (as Arrow rows give them), or text. Text with no
// offset ("2024-01-31 10:00:00") is UTC, as DuckDB's TIMESTAMP has no time zone and Mosaic shows it in UTC.
const dateValue = (v: unknown): Date => {
  if (v instanceof Date) return v;
  if (typeof v === "number" || typeof v === "bigint") return new Date(Number(v));
  const text = String(v);
  return new Date(/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(text) ? `${text.replace(" ", "T")}Z` : text);
};

const arrowValue = (type: DataType, v: unknown): unknown =>
  v === null || v === undefined
    ? null
    : type.typeId === utf8().typeId
      ? typeof v === "object" ? JSON.stringify(v, bigintSafe) : String(v)
      : type.typeId === float64().typeId
        ? Number(v)
        : type.typeId === dateDay().typeId || type.typeId === timestamp().typeId
          ? dateValue(v)
          : v;

const ipc = (columns: Record<string, unknown[]>, types: Record<string, DataType>): string =>
  base64(tableToIPC(tableFromArrays(columns, { types }), { format: "stream" }) ?? new Uint8Array());

/**
 * The answers to the first queries of a table input of `from` with these columns: the type of each column and the
 * first rows. Rows already at hand (such as a preview of the table) are then shown without a database; with
 * replayConnector and a fallback, a sort or a scroll past them runs on the fallback. `columns` are DuckDB types.
 * Pass at least `rowBatch` rows, or every row of the table: fewer rows read as the whole table, and the table input
 * then loads no more. The table input needs the same `rowBatch` and its `columns` in the same order.
 */
export const tableAnswers = (
  from: string,
  columns: readonly { name: string; type: string }[],
  rows: readonly Record<string, unknown>[],
  { rowBatch = 100 }: { rowBatch?: number } = {},
): Answers => {
  const types = Object.fromEntries(columns.map((c) => [c.name, arrowType(c.type)]));
  const describe = (c: { name: string; type: string }) => [
    // The query Mosaic sends for the type of one column (queryFieldInfo)
    String(Query.describe(Query.from({ source: from }).select({ column: c.name }, {}).groupby([]))),
    ipc({ column_name: [c.name], column_type: [c.type], null: ["YES"] }, { column_name: utf8(), column_type: utf8(), null: utf8() }),
  ];
  const first = rows.slice(0, rowBatch);
  const select = Query.from(from).select(columns.map((c) => c.name)).where([]).orderby([]).limit(rowBatch).offset(0);
  const data = ipc(
    Object.fromEntries(columns.map((c) => [c.name, first.map((r) => arrowValue(types[c.name], r[c.name]))])),
    types,
  );
  return Object.fromEntries([...columns.map(describe), [String(select), data]]);
};

