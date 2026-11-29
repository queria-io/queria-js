// The map component of a Mosaic spec: {"map": [mark, interactor, mark, ...], ...attributes}, written like a plot.
// Each mark is a MosaicClient that draws one layer on a shared MapLibre map with addMapLayers.
import { clausePoint, clausePoints, isParam, isSelection, MosaicClient, Param, Selection } from "@uwdata/mosaic-core";
import { type FilterExpr, avg, column, count, first, last, max, median, min, mode, Query, stddev, sum, variance, verbatim, type ExprNode } from "@uwdata/mosaic-sql";
import type { Map as MapLibreMap } from "maplibre-gl";
import { lit } from "../sql.js";
import { addMapLayers, areaCode, boundarySource, legendElement, linkCss, loadMaplibre, MAP_STYLES, type AddedMapLayer, type AreaLevel, type MapLayer } from "../render/data-map.js";
import type { Rows, Tone } from "../render/chart.js";
import type { Palette } from "../render/palette.js";
import type { ComputeFn, ComputeTable } from "./compute.js";
import { arrowGeometry } from "./arrow.js";
import { DeckPoints, gridRows, gridStep } from "./points.js";

type Value = string | number | boolean | null | Record<string, unknown> | unknown[];

/** A mark of the map. Values written "$name" are Params or Selections of the document. */
export type MapMark = {
  mark: "area" | "dot" | "geo" | "arrow";
  data: { from: string; filterBy?: string | Selection };
  /** area: the level of the area codes and their column */
  area?: AreaLevel;
  code?: string;
  /** dot: the longitude and latitude columns */
  lng?: string;
  lat?: string;
  /** geo: a column of GeoJSON text */
  geometry?: string;
  /** arrow: the longitude and latitude columns of where it starts (x1, y1) and ends (x2, y2), as in Plot's arrow */
  x1?: string;
  y1?: string;
  x2?: string;
  y2?: string;
  /** A column, or one aggregate such as {"median": "price"} or {"sql": "sum(a) / sum(b)"} */
  fill?: string | Record<string, string | null>;
  opacity?: number;
  label?: string;
  popup?: string[];
  name?: string;
  colorScale?: "linear" | "log" | "categorical" | "diverging";
  colorScheme?: Palette;
  ends?: [string, string];
  legend?: boolean;
  visible?: boolean;
  /** An SQL condition the rows must meet, besides the selection */
  filter?: string;
  [key: string]: Value | Selection | undefined;
};

/**
 * An interactor. `toggle` acts on the mark before it: it selects the area or point clicked, and clears it on a second
 * click. `click` puts the point clicked into the Params `lng` and `lat`, and shows it as a marker that can be dragged;
 * with `radius` (meters, a number or a Param), a circle around it. With `as` and `columns` (the longitude and latitude
 * columns), the rows inside the circle are selected. With `search` (the name of a function of `functions`), a search
 * box finds places: the function gets {q} and returns rows of `label`, `lng` and `lat`.
 */
export type MapInteractor =
  | { select: "toggle"; as: string | Selection }
  | { select: "click"; lng: string; lat: string; radius?: number | string; as?: string | Selection; columns?: [string, string]; search?: string };

export type MapOptions = {
  entries: (MapMark | MapInteractor)[];
  height?: number;
  lng?: number;
  lat?: number;
  zoom?: number;
};

/** How a map finds the document's Params and Selections, and how it looks. */
export type MapContext = {
  params: Map<string, Param<unknown> | Selection>;
  tone: Tone;
  locale?: string;
  cooperativeGestures?: boolean;
  /** Maps made so far, removed when the document is finalized */
  maps?: MapLibreMap[];
  /** Work still running: maps loading before their layers connect, and layers drawing. settled() waits for it. */
  pending?: Set<Promise<unknown>>;
  /** The functions of the document, for a search box */
  functions?: Readonly<Record<string, ComputeFn>>;
};

/** Keep a promise in the context's pending work until it ends */
const track = <T,>(ctx: MapContext, p: Promise<T>): Promise<T> => {
  const kept = p.finally(() => ctx.pending?.delete(kept));
  ctx.pending?.add(kept);
  return p;
};

