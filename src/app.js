import { createZipBlob, readZipEntries } from "./zip.js";

const STORAGE_KEY = "umbrellaInstagramCarousel.v1.projects";
const SELECTED_KEY = "umbrellaInstagramCarousel.v1.selectedProjectId";
const FILTER_KEY = "umbrellaInstagramCarousel.v1.statusFilter";
const DB_NAME = "umbrellaInstagramCarouselPhase1";
const DB_VERSION = 1;
const IMAGE_STORE = "images";
const BACKUP_FORMAT = "umbrella-instagram-carousel-backup/v1";

// Instagram limits that the export has to respect.
const MIN_SLIDES = 2;
const MAX_SLIDES = 20;
const MAX_CAPTION_LENGTH = 2200;
const MAX_HASHTAGS = 30;

const MIN_SPLIT = 2;
const MAX_SPLIT = 12;

const DEFAULT_READING_ORDER = "rtl-column";

const state = {
  db: null,
  projects: [],
  selectedId: null,
  statusFilter: "all",
  sourceImage: null,
  renderSource: null,
  sourceObjectUrl: "",
  slides: [],
  renderToken: 0
};

const $ = (id) => document.getElementById(id);
const $$ = (selector) => Array.from(document.querySelectorAll(selector));

const statusLabels = {
  unposted: "未投稿",
  waiting: "予約済み",
  posted: "投稿済み"
};

const presets = {
  landscape: { width: 1080, height: 608 },
  portrait: { width: 1080, height: 1350 },
  square: { width: 1080, height: 1080 }
};

document.addEventListener("DOMContentLoaded", () => {
  init().catch((error) => {
    console.error(error);
    showStartupError(error);
  });
});

function showStartupError(error) {
  const banner = $("startupError");
  if (!banner) return;
  banner.textContent = `起動に失敗しました: ${error?.message || error}。ブラウザーのプライベートモードではIndexedDBが使えないことがあります。`;
  banner.hidden = false;
}

async function init() {
  state.db = await openImageDb();
  state.projects = loadProjects();
  state.selectedId = localStorage.getItem(SELECTED_KEY) || state.projects[0]?.id || null;
  state.statusFilter = localStorage.getItem(FILTER_KEY) || "all";

  setTodayDefaults();
  bindEvents();
  renderAll();

  if (state.selectedId) {
    await selectProject(state.selectedId, { silent: true });
  } else {
    drawEmptySourceCanvas();
  }
}

function bindEvents() {
  $$(".nav-button").forEach((button) => {
    button.addEventListener("click", () => showView(button.dataset.view));
  });

  $("chooseImageTop").addEventListener("click", () => $("imageInput").click());
  $("dropZone").addEventListener("click", () => $("imageInput").click());
  $("dropZone").addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      $("imageInput").click();
    }
  });
  $("imageInput").addEventListener("change", (event) => {
    const file = event.target.files?.[0];
    if (file) handleImageFile(file);
    event.target.value = "";
  });

  for (const eventName of ["dragenter", "dragover"]) {
    $("dropZone").addEventListener(eventName, (event) => {
      event.preventDefault();
      $("dropZone").classList.add("dragover");
    });
  }
  for (const eventName of ["dragleave", "drop"]) {
    $("dropZone").addEventListener(eventName, (event) => {
      event.preventDefault();
      $("dropZone").classList.remove("dragover");
    });
  }
  $("dropZone").addEventListener("drop", (event) => {
    const file = Array.from(event.dataTransfer?.files || []).find((item) => item.type.startsWith("image/"));
    if (file) handleImageFile(file);
  });

  $("statusFilters").addEventListener("click", (event) => {
    const button = event.target.closest("button[data-status]");
    if (!button) return;
    state.statusFilter = button.dataset.status;
    localStorage.setItem(FILTER_KEY, state.statusFilter);
    renderProjectList();
    renderFilterButtons();
  });

  for (const id of ["characterSelect", "workDate", "projectTitle"]) {
    $(id).addEventListener("input", updateSelectedProjectFromFields);
  }

  $("autoSplit").addEventListener("click", () => {
    autoSplit();
  });

  for (const id of ["splitCount", "splitMode", "readingOrder", "outputPreset", "fitMode", "backgroundColor", "trimWhitespace", "includeCover", "includeCta", "ctaText"]) {
    $(id).addEventListener("input", () => {
      updateConfigFromControls();
      if (state.sourceImage) generateSlides();
    });
  }

  $("downloadAll").addEventListener("click", downloadAllSlides);
  $("captionText").addEventListener("input", updatePostDraft);
  $("hashtagText").addEventListener("input", updatePostDraft);
  $("copyCaption").addEventListener("click", copyCaptionToClipboard);
  $("markWaiting").addEventListener("click", () => updateSelectedStatus("waiting"));
  $("markPosted").addEventListener("click", () => updateSelectedStatus("posted"));
  $("exportBackup").addEventListener("click", exportBackup);
  $("importBackup").addEventListener("click", () => $("backupInput").click());
  $("backupInput").addEventListener("change", (event) => {
    const file = event.target.files?.[0];
    if (file) importBackup(file);
    event.target.value = "";
  });
  $("clearDone").addEventListener("click", () => {
    state.statusFilter = state.statusFilter === "posted" ? "all" : "posted";
    localStorage.setItem(FILTER_KEY, state.statusFilter);
    showView("select");
    renderProjectList();
    renderFilterButtons();
  });

  // Delegated so re-rendered lists never lose their handlers, and so the
  // dashboard shortcuts keep working when the project list renders empty.
  document.addEventListener("click", (event) => {
    const select = event.target.closest("[data-select-project]");
    if (select) {
      selectProject(select.dataset.selectProject);
      return;
    }
    const remove = event.target.closest("[data-delete-project]");
    if (remove) {
      deleteProject(remove.dataset.deleteProject);
      return;
    }
    const download = event.target.closest("[data-download-slide]");
    if (download) {
      const slide = state.slides.find((item) => item.index === Number(download.dataset.downloadSlide));
      if (slide) downloadBlob(slide.blob, slide.fileName);
    }
  });
}

