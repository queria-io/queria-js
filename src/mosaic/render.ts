// Drawing a document with Mosaic. Loaded on first use, so pages that only run SQL do not load Mosaic and Plot.
import {
  Coordinator,
  type ArrowIPCBytes,
  type ArrowQueryRequest,
  type Connector,
  type ConnectorQueryOptions,
  type ExecQueryRequest,
  type Param,
  type Selection,
} from "@uwdata/mosaic-core";
import { astToDOM, parseSpec } from "@uwdata/mosaic-spec";
import { createAPIContext } from "@uwdata/vgplot";
import type { Tone } from "../render/look.js";
import { queriaMap, type MapContext, type MapOptions, type SearchFn } from "../mosaic-map/map.js";
import { queriaTable, type TableOptions } from "./table.js";
import { queriaKpi, queriaValue, type KpiOptions } from "./kpi.js";
import type { ValueOptions } from "./value.js";
import { keptSlider } from "./slider.js";
import { argParams, argValues, declaredValue, isCompute, paramValue, tableStatements, type ComputeData, type ComputeFn, type ComputeTable } from "./compute.js";
import { readersOf, usedData, withLook } from "./theme.js";
import { setValues, splitValues } from "./selection-value.js";

type Spec = Record<string, unknown>;

/** Mosaic's inputs, and the map, the KPI and the number in a sentence Queria adds as ones. */
const INPUTS = new Set(["menu", "search", "slider", "table", "queriaMap", "kpi", "value"]);

export type DrawOptions = {
  connector: Connector;
  /** The schema of the tables Mosaic creates, so that documents on one page keep their tables apart. */
  schema: string;
  tone: Tone;
  font: string;
  locale?: string;
  cooperativeGestures?: boolean;
  /** The functions data of type "compute" and the maps' search boxes name */
  functions?: Readonly<Record<string, ComputeFn | SearchFn>>;
  /** Called before computed data first change, when the recorded answers stop matching */
  onCompute?: () => void;
};

export type Drawn = {
  coordinator: Coordinator;
  /** The document's Params and Selections by name */
  params: Map<string, Param<unknown> | Selection>;
  /** Resolves once every query has been answered and the plots have drawn their results */
  settled: () => Promise<void>;
  finalize: () => void;
};

const frame = (): Promise<void> =>
  new Promise((done) => (typeof requestAnimationFrame === "function" ? requestAnimationFrame(() => done()) : setTimeout(done, 16)));

/**
 * Draw the specs into their elements, as one Mosaic app: the data becomes tables once, and the params are shared,
 * so a selection in one spec filters the others.
 */