const AGGREGATES: Record<string, (c: string) => ExprNode> = { avg, sum, min, max, median, mode, first, last, stddev, variance };

/** The SQL of a channel: a column, or an aggregate. Params named in {"sql": ...} are written in as literals. */
const channel = (v: MapMark["fill"], params: (sql: string) => string): { expr: ExprNode; aggregate: boolean } | null => {
  if (v === undefined || v === null) return null;
  if (typeof v === "string") return { expr: column(v), aggregate: false };
  const [[fn, arg]] = Object.entries(v);
  if (fn === "sql" && typeof arg === "string") return { expr: verbatim(params(arg)), aggregate: true };
  if (fn === "count") return { expr: typeof arg === "string" ? count(arg) : count(), aggregate: true };
  const agg = AGGREGATES[fn];
  if (!agg || typeof arg !== "string") throw new Error(`The map cannot read the channel ${JSON.stringify(v)}`);
  return { expr: agg(arg), aggregate: true };
};

/** The name of a channel's column in the rows: the column, or for an aggregate the column it reads. */
const channelName = (v: MapMark["fill"]): string | undefined => {
  if (typeof v === "string") return v;
  if (v === undefined || v === null) return undefined;
  const [[fn, arg]] = Object.entries(v);
  return fn === "count" ? "count" : fn === "sql" ? "value" : String(arg);
};

const SCALES = { linear: "linear", log: "log", categorical: "category", diverging: "diverging" } as const;

const PARAM = /\$([A-Za-z_][A-Za-z0-9_]*)/g;

/** Find a Param or Selection by "$name", creating it when the document does not declare it. */
const resolve = <T extends Param<unknown> | Selection>(ctx: MapContext, ref: string | T | undefined, make: () => T): T | undefined => {
  if (ref === undefined) return undefined;
  if (typeof ref !== "string") return ref;
  const name = ref.replace(/^\$/, "");
  const found = ctx.params.get(name);
  if (found) return found as T;
  const made = make();
  ctx.params.set(name, made);
  return made;
};

/** The shared map: one MapLibre map, the legend of every layer, and the first fit to the rows. */
class MapView {
  readonly element: HTMLDivElement;
  readonly layers: LayerClient[] = [];
  readonly ready: Promise<MapLibreMap>;
  private legend: HTMLElement | null = null;
  private fitted: boolean;
  /** The map once its style has loaded */
  current: MapLibreMap | null = null;

  constructor(
    readonly options: MapOptions,
    readonly ctx: MapContext,
  ) {
    this.element = Object.assign(document.createElement("div"), { className: "queria-map" });
    this.element.style.cssText = `position:relative;width:100%;height:${options.height ? `${options.height}px` : "var(--queria-map-height,400px)"}`;
    this.fitted = options.lng !== undefined && options.lat !== undefined;
    this.ready = this.start();
  }

  private async start(): Promise<MapLibreMap> {
    const maplibregl = await loadMaplibre();
    linkCss(maplibregl.getVersion());
    const { lng = 137, lat = 37, zoom = this.fitted ? 10 : 4 } = this.options;
    const map = new maplibregl.Map({
      container: this.element,
      style: MAP_STYLES[this.ctx.tone],
      center: [lng, lat],
      zoom,
      cooperativeGestures: this.ctx.cooperativeGestures ?? false,
    });
    this.ctx.maps?.push(map);
    new ResizeObserver(() => map.resize()).observe(this.element);
    await new Promise<void>((done) => map.once("style.load", () => done()));
    map.resize();
    this.current = map;
    return map;
  }

  /** The bounds in view, west, south, east, north */
  bounds(): [number, number, number, number] | null {
    const b = this.current?.getBounds();
    return b ? [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()] : null;
  }

  zoom(): number {
    return this.current?.getZoom() ?? 4;
  }

