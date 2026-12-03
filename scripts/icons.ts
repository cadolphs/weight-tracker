// Rasterise the app icon (public/icon.svg) into the PNG sizes an installable
// PWA needs beside the SVG (ADR-016 US-2: Chrome's install check wants 192
// and 512 px rasters), plus a maskable 512 px variant whose mark sits inside
// the safe zone. The PNGs are committed; run this when icon.svg changes:
//   npm run icons
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Resvg } from "@resvg/resvg-js";

const PUBLIC = join(import.meta.dirname, "..", "public");
const source = readFileSync(join(PUBLIC, "icon.svg"), "utf8");

/** The same mark on a full-bleed background, scaled to the inner 80 % the
 * maskable spec keeps whatever shape the launcher cuts. */
const maskable = source
  .replace(/<svg([^>]*)>/, "<svg$1><rect width=\"100\" height=\"100\" fill=\"#111111\"/><g transform=\"translate(50 50) scale(0.8) translate(-50 -50)\">")
  .replace("</svg>", "</g></svg>");

function render(svg: string, size: number, file: string): void {
  const png = new Resvg(svg, { fitTo: { mode: "width", value: size }, font: { loadSystemFonts: true, defaultFontFamily: "sans-serif" } }).render().asPng();
  writeFileSync(join(PUBLIC, file), png);
  console.log(`${file}: ${size} px, ${png.length} bytes`);
}

render(source, 192, "icon-192.png");
render(source, 512, "icon-512.png");
render(maskable, 512, "icon-maskable-512.png");