function setTodayDefaults() {
  const today = new Date().toISOString().slice(0, 10);
  $("workDate").value = today;
  $("todayDate").textContent = today;
}

function showView(name) {
  $$(".nav-button").forEach((button) => button.classList.toggle("active", button.dataset.view === name));
  $$(".view").forEach((view) => view.classList.toggle("active", view.id === `view-${name}`));
}

function loadProjects() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveProjects() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state.projects));
}

function selectedProject() {
  return state.projects.find((project) => project.id === state.selectedId) || null;
}

function projectDefaults() {
  return {
    caption: "",
    hashtags: "#UmbrellaParade #4コマ漫画 #創作漫画",
    status: "unposted",
    slideCount: 0,
    splitConfig: null
  };
}

async function handleImageFile(file) {
  if (!file.type.startsWith("image/")) {
    toast("画像ファイルを選んでください。");
    return;
  }

  try {
    const dimensions = await readImageSize(file);
    const id = crypto.randomUUID();
    const title = file.name.replace(/\.[^.]+$/, "");
    const project = {
      ...projectDefaults(),
      id,
      title,
      fileName: file.name,
      character: $("characterSelect").value,
      date: $("workDate").value || new Date().toISOString().slice(0, 10),
      imageWidth: dimensions.width,
      imageHeight: dimensions.height,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    await putImageRecord({
      id,
      name: file.name,
      type: file.type,
      blob: file,
      width: dimensions.width,
      height: dimensions.height,
      updatedAt: project.updatedAt
    });

    state.projects.unshift(project);
    saveProjects();
    await selectProject(id);
    showView("carousel");
    await autoSplit({ silent: true });
    toast("画像を読み込みました。");
  } catch (error) {
    console.error(error);
    toast(`読み込みに失敗しました: ${error.message}`);
  }
}

async function selectProject(id, options = {}) {
  const project = state.projects.find((item) => item.id === id);
  if (!project) return;

  state.selectedId = id;
  localStorage.setItem(SELECTED_KEY, id);

  await loadSelectedProjectImage();
  populateFields(project);
  applyConfigToControls(project.splitConfig || createDefaultConfig(project));
  renderAll();

  if (state.sourceImage) {
    drawSourcePreview();
    if (project.splitConfig) {
      await generateSlides();
    } else {
      renderSlideGrid();
    }
  }

  if (!options.silent) toast("選択しました。");
}

async function loadSelectedProjectImage() {
  const project = selectedProject();
  if (!project) return;

  revokeSourceObjectUrl();
  state.sourceImage = null;
  state.renderSource = null;

  const record = await getImageRecord(project.id);
  if (!record?.blob) {
    $("sourceMeta").textContent = "画像データなし";
    $("imagePreview").innerHTML = "<span>画像データなし</span>";
    drawEmptySourceCanvas();
    return;
  }

  state.sourceObjectUrl = URL.createObjectURL(record.blob);
  state.sourceImage = await loadImage(state.sourceObjectUrl);
  state.renderSource = createRenderSource(state.sourceImage);
  $("sourceMeta").textContent = `${project.imageWidth} x ${project.imageHeight}`;
  $("imagePreview").innerHTML = "";
  const img = document.createElement("img");
  img.src = state.sourceObjectUrl;
  img.alt = project.title || project.fileName || "漫画画像";
  $("imagePreview").append(img);
}

function revokeSourceObjectUrl() {
  if (state.sourceObjectUrl) URL.revokeObjectURL(state.sourceObjectUrl);
  state.sourceObjectUrl = "";
}

function populateFields(project) {
  $("characterSelect").value = project.character || "ヴェル13世";
  $("workDate").value = project.date || new Date().toISOString().slice(0, 10);
  $("projectTitle").value = project.title || "";
  $("captionText").value = project.caption || "";
  $("hashtagText").value = project.hashtags || projectDefaults().hashtags;
  $("postResult").textContent = project.status === "posted" ? "投稿済みとして記録" : project.status === "waiting" ? "投稿待ちとして記録" : "Phase 1では未送信";
}

function updateSelectedProjectFromFields() {
  const project = selectedProject();
  if (!project) return;

  project.character = $("characterSelect").value;
  project.date = $("workDate").value;
  project.title = $("projectTitle").value.trim() || project.fileName?.replace(/\.[^.]+$/, "") || "instagram-carousel";
  project.updatedAt = new Date().toISOString();
  saveProjects();
  renderAll();
}

function updatePostDraft() {
  renderCaptionCounters();
  const project = selectedProject();
  if (!project) return;

  project.caption = $("captionText").value;
  project.hashtags = $("hashtagText").value;
  project.updatedAt = new Date().toISOString();
  saveProjects();
  renderProjectList();
}

function updateSelectedStatus(status) {
  const project = selectedProject();
  if (!project) {
    toast("漫画画像を選択してください。");
    return;
  }
  project.status = status;
  project.updatedAt = new Date().toISOString();
  saveProjects();
  populateFields(project);
  renderAll();
  toast(`${statusLabels[status]}にしました。`);
}

function createDefaultConfig(project = selectedProject()) {
  const mode = detectMode(project?.imageWidth || 1, project?.imageHeight || 1, Number($("splitCount").value || 4));
  return createConfig(mode, Number($("splitCount").value || 4));
}

function createConfig(mode, count) {
  const safeCount = clamp(Math.round(count || 4), MIN_SPLIT, MAX_SPLIT);
  const actualMode = mode === "auto" ? "vertical" : mode;

  const base = {
    mode: actualMode,
    count: safeCount,
    readingOrder: $("readingOrder").value || DEFAULT_READING_ORDER,
    outputPreset: $("outputPreset").value || "auto",
    manualOutputPreset: false,
    fitMode: $("fitMode").value,
    backgroundColor: $("backgroundColor").value,
    trimWhitespace: $("trimWhitespace").checked,
    includeCover: $("includeCover").checked,
    includeCta: $("includeCta").checked,
    ctaText: $("ctaText").value
  };

  if (actualMode === "grid") {
    const grid = gridShape(safeCount);
    return {
      ...base,
      rows: grid.rows,
      cols: grid.cols,
      rowCuts: equalCuts(grid.rows),
      colCuts: equalCuts(grid.cols)
    };
  }

  return { ...base, cuts: equalCuts(safeCount) };
}

async function autoSplit(options = {}) {
  const project = selectedProject();
  if (!project || !state.sourceImage) {
    toast("先に漫画画像を読み込んでください。");
    return;
  }

  const desiredCount = clamp(Number($("splitCount").value || 4), MIN_SPLIT, MAX_SPLIT);
  const selectedMode = $("splitMode").value;
  const mode = selectedMode === "auto" ? detectMode(project.imageWidth, project.imageHeight, desiredCount) : selectedMode;
  const config = createConfig(mode, desiredCount);
  refineConfigCuts(config, state.sourceImage);
  const rects = createPanelRects(config, state.sourceImage.naturalWidth, state.sourceImage.naturalHeight);
  config.outputPreset = "auto";
  config.autoOutputPreset = outputPresetForRects(rects);
  config.manualOutputPreset = false;

  project.splitConfig = config;
  project.updatedAt = new Date().toISOString();
  saveProjects();
  applyConfigToControls(config);
  drawSourcePreview();
  await generateSlides();

  if (!options.silent) toast(`${state.slides.length}枚のプレビューを作成しました。`);
}

function detectMode(width, height, count) {
  if (count !== 4) return height >= width ? "vertical" : "horizontal";
  const ratio = width / Math.max(1, height);
  if (ratio > 1.28) return "horizontal";
  if (ratio < 0.78) return "vertical";
  return "grid";
}

function refineConfigCuts(config, image) {
  const scanCanvas = document.createElement("canvas");
  const maxSide = 720;
  const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
  scanCanvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  scanCanvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const ctx = scanCanvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(image, 0, 0, scanCanvas.width, scanCanvas.height);

  if (config.mode === "vertical") {
    config.cuts = snapCutsToGutters(ctx, scanCanvas.width, scanCanvas.height, "y", config.cuts);
  } else if (config.mode === "horizontal") {
    config.cuts = snapCutsToGutters(ctx, scanCanvas.width, scanCanvas.height, "x", config.cuts);
  } else if (config.mode === "grid") {
    config.rowCuts = snapCutsToGutters(ctx, scanCanvas.width, scanCanvas.height, "y", config.rowCuts);
    config.colCuts = snapCutsToGutters(ctx, scanCanvas.width, scanCanvas.height, "x", config.colCuts);
  }
}

function snapCutsToGutters(ctx, width, height, axis, cuts) {
  if (!cuts.length) return cuts;
  const data = ctx.getImageData(0, 0, width, height).data;
  const scores = [];
  const lineCount = axis === "y" ? height : width;
  const crossCount = axis === "y" ? width : height;
  const step = Math.max(1, Math.floor(crossCount / 160));

  for (let i = 0; i < lineCount; i++) {
    let brightness = 0;
    let samples = 0;
    for (let j = 0; j < crossCount; j += step) {
      const x = axis === "y" ? j : i;
      const y = axis === "y" ? i : j;
      const idx = (y * width + x) * 4;
      brightness += (data[idx] + data[idx + 1] + data[idx + 2]) / 3;
      samples++;
    }
    scores[i] = brightness / Math.max(1, samples);
  }

  const refined = cuts.map((cut) => {
    const center = Math.round(cut * lineCount);
    const radius = Math.max(6, Math.round(lineCount * 0.055));
    let best = center;
    let bestScore = -Infinity;
    for (let i = Math.max(1, center - radius); i < Math.min(lineCount - 1, center + radius); i++) {
      const score = scores[i] - Math.abs(i - center) * 0.18;
      if (score > bestScore) {
        bestScore = score;
        best = i;
      }
    }
    return best / lineCount;
  });

  return normalizeCuts(refined);
}

function applyConfigToControls(config) {
  if (!config) return;
  $("splitCount").value = String(config.count || 4);
  $("splitMode").value = config.mode || "vertical";
  $("readingOrder").value = config.readingOrder || DEFAULT_READING_ORDER;
  $("outputPreset").value = config.outputPreset || "auto";
  $("fitMode").value = config.fitMode || "contain";
  $("backgroundColor").value = config.backgroundColor || "#f8fafc";
  $("trimWhitespace").checked = config.trimWhitespace !== false;
  $("includeCover").checked = !!config.includeCover;
  $("includeCta").checked = !!config.includeCta;
  $("ctaText").value = config.ctaText || "保存してあとで読む";
  renderBoundaryControls(config);
}

function updateConfigFromControls() {
  const project = selectedProject();
  if (!project) return;

  const existing = project.splitConfig;
  const mode = $("splitMode").value === "auto"
    ? detectMode(project.imageWidth, project.imageHeight, Number($("splitCount").value || 4))
    : $("splitMode").value;
  let next = existing && existing.mode === mode && existing.count === Number($("splitCount").value || 4)
    ? { ...existing }
    : createConfig(mode, Number($("splitCount").value || 4));

  next.readingOrder = $("readingOrder").value || DEFAULT_READING_ORDER;
  next.outputPreset = $("outputPreset").value || "auto";
  next.autoOutputPreset = null;
  next.manualOutputPreset = next.outputPreset !== "auto";
  next.fitMode = $("fitMode").value;
  next.backgroundColor = $("backgroundColor").value;
  next.trimWhitespace = $("trimWhitespace").checked;
  next.includeCover = $("includeCover").checked;
  next.includeCta = $("includeCta").checked;
  next.ctaText = $("ctaText").value;

  project.splitConfig = next;
  project.updatedAt = new Date().toISOString();
  saveProjects();
  renderBoundaryControls(next);
  drawSourcePreview();
}

function renderBoundaryControls(config) {
  const root = $("boundaryControls");
  root.innerHTML = "";
  if (!config) return;

  const makeSlider = (label, value, onInput) => {
    const wrap = document.createElement("div");
    wrap.className = "boundary-control";
    const text = document.createElement("label");
    const valueText = document.createElement("span");
    valueText.textContent = `${Math.round(value * 100)}%`;
    text.append(label, valueText);
    const input = document.createElement("input");
    input.type = "range";
    input.min = "5";
    input.max = "95";
    input.step = "0.5";
    input.value = String(Math.round(value * 1000) / 10);
    input.addEventListener("input", () => {
      const next = Number(input.value) / 100;
      valueText.textContent = `${Math.round(next * 100)}%`;
      onInput(next);
    });
    wrap.append(text, input);
    root.append(wrap);
  };

  if (config.mode === "vertical" || config.mode === "horizontal") {
    config.cuts.forEach((cut, index) => {
      makeSlider(`境界線 ${index + 1}`, cut, (next) => {
        config.cuts[index] = next;
        config.cuts = normalizeCuts(config.cuts);
        updateSelectedConfig(config);
      });
    });
  } else if (config.mode === "grid") {
    config.rowCuts.forEach((cut, index) => {
      makeSlider(`横境界 ${index + 1}`, cut, (next) => {
        config.rowCuts[index] = next;
        config.rowCuts = normalizeCuts(config.rowCuts);
        updateSelectedConfig(config);
      });
    });
    config.colCuts.forEach((cut, index) => {
      makeSlider(`縦境界 ${index + 1}`, cut, (next) => {
        config.colCuts[index] = next;
        config.colCuts = normalizeCuts(config.colCuts);
        updateSelectedConfig(config);
      });
    });
  }
}

function updateSelectedConfig(config) {
  const project = selectedProject();
  if (!project) return;
  project.splitConfig = structuredClone(config);
  project.updatedAt = new Date().toISOString();
  saveProjects();
  drawSourcePreview();
  generateSlides();
}

function drawSourcePreview() {
  const canvas = $("sourceCanvas");
  const ctx = canvas.getContext("2d");
  const image = state.renderSource || state.sourceImage;
  const project = selectedProject();
  if (!image || !project) {
    drawEmptySourceCanvas();
    return;
  }

  const maxWidth = 1100;
  const maxHeight = 820;
  const width = sourceWidth(image);
  const height = sourceHeight(image);
  const scale = Math.min(maxWidth / width, maxHeight / height, 1);
  canvas.width = Math.max(320, Math.round(width * scale));
  canvas.height = Math.max(240, Math.round(height * scale));
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#eef2f5";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);

  const rects = createPanelRects(project.splitConfig || createDefaultConfig(project), width, height);
  ctx.save();
  ctx.scale(canvas.width / width, canvas.height / height);
  ctx.lineWidth = Math.max(3, width / canvas.width * 2);
  ctx.strokeStyle = "#06b6d4";
  ctx.fillStyle = "rgba(6, 182, 212, 0.14)";
  rects.forEach((rect, index) => {
    ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
    ctx.strokeRect(rect.x, rect.y, rect.width, rect.height);
    drawSourceBadge(ctx, rect, index + 1, width / canvas.width);
  });
  ctx.restore();

  $("boundaryModeLabel").textContent = `${modeLabel((project.splitConfig || {}).mode)} / ${rects.length}分割`;
}

function drawSourceBadge(ctx, rect, number, scale) {
  const size = Math.max(32 * scale, Math.min(rect.width, rect.height) * 0.16);
  const x = rect.x + Math.max(10 * scale, rect.width * 0.025);
  const y = rect.y + Math.max(10 * scale, rect.height * 0.025);
  // Without save/restore the badge colours leak back into the caller and the
  // remaining panel overlays get painted opaque white.
  ctx.save();
  ctx.fillStyle = "rgba(23, 32, 42, 0.82)";
  roundRect(ctx, x, y, size, size, size * 0.24);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.font = `${Math.max(18 * scale, size * 0.52)}px system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(number), x + size / 2, y + size / 2);
  ctx.restore();
}

function drawEmptySourceCanvas() {
  const canvas = $("sourceCanvas");
  const ctx = canvas.getContext("2d");
  canvas.width = 960;
  canvas.height = 720;
  ctx.fillStyle = "#eef2f5";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#64748b";
  ctx.font = "28px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("画像未選択", canvas.width / 2, canvas.height / 2);
}

async function generateSlides() {
  const project = selectedProject();
  const image = state.renderSource || state.sourceImage;
  if (!project || !image) return;

  const token = ++state.renderToken;
  const config = project.splitConfig || createDefaultConfig(project);
  const rects = createPanelRects(config, sourceWidth(image), sourceHeight(image));
  const drawRects = config.trimWhitespace === false ? rects : rects.map((rect) => trimRectToContent(image, rect));
  const outputPreset = resolveOutputPreset(config, drawRects);
  const output = presets[outputPreset] || presets.portrait;
  config.autoOutputPreset = outputPreset;
  const nextSlides = [];

  if (config.includeCover) {
    const cover = await canvasToSlideBlob(drawCoverSlide(project, image, config, output), nextSlides.length + 1, "cover", project);
    nextSlides.push(cover);
  }

  for (let index = 0; index < drawRects.length; index++) {
    const canvas = drawSlideFromRect(image, drawRects[index], config, output);
    const slide = await canvasToSlideBlob(canvas, nextSlides.length + 1, `panel-${index + 1}`, project);
    nextSlides.push(slide);
  }

  if (config.includeCta) {
    const cta = await canvasToSlideBlob(drawCtaSlide(project, config, output), nextSlides.length + 1, "cta", project);
    nextSlides.push(cta);
  }

  if (token !== state.renderToken) {
    nextSlides.forEach((slide) => URL.revokeObjectURL(slide.url));
    return;
  }

  state.slides.forEach((slide) => URL.revokeObjectURL(slide.url));
  state.slides = nextSlides;
  project.slideCount = nextSlides.length;
  project.updatedAt = new Date().toISOString();
  saveProjects();
  renderAll();
}

function createPanelRects(config, width, height) {
  if (!config) return [];
  const order = config.readingOrder || DEFAULT_READING_ORDER;
  const rightToLeft = order !== "ltr-row";

  if (config.mode === "horizontal") {
    const points = [0, ...normalizeCuts(config.cuts || equalCuts(config.count)), 1];
    const rects = points.slice(0, -1).map((start, index) => ({
      x: Math.round(start * width),
      y: 0,
      width: Math.round((points[index + 1] - start) * width),
      height
    }));
    return rightToLeft ? rects.reverse() : rects;
  }

  if (config.mode === "grid") {
    const rowPoints = [0, ...normalizeCuts(config.rowCuts || equalCuts(config.rows || 2)), 1];
    const colPoints = [0, ...normalizeCuts(config.colCuts || equalCuts(config.cols || 2)), 1];
    const rowCount = rowPoints.length - 1;
    const colCount = colPoints.length - 1;

    const cellAt = (row, col) => ({
      x: Math.round(colPoints[col] * width),
      y: Math.round(rowPoints[row] * height),
      width: Math.round((colPoints[col + 1] - colPoints[col]) * width),
      height: Math.round((rowPoints[row + 1] - rowPoints[row]) * height)
    });
    const colAt = (index) => (rightToLeft ? colCount - 1 - index : index);

    const rects = [];
    if (order === "rtl-column") {
      // A 4-koma strip folded into columns: read one column top to bottom,
      // then move to the next column leftwards.
      for (let col = 0; col < colCount; col++) {
        for (let row = 0; row < rowCount; row++) rects.push(cellAt(row, colAt(col)));
      }
    } else {
      for (let row = 0; row < rowCount; row++) {
        for (let col = 0; col < colCount; col++) rects.push(cellAt(row, colAt(col)));
      }
    }
    return rects.slice(0, config.count);
  }

  const points = [0, ...normalizeCuts(config.cuts || equalCuts(config.count)), 1];
  return points.slice(0, -1).map((start, index) => ({
    x: 0,
    y: Math.round(start * height),
    width,
    height: Math.round((points[index + 1] - start) * height)
  }));
}

function trimRectToContent(image, rect) {
  const scanMax = 520;
  const scale = Math.min(1, scanMax / Math.max(rect.width, rect.height));
  const scanWidth = Math.max(1, Math.round(rect.width * scale));
  const scanHeight = Math.max(1, Math.round(rect.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = scanWidth;
  canvas.height = scanHeight;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(image, rect.x, rect.y, rect.width, rect.height, 0, 0, scanWidth, scanHeight);

  const data = ctx.getImageData(0, 0, scanWidth, scanHeight).data;
  let minX = scanWidth;
  let minY = scanHeight;
  let maxX = -1;
  let maxY = -1;
  let contentPixels = 0;

  for (let y = 0; y < scanHeight; y++) {
    for (let x = 0; x < scanWidth; x++) {
      const idx = (y * scanWidth + x) * 4;
      if (!pixelLooksLikeContent(data[idx], data[idx + 1], data[idx + 2], data[idx + 3])) continue;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
      contentPixels++;
    }
  }

  const area = scanWidth * scanHeight;
  if (contentPixels < area * 0.004 || maxX < minX || maxY < minY) return rect;

  const pad = Math.max(8, Math.round(Math.min(scanWidth, scanHeight) * 0.035));
  minX = Math.max(0, minX - pad);
  minY = Math.max(0, minY - pad);
  maxX = Math.min(scanWidth - 1, maxX + pad);
  maxY = Math.min(scanHeight - 1, maxY + pad);

  const trimmed = {
    x: Math.round(rect.x + minX / scale),
    y: Math.round(rect.y + minY / scale),
    width: Math.round((maxX - minX + 1) / scale),
    height: Math.round((maxY - minY + 1) / scale)
  };

  if (trimmed.width < rect.width * 0.18 || trimmed.height < rect.height * 0.08) return rect;
  if (trimmed.width >= rect.width * 0.97 && trimmed.height >= rect.height * 0.97) return rect;
  return clampRect(trimmed, rect);
}

function pixelLooksLikeContent(r, g, b, a) {
  if (a < 20) return false;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const brightness = (r + g + b) / 3;
  const saturation = max - min;
  return brightness < 242 || saturation > 18;
}

function clampRect(trimmed, bounds) {
  const x = clamp(trimmed.x, bounds.x, bounds.x + bounds.width - 1);
  const y = clamp(trimmed.y, bounds.y, bounds.y + bounds.height - 1);
  const right = clamp(trimmed.x + trimmed.width, x + 1, bounds.x + bounds.width);
  const bottom = clamp(trimmed.y + trimmed.height, y + 1, bounds.y + bounds.height);
  return {
    x,
    y,
    width: right - x,
    height: bottom - y
  };
}

function drawSlideFromRect(image, rect, config, output) {
  const canvas = document.createElement("canvas");
  canvas.width = output.width;
  canvas.height = output.height;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = config.backgroundColor || "#f8fafc";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const padding = Math.round(output.width * 0.055);
  const target = fitRect(rect.width, rect.height, canvas.width - padding * 2, canvas.height - padding * 2, config.fitMode || "contain");
  const dx = Math.round((canvas.width - target.width) / 2);
  const dy = Math.round((canvas.height - target.height) / 2);

  ctx.save();
  roundRect(ctx, dx, dy, target.width, target.height, 28);
  ctx.clip();
  ctx.drawImage(image, rect.x, rect.y, rect.width, rect.height, dx, dy, target.width, target.height);
  ctx.restore();

  ctx.strokeStyle = "rgba(15, 23, 42, 0.12)";
  ctx.lineWidth = 3;
  roundRect(ctx, dx, dy, target.width, target.height, 28);
  ctx.stroke();
  return canvas;
}

function drawCoverSlide(project, image, config, output) {
  const canvas = document.createElement("canvas");
  canvas.width = output.width;
  canvas.height = output.height;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = config.backgroundColor || "#f8fafc";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const topHeight = Math.round(canvas.height * 0.56);
  const imageFit = fitRect(sourceWidth(image), sourceHeight(image), canvas.width, topHeight, "cover");
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, canvas.width, topHeight);
  ctx.clip();
  ctx.drawImage(image, 0, 0, sourceWidth(image), sourceHeight(image), (canvas.width - imageFit.width) / 2, (topHeight - imageFit.height) / 2, imageFit.width, imageFit.height);
  ctx.fillStyle = "rgba(10, 20, 30, 0.20)";
  ctx.fillRect(0, 0, canvas.width, topHeight);
  ctx.restore();

  ctx.fillStyle = "#17202a";
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.font = "700 38px system-ui, sans-serif";
  ctx.fillText(project.character || "Umbrella Parade", 72, topHeight + 58);
  ctx.font = "900 76px system-ui, sans-serif";
  drawWrappedText(ctx, project.title || "Instagram Carousel", 72, topHeight + 118, canvas.width - 144, 88, 3);
  ctx.font = "700 34px system-ui, sans-serif";
  ctx.fillStyle = "#047857";
  ctx.fillText(project.date || "", 72, canvas.height - 98);
  return canvas;
}

function drawCtaSlide(project, config, output) {
  const canvas = document.createElement("canvas");
  canvas.width = output.width;
  canvas.height = output.height;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = config.backgroundColor || "#f8fafc";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = "#d9f4ea";
  roundRect(ctx, 72, 96, canvas.width - 144, canvas.height - 192, 32);
  ctx.fill();

  ctx.fillStyle = "#047857";
  ctx.font = "900 70px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  drawCenteredLines(ctx, config.ctaText || "保存してあとで読む", canvas.width / 2, canvas.height / 2 - 40, canvas.width - 220, 82);

  ctx.fillStyle = "#17202a";
  ctx.font = "700 34px system-ui, sans-serif";
  ctx.fillText(project.character || "Umbrella Parade", canvas.width / 2, canvas.height - 170);
  return canvas;
}

async function canvasToSlideBlob(canvas, index, label, project) {
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png", 0.96));
  const url = URL.createObjectURL(blob);
  const fileName = `${safeFileName(project.title || "instagram-carousel")}_${String(index).padStart(2, "0")}_${label}.png`;
  return {
    index,
    label,
    width: canvas.width,
    height: canvas.height,
    blob,
    url,
    fileName
  };
}

function renderAll() {
  renderMetrics();
  renderProjectList();
  renderFilterButtons();
  renderSlideGrid();
  renderPostPreview();
}

function renderMetrics() {
  const today = new Date().toISOString().slice(0, 10);
  const visible = state.projects;
  $("metricToday").textContent = String(visible.filter((project) => project.date === today && project.status !== "posted").length);
  $("metricUncreated").textContent = String(visible.filter((project) => !project.slideCount).length);
  $("metricWaiting").textContent = String(visible.filter((project) => project.status === "waiting").length);
  $("metricPosted").textContent = String(visible.filter((project) => project.status === "posted").length);

  const todays = visible.filter((project) => project.date === today && project.status !== "posted").slice(0, 6);
  $("todayList").innerHTML = todays.length
    ? todays.map((project) => compactItemHtml(project)).join("")
    : `<div class="empty">今日の候補はありません。</div>`;
}

function compactItemHtml(project) {
  return `
    <button class="compact-item" type="button" data-select-project="${project.id}">
      <span>
        <strong>${escapeHtml(project.title || project.fileName || "無題")}</strong>
        <p>${escapeHtml(project.character || "")} / ${statusLabels[project.status] || "未投稿"} / ${project.slideCount || 0}枚</p>
      </span>
      <span>${escapeHtml(project.date || "")}</span>
    </button>
  `;
}

function renderProjectList() {
  const list = $("projectList");
  const filtered = state.projects.filter((project) => state.statusFilter === "all" || project.status === state.statusFilter);
  $("projectCount").textContent = `${filtered.length}件`;

  if (!filtered.length) {
    list.innerHTML = `<div class="empty">対象の漫画はありません。</div>`;
    return;
  }

  list.innerHTML = filtered.map((project) => `
    <article class="project-card ${project.id === state.selectedId ? "active" : ""}">
      <span class="status-chip ${project.status}">${statusLabels[project.status] || "未投稿"}</span>
      <h4>${escapeHtml(project.title || project.fileName || "無題")}</h4>
      <div class="project-meta">
        <span>${escapeHtml(project.character || "")}</span>
        <span>${escapeHtml(project.date || "")}</span>
        <span>${project.imageWidth || 0} x ${project.imageHeight || 0}</span>
        <span>${project.slideCount || 0}枚</span>
      </div>
      <div class="project-actions">
        <button type="button" data-select-project="${project.id}">選択</button>
        <button type="button" data-delete-project="${project.id}">削除</button>
      </div>
    </article>
  `).join("");
}

function renderFilterButtons() {
  $$("#statusFilters button").forEach((button) => {
    button.classList.toggle("active", button.dataset.status === state.statusFilter);
  });
}

function renderSlideGrid() {
  $("slideCount").textContent = `${state.slides.length}枚`;
  renderSlideWarning();
  const grid = $("slideGrid");
  if (!state.slides.length) {
    grid.innerHTML = `<div class="empty">分割プレビューはまだありません。</div>`;
    return;
  }

  grid.innerHTML = state.slides.map((slide) => `
    <article class="slide-card">
        <div class="slide-frame" style="aspect-ratio: ${slide.width} / ${slide.height}">
        <img src="${slide.url}" alt="${slide.index}枚目">
        <span class="slide-index">${slide.index}枚目</span>
      </div>
      <h4>${slideTitle(slide)}</h4>
      <p>${slide.width} x ${slide.height} / ${escapeHtml(slide.fileName)}</p>
      <button type="button" data-download-slide="${slide.index}">ダウンロード</button>
    </article>
  `).join("");
}

function renderSlideWarning() {
  const warning = $("slideWarning");
  const count = state.slides.length;
  if (!count) {
    warning.hidden = true;
    return;
  }
  if (count > MAX_SLIDES) {
    warning.hidden = false;
    warning.className = "inline-warning error";
    warning.textContent = `Instagramのカルーセルは最大${MAX_SLIDES}枚です。現在${count}枚なので${count - MAX_SLIDES}枚減らしてください。`;
    return;
  }
  if (count < MIN_SLIDES) {
    warning.hidden = false;
    warning.className = "inline-warning error";
    warning.textContent = `カルーセル投稿には${MIN_SLIDES}枚以上必要です。`;
    return;
  }
  warning.hidden = true;
}

function renderPostPreview() {
  const root = $("postPreview");
  root.innerHTML = state.slides.slice(0, 8).map((slide) => `<img src="${slide.url}" alt="${slide.index}枚目" style="aspect-ratio: ${slide.width} / ${slide.height}">`).join("");
  renderCaptionCounters();
}

function captionPayload() {
  const caption = $("captionText").value.trim();
  const hashtags = $("hashtagText").value.trim();
  return [caption, hashtags].filter(Boolean).join("\n\n");
}

function countHashtags(text) {
  return (String(text).match(/#[^\s#]+/g) || []).length;
}

function renderCaptionCounters() {
  const payload = captionPayload();
  // Instagram counts the hashtag block as part of the same caption field.
  const length = Array.from(payload).length;
  const tags = countHashtags($("hashtagText").value);

  const captionMeter = $("captionCounter");
  captionMeter.textContent = `${length} / ${MAX_CAPTION_LENGTH}文字`;
  captionMeter.classList.toggle("over", length > MAX_CAPTION_LENGTH);

  const hashtagMeter = $("hashtagCounter");
  hashtagMeter.textContent = `${tags} / ${MAX_HASHTAGS}個`;
  hashtagMeter.classList.toggle("over", tags > MAX_HASHTAGS);
}

async function copyCaptionToClipboard() {
  const payload = captionPayload();
  if (!payload) {
    toast("コピーする投稿文がありません。");
    return;
  }
  try {
    await navigator.clipboard.writeText(payload);
    toast("投稿文とハッシュタグをコピーしました。");
  } catch {
    // Clipboard access is blocked on insecure origins and in some browsers.
    $("captionText").focus();
    $("captionText").select();
    toast("コピーできませんでした。手動でコピーしてください。");
  }
}

async function deleteProject(id) {
  const project = state.projects.find((item) => item.id === id);
  if (!project) return;
  if (!confirm(`「${project.title || project.fileName || "無題"}」を削除します。よろしいですか？`)) return;

  await deleteImageRecord(id);
  state.projects = state.projects.filter((item) => item.id !== id);
  if (state.selectedId === id) {
    state.selectedId = state.projects[0]?.id || null;
    localStorage.setItem(SELECTED_KEY, state.selectedId || "");
    state.slides.forEach((slide) => URL.revokeObjectURL(slide.url));
    state.slides = [];
    revokeSourceObjectUrl();
    state.sourceImage = null;
    state.renderSource = null;
  }
  saveProjects();
  renderAll();
  if (state.selectedId) await selectProject(state.selectedId, { silent: true });
  else drawEmptySourceCanvas();
  toast("削除しました。");
}

// One ZIP instead of N sequential clicks: browsers block repeated automatic
// downloads, and a single archive keeps the carousel order in the file names.
async function downloadAllSlides() {
  if (!state.slides.length) {
    toast("ダウンロードできる画像がありません。");
    return;
  }

  try {
    const entries = await Promise.all(state.slides.map(async (slide) => ({
      name: slide.fileName,
      data: new Uint8Array(await slide.blob.arrayBuffer())
    })));
    const project = selectedProject();
    const zipName = `${safeFileName(project?.title || "instagram-carousel")}_carousel.zip`;
    downloadBlob(createZipBlob(entries), zipName);
    toast(`${state.slides.length}枚をZIPにまとめました。`);
  } catch (error) {
    console.error(error);
    toast(`ZIPの作成に失敗しました: ${error.message}`);
  }
}

async function exportBackup() {
  if (!state.projects.length) {
    toast("バックアップする漫画がありません。");
    return;
  }

  try {
    const entries = [];
    const manifest = {
      format: BACKUP_FORMAT,
      exportedAt: new Date().toISOString(),
      projects: state.projects
    };

    for (const project of state.projects) {
      const record = await getImageRecord(project.id);
      if (!record?.blob) continue;
      const name = `images/${project.id}${imageExtension(record.type || record.blob.type)}`;
      entries.push({ name, data: new Uint8Array(await record.blob.arrayBuffer()) });
      manifest.projects = manifest.projects.map((item) => (
        item.id === project.id ? { ...item, imageFile: name, imageType: record.type || record.blob.type } : item
      ));
    }

    entries.unshift({ name: "projects.json", data: JSON.stringify(manifest, null, 2) });
    const stamp = new Date().toISOString().slice(0, 10);
    downloadBlob(createZipBlob(entries), `umbrella-instagram-carousel-backup_${stamp}.zip`);
    toast(`${state.projects.length}件をバックアップしました。`);
  } catch (error) {
    console.error(error);
    toast(`バックアップに失敗しました: ${error.message}`);
  }
}

async function importBackup(file) {
  try {
    const entries = await readZipEntries(file);
    const manifestEntry = entries.find((entry) => entry.name === "projects.json");
    if (!manifestEntry) throw new Error("projects.json が見つかりません。");

    const manifest = JSON.parse(new TextDecoder().decode(manifestEntry.data));
    if (manifest.format !== BACKUP_FORMAT) throw new Error("対応していないバックアップ形式です。");
    if (!Array.isArray(manifest.projects)) throw new Error("projects.json の内容が不正です。");

    const byName = new Map(entries.map((entry) => [entry.name, entry.data]));
    const existing = new Set(state.projects.map((project) => project.id));
    let restored = 0;

    for (const incoming of manifest.projects) {
      if (!incoming?.id || existing.has(incoming.id)) continue;
      const { imageFile, imageType, ...project } = incoming;
      const data = imageFile ? byName.get(imageFile) : null;
      if (data) {
        await putImageRecord({
          id: project.id,
          name: project.fileName || `${project.id}.png`,
          type: imageType || "image/png",
          blob: new Blob([data], { type: imageType || "image/png" }),
          width: project.imageWidth,
          height: project.imageHeight,
          updatedAt: project.updatedAt || new Date().toISOString()
        });
      }
      state.projects.push(project);
      existing.add(project.id);
      restored++;
    }

    if (!restored) {
      toast("追加された漫画はありません（すべて登録済みです）。");
      return;
    }

    state.projects.sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")));
    saveProjects();
    renderAll();
    toast(`${restored}件を復元しました。`);
  } catch (error) {
    console.error(error);
    toast(`復元に失敗しました: ${error.message}`);
  }
}

function imageExtension(type) {
  if (type === "image/jpeg") return ".jpg";
  if (type === "image/webp") return ".webp";
  if (type === "image/gif") return ".gif";
  return ".png";
}

function downloadBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function openImageDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(IMAGE_STORE)) {
        db.createObjectStore(IMAGE_STORE, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function txStore(mode = "readonly") {
  return state.db.transaction(IMAGE_STORE, mode).objectStore(IMAGE_STORE);
}

function putImageRecord(record) {
  return new Promise((resolve, reject) => {
    const request = txStore("readwrite").put(record);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

function getImageRecord(id) {
  return new Promise((resolve, reject) => {
    const request = txStore().get(id);
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error);
  });
}

function deleteImageRecord(id) {
  return new Promise((resolve, reject) => {
    const request = txStore("readwrite").delete(id);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

function readImageSize(file) {
  const url = URL.createObjectURL(file);
  return loadImage(url)
    .then((image) => ({ width: image.naturalWidth, height: image.naturalHeight }))
    .finally(() => URL.revokeObjectURL(url));
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("画像を読み込めませんでした。"));
    image.src = src;
  });
}

function createRenderSource(image) {
  const width = image.naturalWidth;
  const height = image.naturalHeight;
  const maxSide = 3200;
  const scale = Math.min(1, maxSide / Math.max(width, height));
  if (scale >= 1) return image;

  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function sourceWidth(source) {
  return source.naturalWidth || source.width || 1;
}

function sourceHeight(source) {
  return source.naturalHeight || source.height || 1;
}

function equalCuts(count) {
  const safeCount = Math.max(1, Number(count) || 1);
  return Array.from({ length: Math.max(0, safeCount - 1) }, (_, index) => (index + 1) / safeCount);
}

function normalizeCuts(cuts) {
  const minGap = 0.035;
  const sorted = cuts.map(Number).filter(Number.isFinite).sort((a, b) => a - b);
  return sorted.map((cut, index) => {
    const min = index === 0 ? minGap : sorted[index - 1] + minGap;
    const remaining = sorted.length - index - 1;
    const max = 1 - minGap * (remaining + 1);
    const next = clamp(cut, min, max);
    sorted[index] = next;
    return next;
  });
}

function gridShape(count) {
  if (count <= 4) return { rows: 2, cols: 2 };
  const cols = Math.ceil(Math.sqrt(count));
  return { rows: Math.ceil(count / cols), cols };
}

function fitRect(sourceWidth, sourceHeight, maxWidth, maxHeight, mode) {
  const scale = mode === "cover"
    ? Math.max(maxWidth / sourceWidth, maxHeight / sourceHeight)
    : Math.min(maxWidth / sourceWidth, maxHeight / sourceHeight);
  return {
    width: Math.round(sourceWidth * scale),
    height: Math.round(sourceHeight * scale)
  };
}

function outputPresetForRects(rects) {
  if (!rects.length) return "portrait";
  const averageRatio = rects.reduce((sum, rect) => sum + rect.width / Math.max(1, rect.height), 0) / rects.length;
  if (averageRatio >= 1.45) return "landscape";
  if (averageRatio >= 0.82 && averageRatio <= 1.24) return "square";
  return "portrait";
}

function resolveOutputPreset(config, rects) {
  const autoPreset = outputPresetForRects(rects);
  if (!config.outputPreset || config.outputPreset === "auto") return autoPreset;
  if (config.outputPreset === "portrait" && config.manualOutputPreset !== true && autoPreset === "landscape") {
    config.outputPreset = "auto";
    config.autoOutputPreset = autoPreset;
    if ($("outputPreset")) $("outputPreset").value = "auto";
    return autoPreset;
  }
  return config.outputPreset;
}

function roundRect(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawWrappedText(ctx, text, x, y, maxWidth, lineHeight, maxLines) {
  const chars = Array.from(String(text || ""));
  const lines = [];
  let current = "";
  for (const char of chars) {
    const next = current + char;
    if (ctx.measureText(next).width > maxWidth && current) {
      lines.push(current);
      current = char;
    } else {
      current = next;
    }
    if (lines.length >= maxLines) break;
  }
  if (current && lines.length < maxLines) lines.push(current);
  lines.forEach((line, index) => ctx.fillText(line, x, y + index * lineHeight));
}

function drawCenteredLines(ctx, text, x, y, maxWidth, lineHeight) {
  const chars = Array.from(String(text || ""));
  const lines = [];
  let current = "";
  for (const char of chars) {
    const next = current + char;
    if (ctx.measureText(next).width > maxWidth && current) {
      lines.push(current);
      current = char;
    } else {
      current = next;
    }
  }
  if (current) lines.push(current);
  const startY = y - ((lines.length - 1) * lineHeight) / 2;
  lines.forEach((line, index) => ctx.fillText(line, x, startY + index * lineHeight));
}

function slideTitle(slide) {
  if (slide.label === "cover") return `${slide.index}枚目 / 表紙`;
  if (slide.label === "cta") return `${slide.index}枚目 / CTA`;
  const panel = slide.label.replace("panel-", "");
  return `${slide.index}枚目 / 分割 ${panel}`;
}

function modeLabel(mode) {
  if (mode === "horizontal") return "横分割";
  if (mode === "grid") return "グリッド";
  return "縦分割";
}

function safeFileName(input) {
  return String(input || "instagram-carousel")
    .normalize("NFKC")
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 64);
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function toast(message) {
  const root = $("toast");
  root.textContent = message;
  root.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => root.classList.remove("show"), 2600);
}
