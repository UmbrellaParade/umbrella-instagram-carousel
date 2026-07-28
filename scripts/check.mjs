import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const requiredFiles = [
  "index.html",
  "src/app.js",
  "src/styles.css",
  "src/zip.js",
  "docs/phase1-design.md"
];

for (const file of requiredFiles) {
  readFileSync(resolve(root, file), "utf8");
}

const html = readFileSync(resolve(root, "index.html"), "utf8");
const js = readFileSync(resolve(root, "src/app.js"), "utf8");
const zip = readFileSync(resolve(root, "src/zip.js"), "utf8");

const requiredIds = [
  "imageInput",
  "sourceCanvas",
  "splitCount",
  "readingOrder",
  "autoSplit",
  "slideGrid",
  "slideWarning",
  "downloadAll",
  "copyCaption",
  "captionCounter",
  "hashtagCounter",
  "exportBackup",
  "importBackup",
  "backupInput",
  "startupError"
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
  "openImageDb",
  "downloadAllSlides",
  "exportBackup",
  "importBackup",
  "copyCaptionToClipboard"
];

for (const name of requiredFunctions) {
  if (!js.includes(`function ${name}`) && !js.includes(`async function ${name}`)) {
    throw new Error(`Missing required function: ${name}`);
  }
}

for (const name of ["createZipBlob", "readZipEntries"]) {
  if (!zip.includes(`export function ${name}`) && !zip.includes(`export async function ${name}`)) {
    throw new Error(`Missing required zip export: ${name}`);
  }
  if (!js.includes(name)) {
    throw new Error(`app.js does not use ${name}`);
  }
}

// The badge helper repaints fillStyle, so it has to restore the caller's state
// or the remaining panel overlays are drawn opaque.
const badge = js.slice(js.indexOf("function drawSourceBadge"));
const badgeBody = badge.slice(0, badge.indexOf("\n}\n") + 3);
if (!badgeBody.includes("ctx.save()") || !badgeBody.includes("ctx.restore()")) {
  throw new Error("drawSourceBadge must save/restore the canvas state.");
}

console.log("Static check passed.");