  drawLegend(): void {
    this.legend?.remove();
    const entries = this.layers.flatMap((l) => l.legend());
    this.legend = legendElement(entries, this.ctx.tone, { locale: this.ctx.locale });
    if (this.legend) this.element.appendChild(this.legend);
  }

  /** Fit the map to the rows once, unless the spec sets the center. `now` fits a map that is ready at once. */
  fit(bounds: [number, number, number, number] | null, now = false): void {
    if (this.fitted || !bounds) return;
    this.fitted = true;
    const go = (m: MapLibreMap) => m.fitBounds(bounds, { padding: 24, maxZoom: 14, duration: 0 });
    if (now && this.current) go(this.current);
    else void this.ready.then(go);
  }
}

/** Points above this many are drawn with deck.gl; GeoJSON in MapLibre takes about a second for 500,000. */
export const DECK_POINTS = 20000;
/** Points above this many are counted in a grid while the map is zoomed out, and drawn one by one only in view. */
export const GRID_POINTS = 200000;
/** The zoom from which large point layers draw the points in view instead of the grid. */
export const GRID_MAX_ZOOM = 12;

class LayerClient extends MosaicClient {
  readonly id: string;
  added: { layers: AddedMapLayer[]; remove: () => void; bounds?: [number, number, number, number] | null } | null = null;
  /** Area codes of the boundary tiles back to the values of the code column, for the selection. */
  byTile = new Map<string, unknown>();
  /** The colors' domain, from the first result, so that a value keeps its color while the rows are filtered. */
  domain: unknown[] | undefined;
  /** The rows drawn, for the selection of a clicked point */
  rows: Record<string, unknown>[] = [];
  private total = 0;
  private deck: DeckPoints | null = null;
  /** Results are drawn one after another, and a result that a newer one replaces is not drawn. */
  private drawing: Promise<void> = Promise.resolve();
  private latest = 0;
  private watched = new Set<Param<unknown>>();

  constructor(
    readonly view: MapView,
    readonly index: number,
    readonly mark: MapMark,
  ) {
    super(resolve(view.ctx, mark.data.filterBy, () => Selection.intersect()));
    this.id = `queria-map-${index}`;
  }

  /** The SQL with the Params it names written in. A change of one of them queries again. */
  private params = (sql: string): string =>
    sql.replace(PARAM, (all, name: string) => {
      const p = this.view.ctx.params.get(name);
      if (!p || !isParam(p) || isSelection(p)) return all;
      if (!this.watched.has(p)) {
        this.watched.add(p);
        p.addEventListener("value", () => this.requestUpdate());
      }
      return sqlValue(p.value);
    });

  get large(): boolean {
    return this.mark.mark === "dot" && this.total > GRID_POINTS;
  }

  async prepare(): Promise<void> {
    if (this.mark.mark !== "dot" || !this.coordinator) return;
    const { lng, lat } = this.mark as MapMark & { lng: string; lat: string };
    const q = Query.from(this.mark.data.from).select({ n: count(), w: min(lng), s: min(lat), e: max(lng), north: max(lat) });
    const [r] = (await this.coordinator.query(q)).toArray() as { n: number | bigint; w: number; s: number; e: number; north: number }[];
    this.total = Number(r?.n ?? 0);
    if (!this.large) return;
    // The grid and the points in view follow the camera, so the camera is fitted to every point first.
    const map = await this.view.ready;
    if (r && r.w !== null) this.view.fit([r.w, r.s, r.e, r.north], true);
    map.on("moveend", () => this.requestUpdate());
  }

