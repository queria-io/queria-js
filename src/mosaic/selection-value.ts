// A Selection's first value, written in the spec's params: {"select": "single", "value": {"pref": ["東京都"]}}.
// Mosaic's parser does not read it, so it is taken out before parsing and put in after the views are made. The clause
// comes from no view on the page, so every view, highlights included, follows it until one is clicked.
import { clausePoints, isSelection, type Param, type Selection } from "@uwdata/mosaic-core";

/** The first value of a Selection: the values of each column, row by row */
export type SelectionValue = Readonly<Record<string, unknown>>;

const isValued = (p: unknown): p is { select: string; value: SelectionValue } =>
  typeof p === "object" && p !== null && "select" in p && "value" in p && typeof p.value === "object" && p.value !== null;

/** The params without the values of their Selections, and those values by name */
export const splitValues = (params: Readonly<Record<string, unknown>>): { params: Record<string, unknown>; values: Record<string, SelectionValue> } => {
  const values = Object.fromEntries(Object.entries(params).flatMap(([name, p]) => (isValued(p) ? [[name, p.value]] : [])));
  const rest = Object.fromEntries(
    Object.entries(params).map(([name, p]) => [name, isValued(p) ? Object.fromEntries(Object.entries(p).filter(([k]) => k !== "value")) : p]),
  );
  return { params: rest, values };
};

/** The rows of a value: {"a": [1, 2], "b": ["x", "y"]} is [[1, "x"], [2, "y"]] */
export const valueRows = (value: SelectionValue): unknown[][] => {
  const columns = Object.values(value).map((v) => (Array.isArray(v) ? v : [v]));
  const n = Math.max(0, ...columns.map((c) => c.length));
  return Array.from({ length: n }, (_, i) => columns.map((c) => c[i]));
};

/** Put the values into the Selections made from the spec */
export const setValues = (active: ReadonlyMap<string, Param<unknown> | Selection>, values: Readonly<Record<string, SelectionValue>>): void => {
  const source = { reset: () => undefined };
  Object.entries(values).forEach(([name, value]) => {
    const selection = active.get(name);
    if (selection && isSelection(selection)) selection.update(clausePoints(Object.keys(value), valueRows(value), { source }));
  });
};
