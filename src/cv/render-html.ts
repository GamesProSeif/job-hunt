import fs from "node:fs";
import path from "node:path";
import { harvardDocument, harvardMarkup } from "./harvard";
import type { Cv } from "./schema";

const FONT_DIR = path.join(process.cwd(), "node_modules", "@fontsource", "carlito", "files");
/** Unicode ranges of the Carlito subsets we embed (from @fontsource/carlito). */
const SUBSETS = {
  latin: "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD",
  "latin-ext": "U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF",
};
const WEIGHTS = [400, 700];

let fontCss: string | undefined;

/** Carlito (metric-compatible with Calibri) inlined as data URIs, so rendering never depends on system fonts. */
export function carlitoFontCss(): string {
  fontCss ??= Object.entries(SUBSETS)
    .flatMap(([subset, range]) =>
      WEIGHTS.map((weight) => {
        const file = path.join(FONT_DIR, `carlito-${subset}-${weight}-normal.woff2`);
        const data = fs.readFileSync(file).toString("base64");
        return `@font-face{font-family:Carlito;font-style:normal;font-weight:${weight};font-display:block;src:url(data:font/woff2;base64,${data}) format("woff2");unicode-range:${range};}`;
      }),
    )
    .join("\n");
  return fontCss;
}

/** A standalone HTML document of the CV in the Harvard style: used for both the preview and the PDF. */
export function renderCvHtml(cv: Cv): string {
  return harvardDocument({ title: `${cv.header.name} – CV`, fontCss: carlitoFontCss(), body: harvardMarkup(cv) });
}