  query(filter: FilterExpr | null = []): Query {
    const m = this.mark;
    const where = [filter ?? [], ...(m.filter ? [verbatim(this.params(m.filter))] : [])].flat() as ExprNode[];
    const fill = channel(m.fill, this.params);
    const fillName = channelName(m.fill);
    const extra = [m.label, ...(m.popup ?? [])].filter((c): c is string => typeof c === "string");
    if (m.mark === "area") {
      if (!m.code || !m.area) throw new Error('An "area" mark needs "area" and "code"');
      return Query.from(m.data.from)
        .select({
          [m.code]: column(m.code),
          ...(fill && fillName && { [fillName]: fill.aggregate ? fill.expr : max(fillName) }),
          ...Object.fromEntries(extra.map((c) => [c, max(c)])),
        })
        .where(where)
        .groupby(m.code);
    }
    const plain = Object.fromEntries([...(fillName && fill && !fill.aggregate ? [fillName] : []), ...extra].map((c) => [c, column(c)]));
    if (m.mark === "arrow") {
      const ends = [m.x1, m.y1, m.x2, m.y2];
      if (!ends.every((c): c is string => typeof c === "string")) throw new Error('An "arrow" mark needs "x1", "y1", "x2" and "y2"');
      return Query.from(m.data.from).select({ ...Object.fromEntries(ends.map((c) => [c, column(c)])), ...plain }).where(where);
    }
    if (m.mark === "geo") {
      if (!m.geometry) throw new Error('A "geo" mark needs "geometry"');
      return Query.from(m.data.from).select({ [m.geometry]: column(m.geometry), ...plain }).where(where);
    }
    if (!m.lng || !m.lat) throw new Error('A "dot" mark needs "lng" and "lat"');
    const bounds = this.large ? this.view.bounds() : null;
    const inView = bounds
      ? [verbatim(`${quote(m.lng)} BETWEEN ${bounds[0]} AND ${bounds[2]} AND ${quote(m.lat)} BETWEEN ${bounds[1]} AND ${bounds[3]}`)]
      : [];
    if (bounds && this.view.zoom() < GRID_MAX_ZOOM) {
      const step = gridStep(this.view.zoom());
      return Query.from(m.data.from)
        .select({
          gx: verbatim(`floor(${quote(m.lng)} / ${step})`),
          gy: verbatim(`floor(${quote(m.lat)} / ${step})`),
          count: count(),
        })
        .where([...where, ...inView])
        .groupby("gx", "gy");
    }
    return Query.from(m.data.from)
      .select({ [m.lng]: column(m.lng), [m.lat]: column(m.lat), ...plain })
      .where([...where, ...inView]);
  }

  layer(): MapLayer {
    const m = this.mark;
    const common = {
      ...(m.fill !== undefined && { color: channelName(m.fill) }),
      ...(m.label && { label: m.label }),
      ...(m.popup && { popup: m.popup }),
      ...(m.name && { name: m.name }),
      ...(m.opacity !== undefined && { opacity: m.opacity }),
      ...(m.colorScale && { scale: SCALES[m.colorScale] }),
      ...(m.colorScheme && { palette: m.colorScheme }),
      ...(m.ends && { ends: m.ends }),
      ...(m.legend === false && { legend: false }),
      ...(this.domain && { domain: this.domain }),
    };
    if (m.mark === "area") return { area: m.area as AreaLevel, code: m.code as string, ...common };
    if (m.mark === "geo") return { geometry: m.geometry as string, ...common };
    if (m.mark === "arrow") return { geometry: ARROW, ...common };
    return { lng: m.lng as string, lat: m.lat as string, ...common };
  }

  queryResult(data: unknown): this {
    const rows = (data as { toArray(): Record<string, unknown>[] }).toArray();
    const n = ++this.latest;
    this.drawing = track(
      this.view.ctx,
      this.drawing.then(() => (n === this.latest ? this.draw(rows) : undefined)).catch((e: unknown) => void this.queryError(e)),
    );
    return this;
  }

  queryError(error: unknown): this {
    console.error(error);
    return this;
  }

