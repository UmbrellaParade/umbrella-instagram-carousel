import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const requiredFiles = [
  "index.html",
  "src/app.js",
  "src/styles.css",
  "docs/phase1-design.md"
];

for (const file of requiredFiles) {
  readFileSync(resolve(root, file), "utf8");
}

const html = readFileSync(resolve(root, "index.html"), "utf8");
const js = readFileSync(resolve(root, "src/app.js"), "utf8");

const requiredIds = [
  "imageInput",
  "sourceCanvas",
  "splitCount",
  "autoSplit",
  "slideGrid",
  "downloadAll"
];

for (const id of requiredIds) {
  if (!html.includes(`id="${id}"`)) {
    throw new Error(`Missing required UI id: ${id}`);
  }
}

const requiredFunctions = [
  "generateSlides",
  "createPanelRects",
  "drawSlideFromRect",
  "downloadBlob",
  "openImageDb"
];

for (const name of requiredFunctions) {
  if (!js.includes(`function ${name}`) && !js.includes(`async function ${name}`)) {
    throw new Error(`Missing required function: ${name}`);
  }
}

console.log("Static check passed.");
