// @vitest-environment jsdom
import { expect, it } from "vitest";
import { specSvg } from "./image.js";
import recorded from "./fixtures/land-prices.json";

// Recorded in a browser from queria/reinfolib: the plot is drawn from the answers, without DuckDB.
it("draws a plot from recorded answers", async () => {
  const svg = await specSvg(recorded.spec, { recorded: { versions: {}, answers: recorded.answers } });
  expect(svg).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="\d+"/);
  expect(svg).toContain("商業地");
  // ja-compact on the x axis
  expect(svg).toContain("200万");
});