  private async draw(rows: Record<string, unknown>[]): Promise<void> {
    const map = await this.view.ready;
    const m = this.mark;
    const grid = rows.length > 0 && "gx" in rows[0];
    let layer: MapLayer = this.layer();
    if (grid) {
      rows = gridRows(rows, gridStep(this.view.zoom()));
      const ja = this.view.ctx.locale?.startsWith("ja") ?? false;
      const name = ja ? "件数" : "Count";
      rows = rows.map((r) => ({ ...r, [name]: r.count }));
      layer = { geometry: "geometry", color: name, name: m.name ? (ja ? `${m.name}（${name}）` : `${m.name} (${name})`) : name, scale: "log", popup: [name] };
    } else {
      if (m.mark === "arrow") {
        const [x1, y1, x2, y2] = [m.x1, m.y1, m.x2, m.y2] as string[];
        rows = rows.map((r) => ({ ...r, [ARROW]: arrowGeometry(Number(r[x1]), Number(r[y1]), Number(r[x2]), Number(r[y2])) }));
      }
      const name = channelName(m.fill);
      // The first result is the unfiltered one: keep its values as the colors' domain.
      if (this.domain === undefined && name !== undefined) this.domain = domainOf(rows, name);
      layer = this.layer();
    }
    if (m.mark === "area") this.byTile = new Map(rows.map((r) => [areaCode(m.area as AreaLevel, r[m.code as string]) ?? "", r[m.code as string]]));
    this.rows = rows;
    this.added?.remove();
    this.deck?.clear();
    const points = !grid && m.mark === "dot" && rows.length > DECK_POINTS;
    if (points) {
      this.deck ??= new DeckPoints(map, this.id);
      this.added = await this.deck.draw(rows, layer as MapLayer & { lng: string; lat: string }, { index: this.index, locale: this.view.ctx.locale });
    } else {
      this.added = await addMapLayers(map, [{ layer, rows, id: this.id, index: this.index }], { locale: this.view.ctx.locale });
    }
    this.view.drawLegend();
    if (!grid) this.view.fit(this.added.bounds ?? boundsOfRows(rows, layer));
  }

  /** The position of the point drawn by deck.gl under the pixel, if any */
  pick(point: { x: number; y: number }): [number, number] | null {
    return this.deck?.pick(point) ?? null;
  }

  legend(): AddedMapLayer[] {
    return this.added?.layers ?? [];
  }
}

/** The column the arrows' geometry is drawn from */
const ARROW = "__arrow";

/** A Param's value written in SQL */
const sqlValue = (v: unknown): string =>
  v === null || v === undefined ? "NULL" : typeof v === "number" || typeof v === "bigint" ? String(v) : typeof v === "boolean" ? String(v).toUpperCase() : lit(String(v));

const quote = (name: string): string => `"${name.replaceAll('"', '""')}"`;

/** Categories in order of first appearance, or every number, sorted. */
const domainOf = (rows: Rows, name: string): unknown[] => {
  const values = rows.map((r) => r[name]).filter((v) => v !== null && v !== undefined);
  if (values.length > 0 && values.every((v) => typeof v === "number" || typeof v === "bigint")) return values.map(Number).sort((a, b) => a - b);
  return [...new Set(values.map(String))];
};

/** The bounds of the drawn rows, for the first fit. Areas use the bounds addMapLayers found. */
const boundsOfRows = (rows: Rows, layer: MapLayer): [number, number, number, number] | null => {
  if (!("lng" in layer)) return null;
  let [w, s, e, n] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const r of rows) {
    const [x, y] = [Number(r[layer.lng]), Number(r[layer.lat])];
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    [w, s, e, n] = [Math.min(w, x), Math.min(s, y), Math.max(e, x), Math.max(n, y)];
  }
  return w <= e ? [w, s, e, n] : null;
};

