// An arrow between two points on a map: a curve that bends to the left of its direction, so that arrows both ways
// between two places do not overlap, and a triangle at its end. Lengths are measured on a plane where longitude is
// scaled by the cosine of the latitude, so that the bend and the head look right on the map.

/** The head is this share of the arrow, at most HEAD_MAX degrees */
const HEAD_RATIO = 0.2;
const HEAD_MAX = 0.4;
/** The half angle of the head */
const HEAD_ANGLE = (25 * Math.PI) / 180;
/** The control point of the curve moves from the middle this share of the length to the left */
const BEND = 0.2;
const SEGMENTS = 20;

type Position = [number, number];

/** The arrow from (x1, y1) to (x2, y2) as a GeoJSON geometry collection of the line and its head, or null for no length */
export const arrowGeometry = (x1: number, y1: number, x2: number, y2: number): GeoJSON.GeometryCollection | null => {
  if (![x1, y1, x2, y2].every(Number.isFinite)) return null;
  const k = Math.cos((((y1 + y2) / 2) * Math.PI) / 180);
  const a: Position = [x1 * k, y1];
  const b: Position = [x2 * k, y2];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (len === 0) return null;
  const c: Position = [(a[0] + b[0]) / 2 - (b[1] - a[1]) * BEND, (a[1] + b[1]) / 2 + (b[0] - a[0]) * BEND];
  const at = (t: number): Position => [0, 1].map((i) => (1 - t) ** 2 * a[i] + 2 * (1 - t) * t * c[i] + t ** 2 * b[i]) as Position;
  const d = Math.hypot(b[0] - c[0], b[1] - c[1]);
  const [ux, uy] = [(b[0] - c[0]) / d, (b[1] - c[1]) / d];
  const h = Math.min(len * HEAD_RATIO, HEAD_MAX);
  const [cos, sin] = [Math.cos(HEAD_ANGLE), Math.sin(HEAD_ANGLE)];
  const out = ([x, y]: readonly number[]): Position => [x / k, y];
  // The line stops at the middle of the head's base, so its round end does not show past the tip.
  const line = Array.from({ length: SEGMENTS }, (_, i) => at(i / SEGMENTS)).filter(([x, y]) => Math.hypot(x - b[0], y - b[1]) > h);
  const base: Position = [b[0] - h * cos * ux, b[1] - h * cos * uy];
  const wing = (s: 1 | -1): Position => [b[0] - h * (ux * cos - s * uy * sin), b[1] - h * (s * ux * sin + uy * cos)];
  return {
    type: "GeometryCollection",
    geometries: [
      { type: "LineString", coordinates: [...line, base].map(out) },
      { type: "Polygon", coordinates: [[b, wing(1), wing(-1), b].map(out)] },
    ],
  };
};
