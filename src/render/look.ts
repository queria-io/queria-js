// Queria's look shared by the documents and their images: colors for a light or dark page, and the page's font.
import { toneOf, type Tone } from "../mosaic-map/tone.js";

export { toneOf, type Tone };

/** Rows as objects */
export type Rows = readonly Record<string, unknown>[];

// base is the color of a single series; accent, the Queria purple, is kept for what the chart highlights.
export const TONES = {
  light: { fg: "#18181b", muted: "#6b6b76", border: "#e4e4e8", base: "#a1a1aa", accent: "#7846be" },
  dark: { fg: "#f4f4f5", muted: "#a1a1aa", border: "#2c2c31", base: "#71717a", accent: "#a985e6" },
} as const;

/** The page's font, unless it is the browser's default serif: pages that set no font get a sans-serif. */
export const fontOf = (family: string): string | undefined =>
  family === "" || /^("?times new roman"?|"?times"?|serif|-webkit-standard)$/i.test(family.split(",")[0].trim()) ? undefined : family;