/** Toggle the area or point clicked in the selection. The selected area is outlined in purple. */
const toggle = async (client: LayerClient, selection: Selection): Promise<void> => {
  const map = await client.view.ready;
  const m = client.mark;
  const outline = `${client.id}-selected`;
  if (m.mark === "area") {
    map.addLayer({
      id: outline,
      type: "line",
      source: boundarySource(m.area as AreaLevel),
      "source-layer": m.area as AreaLevel,
      filter: ["==", ["get", "code"], ""],
      paint: { "line-color": "#7846be", "line-width": 3 },
    });
  }
  let selected: string | null = null;
  map.on("click", (e) => {
    const layers = [client.id, `${client.id}-point`].filter((id) => map.getLayer(id));
    const f = layers.length ? map.queryRenderedFeatures(e.point, { layers })[0] : undefined;
    if (m.mark === "area") {
      const tile = f ? String(f.properties.code) : null;
      selected = tile === null || tile === selected ? null : tile;
      map.setFilter(outline, ["==", ["get", "code"], selected ?? ""]);
      selection.update(clausePoint(m.code as string, selected === null ? undefined : client.byTile.get(selected), { source: client }));
      return;
    }
    // The rendered feature's coordinates are rounded to the tile: the row's own values are what the SQL compares.
    const row = typeof f?.properties.row === "number" ? client.rows[f.properties.row] : undefined;
    const at = client.pick(e.point) ?? (row ? [Number(row[m.lng as string]), Number(row[m.lat as string])] : null);
    const key = at ? at.join(",") : null;
    selected = key === null || key === selected ? null : key;
    selection.update(clausePoints([m.lng as string, m.lat as string], selected === null || at === null ? null : [at], { source: client }));
  });
};

/** A circle of `meters` around a point, as a polygon of 64 sides */
export const circle = (lng: number, lat: number, meters: number): [number, number][] => {
  const dLat = meters / 111_320;
  const dLng = dLat / Math.cos((lat * Math.PI) / 180);
  return Array.from({ length: 65 }, (_, i) => {
    const a = (i / 64) * 2 * Math.PI;
    return [lng + dLng * Math.cos(a), lat + dLat * Math.sin(a)];
  });
};

/** Meters per degree of latitude, and of longitude at the equator */
const METERS_PER_DEGREE = 111_320;

/** The SQL condition of the rows within `meters` of a point: a plane around the point, close enough for a trade area */
export const withinSql = ([lngCol, latCol]: [string, string], lng: number, lat: number, meters: number): string => {
  const kx = METERS_PER_DEGREE * Math.cos((lat * Math.PI) / 180);
  return `power((${quote(lngCol)} - ${lng}) * ${kx}, 2) + power((${quote(latCol)} - ${lat}) * ${METERS_PER_DEGREE}, 2) <= ${meters * meters}`;
};

type Coordinator = { connect(c: MosaicClient): unknown; query(sql: string): Promise<unknown> };

/** A search box over the map: the rows the function returns for the words typed, and the one picked goes to `pick`. */
const searchBox = (view: MapView, fn: ComputeFn, coordinator: Coordinator, pick: (lng: number, lat: number) => void): void => {
  const ja = view.ctx.locale?.startsWith("ja") ?? false;
  const box = Object.assign(document.createElement("div"), { className: "queria-map-search" });
  box.style.cssText = "position:absolute;top:8px;left:8px;z-index:2;width:min(280px,calc(100% - 16px));font:13px sans-serif";
  const input = Object.assign(document.createElement("input"), { type: "search", placeholder: ja ? "場所を検索" : "Search places" });
  input.style.cssText = "width:100%;box-sizing:border-box;padding:6px 8px;border:1px solid #d4d4d8;border-radius:6px;background:#fff;color:#18181b";
  const list = Object.assign(document.createElement("ul"), { role: "listbox" });
  list.style.cssText = "margin:4px 0 0;padding:0;list-style:none;background:#fff;color:#18181b;border-radius:6px;box-shadow:0 2px 6px rgb(0 0 0/.15);max-height:240px;overflow:auto";
  box.append(input, list);
  view.element.append(box);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let asked = 0;
  input.addEventListener("input", () => {
    clearTimeout(timer);
    const q = input.value.trim();
    timer = setTimeout(() => {
      const n = ++asked;
      if (!q) return list.replaceChildren();
      void fn
        .run({ q }, { query: (sql) => coordinator.query(sql) as Promise<ComputeTable> })
        .then((rows) => {
          if (n !== asked) return;
          list.replaceChildren(
            ...rows.slice(0, 10).map((r) => {
              const li = Object.assign(document.createElement("li"), { role: "option", textContent: String(r.label ?? "") });
              li.style.cssText = "padding:6px 8px;cursor:pointer";
              li.onclick = () => {
                list.replaceChildren();
                input.value = String(r.label ?? "");
                pick(Number(r.lng), Number(r.lat));
              };
              return li;
            }),
          );
        })
        .catch((e: unknown) => console.error(e));
    }, 250);
  });
};

