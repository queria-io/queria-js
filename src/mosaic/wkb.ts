// WKT text of a GEOMETRY value, which DuckDB sends as WKB bytes: a reader for showing a cell as `POINT (139.7 35.6)`,
// without DuckDB's spatial extension. Z and M follow the type name and an empty geometry is EMPTY, as DuckDB writes
// GEOMETRY as VARCHAR.

const TYPES = ["", "POINT", "LINESTRING", "POLYGON", "MULTIPOINT", "MULTILINESTRING", "MULTIPOLYGON", "GEOMETRYCOLLECTION"];

type Reader = { view: DataView; offset: number };

const readGeometry = (r: Reader): string => {
  const little = r.view.getUint8(r.offset) === 1;
  const raw = r.view.getUint32(r.offset + 1, little);
  r.offset += 5;
  // ISO WKB adds 1000, 2000 or 3000 to the type for Z, M or ZM; EWKB sets high bits, and one more for an SRID
  if (raw & 0x20000000) r.offset += 4;
  const code = raw & 0x0fffffff;
  const type = code % 1000;
  const iso = Math.floor(code / 1000);
  const hasZ = iso === 1 || iso === 3 || (raw & 0x80000000) !== 0;
  const hasM = iso === 2 || iso === 3 || (raw & 0x40000000) !== 0;
  const dims = 2 + (hasZ ? 1 : 0) + (hasM ? 1 : 0);
  const name = TYPES[type];
  if (!name) throw new Error(`Unknown WKB type ${raw}`);
  const label = `${name}${hasZ && hasM ? " ZM" : hasZ ? " Z" : hasM ? " M" : ""}`;
  const wrap = (parts: string[]) => (parts.length === 0 ? `${label} EMPTY` : `${label} (${parts.join(", ")})`);
  const count = () => {
    const n = r.view.getUint32(r.offset, little);
    r.offset += 4;
    return n;
  };
  const point = () => {
    const xs = Array.from({ length: dims }, (_, i) => r.view.getFloat64(r.offset + i * 8, little));
    r.offset += dims * 8;
    return xs.map(String).join(" ");
  };
  const points = () => Array.from({ length: count() }, point);
  const children = () => Array.from({ length: count() }, () => readGeometry(r));
  // The parts of a multi geometry are written without their type name: `(x y)`, `(…)` or EMPTY
  const bodies = () => children().map((c) => (c.endsWith(" EMPTY") ? "EMPTY" : c.slice(c.indexOf("("))));
  switch (type) {
    case 1: {
      const xy = point();
      return xy.split(" ").every((v) => v === "NaN") ? `${label} EMPTY` : `${label} (${xy})`;
    }
    case 2:
      return wrap(points());
    case 3:
      return wrap(Array.from({ length: count() }, () => `(${points().join(", ")})`));
    case 4:
    case 5:
    case 6:
      return wrap(bodies());
    default:
      return wrap(children());
  }
};

/** The WKT text of WKB bytes, or undefined for bytes that are not one whole geometry */
export const wkbToWkt = (bytes: Uint8Array): string | undefined => {
  const r = { view: new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), offset: 0 };
  try {
    const wkt = readGeometry(r);
    return r.offset === bytes.byteLength ? wkt : undefined;
  } catch {
    return undefined;
  }
};
