// Many points on a map: deck.gl draws them from typed arrays, and while the map is zoomed out they are counted in
// a grid by DuckDB. deck.gl is loaded on first use, only for layers with many points.
import type { IControl, Map as MapLibreMap } from "maplibre-gl";
import { colorScale, type AddedMapLayer, type MapLayer } from "../render/data-map.js";
import { LAYER_COLORS, PALETTES, RAMP } from "../render/palette.js";
import type { Rows } from "../render/chart.js";

/** The grid's cell in degrees at a zoom: 8 to 16 pixels wide. */
export const gridStep = (zoom: number): number => {
  const degrees = (360 / 2 ** Math.floor(zoom) / 256) * 8;
  // Round to 1, 2 or 5 times a power of ten, so that cells keep their place between zooms.
  const p = 10 ** Math.floor(Math.log10(degrees));
  return [1, 2, 5, 10].map((k) => k * p).find((s) => s >= degrees) ?? 10 * p;
};

/** Rows of a grid count (gx, gy, count) as squares of GeoJSON. */
export const gridRows = (rows: Rows, step: number): Record<string, unknown>[] =>
  rows.map((r) => {
    const [x, y] = [Number(r.gx) * step, Number(r.gy) * step];
    const ring = [
      [x, y],
      [x + step, y],
      [x + step, y + step],
      [x, y + step],
      [x, y],
    ].map(([a, b]) => [Number(a.toFixed(6)), Number(b.toFixed(6))]);
    return { geometry: { type: "Polygon", coordinates: [ring] }, count: Number(r.count) };
  });

const rgba = (hex: string, alpha: number): [number, number, number, number] => [
  ...[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)),
  Math.round(alpha * 255),
] as [number, number, number, number];

type Overlay = {
  setProps(props: { layers: unknown[] }): void;
  pickObject(o: { x: number; y: number; radius?: number }): { index: number } | null;
};

/** Points drawn by deck.gl over a MapLibre map. */
export class DeckPoints {
  private overlay: Promise<Overlay> | null = null;
  private current: Overlay | null = null;
  private positions: Float64Array = new Float64Array();

  constructor(
    readonly map: MapLibreMap,
    readonly id: string,
  ) {}

  private load(): Promise<Overlay> {
    this.overlay ??= Promise.all([import("@deck.gl/mapbox"), import("@deck.gl/layers")]).then(([{ MapboxOverlay }]) => {
      const overlay = new MapboxOverlay({ interleaved: false, layers: [] });
      this.map.addControl(overlay as unknown as IControl);
      this.current = overlay as unknown as Overlay;
      return this.current;
    });
    return this.overlay;
  }

  async draw(rows: Rows, layer: MapLayer & { lng: string; lat: string }, { index = 0, locale }: { index?: number; locale?: string }): Promise<{ layers: AddedMapLayer[]; remove: () => void; bounds: null }> {
    const [overlay, { ScatterplotLayer }] = await Promise.all([this.load(), import("@deck.gl/layers")]);
    const fixed = layer.palette ? PALETTES[layer.palette][1] : LAYER_COLORS[index % LAYER_COLORS.length];
    const ramp = layer.palette ? PALETTES[layer.palette] : RAMP;
    const { colors, legend } = colorScale(rows, layer.color, () => true, { scale: layer.scale, ramp, fixed, locale, ends: layer.ends, domain: layer.domain });
    const opacity = layer.opacity ?? 0.9;
    const n = rows.length;
    const positions = new Float64Array(n * 2);
    const fill = new Uint8Array(n * 4);
    const byColor = new Map<string, [number, number, number, number]>();
    rows.forEach((r, i) => {
      positions[i * 2] = Number(r[layer.lng]);
      positions[i * 2 + 1] = Number(r[layer.lat]);
      const c = colors[i];
      let v = byColor.get(c);
      if (!v) byColor.set(c, (v = rgba(c, opacity)));
      fill.set(v, i * 4);
    });
    this.positions = positions;
    overlay.setProps({
      layers: [
        new ScatterplotLayer({
          id: this.id,
          data: { length: n, attributes: { getPosition: { value: positions, size: 2 }, getFillColor: { value: fill, size: 4 } } },
          radiusUnits: "pixels",
          getRadius: 3,
          stroked: false,
          pickable: true,
        }),
      ],
    });
    const entry: AddedMapLayer = { id: this.id, name: layer.name, kind: "point", color: fixed, legend: layer.legend === false ? null : legend, error: null };
    return { layers: [entry], remove: () => this.clear(), bounds: null };
  }

  clear(): void {
    void this.overlay?.then((o) => o.setProps({ layers: [] }));
  }

  pick(point: { x: number; y: number }): [number, number] | null {
    const hit = this.current?.pickObject({ x: point.x, y: point.y, radius: 4 });
    return hit ? [this.positions[hit.index * 2], this.positions[hit.index * 2 + 1]] : null;
  }
}
