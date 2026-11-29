import "maplibre-gl/dist/maplibre-gl.css";
import { createRoot } from "react-dom/client";
import "../src/elements/define.js";
import type { Doc as DocValue } from "../src/mosaic/doc.js";
import { Doc, Kpi, QueriaProvider } from "../src/react/index.js";

const tokyo = `
SELECT area AS lg_code, any_value(value) AS population FROM e_stat.ssds.a_municipal_population
WHERE area LIKE '13%' AND area < '13300' AND area <> '13100' AND year = 2020 AND cat01 = 'A1101' AND value IS NOT NULL
GROUP BY area`;

const sql = `
SELECT year, any_value(value) AS population FROM e_stat.ssds.a_municipal_population
WHERE area = '13224' AND cat01 = 'A1101' AND value IS NOT NULL
GROUP BY year ORDER BY year`;

const doc: DocValue = {
  data: { pop: { type: "table", query: tokyo } },
  blocks: [{ id: "b1", type: "spec", spec: { map: [{ mark: "area", data: { from: "pop" }, area: "city", code: "lg_code", fill: "population" }] } }],
};

createRoot(document.getElementById("root")!).render(
  <QueriaProvider datasets={["queria/e_stat"]} apiUrl="">
    <Kpi sql={sql} value="population" label="人口" unit="人" />
    <Doc doc={{ version: 3, layout: "flow", data: { pop: { type: "table", query: sql } }, blocks: [{ id: "t", type: "spec", spec: { input: "table", from: "pop", height: 300 } }] }} />
    <Doc doc={doc} />
  </QueriaProvider>,
);
