// Drawing a document with Mosaic. Loaded on first use, so pages that only run SQL do not load Mosaic and Plot.
import { Coordinator, type Connector, type Param, type Selection } from "@uwdata/mosaic-core";
import { astToDOM, parseSpec } from "@uwdata/mosaic-spec";
import { createAPIContext } from "@uwdata/vgplot";
import type { Tone } from "../render/chart.js";
import { queriaMap, type MapContext, type MapOptions } from "./map.js";
import { queriaTable, type TableInputOptions } from "./table.js";
import { usedData, withLook } from "./theme.js";

type Spec = Record<string, unknown>;

/** Mosaic's inputs, and the map Queria adds as one. */
const INPUTS = new Set(["menu", "search", "slider", "table", "queriaMap"]);

export type DrawOptions = {
  connector: Connector;
  /** The schema of the tables Mosaic creates, so that documents on one page keep their tables apart. */
  schema: string;
  tone: Tone;
  font: string;
  locale?: string;
  cooperativeGestures?: boolean;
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
  const coordinator = new Coordinator(options.connector, { logger: null, preagg: { schema: options.schema } });
  const active = new Map<string, Param<unknown> | Selection>();
  const ctx: MapContext = { params: active, tone: options.tone, locale: options.locale, cooperativeGestures: options.cooperativeGestures, maps: [] };
  const api = createAPIContext({
    coordinator,
    extensions: {
      queriaMap: (o: MapOptions) => queriaMap(coordinator, ctx, o),
      table: (o: TableInputOptions) => queriaTable(coordinator, o),
    },
  });
  const look = { tone: options.tone, font: options.font, locale: options.locale };
  const specs = targets.map((t) => withLook(t.spec, look));
  const tables = Object.fromEntries(Object.entries(usedData(data, specs)).map(([name, d]) => [name, { replace: true, ...d }]));
  const ast = parseSpec({ data: tables, params, vconcat: specs } as never, { inputs: INPUTS } as never);
  const { element } = await astToDOM(ast, { api, params: active } as never);
  const children = [...element.children] as HTMLElement[];
  targets.forEach((t, i) => children[i] && t.el.replaceChildren(children[i]));
  const settled = async (): Promise<void> => {
    // Results can start more queries (a plot asks for its domain first), so wait until a round starts none.
    for (let round = 0; round < 10; round++) {
      const pending = [...coordinator.clients].map((c) => c.pending);
      await Promise.all(pending);
      await frame();
      await frame();
      if ([...coordinator.clients].every((c, i) => c.pending === pending[i])) return;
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
