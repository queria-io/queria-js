# queria

Query and visualize [Queria](https://queria.io/) open data in the browser. SQL runs in DuckDB WASM, linked charts and maps are drawn with Mosaic, single charts with Vega-Lite, and the sources and licenses of the datasets are shown under each chart.

This package is in 0.x. Breaking changes can happen in any release until 1.0.

## Datasets

Declare every dataset the SQL reads by its fully qualified name (`handle/name`). In SQL, refer to it by the last part of the name, as in `e_stat.<schema>.<table>`. To read two datasets with the same name, give them aliases: `{ a: "alice/e_stat", b: "bob/e_stat" }`.

## Documents with linked views

`renderDoc` draws a document whose charts, maps, inputs and tables are [Mosaic](https://idl.uw.edu/mosaic/) specs. The document's `data` become tables in DuckDB once, and its `params` (Mosaic's Params and Selections) are shared by every block, so a selection in one block filters the others. A Selection can start with a value, so a highlight shows some rows before anything is clicked: `{"select": "single", "value": {"pref": ["東京都"]}}` (the values of each column, row by row).

```ts
import { connect, renderDoc } from "queria";

await renderDoc(el, {
  layout: "flow",
  data: { lp: { type: "table", query: "SELECT city_code, use_category, current_price FROM reinfolib.main.mart_land_prices WHERE year = 2026" } },
  params: { cat: { select: "intersect" }, filter: { select: "crossfilter", include: ["$cat"] } },
  blocks: [
    { id: "b1", type: "spec", spec: { plot: [
      { mark: "barX", data: { from: "lp", filterBy: "$filter" }, x: { count: null }, y: "use_category" },
      { select: "toggleY", as: "$cat" },
      { select: "highlight", by: "$cat" },
    ], xTickFormat: "ja-compact" } },
    { id: "b2", type: "spec", spec: { map: [
      { mark: "area", data: { from: "lp", filterBy: "$filter" }, area: "city", code: "city_code", fill: { median: "current_price" } },
      { select: "toggle", as: "$filter" },
    ] } },
    { id: "b3", type: "spec", spec: { input: "table", from: "lp", filterBy: "$filter" } },
  ],
}, { connection: connect({ datasets: ["queria/reinfolib"] }) });
```

- Plots are drawn in Queria's look: marks are gray unless the spec colors them, and a mark followed by a `highlight` is purple, with what is not selected in gray.
- `"ja-compact"` in a tick format writes 1.3万 and 2.5億; `"compact"` and `"percent"` follow the page's language.
- `map` lists layers and interactors as a plot does: `area` colors areas by code (`area` is `prefecture`, `city` or `small_area`), `dot` places points by `lng` and `lat`, and `geo` draws a column of GeoJSON text. `fill` is a column or one aggregate such as `{"median": "price"}`. A value keeps its color while the rows are filtered. `{"select": "toggle", "as": "$name"}` selects the area or point clicked. `dot` is drawn with deck.gl (install `@deck.gl/core`, `@deck.gl/layers` and `@deck.gl/mapbox`) from the result's columns, so hundreds of thousands of points redraw in a fraction of a second; `label` and `popup` show on hover. `grid` counts the points (`lng`, `lat`) in view in the squares of Japan's grid square codes, of the 1st, 2nd or 3rd level as the map zooms in. `"maxZoom"` on a `grid` and `"minZoom"` on a `dot` switch from one to the other: from `minZoom`, a `dot` queries only the points in view. `{"select": "extent", "as": "$name"}` selects the rows in view (`columns`, or the `lng` and `lat` of the first mark), such as to count them in a plot; the map's own marks are not filtered by it.
- `{"select": "click", "lng": "$lng", "lat": "$lat"}` in a `map` puts the point clicked into the Params `lng` and `lat` and shows it as a marker that can be dragged; with `"radius"` (meters, or a Param), a circle around it. With `"as": "$near"` and `"columns": ["lng", "lat"]`, the rows inside the circle are selected. With `"search": "places"`, a search box over the map calls `functions.places` with `{ q }` and moves the point to the row picked (`label`, `lng`, `lat`).
- `{"mark": "arrow", "x1": ..., "y1": ..., "x2": ..., "y2": ...}` draws an arrow from one longitude and latitude to another, as Plot's `arrow` does; arrows both ways between two places bend apart.
- Data of type `compute` are made by a JavaScript function: `{"type": "compute", "fn": "isochrone", "args": {"lng": "$lng", "lat": "$lat", "minutes": 10}}` calls `functions.isochrone` of the options with the values of its args. Its rows become a table that specs and the SQL of other data read. When a Param in the args changes, the function runs again, the data whose SQL reads the table are made again, and every view queries again. A function is `{ columns: { name: "DOUBLE", ... }, run: async (args, { query }) => rows }`, and `query(sql)` runs SQL through the same connection.
- Mosaic's `table` input is drawn as Queria's table.
- `layout: "flow"` stacks the blocks; `layout: "grid"` places them on 12 columns by `place` (`x`, `y`, `w`, `h`, rows of 64px). Text blocks show their Markdown as plain text unless `text` draws it.
- `renderSpec(el, spec, options)` draws one spec with its own `data` and `params`. In HTML, `<queria-doc datasets="..." src="doc.json">`; in React, `<Doc doc={doc} />`.

### Recorded answers

`record: true` keeps every query and its answer, with the version of each dataset (`await recorded()`), and `recorded` answers the same queries later without starting DuckDB, such as the first view of a page. Queries that were not recorded go to the connection. With a connection, the record is used only while every dataset is at the version it was recorded from; otherwise DuckDB draws the latest data. The tables of a document go to a schema named after its data, so the same document asks the same SQL on any page, and two documents on one page keep their tables apart. `q.arrow(sql)` returns a result as Arrow IPC bytes, and `queriaConnector`, `recordingConnector` and `replayConnector` are the Mosaic Connectors behind this.

`specSvg(spec, { recorded, sources })` draws a spec with a plot as an SVG image on a solid background, with the sources and the Queria logo under it; `specPng` makes it a PNG in browsers. A spec of a map is drawn as the map with its points, legend and attribution, in browsers only (`mapSvg` in `queria/mosaic-map` does this for a map on the page). In Node, set up a DOM such as jsdom's first.

## HTML without a build step

Load the elements from jsDelivr. Vega-Lite, MapLibre and DuckDB WASM are loaded from the same CDN when a chart or map first needs them, so a single HTML file is enough.

```html
<script type="module" src="https://cdn.jsdelivr.net/npm/queria@0.1/elements/define/+esm"></script>

<queria-chart
  datasets="queria/e_stat"
  spec='{"mark": "bar", "encoding": {"x": {"field": "year", "type": "ordinal"}, "y": {"field": "population", "type": "quantitative"}}}'
  sql="SELECT year, any_value(value) AS population FROM e_stat.ssds.a_municipal_population
       WHERE area = '13224' AND cat01 = 'A1101' GROUP BY year ORDER BY year"></queria-chart>
```

Charts are gray by default. To make a point, color values purple with `highlight`: a name on an axis (`highlight="世田谷区"`), a series of a color field, or a JSON array of them. Dates match their day (`"2020-04-01"`). When no value is found, the chart keeps its colors. A color by a number whose values are below zero and above runs red through white at zero to blue, unless the spec sets the scale's scheme, range or domain; other numbers run light to dark blue. In JavaScript, `renderChart(el, spec, rows, { highlight })` returns `highlighted`, which says whether a value was found. To start loading the chart code while the data loads, call `preloadChart()`.

To explain a point, add a short note with an arrow: `annotations='[{"at": "2020", "text": "Station opened"}]'`. `at` picks the row the arrow points to, by a value of the x, y or color field, or by several values that must all match (`["2020", "Setagaya"]`). The note is placed 20px right and 30px above the point; `dx` and `dy` move it (in pixels). Notes work on single and layered charts. Notes whose row is not found are left out, and `renderChart` returns `annotated`, the number of notes drawn. In React and JavaScript, pass `annotations` the same way.

Under each chart, map and table that ran SQL, a folded "SQL" section shows the query and links to queria.io, where readers can rerun and change it without signing in, and save it as a report. Charts open as charts. In JavaScript, `await q.shareUrl(sql, spec)` returns the link.

Write each chart, map or table as one SQL statement, with its steps as `WITH` clauses. The link then carries everything needed to reproduce it.

In a module script, import the functions from `https://cdn.jsdelivr.net/npm/queria@0.1/+esm`.

## HTML with a bundler

```html
<script type="module">import "queria/elements/define";</script>

<queria-chart
  datasets="queria/e_stat"
  spec='{"mark": "line", "encoding": {"x": {"field": "year"}, "y": {"field": "population", "type": "quantitative"}}}'
  sql="SELECT year, any_value(value) AS population FROM e_stat.ssds.a_municipal_population
       WHERE area = '13224' AND cat01 = 'A1101' GROUP BY year ORDER BY year"></queria-chart>
```

## React

```tsx
import { Chart, QueriaProvider } from "queria/react";

<QueriaProvider datasets={["queria/e_stat"]}>
  <Chart sql={sql} spec={spec} />
</QueriaProvider>;
```

## JavaScript

```ts
import { connect, renderChart } from "queria";

const q = connect({ datasets: ["queria/e_stat"] });
await renderChart(el, spec, await q.sql(sql));
```

SQL that calls `ST_*` functions loads the DuckDB spatial extension on first use.

To read datasets that are not public, pass a data token (`qd_...`) or a function that returns one: `connect({ datasets, token })`. The token is sent to the Queria API and to the hosts of the declared datasets. DuckDB is shared by the page, so use one token per page.

To link a result to a page on queria.io that runs the same SQL and shows the table, with no login, use `await q.shareUrl(sql)`. Without a connection, `shareLink(sharePayload(sql, [{ alias: "e_gov", qualifiedName: "queria/e_gov" }]))` makes the same URL; pass a Vega-Lite spec as the third argument of `sharePayload` to show a chart instead of the table.

## Images

To post a chart on social media, make it a PNG image: `chartPng(spec, rows, { sources, highlight, annotations })` returns a 1200 × 630 PNG blob in Queria's look, on a solid background, with the sources and the Queria logo under the chart. Pass the datasets from `await q.sources(sql)` as `sources`. `theme` picks light (the default) or dark colors; `width` and `height` set the size in CSS pixels (600 × 315 by default) and `scale` the pixels per CSS pixel (2 by default).

```ts
import { chartPng, connect } from "queria";

const q = connect({ datasets: ["queria/e_stat"] });
const blob = await chartPng(spec, await q.sql(sql), { sources: await q.sources(sql) });
Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: "chart.png" }).click();
```

`chartSvg` takes the same options and returns the image as SVG text. It also runs in Node, for images made at build time or on a server. The image uses the fonts installed where it is drawn.

## Tables

```html
<queria-table datasets="queria/e_stat" sql="SELECT ..."></queria-table>
```

Shows up to 100 rows (`limit` changes it). In React, `<Table sql={sql} />`; in JavaScript, `renderTable(el, rows)`. In React and JavaScript, `columns` sets the columns and their order, and `nullText` sets the text shown for NULL (empty by default). Numbers are shown with every decimal digit, and very small or large ones keep their exponent (`1e-7`). Integers are grouped from 10,000, except in columns named as codes, IDs or dates (`lg_code`, `year`, `yyyymm`, `市区町村コード`). Columns holding only numbers are aligned right; in JavaScript, `right` names more columns to align right, such as DECIMAL values passed as text. The height is the CSS variable `--queria-table-height` (400px by default); the header stays in view while the rows scroll. Every value stays on one line: text longer than `--queria-table-cell-width` (24em by default) ends with an ellipsis, and http and https addresses are links that open in a new tab and show their full address on hover. Drag the right edge of a column header to change the width of the column; double-click it to return the column to its own width. Clicking a cell outlines it and shows its column name and full value in a popover beside it, with a button that copies the value; a click outside, Esc or a scroll closes it. The labels are Japanese when the page or an enclosing element has `lang="ja"`, and `--queria-table-selected` is the outline of the selected cell. Every other row is shaded. The colors follow the page's text color and color scheme; `--queria-table-border`, `--queria-table-muted` (NULL and the row count), `--queria-table-header-background`, `--queria-table-stripe` (the shaded rows) and `--queria-table-link` change them, and `--queria-table-font` changes the font.

## Numbers

```html
<queria-kpi datasets="queria/e_stat" value="population" label="人口" unit="人"
  sql="SELECT year, any_value(value) AS population FROM e_stat.ssds.a_municipal_population
       WHERE area = '13224' AND cat01 = 'A1101' GROUP BY year ORDER BY year"></queria-kpi>
```

Shows the `value` column of the last row large, with its change from the row before it ("前年比 +0.9% (+1.3万人)"). To compare with another column of the last row, name it in `compare`. Numbers from 10,000 are written with 万 and 億 on Japanese pages and K, M, B elsewhere; `compact="false"` writes them in full. With `unit="%"`, the change is in points. `compare-label` replaces "前年比". In React, `<Kpi sql={sql} value="population" />`; in JavaScript, `renderKpi(el, rows, { value })`.

## Maps

```html
<queria-map datasets="queria/e_stat" sql="SELECT area AS lg_code, value AS population FROM ..."
  layer='{"area": "city", "code": "lg_code", "color": "population", "label": "lg_code"}'></queria-map>
```

`layer` puts rows on the map by area code (`area` is `prefecture`, `city` or `small_area`, `code` is the column), by position (`lng` and `lat` columns) or by GeoJSON geometries (`geometry` is a column of GeoJSON text or objects, such as `ST_AsGeoJSON(geom)`). Geometries with lines are drawn as lines with a white casing; a polygon collected with a line in a `GeometryCollection` is drawn as its arrowhead. `color` colors by a column: numbers with a sign (some below zero, some above), unless a `palette` is set, from red through white at zero to blue, both sides to the same bound with the outer 2% taking the end colors; other numbers (also numbers written as text) from light to dark blue, on a log scale with the middle value in the legend when a few values are far larger than the rest, and lines from thin to thick; other values one color each in the order they first appear, with the values after the seventh gathered in gray as "Other". `scale` (`category`, `linear`, `log` or `diverging`) sets the coloring instead, `ends` puts words for the two ends under the legend (such as `["減少", "増加"]`), and `palette` (`blues`, `reds`, `greens`, `oranges`, `purples` or `grays`) the ramp. The legend (`"legend": false` hides it) is titled by `name` or else the column. `label` names a row on hover or tap, under `name`, and `popup` lists more columns to show there. Numbers on the legend and on hover follow the page's `lang`, or `locale`. In React, use `<DataMap sql={sql} layer={layer} />`; in JavaScript, `renderMap(el, layer, rows)`, which returns the MapLibre map once the rows are added, without waiting for the base map's tiles: listen to the layer `ROWS_LAYER` for clicks on the rows (a feature has the area `code`, or the `row` index for points and geometries). When there are rows but none can be placed (no area code matches a boundary, no row has a position), it throws a `MapPlacementError` naming the columns. `cooperativeGestures: true` (the `cooperative-gestures` attribute) keeps the wheel and one finger for scrolling the page, for maps inside a feed or a chat. The package links maplibre-gl's CSS unless the page already has it. The map height is the CSS variable `--queria-map-height` (400px by default).

To draw several layers on a map of your own, call `addMapLayers(map, [{ layer, rows }, ...], { below })` once its style has loaded. Areas go under lines and lines under points; a layer without `color` takes its own color. `below: { fill, point }` names your layers to put areas, and lines and points, under. Areas need the boundary sources of Queria's style (`boundarySource(area)`). It returns each layer's legend entry and `error` (why no row could be placed), the bounds of all the rows, `remove()`, and `textAt(point)`, the hover text of the rows under a point. `popups: false` shows no popup on hover or tap, for a map that opens popups of its own with that text. `index` keeps a layer's own color when others are hidden. `legendElement(layers, theme, { locale, corner })` draws their legend in the top left (or `bottom-left`) corner.

With a bundler, maps need `maplibre-gl`; install it only when you use maps. Charts need nothing more: their code is loaded on first use.

## Content Security Policy

Pages with a Content Security Policy, such as apps inside AI chats, must allow these sources. When one is missing, the error names it.

- `script-src`: `https://cdn.jsdelivr.net` (when loaded from jsDelivr) and `'wasm-unsafe-eval'`
- `worker-src`: `blob:`
- `connect-src`: `https://api.queria.io`, `https://data.queria.io` (the declared datasets), `https://assets.queria.io` (DuckDB WASM and maps), `https://extensions.duckdb.org`, `https://cdn.jsdelivr.net`
- `style-src`: `https://cdn.jsdelivr.net` (maplibre-gl's CSS, for maps)
- `img-src`: `data:` and `blob:` (for maps)

Where the page cannot reach these hosts at all, get the rows elsewhere (for example from Queria's MCP server) and draw them without SQL: `renderChart(el, spec, rows)`, `renderTable(el, rows)`, or `<queria-chart rows='[...]'>`. Declare the datasets the rows came from in `datasets` so their sources are shown.

## License

MIT
