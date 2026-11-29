import type { Answers } from "./connector.js";
export { NoAnswerError, queriaConnector, recordingConnector, replayConnector, type Answers, type Recorded } from "./connector.js";
export { renderDoc, renderSpec, ROW_HEIGHT, type Doc, type DocBlock, type Place, type RenderDocOptions, type RenderedDoc } from "./doc.js";
export { FORMATS, formatOf, type FormatName } from "./theme.js";
export type { ComputeData, ComputeFn, ComputeTable } from "./compute.js";
export { specPng, specSvg, type SpecImageOptions } from "./image.js";
export type { TableOptions } from "./table.js";

type TableModule = typeof import("./table.js");
// Mosaic's inputs and the Arrow writer load on first use, so pages that only run SQL do not load them.
/** Draw a table input on its own (see table.ts). Loads Mosaic on first use. */
export const drawTable = async (...args: Parameters<TableModule["drawTable"]>): Promise<ReturnType<TableModule["drawTable"]>> =>
  (await import("./table.js")).drawTable(...args);
/** The answers to a table input's first queries from rows at hand (see table.ts). Loads Mosaic on first use. */
export const tableAnswers = async (...args: Parameters<TableModule["tableAnswers"]>): Promise<Answers> =>
  (await import("./table.js")).tableAnswers(...args);
