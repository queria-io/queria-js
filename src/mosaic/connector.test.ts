import { expect, it } from "vitest";
import type { Connector } from "@uwdata/mosaic-core";
import { NoAnswerError, recordingConnector, replayConnector } from "./connector.js";

const ask = (c: Connector, type: string, sql: string) => (c.query as (r: { type: string; sql: string }) => Promise<unknown>)({ type, sql });

it("records answers and replays them without the database", async () => {
  const live = { query: async ({ type }: { type: string }) => (type === "exec" ? undefined : new Uint8Array([1, 2, 3])) } as unknown as Connector;
  const rec = recordingConnector(live);
  await ask(rec, "exec", "CREATE TABLE t AS SELECT 1");
  await ask(rec, "arrow", "SELECT * FROM t");
  expect(Object.keys(rec.answers)).toEqual(["SELECT * FROM t"]);
  const replay = replayConnector(rec.answers);
  expect(await ask(replay, "exec", "CREATE TABLE t AS SELECT 1")).toBeUndefined();
  expect(await ask(replay, "arrow", "SELECT * FROM t")).toEqual(new Uint8Array([1, 2, 3]));
  await expect(ask(replay, "arrow", "SELECT 2")).rejects.toBeInstanceOf(NoAnswerError);
});

it("runs the statements on the fallback before the first query it misses", async () => {
  const seen: string[] = [];
  const fallback = { query: async ({ sql }: { sql: string }) => (seen.push(sql), new Uint8Array([9])) } as unknown as Connector;
  const replay = replayConnector({}, { fallback });
  await ask(replay, "exec", "CREATE TABLE t AS SELECT 1");
  expect(seen).toEqual([]);
  await ask(replay, "arrow", "SELECT * FROM t");
  await ask(replay, "exec", "CREATE TABLE u AS SELECT 2");
  expect(seen).toEqual(["CREATE TABLE t AS SELECT 1", "SELECT * FROM t", "CREATE TABLE u AS SELECT 2"]);
});
