import { useEffect, useRef } from "react";
import type { Recorded } from "../mosaic/connector.js";
import { renderDoc, type Doc as DocValue, type RenderDocOptions } from "../mosaic/doc.js";
import { useQueria } from "./query.js";

/**
 * A document whose blocks share Mosaic's data and params, with the datasets of <QueriaProvider>. With `recorded`,
 * recorded queries are answered without DuckDB.
 */
export const Doc = ({ doc, recorded, ...options }: { doc: DocValue; recorded?: Recorded } & Omit<RenderDocOptions, "connection" | "recorded">) => {
  const conn = useQueria();
  const ref = useRef<HTMLDivElement>(null);
  const key = JSON.stringify(doc);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let finalize: (() => void) | null = null;
    let alive = true;
    renderDoc(el, doc, { ...options, connection: conn, recorded }).then(
      (d) => (alive ? (finalize = d.finalize) : d.finalize()),
      (e: unknown) => alive && (el.textContent = e instanceof Error ? e.message : String(e)),
    );
    return () => {
      alive = false;
      finalize?.();
    };
    // The document is compared by its JSON, so an equal object made on each render draws once.
  }, [conn, key, recorded, options.theme, options.locale, options.record, options.cooperativeGestures]);
  return <div ref={ref} />;
};
