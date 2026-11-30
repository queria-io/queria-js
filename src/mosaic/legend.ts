// Mosaic lays a plot and its legends side by side in a row, so a legend takes its width from the figure. Queria draws
// the legends over a corner of the plotting area where no mark is drawn, so the figure keeps its width and height. A
// figure with no empty corner large enough gets its legends above it, at its left edge.

/** A rectangle in the page's pixels */
export type Rect = { left: number; top: number; right: number; bottom: number };
export type Point = { x: number; y: number };

/** Room kept between the legend and the edge of the plotting area */
const INSET = 4;
/** Distance between the points read along a line or an area */
const STEP = 4;

/** The corners a legend can take, in the order they are tried: legends are read from the top. */
export const CORNERS = ["top-right", "top-left", "bottom-right", "bottom-left"] as const;
export type Corner = (typeof CORNERS)[number];

/** The rectangle of a legend of the given size placed in a corner of the area */
export const cornerRect = (area: Rect, size: { width: number; height: number }, corner: Corner): Rect => {
  const left = corner.endsWith("left") ? area.left + INSET : area.right - INSET - size.width;
  const top = corner.startsWith("top") ? area.top + INSET : area.bottom - INSET - size.height;
  return { left, top, right: left + size.width, bottom: top + size.height };
};

const overlaps = (a: Rect, b: Rect): boolean => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const inside = (r: Rect, p: Point): boolean => p.x >= r.left && p.x <= r.right && p.y >= r.top && p.y <= r.bottom;

/**
 * The first corner of the area where a legend of the given size covers no mark, or null when it does not fit in the
 * area or covers marks in every corner.
 */
export const emptyCorner = (area: Rect, size: { width: number; height: number }, boxes: readonly Rect[], points: readonly Point[]): Corner | null => {
  if (size.width + INSET * 2 > area.right - area.left || size.height + INSET * 2 > area.bottom - area.top) return null;
  return CORNERS.find((c) => {
    const r = cornerRect(area, size, c);
    return !boxes.some((b) => overlaps(r, b)) && !points.some((p) => inside(r, p));
  }) ?? null;
};

/** Plot's marks, without the axes, the grid and the frame */
const MARKS = "g[aria-label]:not([aria-label*='axis']):not([aria-label*='grid']):not([aria-label='frame'])";

const rectOf = (r: DOMRect): Rect => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });

/** Where the marks of a figure are drawn: the boxes of its shapes and areas, and points along its lines */
const marksOf = (svg: SVGSVGElement): { boxes: Rect[]; points: Point[] } => {
  const boxes: Rect[] = [];
  const points: Point[] = [];
  svg.querySelectorAll<SVGGraphicsElement>(`${MARKS} *`).forEach((el) => {
    if (el instanceof SVGGElement) return;
    // A filled path (an area) covers its box; a line covers the points along it.
    if (el instanceof SVGPathElement && getComputedStyle(el).fill === "none") {
      const ctm = el.getScreenCTM();
      if (!ctm) return;
      const length = el.getTotalLength();
      for (let at = 0; at <= length; at += STEP) {
        const p = el.getPointAtLength(at).matrixTransform(ctm);
        points.push({ x: p.x, y: p.y });
      }
      return;
    }
    boxes.push(rectOf(el.getBoundingClientRect()));
  });
  return { boxes, points };
};

type MosaicPlot = {
  element: HTMLElement;
  render: () => Promise<void>;
  getAttribute: (name: string) => unknown;
  legends?: readonly { legend: { element: HTMLElement } }[];
};

/** Put the legends of a drawn plot over an empty corner of its plotting area, or above the figure. */
const placeLegends = (plot: MosaicPlot): void => {
  const svg = plot.element.querySelector<SVGSVGElement>(":scope > svg");
  const legends = (plot.legends ?? []).map(({ legend }) => legend.element).filter((el) => el.parentElement === plot.element);
  if (!svg?.isConnected || legends.length === 0) return;
  // The legends are measured stacked in a box as wide as the plotting area, outside the flow of the figure.
  const box = document.createElement("div");
  box.style.cssText = "position:absolute;display:flex;flex-direction:column;gap:2px;pointer-events:none";
  legends.forEach((el) => (el.style.pointerEvents = "auto"));
  box.append(...legends);
  plot.element.append(box);
  const figure = svg.getBoundingClientRect();
  const scale = Number(svg.getAttribute("width") ?? figure.width) / (figure.width || 1);
  const margin = (name: string, fallback: number): number => Number(plot.getAttribute(name) ?? fallback) / scale;
  const area: Rect = {
    left: figure.left + margin("marginLeft", 40),
    top: figure.top + margin("marginTop", 20),
    right: figure.right - margin("marginRight", 20),
    bottom: figure.bottom - margin("marginBottom", 30),
  };
  box.style.maxWidth = `${Math.max(0, area.right - area.left - INSET * 2)}px`;
  const size = box.getBoundingClientRect();
  const { boxes, points } = marksOf(svg);
  const corner = emptyCorner(area, size, boxes, points);
  if (corner === null) {
    box.style.cssText = "display:flex;flex-direction:column;gap:2px;order:-1";
    return;
  }
  const at = cornerRect(area, size, corner);
  const parent = plot.element.getBoundingClientRect();
  box.style.left = `${at.left - parent.left}px`;
  box.style.top = `${at.top - parent.top}px`;
};

/** Draw the legends of each plot under the element over an empty corner of the figure whenever it draws. */
export const placePlotLegends = (root: Element): void => {
  root.querySelectorAll<HTMLElement & { value?: MosaicPlot }>("div.plot").forEach((el) => {
    const plot = el.value;
    if (!plot || typeof plot.render !== "function") return;
    Object.assign(el.style, { position: "relative", flexDirection: "column", alignItems: "flex-start" });
    const render = plot.render.bind(plot);
    plot.render = async () => {
      await render();
      placeLegends(plot);
    };
  });
};
