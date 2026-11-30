// Mosaic lays a plot and its legends side by side in a row, so a legend takes its width from the figure, and a legend
// of long names leaves the figure small. Queria puts the legends above the figure, at its left edge: the figure keeps
// the width of its slot, and the legend is read before the marks it names.

type MosaicPlot = { legends?: readonly { legend: { element: HTMLElement } }[] };

/** Put the legends of each plot under the element above its figure. */
export const legendsAbove = (root: Element): void => {
  root.querySelectorAll<HTMLElement & { value?: MosaicPlot }>("div.plot").forEach((el) => {
    Object.assign(el.style, { flexDirection: "column", alignItems: "flex-start", gap: "4px" });
    el.value?.legends?.forEach(({ legend }) => {
      legend.element.style.order = "-1";
    });
  });
};
