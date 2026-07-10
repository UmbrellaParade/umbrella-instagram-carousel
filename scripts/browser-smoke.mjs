import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";

const appUrl = process.env.APP_URL || "http://127.0.0.1:4173";
const port = Number(process.env.CDP_PORT || 9225);

const candidates = [
  process.env.CHROME_PATH,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/usr/bin/microsoft-edge"
].filter(Boolean);

const browserPath = candidates.find((candidate) => existsSync(candidate));

if (!browserPath) {
  console.log("Browser smoke skipped: Chrome or Edge was not found.");
  process.exit(0);
}

async function runSmoke() {
  const profileDir = mkdtempSync(join(tmpdir(), "umbrella-instagram-smoke-"));
  const browser = spawn(browserPath, [
    "--headless=new",
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profileDir}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-gpu",
    "about:blank"
  ], {
    detached: false,
    stdio: "ignore",
    windowsHide: true
  });

  const errors = [];

  try {
    await waitForCdp(port);
    const target = await fetchJson(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(appUrl)}`, { method: "PUT" });
    const client = await CdpClient.connect(target.webSocketDebuggerUrl);

    client.on("Runtime.exceptionThrown", (event) => {
      errors.push(event.exceptionDetails?.text || "Runtime exception");
    });
    client.on("Log.entryAdded", (event) => {
      if (event.entry?.level === "error") errors.push(event.entry.text || "Log error");
    });

    await client.send("Runtime.enable");
    await client.send("Log.enable");
    await client.send("Page.enable");
    await client.send("Page.navigate", { url: appUrl });
    await client.waitFor("Page.loadEventFired", 10000);

    const initial = await evaluate(client, syntheticImageTestSource());
    if (initial.slides < 4) {
      throw new Error(`Expected at least 4 slides, got ${initial.slides}`);
    }
  if (!initial.sourceMeta.includes("1200 x 2400")) {
    throw new Error(`Unexpected source metadata: ${initial.sourceMeta}`);
  }
  if (!initial.firstSlideMeta.includes("1080 x 608")) {
    throw new Error(`Expected landscape output for wide panels, got ${initial.firstSlideMeta}`);
  }
  if (!initial.trimChecked) {
    throw new Error("Expected whitespace trimming to be enabled by default.");
  }

    const withExtras = await evaluate(client, extrasTestSource());
    if (withExtras.slides < 6) {
      throw new Error(`Expected cover + 4 panels + CTA, got ${withExtras.slides}`);
    }
    if (withExtras.downloadButtons !== withExtras.slides) {
      throw new Error(`Expected one download button per slide, got ${withExtras.downloadButtons} buttons for ${withExtras.slides} slides`);
    }

    if (errors.length) {
      throw new Error(`Browser console errors: ${errors.join(" | ")}`);
    }

    console.log(`Browser smoke passed: ${initial.slides} panel slides, ${withExtras.slides} slides with cover/CTA.`);
    await client.close();
  } finally {
    browser.kill();
    await delay(500);
    try {
      rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 120 });
    } catch {
      console.warn(`Browser smoke cleanup skipped: ${profileDir}`);
    }
  }
}

async function waitForCdp(cdpPort) {
  const started = Date.now();
  while (Date.now() - started < 10000) {
    try {
      await fetchJson(`http://127.0.0.1:${cdpPort}/json/version`);
      return;
    } catch {
      await delay(120);
    }
  }
  throw new Error("Chrome DevTools endpoint did not start.");
}

function fetchJson(url, options = {}) {
  return fetch(url, options).then((response) => {
    if (!response.ok) throw new Error(`${response.status} ${response.statusText}: ${url}`);
    return response.json();
  });
}

function evaluate(client, expression) {
  return client.send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true
  }).then((result) => {
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.text || "Runtime.evaluate failed");
    }
    return result.result.value;
  });
}

function syntheticImageTestSource() {
  return `(${async () => {
    await new Promise((resolve) => setTimeout(resolve, 250));
    const canvas = document.createElement("canvas");
    canvas.width = 1200;
    canvas.height = 2400;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const colors = ["#d9f4ea", "#e8f1ff", "#fff7ed", "#ffe4e6"];
    for (let i = 0; i < 4; i++) {
      const y = i * 600 + 110;
      ctx.fillStyle = colors[i];
      ctx.fillRect(42, y, 1116, 380);
      ctx.strokeStyle = "#17202a";
      ctx.lineWidth = 10;
      ctx.strokeRect(42, y, 1116, 380);
      ctx.fillStyle = "#17202a";
      ctx.font = "900 160px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(i + 1), 600, y + 190);
    }
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    const file = new File([blob], "synthetic-vertical-4panel.png", { type: "image/png" });
    const input = document.querySelector("#imageInput");
    const transfer = new DataTransfer();
    transfer.items.add(file);
    input.files = transfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 1400));
    return {
      slides: document.querySelectorAll(".slide-card").length,
      sourceMeta: document.querySelector("#sourceMeta")?.textContent || "",
      slideCount: document.querySelector("#slideCount")?.textContent || "",
      projectCards: document.querySelectorAll(".project-card").length,
      firstSlide: document.querySelector(".slide-card h4")?.textContent || "",
      firstSlideMeta: document.querySelector(".slide-card p")?.textContent || "",
      trimChecked: document.querySelector("#trimWhitespace")?.checked || false
    };
  }})()`;
}

function extrasTestSource() {
  return `(${async () => {
    const cover = document.querySelector("#includeCover");
    const cta = document.querySelector("#includeCta");
    cover.checked = true;
    cta.checked = true;
    cover.dispatchEvent(new Event("input", { bubbles: true }));
    cta.dispatchEvent(new Event("input", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 1100));
    return {
      slides: document.querySelectorAll(".slide-card").length,
      slideCount: document.querySelector("#slideCount")?.textContent || "",
      downloadButtons: document.querySelectorAll("[data-download-slide]").length,
      firstSlide: document.querySelector(".slide-card h4")?.textContent || "",
      lastSlide: Array.from(document.querySelectorAll(".slide-card h4")).at(-1)?.textContent || ""
    };
  }})()`;
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

class CdpClient {
  constructor(socket) {
    this.socket = socket;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();

    socket.addEventListener("message", (message) => {
      const payload = JSON.parse(message.data);
      if (payload.id && this.pending.has(payload.id)) {
        const { resolve, reject } = this.pending.get(payload.id);
        this.pending.delete(payload.id);
        if (payload.error) reject(new Error(payload.error.message));
        else resolve(payload.result || {});
        return;
      }
      const callbacks = this.listeners.get(payload.method) || [];
      for (const callback of callbacks) callback(payload.params || {});
    });
  }

  static connect(url) {
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(url);
      socket.addEventListener("open", () => resolve(new CdpClient(socket)));
      socket.addEventListener("error", () => reject(new Error("WebSocket connection failed")));
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    this.socket.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
    });
  }

  on(method, callback) {
    const callbacks = this.listeners.get(method) || [];
    callbacks.push(callback);
    this.listeners.set(method, callbacks);
  }

  waitFor(method, timeoutMs) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${method}`)), timeoutMs);
      this.on(method, (params) => {
        clearTimeout(timer);
        resolve(params);
      });
    });
  }

  close() {
    this.socket.close();
  }
}

await runSmoke();