/**
 * Put the point clicked, the marker dragged or the place found into the Params; draw the marker and the circle at
 * their values, and select the rows inside the circle.
 */
const click = async (view: MapView, e: Extract<MapInteractor, { select: "click" }>, coordinator: Coordinator): Promise<void> => {
  const { ctx } = view;
  const param = (ref: string | number | undefined) => (typeof ref === "string" ? resolve(ctx, ref, () => Param.value<unknown>(null)) : undefined);
  const [lng, lat, radius] = [param(e.lng), param(e.lat), param(e.radius)];
  if (!lng || !lat) return;
  const selection = e.columns ? resolve(ctx, e.as, () => Selection.intersect()) : undefined;
  const map = await view.ready;
  const maplibregl = await loadMaplibre();
  const marker = new maplibregl.Marker({ color: "#7846be", draggable: true });
  const id = `queria-click-${Math.random().toString(36).slice(2)}`;
  map.addSource(id, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  map.addLayer({ id, type: "fill", source: id, paint: { "fill-color": "#7846be", "fill-opacity": 0.1 } });
  map.addLayer({ id: `${id}-line`, type: "line", source: id, paint: { "line-color": "#7846be", "line-width": 2 } });
  const meters = (): number => Number(typeof e.radius === "number" ? e.radius : (radius?.value ?? 0));
  const source = { reset: () => undefined };
  const draw = (): void => {
    const [x, y] = [lng.value, lat.value];
    const at = typeof x === "number" && typeof y === "number";
    if (at) marker.setLngLat([x, y]).addTo(map);
    else marker.remove();
    const ring = at && meters() > 0 ? circle(x, y, meters()) : null;
    (map.getSource(id) as { setData(d: unknown): void } | undefined)?.setData({
      type: "FeatureCollection",
      features: ring ? [{ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [ring] } }] : [],
    });
    if (selection && e.columns)
      selection.update({
        source,
        meta: { type: "circle" },
        fields: e.columns.map((c) => column(c)),
        value: ring ? [x, y, meters()] : null,
        predicate: ring ? verbatim(withinSql(e.columns, x as number, y as number, meters())) : null,
      });
  };
  const set = (x: number, y: number): void => {
    lng.update(x);
    lat.update(y);
  };
  [lng, lat, radius].forEach((p) => p?.addEventListener("value", draw));
  map.on("click", (ev) => set(ev.lngLat.lng, ev.lngLat.lat));
  marker.on("dragend", () => {
    const at = marker.getLngLat();
    set(at.lng, at.lat);
  });
  const fn = e.search ? ctx.functions?.[e.search] : undefined;
  if (e.search && !fn) throw new Error(`No function "${e.search}" for the map's search`);
  if (fn)
    searchBox(view, fn, coordinator, (x, y) => {
      set(x, y);
      map.flyTo({ center: [x, y], zoom: Math.max(map.getZoom(), 14) });
    });
  draw();
};

/** queriaMap(options): the element of a map whose marks are Mosaic clients of the coordinator. */
export const queriaMap = (coordinator: Coordinator, ctx: MapContext, options: MapOptions): HTMLElement => {
  const view = new MapView(options, ctx);
  let last: LayerClient | null = null;
  options.entries.forEach((e) => {
    if ("mark" in e) {
      if (e.visible === false) return;
      const client = new LayerClient(view, view.layers.length, e);
      view.layers.push(client);
      last = client;
      // Large point layers query the bounds in view, so the clients start once the map is there.
      void track(ctx, view.ready.then(() => coordinator.connect(client)));
      return;
    }
    if (e.select === "click") {
      void click(view, e, coordinator).catch((err: unknown) => console.error(err));
      return;
    }
    if (e.select === "toggle" && last) {
      const selection = resolve(ctx, e.as, () => Selection.intersect());
      const client = last;
      if (selection) void toggle(client, selection);
    }
  });
  return view.element;
};