export const drawSpecs = async (
  targets: readonly { el: HTMLElement; spec: Spec }[],
  data: Readonly<Record<string, Spec>>,
  params: Readonly<Record<string, unknown>>,
  options: DrawOptions,
): Promise<Drawn> => {
  // The views are drawn at once, and their queries wait until the data are made: the data can take long (attaching
  // the datasets, an isochrone by car), and the maps and the inputs need none of it to show.
  const setup = new Coordinator(options.connector, { logger: null });
  let made: Promise<void> = Promise.resolve();
  function query(req: ArrowQueryRequest, o?: ConnectorQueryOptions): Promise<ArrowIPCBytes>;
  function query(req: ExecQueryRequest, o?: ConnectorQueryOptions): Promise<void>;
  async function query(req: ArrowQueryRequest | ExecQueryRequest, o?: ConnectorQueryOptions): Promise<ArrowIPCBytes | void> {
    await made;
    return req.type === "exec" ? options.connector.query(req, o) : options.connector.query(req, o);
  }
  const gated: Connector = { query };
  const coordinator = new Coordinator(gated, { logger: null, preagg: { schema: options.schema } });
  const active = new Map<string, Param<unknown> | Selection>();
  const ctx: MapContext = { params: active, tone: options.tone, locale: options.locale, cooperativeGestures: options.cooperativeGestures, maps: [], pending: new Set(), functions: options.functions };
  const api = createAPIContext({
    coordinator,
    extensions: {
      queriaMap: (o: MapOptions) => queriaMap(coordinator, ctx, o),
      table: (o: TableOptions) => queriaTable(coordinator, o, options.locale),
      kpi: (o: KpiOptions) => queriaKpi(coordinator, o, options.locale, active),
      value: (o: ValueOptions) => queriaValue(coordinator, o, options.locale, active),
      slider: (o: Parameters<typeof keptSlider>[1]) => keptSlider(coordinator, o),
    },
  });
  const look = { tone: options.tone, font: options.font, locale: options.locale };
  const specs = targets.map((t) => withLook(t.spec, look));
  const used = usedData(data, specs);
  const computed = Object.entries(used).filter((e): e is [string, ComputeData] => isCompute(e[1]));
  const tables = Object.fromEntries(Object.entries(used).filter(([, d]) => !isCompute(d)).map(([name, d]) => [name, { replace: true, ...d }]));
  const functionOf = (name: string, d: ComputeData): ComputeFn => {
    const found = options.functions?.[d.fn];
    if (found && "columns" in found) return found;
    throw new Error(`No function "${d.fn}" with "columns" for the data "${name}"`);
  };
  const compute = async (name: string, d: ComputeData, value: (param: string) => unknown, c: Coordinator = coordinator): Promise<void> => {
    const fn = functionOf(name, d);
    const args = argValues(d.args, value);
    // Until every arg has a value, the table is there with no rows.
    const rows = Object.values(args).some((v) => v === null || v === undefined)
      ? []
      : await fn.run(args, { query: (sql) => c.query(sql) as Promise<ComputeTable> });
    for (const sql of tableStatements(name, fn.columns, rows)) await c.exec(sql);
  };
  // Computes the table again, makes the data that read it again, and queries every view again.
  const recompute = async (name: string, d: ComputeData, value: (param: string) => unknown): Promise<void> => {
    await compute(name, d, value);
    for (const r of readersOf(data, name).filter((n) => n in tables))
      await coordinator.exec(`CREATE OR REPLACE TABLE "${r}" AS ${String(used[r].query)}`);
    coordinator.clear({ clients: false, cache: true });
    [...coordinator.clients].forEach((c) => void c.requestQuery());
  };
  computed.forEach(([name, d]) => functionOf(name, d));
  // The computed tables are there before Mosaic makes the data that read them.
  made = (async () => {
    for (const [name, d] of computed) await compute(name, d, (p) => declaredValue(params, p), setup);
    const data = parseSpec({ data: tables, vconcat: [] } as never);
    await astToDOM(data, { api: createAPIContext({ coordinator: setup }) } as never);
  })();
  const { params: declared, values } = splitValues(params);
  const ast = parseSpec({ params: declared, vconcat: specs } as never, { inputs: INPUTS } as never);
  const { element } = await astToDOM(ast, { api, params: active } as never);
  setValues(active, values);
  // A view whose query fails shows the error; `settled` waits for the data.
  let running = made.catch((e: unknown) => console.error(e));
  // A change of an arg computes again. Params set together, such as the longitude and latitude of a click, compute once.
  let changed = false;
  const queued = new Set<string>();
  computed.forEach(([name, d]) =>
    argParams(d.args).forEach((p) =>
      active.get(p)?.addEventListener("value", () => {
        if (queued.has(name)) return;
        queued.add(name);
        if (!changed) options.onCompute?.();
        changed = true;
        running = running
          .then(async () => {
            queued.delete(name);
            await recompute(name, d, (q) => paramValue(active.get(q)));
          })
          .catch((e: unknown) => console.error(e));
      }),
    ),
  );
  const children = [...element.children] as HTMLElement[];
  targets.forEach((t, i) => children[i] && t.el.replaceChildren(children[i]));
  const settled = async (): Promise<void> => {
    // Results can start more queries (a plot asks for its domain first), so wait until a round starts none.
    for (let round = 0; round < 10; round++) {
      const pending = [...coordinator.clients].map((c) => c.pending);
      const work = [...(ctx.pending ?? [])];
      await Promise.all([...pending, ...work, running]);
      await frame();
      await frame();
      if ([...coordinator.clients].every((c, i) => c.pending === pending[i]) && (ctx.pending?.size ?? 0) === 0) return;
    }
  };
  return {
    coordinator,
    params: active,
    settled,
    finalize: () => {
      coordinator.clear();
      ctx.maps?.forEach((m) => m.remove());
      targets.forEach((t) => t.el.replaceChildren());
    },
  };
};
