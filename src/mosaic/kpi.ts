// One number of a data shown large, with its change from another number under it: Queria's KPI input
// ({"input": "kpi", "from", "filterBy", "value", "compare", ...}). The numbers are aggregates over the rows the
// selection lets through, so a selection in another view changes them.
import { MosaicClient, type Selection } from "@uwdata/mosaic-core";
import { Query, type FilterExpr } from "@uwdata/mosaic-sql";
import { channel } from "../mosaic-map/map.js";
import { esc } from "../render/escape.js";

/** A column, or one aggregate such as {"sum": "population"} or {"sql": "sum(a) / sum(b)"} */
type Channel = string | Record<string, string | null>;

export type KpiOptions = {
  from: string;
  filterBy?: Selection;
  /** The number shown large. A column reads the first row, for a data of one row. */
  value: Channel;
  /** The number to compare with, as `value` */
  compare?: Channel;
  /** Text above the number, such as "人口". */
  label?: string;
  /** Text after the number, such as "人". With "%", the change is written in points (pt) instead of as a rate. */
  unit?: string;
  /** Text before the change. "前年比" on Japanese pages and "vs previous year" elsewhere by default. */
  compareLabel?: string;
  /** Write 10,000 and above as 万 and 億 (K, M and B elsewhere). True by default. */
  compact?: boolean;
};

const num = (v: unknown): number | undefined => {
  const n = typeof v === "bigint" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : undefined;
};

/** A number for the reader: 万 and 億 on Japanese pages (K, M, B elsewhere) from 10,000 when compact, else in full. */
export const kpiNumber = (v: number, lang: string, compact = true): string =>
  compact && Math.abs(v) >= 1e4
    ? new Intl.NumberFormat(lang, { notation: "compact", maximumSignificantDigits: 4 }).format(v)
    : v.toLocaleString(lang, { maximumFractionDigits: 2 });

/** The change as a rate with its sign, such as "+1.2%". Undefined when the number compared with is 0. */
export const changeRate = (current: number, previous: number): string | undefined =>
  previous === 0 ? undefined : `${current >= previous ? "+" : "−"}${((Math.abs(current - previous) / Math.abs(previous)) * 100).toFixed(1)}%`;

const signed = (d: number, lang: string, compact: boolean): string => `${d >= 0 ? "+" : "−"}${kpiNumber(Math.abs(d), lang, compact)}`;

/** The HTML of one number large, with its change from `previous` under it. The change is not colored, as a rise is not always good. */
export const kpiHtml = (current: number | undefined, previous: number | undefined, options: KpiOptions, lang: string): string => {
  const { label, unit = "", compact = true } = options;
  const head = label ? `<div style="font-size:13px;opacity:.7">${esc(label)}</div>` : "";
  const big =
    current === undefined
      ? '<div style="font-size:32px;font-weight:600;line-height:1.2">–</div>'
      : `<div title="${esc(current.toLocaleString(lang) + unit)}" style="font-size:32px;font-weight:600;line-height:1.2;font-variant-numeric:tabular-nums">` +
        `${esc(kpiNumber(current, lang, compact))}<span style="font-size:15px;font-weight:400;margin-left:2px">${esc(unit)}</span></div>`;
  // A number in % changes by points; a rate of a rate would be read as points.
  const percent = unit === "%";
  const rate = current !== undefined && previous !== undefined && !percent ? changeRate(current, previous) : undefined;
  const diff = current !== undefined && previous !== undefined ? signed(current - previous, lang, compact) + (percent ? "pt" : unit) : undefined;
  const change = diff
    ? `<div style="font-size:13px;opacity:.7;font-variant-numeric:tabular-nums">${esc(options.compareLabel ?? (lang.startsWith("ja") ? "前年比" : "vs previous year"))} ` +
      `<span style="white-space:nowrap">${esc(rate ? `${rate} (${diff})` : diff)}</span></div>`
    : "";
  return head + big + change;
};

class KpiClient extends MosaicClient {
  readonly element = Object.assign(document.createElement("div"), { className: "queria-kpi-value" });

  constructor(
    readonly options: KpiOptions,
    readonly lang: string,
  ) {
    super(options.filterBy);
  }

  query(filter: FilterExpr | null = []): Query {
    const { from, value, compare } = this.options;
    const v = channel(value, (s) => s);
    const c = channel(compare, (s) => s);
    return Query.from(from)
      .select({ ...(v && { value: v.expr }), ...(c && { compare: c.expr }) })
      .where(filter ?? [])
      .limit(1);
  }

  queryResult(data: unknown): this {
    const row = (data as { toArray(): Record<string, unknown>[] }).toArray()[0];
    this.element.innerHTML = kpiHtml(num(row?.value), num(row?.compare), this.options, this.lang);
    return this;
  }
}

/** The element of a KPI input. Numbers are written in `locale`, or Japanese by default. */
export const queriaKpi = (coordinator: { connect(c: MosaicClient): unknown }, options: KpiOptions, locale = "ja"): HTMLElement => {
  const client = new KpiClient(options, locale);
  coordinator.connect(client);
  return client.element;
};
