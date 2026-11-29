// Mosaic's table input ({"input": "table", "from", "filterBy", ...}) drawn as Queria's table.
import { MosaicClient, type Selection } from "@uwdata/mosaic-core";
import { column, Query, type FilterExpr } from "@uwdata/mosaic-sql";
import { renderTable } from "../render/table.js";

export type TableInputOptions = {
  from: string;
  filterBy?: Selection;
  /** Columns in the order shown. By default every column. */
  columns?: string[];
  /** Height in pixels. By default the CSS variable --queria-table-height (400px). */
  height?: number;
  /** Rows shown at most. 100 by default. */
  limit?: number;
};

class TableClient extends MosaicClient {
  readonly element = Object.assign(document.createElement("div"), { className: "queria-table" });
  private shown: { finalize: () => void } | null = null;

  constructor(readonly options: TableInputOptions) {
    super(options.filterBy);
    if (options.height) this.element.style.setProperty("--queria-table-height", `${options.height}px`);
  }

  query(filter: FilterExpr | null = []): Query {
    const { from, columns, limit = 100 } = this.options;
    return Query.from(from)
      .select(columns ? Object.fromEntries(columns.map((c) => [c, column(c)])) : "*")
      .where(filter ?? [])
      .limit(limit);
  }

  queryResult(data: unknown): this {
    const rows = (data as { toArray(): object[] }).toArray().map((r) => ({ ...r })) as Record<string, unknown>[];
    this.shown?.finalize();
    this.element.replaceChildren();
    this.shown = renderTable(this.element, rows, { columns: this.options.columns, limit: this.options.limit });
    return this;
  }
}

/** The element of a table that shows the rows of `from` the selection lets through. */
export const queriaTable = (coordinator: { connect(c: MosaicClient): unknown }, options: TableInputOptions): HTMLElement => {
  const client = new TableClient(options);
  coordinator.connect(client);
  return client.element;
};
