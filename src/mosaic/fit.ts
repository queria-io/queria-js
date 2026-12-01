// Plot's margins are fixed numbers, so long tick labels (large numbers, names on a band axis) are cut at the edge of
// the figure. After a plot draws, widen the margin on the side its labels spill over and draw it once more.

type Box = { left: number; right: number };
type Margins = { left: number; right: number };

/** Tick labels of the y axes (and of a band of rows), whose width the margins have to hold */
const LABELS = '[aria-label="y-axis tick label"] text, [aria-label="fy-axis tick label"] text';

/** Room kept between a label and the edge of the figure */
const PAD = 4;

/** The margins that hold the labels, or null when the current ones do */
export const fittedMargins = (figure: Box, labels: readonly Box[], margins: Margins): Margins | null => {
  const left = Math.max(0, ...labels.map((l) => figure.left - l.left));
  const right = Math.max(0, ...labels.map((l) => l.right - figure.right));
  if (left === 0 && right === 0) return null;
  return {
    left: left > 0 ? Math.ceil(margins.left + left + PAD) : margins.left,
    right: right > 0 ? Math.ceil(margins.right + right + PAD) : margins.right,
  };
};

type MosaicPlot = {
  element: HTMLElement;
  render: () => Promise<void>;
  getAttribute: (name: string) => unknown;
  setAttribute: (name: string, value: unknown, options?: { silent: boolean }) => boolean;
  /** Resolved when the plot has drawn: Mosaic's queue waits for it before it gives the next client its rows */
  synch?: { resolve: () => void };
};

/** Show the error in the element in place of what it holds */
export const showError = (el: Element, error: unknown): void => {
  const message = document.createElement("p");
  message.className = "queria-error";
  message.style.cssText = "margin:0;white-space:pre-wrap";
  message.textContent = error instanceof Error ? error.message : String(error);
  el.replaceChildren(message);
};

/**
 * Make each plot under the element widen its margins to its labels whenever it draws. A plot that cannot draw its rows
 * (Plot throws on a channel it cannot read) shows the error in its place, instead of an empty figure.
 */
export const fitPlots = (root: Element, onError?: (error: unknown) => void): void => {
  root.querySelectorAll<HTMLElement & { value?: MosaicPlot }>("div.plot").forEach((el) => {
    const plot = el.value;
    if (!plot || typeof plot.render !== "function") return;
    const draw = plot.render.bind(plot);
    const render = async (): Promise<void> => {
      try {
        await draw();
      } catch (error) {
        showError(plot.element, error);
        // Mosaic resolves this only after a draw that succeeds. Left pending, the plots after this one never draw.
        plot.synch?.resolve();
        onError?.(error);
      }
    };
    plot.render = async () => {
      await render();
      const svg = plot.element.querySelector("svg");
      if (!svg?.isConnected) return;
      // The figure can be drawn narrower than its width (max-width: 100%): measure in the figure's own units
      const box = svg.getBoundingClientRect();
      const scale = box.width > 0 ? Number(svg.getAttribute("width") ?? box.width) / box.width : 1;
      const unit = (r: DOMRect): Box => ({ left: (r.left - box.left) * scale, right: (r.right - box.left) * scale });
      const labels = [...svg.querySelectorAll(LABELS)].map((t) => unit(t.getBoundingClientRect()));
      const fitted = fittedMargins(unit(box), labels, {
        left: Number(plot.getAttribute("marginLeft") ?? 40),
        right: Number(plot.getAttribute("marginRight") ?? 20),
      });
      if (!fitted) return;
      plot.setAttribute("marginLeft", fitted.left, { silent: true });
      plot.setAttribute("marginRight", fitted.right, { silent: true });
      await render();
    };
  });
};
