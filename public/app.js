import {
  PROTOCOL_ORDER,
  PROTOCOLS,
  InputError,
  normalizeApiKey,
  apiRoot,
  buildTestRequest,
  buildModelsPageRequest,
  parseModelsPage,
  createSseDecoder,
  createNdjsonDecoder,
  ProbeRun,
  summarizeProbe,
  finishReasonHint,
  sanitizeSecret,
  parseErrorMessage,
  networkHint,
  httpStatusHint,
} from "/protocols.js";
import {
  KIND_LABELS,
  KIND_GROUPS,
  classifyModel,
  kindGroup,
  normalizeModelDetail,
  applyModelDetail,
  buildModelDetailRequest,
  buildMediaRequest,
} from "/media.js";
import {
  buildGenerationRequest,
  extractImages,
  extractVideoJob,
  normalizeVideoStatus,
  buildVideoPollRequest,
  buildVideoContentRequest,
  resolveGeneratedAssetUrl,
  buildAssetDownloadRequest,
  sniffGeneratedMime,
} from "/generation.js";

// ---------------------------------------------------------------------------
// Small utilities
// ---------------------------------------------------------------------------

const $ = (id) => document.getElementById(id);

const MODEL_PLACEHOLDERS = {
  "openai-chat": "例如 gpt-4o-mini / deepseek-chat",
  "openai-responses": "例如 gpt-5 / o4-mini",
  anthropic: "例如 claude-sonnet-4-5",
  gemini: "例如 gemini-2.5-flash",
  ollama: "例如 llama3.2 / qwen3:8b",
};

const VIEW_COPY = {
  test: {
    title: "先确认连通，<span class=\"highlight\">再谈效果。</span>",
    lede: "填好连接，选文本、图片或视频模型。媒体任务先只读预检确认可达；通过后可以二次确认真实生成，直接在面板里看图、看视频。",
    docTitle: "连通测试 · Model Probe",
  },
  models: {
    title: "先把模型名，<span class=\"highlight\">拿回来。</span>",
    lede: "拉取这个连接下的模型列表。复制名称，或点「用它测试」带回测试台——只填入，不会自动发送。",
    docTitle: "模型目录 · Model Probe",
  },
};

const TEXT_UI = {
  label: "文本",
  section: "02 / TEST MESSAGE",
  title: "发一句短的",
  promptAria: "测试文本",
  hint: "短文本输入 token 更少；不是聊天窗口。",
  previewTitle: "等价请求预览 · 已遮住 Key",
  emptyTitle: "结果会出现在这里",
  emptyDesc: "一次只测一句短文本。把响应过程拆开看：响应头什么时候到、第一个非空增量是什么、有没有正常收尾。",
  emptyLegend: "<span><i class=\"legend-dot amber\"></i>思考增量</span><span><i class=\"legend-dot lime\"></i>正文增量</span><span><i class=\"legend-dot muted\"></i>空包不算</span>",
};

const MEDIA_UI = {
  image: {
    label: "图片",
    taskLabel: "图片适配",
    section: "02 / IMAGE ADAPTER",
    title: "先预检图片模型，再试真实生图",
    promptAria: "图片提示词（真实生成时会发送）",
    hint: "写清主体、风格和构图。只读预检不发送提示词；真实生成确认后才会连同下方参数一起提交。",
    safety: "只读预检只查模型元数据，不提交生成任务。预检通过并再次确认后，可在本面板真实生图；真实生成可能产生费用。",
    previewTitle: "Images 生成请求预览 · 预检不会发送；真实生成将发送此请求（Key 已遮住）",
    apiChip: "POST /images/generations · 确认后发送",
    adapterSummary: "图片适配使用 OpenAI Images 形态：先只读预检，通过后可在面板内确认真实生图并查看结果。",
    sizes: ["1024x1024", "1024x1536", "1536x1024", "2048x2048", "512x512"],
    emptyTitle: "先只读预检，再决定要不要真生成",
    emptyDesc: "图片模型先只读预检：读取元数据，核对鉴权、协议与声明输出。预检不会提交提示词；通过后可以二次确认，在面板里真实生图、预览质量。真实生成可能产生费用。",
    emptyLegend: "<span><i class=\"legend-dot lime\"></i>只读 GET</span><span><i class=\"legend-dot amber\"></i>生成需二次确认</span><span><i class=\"legend-dot muted\"></i>可能计费</span>",
  },
  video: {
    label: "视频",
    taskLabel: "视频适配",
    section: "02 / VIDEO ADAPTER",
    title: "先预检视频模型，再试真实生视频",
    promptAria: "视频提示词（真实生成时会发送）",
    hint: "描述画面、镜头和动作。只读预检不发送提示词；真实生成确认后才会连同下方参数一起提交。",
    safety: "只读预检只查模型元数据，不提交生成任务。预检通过并再次确认后，可在本面板真实生成视频；生成可能耗时并产生费用。「画面尺寸」留空表示不发送 size、由网关决定；要指定时请按网关文档支持的格式填写。",
    previewTitle: "Videos 生成请求预览 · 预检不会发送；真实生成将发送此请求（Key 已遮住）",
    apiChip: "POST /videos · 确认后发送",
    adapterSummary: "视频适配使用 OpenAI Videos 形态：先只读预检，通过后可在面板内确认真实生成并查看视频。",
    sizes: [],
    emptyTitle: "先只读预检，再决定要不要真出片",
    emptyDesc: "视频模型先只读预检：读取元数据，核对鉴权、协议与声明输出。预检不会提交提示词；通过后可以二次确认，在面板里真实生成视频、预览质量。生成可能耗时并产生费用。",
    emptyLegend: "<span><i class=\"legend-dot lime\"></i>只读 GET</span><span><i class=\"legend-dot amber\"></i>生成需二次确认</span><span><i class=\"legend-dot muted\"></i>可能计费</span>",
  },
};

const KIND_GLYPHS = { image: "图", video: "影", text: "文", audio: "音", embedding: "向", rerank: "排", other: "其", unknown: "？" };

const DEFAULT_DRAFTS = {
  text: "只回复 OK",
  image: "一只短毛橘猫坐在窗台上，扁平插画风格，柔和晨光，构图简洁。",
  video: "清晨窗台上，一只橘猫缓慢抬头望向窗外的阳光，镜头固定，节奏舒缓。",
};

function freshMediaCheck() {
  return { phase: "idle", token: 0, result: null, lastError: null, startedAt: null, request: null, modelId: "" };
}

const GEN_ACTIVE_PHASES = new Set(["submitting", "polling", "downloading"]);

// 真实生成的时间预算：单次请求超时 + 视频总体等待上限。它们不是上游任务的实际取消。
const GEN_TIMING = {
  image: { postMs: 180_000, assetMs: 120_000, totalMs: 300_000 },
  video: { postMs: 75_000, pollMs: 45_000, contentMs: 300_000, totalMs: 900_000, firstPollMs: 1800, maxPollMs: 5000 },
};

const GEN_COPY = {
  image: {
    tag: "IMAGE",
    noun: "图片",
    verb: "生图",
    heading: "真实生图",
    confirmTitle: "确认发起真实生图？",
    confirmButton: "确认并生成图片",
    inlineButton: "生成图片…",
    doneTitle: "图片已生成",
  },
  video: {
    tag: "VIDEO",
    noun: "视频",
    verb: "生视频",
    heading: "真实生视频",
    confirmTitle: "确认发起真实生视频？",
    confirmButton: "确认并生成视频",
    inlineButton: "生成视频…",
    doneTitle: "视频已生成",
  },
};

function freshGeneration(token = 0) {
  return {
    phase: "idle",
    token,
    controller: null,
    kind: "",
    model: "",
    baseUrl: "",
    signature: "",
    prompt: "",
    params: null,
    startedAt: null,
    submittedAt: null,
    finishedAt: null,
    elapsedMs: null,
    job: null,
    rawStatus: "",
    progress: null,
    requests: [],
    images: [],
    video: null,
    imageEntries: [],
    lastError: null,
    notes: [],
    resumeMode: null,
    pollCount: 0,
    requestedN: 0,
  };
}

function freshEnrichment(token = 0) {
  return { running: false, token, controller: null, done: 0, total: 0, ok: 0, failed: 0, signature: "" };
}

const ICONS = {
  eye: "<svg class=\"icon\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z\"/><circle cx=\"12\" cy=\"12\" r=\"2.8\"/></svg>",
  eyeOff: "<svg class=\"icon\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M3 3l18 18\"/><path d=\"M10.6 6.1A10.8 10.8 0 0 1 12 6c6 0 9.5 6 9.5 6a17.3 17.3 0 0 1-3.2 3.8M6.2 6.9A16.8 16.8 0 0 0 2.5 12S6 18 12 18c1.5 0 2.9-.4 4.1-1\"/><path d=\"M9.9 9.9a3 3 0 0 0 4.2 4.2\"/></svg>",
  copy: "<svg class=\"icon icon-xs\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.9\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><rect x=\"9\" y=\"9\" width=\"11\" height=\"11\" rx=\"2\"/><path d=\"M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1\"/></svg>",
  arrow: "<svg class=\"icon icon-xs\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.1\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M5 12h14\"/><path d=\"m13 6 6 6-6 6\"/></svg>",
  check: "<svg class=\"icon icon-xs\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.4\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"m5 12.5 4.5 4.5L19 7\"/></svg>",
};

const CATALOG_ART_SVG = [
  "<svg viewBox=\"0 0 190 138\" fill=\"none\" xmlns=\"http://www.w3.org/2000/svg\" aria-hidden=\"true\">",
  "<ellipse cx=\"96\" cy=\"128\" rx=\"66\" ry=\"6\" fill=\"#121b17\" opacity=\".07\"/>",
  "<rect x=\"31\" y=\"25\" width=\"122\" height=\"80\" rx=\"15\" fill=\"#ece7da\" transform=\"rotate(-6 92 65)\"/>",
  "<rect x=\"34\" y=\"19\" width=\"124\" height=\"82\" rx=\"15\" fill=\"#f8f4e9\" stroke=\"#d9d2c1\" stroke-width=\"1.4\" transform=\"rotate(3 96 60)\"/>",
  "<rect x=\"44\" y=\"10\" width=\"126\" height=\"86\" rx=\"16\" fill=\"#fffdf8\" stroke=\"#121b17\" stroke-opacity=\".17\" stroke-width=\"1.5\"/>",
  "<rect x=\"56\" y=\"24\" width=\"30\" height=\"30\" rx=\"9\" fill=\"#e7f1d1\"/>",
  "<path d=\"M66 39h10M66 34l8 5-8 5\" stroke=\"#506a24\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
  "<rect x=\"96\" y=\"27\" width=\"58\" height=\"8\" rx=\"4\" fill=\"#26352c\"/>",
  "<rect x=\"96\" y=\"41\" width=\"38\" height=\"6\" rx=\"3\" fill=\"#d9d3c4\"/>",
  "<rect x=\"56\" y=\"68\" width=\"98\" height=\"5\" rx=\"2.5\" fill=\"#ece7db\"/>",
  "<rect x=\"56\" y=\"79\" width=\"62\" height=\"5\" rx=\"2.5\" fill=\"#ece7db\"/>",
  "<circle cx=\"34\" cy=\"104\" r=\"14\" fill=\"#121b17\"/>",
  "<path d=\"M34 97v14M27 104h14\" stroke=\"#c8f06a\" stroke-width=\"2\" stroke-linecap=\"round\"/>",
  "<circle cx=\"166\" cy=\"33\" r=\"5\" fill=\"#ffc56b\"/>",
  "<path d=\"M166 19v-5M177 25l4-3\" stroke=\"#e6a23c\" stroke-width=\"1.8\" stroke-linecap=\"round\"/>",
  "</svg>",
].join("");

function h(tag, className = "", text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function formatMs(value) {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  if (value < 1000) return `${Math.round(value)} ms`;
  return `${(value / 1000).toFixed(2)} s`;
}

function sameBase(a, b) {
  return String(a ?? "").trim().replace(/\/+$/, "").toLowerCase() === String(b ?? "").trim().replace(/\/+$/, "").toLowerCase();
}

function isAnyDefaultBase(value) {
  return PROTOCOL_ORDER.some((id) => sameBase(value, PROTOCOLS[id].defaultBaseUrl));
}

function truncateMiddle(text, limit) {
  const value = String(text ?? "");
  if (value.length <= limit) return value;
  return `${value.slice(0, limit)}…`;
}

function safeText(text, key, limit = 1200) {
  return truncateMiddle(sanitizeSecret(String(text ?? ""), key), limit);
}

class Failure extends Error {
  constructor({ kind, title, message, hint = "", status = null, code = "" }) {
    super(message);
    this.name = "Failure";
    this.kind = kind;
    this.title = title;
    this.message = message;
    this.hint = hint;
    this.status = status;
    this.code = code;
  }
}

// ---------------------------------------------------------------------------
// State (memory only — never persisted)
// ---------------------------------------------------------------------------

const state = {
  view: "test",
  protocol: "openai-chat",
  baseUrl: PROTOCOLS["openai-chat"].defaultBaseUrl,
  apiKey: "",
  keyVisible: false,
  model: "",
  prompt: "只回复 OK",
  taskType: "text",
  drafts: { ...DEFAULT_DRAFTS },
  media: {
    image: { size: "1024x1024", n: "1", responseFormat: "url" },
    // 视频的 size 格式因网关而异；留空时不发送该字段，由网关使用默认值（实验后安全默认）。
    video: { size: "", seconds: "4" },
  },
  mediaCheck: freshMediaCheck(),
  mediaRun: freshGeneration(),
  maxTokens: "16",
  stream: true,
  probe: false,
  timeout: "90",
  openAILimitField: "max_tokens",
  extraJson: "",
  testing: false,
  testController: null,
  run: null,
  phase: "idle",
  lastError: null,
  ticker: null,
  testToken: 0,
  abortReason: null,
  renderQueued: false,
};

const catalog = {
  items: [],
  loaded: false,
  loading: false,
  error: null,
  signature: "",
  fetchedAt: null,
  query: "",
  truncated: false,
  pages: 0,
  filter: "all",
  enrich: freshEnrichment(),
  token: 0,
  controller: null,
};

const el = {};

function cacheElements() {
  const ids = [
    "page-title", "page-lede", "tab-test", "tab-models", "model-tab-count",
    "view-test", "view-models", "protocol-picker", "protocol-desc", "protocol-pills",
    "base-url", "reset-base", "reset-connection", "api-key", "toggle-key", "model",
    "model-suggestions", "go-models", "advanced-box", "timeout", "token-param-field",
    "token-param", "extra-json", "copy-request", "request-preview", "run-test", "run-label",
    "stop-test", "prompt", "prompt-count", "max-tokens", "stream-toggle", "probe-toggle",
    "probe-label", "probe-note", "result-card", "result-status", "result-status-text",
    "result-empty", "result-body", "metric-first-label", "metric-first", "metric-first-kind",
    "metric-headers", "metric-http", "metric-total", "metric-mode", "result-note",
    "error-box", "error-headline", "error-code", "error-message", "error-hint",
    "thinking-block", "thinking-field", "thinking-count", "thinking-content",
    "answer-field", "answer-count", "answer-content", "copy-answer", "finish-line",
    "usage-text", "verdict-box", "verdict-mark", "verdict-text", "fetch-models",
    "fetch-label", "models-connection", "models-stale", "models-toolbar", "model-search",
    "clear-search", "model-count", "models-error", "models-error-title", "models-error-message",
    "models-error-hint", "retry-models", "models-content", "toast-region",
    "task-switch", "composer-label", "composer-title", "prompt-hint", "text-test-options",
    "media-test-options", "media-size", "media-size-suggestions", "media-count",
    "image-count-field", "video-seconds-field", "media-seconds", "media-response-field",
    "media-response-format", "media-api-chip", "media-safety-note", "preview-title",
    "result-empty-title", "result-empty-desc", "result-empty-legend",
    "media-body", "media-metric-state", "media-metric-http", "media-output-label",
    "media-metric-output", "media-metric-protocols", "media-metric-time",
    "media-check-http", "media-check-http-text", "media-check-model", "media-check-model-text",
    "media-check-kind", "media-check-kind-text", "media-id-card", "media-id-label", "media-kind-glyph",
    "media-model-name", "media-model-id", "media-lifecycle", "media-protocols", "media-inputs",
    "media-outputs", "media-limits", "media-error-box", "media-error-headline", "media-error-code",
    "media-error-message", "media-error-hint", "media-boundary", "media-confirmed-text",
    "media-transport-note", "media-verdict", "media-verdict-mark", "media-verdict-text",
    "catalog-tools", "catalog-filters", "enrich-models", "enrich-label", "enrich-readonly",
    "enrich-status",
    "stop-label", "generate-media", "generate-label",
    "media-gen-gate", "media-gen-gate-title", "media-gen-gate-desc", "gen-open-inline", "gen-open-inline-label",
    "generation-box", "gen-kind-tag", "gen-heading", "gen-status", "gen-status-text", "gen-request-summary",
    "gen-stage-submit", "gen-stage-submit-text", "gen-stage-wait", "gen-stage-wait-text",
    "gen-stage-fetch", "gen-stage-fetch-text", "gen-progress-line",
    "gen-error", "gen-error-headline", "gen-error-code", "gen-error-message", "gen-error-hint",
    "gen-resume-actions", "gen-resume", "gen-abandon", "gen-output", "gen-output-title", "gen-output-meta",
    "gen-images", "gen-video-wrap", "gen-video", "gen-output-note", "gen-save", "gen-again", "gen-request-log",
    "generate-dialog", "gen-dialog-close", "gen-confirm-title", "gen-confirm-warning", "gen-confirm-summary",
    "gen-confirm-body", "gen-confirm-check", "gen-confirm-cancel", "gen-confirm-go", "gen-confirm-go-label",
  ];
  for (const id of ids) el[id.replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = $(id);
  el.taskChips = Array.from(document.querySelectorAll("#task-switch [data-task]"));
  el.filterChips = Array.from(document.querySelectorAll("#catalog-filters [data-kind]"));
  el.filterCounts = {};
  for (const node of document.querySelectorAll("#catalog-filters [data-kind-count]")) {
    el.filterCounts[node.dataset.kindCount] = node;
  }
  el.stepSend = document.getElementById("step-send-state");
  el.stepHeaders = document.getElementById("step-headers-state");
  el.stepFirst = document.getElementById("step-first-state");
  el.stepFirstTitle = document.getElementById("step-first-title");
  el.stepFinish = document.getElementById("step-finish-state");
  el.pipeSteps = {
    send: el.resultCard.querySelector('[data-step="send"]'),
    headers: el.resultCard.querySelector('[data-step="headers"]'),
    first: el.resultCard.querySelector('[data-step="first"]'),
    finish: el.resultCard.querySelector('[data-step="finish"]'),
  };
}

// ---------------------------------------------------------------------------
// Toasts + clipboard + copy feedback
// ---------------------------------------------------------------------------

function toast(message, tone = "ok", ms = 2800) {
  const node = h("div", `toast${tone === "error" || tone === "warn" ? ` ${tone}` : ""}`);
  node.setAttribute("role", tone === "error" ? "alert" : "status");
  const mark = h("span", "toast-mark", tone === "error" ? "!" : tone === "warn" ? "!" : "✓");
  const text = h("span", "", message);
  node.append(mark, text);
  el.toastRegion.append(node);
  setTimeout(() => {
    node.classList.add("is-leaving");
    setTimeout(() => node.remove(), 230);
  }, ms);
}

async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // 权限被拒或非安全上下文时，退回 execCommand。
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.className = "clipboard-proxy";
    area.setAttribute("readonly", "");
    area.setAttribute("aria-hidden", "true");
    document.body.append(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

function flashPlainLabel(button, label) {
  if (!button.dataset.original) button.dataset.original = button.textContent;
  clearTimeout(button._copyTimer);
  button.textContent = label;
  button.classList.add("is-copied");
  button._copyTimer = setTimeout(() => {
    if (!button.isConnected) return;
    button.textContent = button.dataset.original;
    button.classList.remove("is-copied");
  }, 1500);
}

function flashIconLabel(button, label) {
  const span = button.querySelector("span");
  if (!span) {
    flashPlainLabel(button, label);
    return;
  }
  if (!span.dataset.original) span.dataset.original = span.textContent;
  clearTimeout(button._copyTimer);
  span.textContent = label;
  button.classList.add("is-copied");
  button._copyTimer = setTimeout(() => {
    if (!button.isConnected) return;
    span.textContent = span.dataset.original;
    button.classList.remove("is-copied");
  }, 1500);
}

// ---------------------------------------------------------------------------
// Connection + preview
// ---------------------------------------------------------------------------

function effectiveApiKey() {
  return normalizeApiKey(state.apiKey);
}

function connectionSignature() {
  let root = state.baseUrl.trim();
  try {
    root = apiRoot(state.protocol, state.baseUrl);
  } catch {
    // 地址尚未填完整时，用原始文本做签名。
  }
  return `${state.protocol}\n${root}\n${effectiveApiKey()}`;
}

function readExtraJson() {
  const raw = state.extraJson.trim();
  if (!raw) return { ok: true, value: {} };
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    return { ok: false, error: `附加 JSON 解析失败：${err?.message || "格式不对"}` };
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, error: "附加 JSON 需要是一个对象，用 { } 包起来。" };
  }
  return { ok: true, value: parsed };
}

function formatRequestForDisplay(request) {
  const lines = [`${request.method} ${request.url}`];
  for (const [name, value] of Object.entries(request.headers)) {
    const lower = name.toLowerCase();
    let shown = value;
    if (lower === "authorization") shown = /^Bearer\s+/i.test(value) ? "Bearer ••••••••" : "••••••••";
    else if (lower === "x-api-key" || lower === "x-goog-api-key") shown = "••••••••";
    lines.push(`${name}: ${shown}`);
  }
  if (request.body !== null && request.body !== undefined) lines.push("", JSON.stringify(request.body, null, 2));
  return lines.join("\n");
}

function buildPreviewText() {
  const extra = readExtraJson();
  const prefix = state.taskType === "text" ? "请求预览" : "生成模板预览";
  if (!extra.ok) return { error: true, text: `${prefix}不可用：${extra.error}` };
  if (state.taskType !== "text") {
    const ui = MEDIA_UI[state.taskType];
    const values = state.media[state.taskType];
    try {
      const request = buildMediaRequest({
        kind: state.taskType,
        baseUrl: state.baseUrl,
        apiKey: effectiveApiKey(),
        model: state.model.trim() || "YOUR_MODEL",
        prompt: state.prompt.trim() ? state.prompt : `（这里显示你的${ui.label}提示词，真实生成时会提交）`,
        size: values.size,
        n: state.taskType === "image" ? values.n : undefined,
        seconds: state.taskType === "video" ? values.seconds : undefined,
        responseFormat: state.taskType === "image" ? values.responseFormat : undefined,
        extra: extra.value,
      });
      return { error: false, text: formatRequestForDisplay(request) };
    } catch (err) {
      return { error: true, text: `${prefix}不可用：${err?.message || err}` };
    }
  }
  const maxTokens = Number(state.maxTokens);
  try {
    const request = buildTestRequest({
      protocol: state.protocol,
      baseUrl: state.baseUrl,
      apiKey: effectiveApiKey(),
      model: state.model.trim() || "YOUR_MODEL",
      prompt: state.prompt.trim() ? state.prompt : "（这里显示你将发送的测试文本）",
      maxTokens: Number.isInteger(maxTokens) && maxTokens >= 1 && maxTokens <= 32768 ? maxTokens : 16,
      stream: state.stream,
      extra: extra.value,
      openAILimitField: state.openAILimitField,
    });
    return { error: false, text: formatRequestForDisplay(request) };
  } catch (err) {
    return { error: true, text: `${prefix}不可用：${err?.message || err}` };
  }
}

function renderPreview() {
  const preview = buildPreviewText();
  el.requestPreview.textContent = preview.text;
  el.requestPreview.classList.toggle("is-error", preview.error);
  el.previewTitle.textContent = state.taskType === "text" ? TEXT_UI.previewTitle : MEDIA_UI[state.taskType].previewTitle;
}

function renderProtocolInfo() {
  const protocol = PROTOCOLS[state.protocol];
  const media = state.taskType !== "text" ? MEDIA_UI[state.taskType] : null;
  el.protocolDesc.textContent = media ? media.adapterSummary : protocol.summary;
  el.protocolPills.replaceChildren();
  if (media) {
    el.protocolPills.append(
      h("span", "format-pill method", "GET"),
      h("span", "format-pill", "/models/{id}"),
      h("span", "format-pill", "Bearer · 只读"),
    );
  } else {
    el.protocolPills.append(
      h("span", "format-pill method", "POST"),
      h("span", "format-pill", protocol.endpointHint.replace(/^POST\s+/, "")),
      h("span", "format-pill", protocol.authHint),
    );
  }
  el.baseUrl.placeholder = protocol.basePlaceholder;
  el.model.placeholder = media
    ? state.taskType === "image" ? "例如 Doubao-Seedream-5.5 / gpt-image-1" : "例如 Wan-3.0-Video / sora-2"
    : MODEL_PLACEHOLDERS[state.protocol] || "例如模型名称";
  el.tokenParamField.hidden = Boolean(media) || state.protocol !== "openai-chat";
  for (const chip of el.protocolPicker.querySelectorAll(".protocol-chip")) {
    const checked = chip.dataset.protocol === (media ? "openai-chat" : state.protocol);
    chip.disabled = Boolean(media) && chip.dataset.protocol !== "openai-chat";
    chip.setAttribute("aria-checked", String(checked));
    chip.tabIndex = checked ? 0 : -1;
  }
}

function buildProtocolPicker() {
  const fragment = document.createDocumentFragment();
  for (const id of PROTOCOL_ORDER) {
    const chip = h("button", "protocol-chip", PROTOCOLS[id].label);
    chip.type = "button";
    chip.setAttribute("role", "radio");
    chip.dataset.protocol = id;
    chip.setAttribute("aria-checked", "false");
    chip.tabIndex = -1;
    fragment.append(chip);
  }
  el.protocolPicker.replaceChildren(fragment);
}

function selectProtocol(id) {
  if (!Object.hasOwn(PROTOCOLS, id) || id === state.protocol) return;
  if (isGenerationLocked()) return;
  if (state.taskType !== "text" && id !== "openai-chat") return;
  const custom = state.baseUrl.trim() !== "" && !isAnyDefaultBase(state.baseUrl);
  state.protocol = id;
  if (!custom) {
    state.baseUrl = PROTOCOLS[id].defaultBaseUrl;
    el.baseUrl.value = state.baseUrl;
  }
  clearInvalid(el.baseUrl);
  renderProtocolInfo();
  syncConnectionDependent();
}

function resetBaseToDefault(silent = false) {
  if (isGenerationLocked()) return;
  state.baseUrl = PROTOCOLS[state.protocol].defaultBaseUrl;
  el.baseUrl.value = state.baseUrl;
  clearInvalid(el.baseUrl);
  syncConnectionDependent();
  if (!silent) toast("已恢复当前协议的默认地址", "ok", 1900);
}

function updateKeyToggle() {
  el.toggleKey.innerHTML = state.keyVisible ? ICONS.eyeOff : ICONS.eye;
  el.toggleKey.setAttribute("aria-label", state.keyVisible ? "隐藏 API Key" : "显示 API Key");
  el.toggleKey.setAttribute("aria-pressed", String(state.keyVisible));
  el.apiKey.type = state.keyVisible ? "text" : "password";
}

function updatePromptCount() {
  el.promptCount.textContent = String(Array.from(state.prompt).length);
}

function updateMediaInputs() {
  const media = state.taskType !== "text";
  if (!media) return;
  const values = state.media[state.taskType];
  el.mediaSize.value = values.size;
  el.mediaSize.placeholder = state.taskType === "video" ? "留空由网关决定（可按文档填写）" : "例如 1024x1024";
  if (state.taskType === "image") {
    el.mediaCount.value = values.n;
    el.mediaResponseFormat.value = values.responseFormat;
  } else {
    el.mediaSeconds.value = values.seconds;
  }
  const fragment = document.createDocumentFragment();
  for (const size of MEDIA_UI[state.taskType].sizes) {
    const option = document.createElement("option");
    option.value = size;
    fragment.append(option);
  }
  el.mediaSizeSuggestions.replaceChildren(fragment);
}

function renderTaskType() {
  const media = state.taskType !== "text";
  const ui = media ? MEDIA_UI[state.taskType] : TEXT_UI;
  for (const chip of el.taskChips) {
    const active = chip.dataset.task === state.taskType;
    chip.classList.toggle("is-active", active);
    chip.setAttribute("aria-checked", String(active));
    chip.tabIndex = active ? 0 : -1;
  }
  el.composerLabel.textContent = ui.section;
  el.composerTitle.textContent = ui.title;
  el.promptHint.textContent = ui.hint;
  el.prompt.setAttribute("aria-label", ui.promptAria);
  el.prompt.rows = media ? 3 : 2;
  el.prompt.placeholder = media ? `写下${ui.label}提示词（真实生成时会发送）` : "写一句短的测试文本";
  el.textTestOptions.hidden = media;
  el.mediaTestOptions.hidden = !media;
  el.mediaSafetyNote.hidden = !media;
  if (media) {
    const isImage = state.taskType === "image";
    el.imageCountField.hidden = !isImage;
    el.mediaResponseField.hidden = !isImage;
    el.videoSecondsField.hidden = isImage;
    el.mediaApiChip.textContent = ui.apiChip;
    el.mediaSafetyNote.textContent = ui.safety;
    updateMediaInputs();
  }
  el.resultEmptyTitle.textContent = ui.emptyTitle;
  el.resultEmptyDesc.textContent = ui.emptyDesc;
  el.resultEmptyLegend.innerHTML = ui.emptyLegend;
  renderProtocolInfo();
  renderTestControls();
  renderPreview();
  renderResult();
}

function resetMediaCheck({ render = true } = {}) {
  if (isGenerationLocked()) return false;
  const current = state.mediaCheck;
  if (current.controller) {
    try { current.controller.abort(); } catch { /* ignore */ }
  }
  if (state.taskType !== "text") {
    state.testing = false;
    if (state.testController === current.controller) state.testController = null;
    state.abortReason = null;
  }
  state.mediaCheck = { ...freshMediaCheck(), token: current.token + 1 };
  resetGeneration({ render: false });
  if (state.taskType !== "text") {
    state.run = null;
    state.lastError = null;
    state.phase = "idle";
  }
  if (render && state.taskType !== "text") {
    renderTestControls();
    renderResult();
  }
  return true;
}

function selectTaskType(type, { silent = false } = {}) {
  if (type !== "text" && !Object.hasOwn(MEDIA_UI, type)) return false;
  if (state.testing || hasPendingGeneration()) {
    if (!silent) toast(hasPendingGeneration() ? "还有一个已提交但尚未取回结果的任务；请先在结果区继续查询，或放弃追踪后再切换。" : "当前测试还在进行，请先点「停止」再切换测试类型。", "warn", 3400);
    return false;
  }
  if (type === state.taskType) return true;
  state.drafts[state.taskType] = state.prompt;
  if (state.taskType !== "text") resetMediaCheck({ render: false });
  state.run = null;
  state.phase = "idle";
  state.lastError = null;
  state.abortReason = null;
  state.testToken++;
  if (state.ticker) {
    clearInterval(state.ticker);
    state.ticker = null;
  }
  state.taskType = type;
  state.prompt = state.drafts[type] ?? "";
  el.prompt.value = state.prompt;
  clearInvalid(el.prompt);
  updatePromptCount();
  // 媒体适配器是 OpenAI 兼容形态：自动选到 openai-chat；自定义 Base URL 原样保留。
  if (type !== "text" && state.protocol !== "openai-chat") {
    const custom = state.baseUrl.trim() !== "" && !isAnyDefaultBase(state.baseUrl);
    state.protocol = "openai-chat";
    if (!custom) {
      state.baseUrl = PROTOCOLS["openai-chat"].defaultBaseUrl;
      el.baseUrl.value = state.baseUrl;
    }
    clearInvalid(el.baseUrl);
  }
  renderTaskType();
  syncConnectionDependent();
  return true;
}

function syncConnectionDependent() {
  if (isGenerationLocked()) return;
  if (state.taskType !== "text" && state.mediaCheck.phase !== "idle") {
    resetMediaCheck({ render: false });
    if (!state.testing) {
      renderTestControls();
      renderResult();
    }
  }
  renderPreview();
  refreshCatalogMeta();
}

function clearInvalid(node) {
  if (!node) return;
  node.classList.remove("is-invalid");
  node.removeAttribute("aria-invalid");
}

function clearAllInvalid() {
  for (const node of [el.baseUrl, el.model, el.prompt, el.maxTokens, el.timeout, el.extraJson]) clearInvalid(node);
}

function markInvalid(node, message, options = {}) {
  clearAllInvalid();
  node.classList.add("is-invalid");
  node.setAttribute("aria-invalid", "true");
  if (options.openAdvanced) el.advancedBox.open = true;
  toast(message, "warn", 3800);
  node.focus();
}

// ---------------------------------------------------------------------------
// Model catalog — metadata, fetch, rendering
// ---------------------------------------------------------------------------

function updateModelDatalist() {
  const stale = catalog.signature !== connectionSignature();
  const fragment = document.createDocumentFragment();
  if (catalog.loaded && !stale) {
    for (const item of catalog.items) {
      if (item.canTest === false) continue;
      if (["audio", "embedding", "rerank"].includes(classifyModel(item).kind)) continue;
      const option = document.createElement("option");
      option.value = item.id;
      fragment.append(option);
    }
  }
  el.modelSuggestions.replaceChildren(fragment);
}

function updateModelsConnection() {
  el.modelsConnection.replaceChildren();
  el.modelsConnection.append(h("span", "conn-tag", "GET"));
  let endpointText = "填写有效的接口地址后显示列表端点";
  try {
    endpointText = buildModelsPageRequest(state.protocol, state.baseUrl, effectiveApiKey(), null).url;
  } catch {
    // keep fallback
  }
  el.modelsConnection.append(h("span", "conn-url", endpointText));
  el.modelsConnection.append(h("span", "conn-note", `${PROTOCOLS[state.protocol].label} · 只读列表，不调用模型`));
}

function refreshCatalogMeta() {
  const signature = connectionSignature();
  const stale = catalog.loaded && !catalog.loading && catalog.signature !== signature;
  el.modelsStale.hidden = !stale;
  if (stale) {
    el.modelsStale.textContent = "连接配置已更改；下面仍是上一次获取的目录，模型可能不属于当前连接。点「刷新列表」重新获取。";
  }
  const countVisible = catalog.loaded && !stale && catalog.items.length > 0;
  el.modelTabCount.hidden = !countVisible;
  el.modelTabCount.textContent = String(catalog.items.length);
  updateModelsConnection();
  updateModelDatalist();
  if (catalog.enrich.running && catalog.enrich.signature !== signature) {
    cancelEnrichment({ render: state.view === "models" });
  }
}

function catalogEndpointForEmpty() {
  try {
    const req = buildModelsPageRequest(state.protocol, state.baseUrl, effectiveApiKey(), null);
    return req.url;
  } catch {
    return "";
  }
}

function buildCatalogEmpty(initial) {
  const wrap = h("div", "empty-catalog");
  const art = h("div", "catalog-art");
  art.innerHTML = CATALOG_ART_SVG;
  wrap.append(art);
  if (initial) {
    wrap.append(h("h3", "", "还没有拉取模型"));
    wrap.append(h("p", "", `当前连接是 ${PROTOCOLS[state.protocol].label}。点右上角「获取模型列表」，只发送一个只读列表请求，不会调用任何模型。`));
    const chips = h("div", "empty-chips");
    chips.append(h("span", "empty-chip", "GET"));
    const endpoint = catalogEndpointForEmpty();
    if (endpoint) chips.append(h("span", "empty-chip", endpoint));
    else chips.append(h("span", "empty-chip", "先填好接口地址"));
    wrap.append(chips);
  } else if (catalog.loaded) {
    wrap.append(h("h3", "", "列表是空的"));
    wrap.append(h("p", "", "接口有响应，但没有返回任何模型。确认当前连接下有可用模型；有些网关只对特定 Key 显示模型。"));
  }
  return wrap;
}

function buildSearchEmpty() {
  const wrap = h("div", "empty-catalog is-search");
  const groupLabels = { all: "全部", text: "文本", image: "图片", video: "视频", other: "其他 / 未识别" };
  const parts = [];
  if (catalog.query.trim()) parts.push(`包含「${catalog.query.trim()}」`);
  if (catalog.filter !== "all") parts.push(`类型为「${groupLabels[catalog.filter]}」`);
  wrap.append(h("h3", "", "没有匹配的模型"));
  wrap.append(h("p", "", `没有模型${parts.join("，且")}。搜索会匹配模型 ID、显示名、说明、所属方和类型标签；类型筛选先按名称推测，点「识别输出类型」后按元数据更新。`));
  const clear = h("button", "link-button", "清空搜索");
  clear.type = "button";
  clear.addEventListener("click", () => {
    catalog.query = "";
    catalog.filter = "all";
    el.modelSearch.value = "";
    el.clearSearch.hidden = true;
    renderCatalogBody();
    el.modelSearch.focus();
  });
  if (catalog.filter !== "all") clear.textContent = "清空搜索与筛选";
  wrap.append(clear);
  return wrap;
}

function buildSkeleton() {
  const wrap = document.createDocumentFragment();
  const caption = h("p", "loading-caption");
  caption.append(h("span", "spinner"), h("span", "", "正在获取模型列表…"));
  wrap.append(caption);
  const list = h("div", "skeleton-list");
  for (let i = 0; i < 3; i++) {
    const row = h("div", "skeleton-row");
    row.append(h("div", "skeleton-block skeleton-glyph"));
    const lines = h("div", "skeleton-lines");
    lines.append(h("div", "skeleton-block skeleton-line"), h("div", "skeleton-block skeleton-line thin"));
    const actions = h("div", "skeleton-actions");
    actions.append(h("div", "skeleton-block skeleton-button"), h("div", "skeleton-block skeleton-button"));
    row.append(lines, actions);
    list.append(row);
  }
  wrap.append(list);
  return wrap;
}

function itemMatchesQuery(item, query) {
  if (!query) return true;
  const kind = classifyModel(item);
  const haystack = [
    item.id,
    item.displayName || "",
    item.description || "",
    item.owner || "",
    kind.label,
    kind.tag,
    ...(item.protocols || []),
    ...(item.outputModalities || []).map((value) => KIND_LABELS[value] || value),
    ...(item.badges || []),
    ...(item.meta || []),
  ].join("\n").toLowerCase();
  return haystack.includes(query);
}

function itemMatchesFilter(item) {
  if (catalog.filter === "all") return true;
  return kindGroup(classifyModel(item).kind) === catalog.filter;
}

function formatCreatedAt(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  try {
    return date.toLocaleDateString("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit" });
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

function glyphTone(id) {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  return hash % 5;
}

function buildModelRow(item) {
  const isSelected = state.model.trim() === item.id;
  const row = h("article", `model-row${isSelected ? " is-selected" : ""}`);
  row.dataset.modelId = item.id;

  const glyph = h("div", "model-glyph", Array.from(item.displayName || item.id)[0] || "M");
  glyph.dataset.tone = String(glyphTone(item.id));
  glyph.setAttribute("aria-hidden", "true");

  const main = h("div", "model-main");
  const nameLine = h("div", "model-name-line");
  nameLine.append(h("p", "model-id", item.id));
  if (isSelected) nameLine.append(h("span", "selected-badge", "当前模型"));
  main.append(nameLine);

  const details = [];
  const displayName = item.displayName && item.displayName !== item.id ? item.displayName : "";
  if (displayName) details.push(["span", "model-display-name", displayName]);
  if (item.owner) details.push(["span", "", item.owner]);
  const created = formatCreatedAt(item.createdAt);
  if (created) details.push(["span", "", `发布于 ${created}`]);
  if (details.length) {
    const subline = h("div", "model-subline");
    details.forEach(([tag, className, text], index) => {
      if (index > 0) subline.append(h("span", "dot-sep"));
      subline.append(h(tag, className, text));
    });
    main.append(subline);
  }
  if (item.description) main.append(h("p", "model-desc", item.description));

  const kindInfo = classifyModel(item);
  const tagRow = h("div", "model-tags");
  const kindTag = h("span", `model-tag kind-${kindGroup(kindInfo.kind)}${kindInfo.source === "meta" ? "" : " heuristic"}`, kindInfo.tag);
  kindTag.title = kindInfo.source === "meta"
    ? "来自网关返回的 protocols / 输出模态元数据"
    : kindInfo.source === "name" ? "按模型名称推测，点「识别输出类型」读取详情后可确认" : "暂无详情；可点「识别输出类型」查看是否支持识别";
  tagRow.append(kindTag);
  if (item.lifecycle && item.lifecycle !== "active") {
    const lifecycleTag = h("span", "model-tag lifecycle-tag", item.lifecycle);
    lifecycleTag.title = "模型详情声明的生命周期";
    tagRow.append(lifecycleTag);
  }
  for (const badge of item.badges || []) {
    const isGood = badge === "可生成";
    const isMuted = badge === "仅其他能力";
    tagRow.append(h("span", `model-tag${isGood ? " good" : isMuted ? " muted" : ""}`, badge));
  }
  for (const meta of item.meta || []) tagRow.append(h("span", "model-tag", meta));
  main.append(tagRow);

  const actions = h("div", "model-actions");
  const copyBtn = h("button", "btn model-copy");
  copyBtn.type = "button";
  copyBtn.setAttribute("aria-label", `复制模型名称 ${item.id}`);
  copyBtn.title = "复制完整模型名称";
  copyBtn.innerHTML = `${ICONS.copy}<span>复制名称</span>`;
  copyBtn.addEventListener("click", async () => {
    const ok = await copyText(item.id);
    if (ok) {
      flashIconLabel(copyBtn, "已复制 ✓");
      toast("模型名称已复制", "ok", 1900);
    } else {
      toast("复制失败：浏览器不允许访问剪贴板，请手动选中模型名称复制。", "error", 3600);
    }
  });
  const useBtn = h("button", "btn model-use");
  useBtn.type = "button";
  const mediaModel = kindInfo.kind === "image" || kindInfo.kind === "video";
  const nonGenerative = ["audio", "embedding", "rerank"].includes(kindInfo.kind);
  useBtn.innerHTML = `<span>${mediaModel ? "用它预检" : "用它测试"}</span>${ICONS.arrow}`;
  if (item.canTest === false) {
    useBtn.disabled = true;
    useBtn.title = "该模型不支持 generateContent，不能用于这个面板的文本生成测试";
    useBtn.setAttribute("aria-label", `用它测试 ${item.id}（不可用：该模型不支持 generateContent）`);
  } else if (nonGenerative) {
    useBtn.disabled = true;
    useBtn.title = `该模型属于「${kindInfo.label}」，不能用于文本、图片或视频连通测试；仍可复制名称`;
    useBtn.setAttribute("aria-label", `用它测试 ${item.id}（不可用：${kindInfo.label}）`);
  } else {
    useBtn.setAttribute("aria-label", `${mediaModel ? "用它预检" : "用它测试"} ${item.id}，只填入测试台，不自动发送`);
    useBtn.addEventListener("click", () => useModel(item));
  }
  actions.append(copyBtn, useBtn);
  row.append(glyph, main, actions);
  return row;
}

function useModel(item) {
  if (state.testing || hasPendingGeneration()) {
    toast(hasPendingGeneration() ? "还有一个已提交但尚未取回结果的任务；请先在结果区继续查询，或放弃追踪后再切换模型。" : "当前测试还在进行，请先点「停止」再切换模型。", "warn", 3200);
    return;
  }
  const info = classifyModel(item);
  if (["audio", "embedding", "rerank"].includes(info.kind)) {
    toast(`「${info.label}」模型不在这三个测试适配内，可复制名称到别处使用。`, "warn", 3600);
    return;
  }
  const target = info.kind === "image" || info.kind === "video" ? info.kind : "text";
  state.model = item.id;
  el.model.value = item.id;
  clearInvalid(el.model);
  if (target !== state.taskType) {
    if (!selectTaskType(target, { silent: true })) return;
  } else if (target !== "text") {
    resetMediaCheck({ render: false });
  }
  renderPreview();
  setView("test");
  renderResult();
  if (target === "text") toast(`已填入「${item.id}」· 请点「运行测试」`, "ok", 3600);
  else toast(`已填入「${item.id}」并切到${MEDIA_UI[target].label}适配 · 请点「只读预检」`, "ok", 4200);
}

function renderCatalogToolbar(filteredCount) {
  const c = catalog;
  const hasItems = c.loaded && !c.loading && !c.error && c.items.length > 0;
  el.modelsToolbar.hidden = !hasItems;
  el.catalogTools.hidden = !hasItems;
  el.fetchModels.disabled = c.loading;
  el.fetchModels.classList.toggle("is-loading", c.loading);
  el.fetchModels.setAttribute("aria-busy", String(c.loading));
  el.fetchLabel.textContent = c.loading ? "正在获取…" : c.error ? "重试获取" : c.loaded ? "刷新列表" : "获取模型列表";

  el.modelsError.hidden = !c.error || c.loading;
  if (c.error && !c.loading) {
    el.modelsErrorTitle.textContent = c.error.title;
    el.modelsErrorMessage.textContent = c.error.message;
    el.modelsErrorHint.textContent = c.error.hint || "";
  }
  if (!hasItems) {
    el.enrichStatus.hidden = true;
    return;
  }
  const query = c.query.trim();
  const filterActive = c.filter !== "all";
  const count = filteredCount ?? c.items.filter((item) => itemMatchesQuery(item, query) && itemMatchesFilter(item)).length;
  el.modelCount.textContent = query || filterActive
    ? `显示 ${count} / ${c.items.length} 个`
    : `共 ${c.items.length} 个模型${c.truncated ? " · 已达 20 页上限" : ""}`;
  if (el.modelSearch.value !== c.query) el.modelSearch.value = c.query;
  el.clearSearch.hidden = !c.query;

  for (const chip of el.filterChips) {
    const active = chip.dataset.kind === c.filter;
    chip.classList.toggle("is-active", active);
    chip.setAttribute("aria-pressed", String(active));
  }
  for (const group of KIND_GROUPS) {
    const node = el.filterCounts[group];
    if (!node) continue;
    node.textContent = String(c.items.filter((item) => group === "all" || kindGroup(classifyModel(item).kind) === group).length);
  }

  const openAIFamily = state.protocol === "openai-chat" || state.protocol === "openai-responses";
  const job = c.enrich;
  el.enrichModels.hidden = !openAIFamily;
  el.enrichModels.disabled = c.loading;
  el.enrichModels.classList.toggle("is-loading", job.running);
  el.enrichModels.setAttribute("aria-busy", String(job.running));
  el.enrichModels.title = job.running
    ? "正在逐个读取模型详情，只发送只读 GET；再次点击可取消"
    : "逐个 GET {Base URL}/models/{id} 读取 protocols 与输出模态；不调用模型";
  el.enrichLabel.textContent = job.running ? `识别中 ${job.done}/${job.total}…` : job.total > 0 ? "重新识别（只读）" : "识别输出类型";
  el.enrichReadonly.hidden = job.running;
  let status = "";
  if (job.running) status = `正在只读读取单模型详情 ${job.done} / ${job.total} · 不调用模型，不发送提示词`;
  else if (job.total > 0) {
    status = job.failed === 0
      ? `已按网关返回的 protocols / 输出模态识别 ${job.ok} / ${job.total} 个模型 · 仅只读 GET`
      : `已识别 ${job.ok} / ${job.total} 个模型；${job.failed} 个没有可用的类型元数据，继续保留名称推测 · 仅只读 GET`;
  }
  el.enrichStatus.hidden = !openAIFamily || !status;
  el.enrichStatus.textContent = status;
}

function renderCatalogBody() {
  const c = catalog;
  const container = el.modelsContent;
  container.replaceChildren();
  if (c.loading) {
    container.setAttribute("aria-busy", "true");
    container.append(buildSkeleton());
    renderCatalogToolbar(0);
    return;
  }
  container.removeAttribute("aria-busy");
  if (c.error) {
    renderCatalogToolbar(0);
    return;
  }
  if (!c.loaded) {
    container.append(buildCatalogEmpty(true));
    renderCatalogToolbar(0);
    return;
  }
  if (c.items.length === 0) {
    container.append(buildCatalogEmpty(false));
    renderCatalogToolbar(0);
    return;
  }
  const query = c.query.trim().toLowerCase();
  const filtered = c.items.filter((item) => itemMatchesQuery(item, query) && itemMatchesFilter(item));
  renderCatalogToolbar(filtered.length);
  if (filtered.length === 0) {
    container.append(buildSearchEmpty());
    return;
  }
  const list = h("div", "model-list");
  for (const item of filtered) list.append(buildModelRow(item));
  container.append(list);
}

function renderCatalog() {
  refreshCatalogMeta();
  renderCatalogBody();
}

function catalogFailure(err, key) {
  if (err instanceof Failure) return err;
  return new Failure({
    kind: "catalog",
    title: "处理模型列表失败",
    message: safeText(err?.message || err || "未知错误", key, 800),
    hint: "确认接口地址、协议格式和 Key 与所选协议匹配后重试。",
  });
}

function cancelEnrichment({ render = false, notify = false } = {}) {
  const job = catalog.enrich;
  const wasRunning = job.running;
  if (job.controller) {
    try { job.controller.abort(); } catch { /* ignore */ }
  }
  catalog.enrich = freshEnrichment(job.token + 1);
  if (render) renderCatalogBody();
  if (notify && wasRunning) toast("已取消识别；已读到的类型保留，其余继续按名称推测。", "ok", 2800);
}

async function enrichCatalog() {
  const c = catalog;
  if (c.loading || !c.loaded || c.error || c.items.length === 0) return;
  if (c.enrich.running) {
    cancelEnrichment({ render: true, notify: true });
    return;
  }
  if (state.protocol !== "openai-chat" && state.protocol !== "openai-responses") {
    toast("当前协议不支持读取单模型详情；仅 OpenAI 兼容目录可识别输出类型。", "warn", 3600);
    return;
  }
  const signature = connectionSignature();
  if (c.signature !== signature) {
    toast("连接配置已改变，请先点「刷新列表」，再识别输出类型。", "warn", 3600);
    return;
  }
  const baseUrl = state.baseUrl.trim();
  const key = effectiveApiKey();
  const job = {
    running: true,
    token: c.enrich.token + 1,
    controller: new AbortController(),
    done: 0,
    total: c.items.length,
    ok: 0,
    failed: 0,
    signature,
  };
  c.enrich = job;
  renderCatalogBody();

  let next = 0;
  const worker = async () => {
    while (true) {
      if (c.enrich !== job || job.controller.signal.aborted || signature !== connectionSignature()) return;
      const index = next++;
      if (index >= c.items.length) return;
      const item = c.items[index];
      if (!item) return;
      const local = new AbortController();
      const onParentAbort = () => local.abort();
      job.controller.signal.addEventListener("abort", onParentAbort, { once: true });
      const timer = setTimeout(() => local.abort(), 15_000);
      let raw = null;
      try {
        const request = buildModelDetailRequest({ baseUrl, apiKey: key, model: item.id });
        const response = await proxyFetch(request, local.signal);
        if (response.ok) {
          try { raw = await response.json(); } catch { raw = null; }
        } else {
          try { await response.text(); } catch { /* ignore body */ }
        }
      } catch {
        raw = null;
      } finally {
        clearTimeout(timer);
        job.controller.signal.removeEventListener("abort", onParentAbort);
      }
      if (c.enrich !== job || job.controller.signal.aborted || signature !== connectionSignature()) return;
      const info = raw ? normalizeModelDetail(raw) : null;
      if (info) {
        const merged = applyModelDetail(item, raw);
        Object.assign(item, merged);
        if (merged.kindSource === "meta") job.ok++;
        else job.failed++;
      } else {
        job.failed++;
      }
      job.done++;
      if (job.done % 3 === 0 || job.done === job.total) renderCatalogBody();
    }
  };
  await Promise.all(Array.from({ length: Math.min(6, c.items.length) }, () => worker()));
  if (c.enrich !== job) return;
  job.running = false;
  job.controller = null;
  renderCatalogBody();
  if (job.failed === 0) toast(`已按只读模型详情识别 ${job.ok} 个模型的输出类型`, "ok", 3600);
  else toast(`已读取 ${job.ok} 个模型的类型元数据；${job.failed} 个没有可用的类型元数据，保留名称推测`, "warn", 4800);
}

async function fetchModels() {
  // 先做本地校验，无效地址不发请求。
  clearInvalid(el.baseUrl);
  if (!state.baseUrl.trim()) {
    markInvalid(el.baseUrl, "请先填写接口地址（Base URL），再获取模型列表。");
    return;
  }
  try {
    apiRoot(state.protocol, state.baseUrl);
  } catch (err) {
    markInvalid(el.baseUrl, err?.message || "接口地址格式不对。");
    return;
  }
  if (catalog.loading && catalog.controller) {
    catalog.controller.abort();
  }
  cancelEnrichment();
  catalog.filter = "all";
  const token = ++catalog.token;
  const protocol = state.protocol;
  const baseUrl = state.baseUrl.trim();
  const key = effectiveApiKey();
  const signature = connectionSignature();
  const controller = new AbortController();
  catalog.controller = controller;
  catalog.loading = true;
  catalog.loaded = false;
  catalog.error = null;
  catalog.items = [];
  catalog.fetchedAt = null;
  catalog.truncated = false;
  catalog.pages = 0;
  catalog.signature = signature;
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, 30_000);
  renderCatalog();

  try {
    const unique = new Map();
    const seenCursors = new Set();
    let cursor = null;
    let pages = 0;
    let truncated = false;
    while (true) {
      if (pages >= 20) {
        truncated = true;
        break;
      }
      let request;
      try {
        request = buildModelsPageRequest(protocol, baseUrl, key, cursor);
      } catch (err) {
        throw new Failure({ kind: "catalog", title: "无法构造模型列表请求", message: err?.message || String(err), hint: "检查接口地址和协议格式。" });
      }
      let response;
      response = await proxyFetch(request, controller.signal);
      pages++;
      if (!response.ok) {
        let raw = "";
        try {
          raw = await response.text();
        } catch {
          if (timedOut || controller.signal.aborted) throw new Error("aborted");
        }
        const detail = parseErrorMessage(raw);
        throw new Failure({
          kind: "http",
          title: `获取模型列表失败 · HTTP ${response.status}`,
          message: detail ? safeText(detail, key, 800) : `服务端返回了 HTTP ${response.status}，没有附带错误说明。`,
          hint: httpStatusHint(response.status, detail, baseUrl),
          status: response.status,
          code: `HTTP ${response.status}`,
        });
      }
      let data;
      try {
        data = await response.json();
      } catch (err) {
        if (timedOut || controller.signal.aborted) throw err;
        throw new Failure({
          kind: "format",
          title: "模型列表不是合法 JSON",
          message: `接口返回了 HTTP ${response.status}，但内容不是合法 JSON（或响应被截断）。`,
          hint: "检查接口地址是否指向了网页而不是 API；有些网关在错误时会返回 HTML。",
          status: response.status,
        });
      }
      let parsed;
      try {
        parsed = parseModelsPage(protocol, data);
      } catch (err) {
        throw new Failure({
          kind: "format",
          title: "模型列表格式与所选协议不符",
          message: safeText(err?.message || err, key, 800),
          hint: "检查协议格式是否选对；例如 OpenAI 风格、Anthropic 原生、Gemini 原生和 Ollama 的列表结构各不相同。",
        });
      }
      for (const model of parsed.models) {
        if (!unique.has(model.id)) unique.set(model.id, model);
      }
      cursor = parsed.nextCursor;
      if (!cursor) break;
      if (seenCursors.has(cursor)) {
        truncated = true;
        break;
      }
      seenCursors.add(cursor);
      if (pages >= 20) {
        truncated = true;
        break;
      }
    }
    if (token !== catalog.token) return;
    catalog.items = Array.from(unique.values());
    catalog.truncated = truncated;
    catalog.pages = pages;
    catalog.fetchedAt = Date.now();
    catalog.loaded = true;
    catalog.signature = signature;
  } catch (err) {
    if (token !== catalog.token) return;
    let failure;
    if (err instanceof Failure) {
      failure = err;
    } else if (timedOut) {
      failure = new Failure({
        kind: "timeout",
        title: "获取模型列表超时",
        message: "超过 30 秒还没有拿完列表，已停止等待。",
        hint: "检查网络或接口地址；模型很多的大网关可能响应较慢，稍后再试。",
      });
    } else if (err?.name === "AbortError" || controller.signal.aborted) {
      // 被更新的请求取代：不渲染旧错误。
      return;
    } else {
      failure = catalogFailure(err, key);
    }
    catalog.error = {
      title: failure.title,
      message: failure.message,
      hint: failure.hint,
      code: failure.code || "",
    };
    catalog.loaded = false;
    catalog.items = [];
  } finally {
    clearTimeout(timer);
    if (token === catalog.token) {
      catalog.loading = false;
      catalog.controller = null;
      renderCatalog();
    }
  }
}

// ---------------------------------------------------------------------------
// Proxy fetch + test runner
// ---------------------------------------------------------------------------

async function proxyFetch(request, signal) {
  let response;
  try {
    response = await fetch("/api/proxy", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url: request.url,
        method: request.method,
        headers: request.headers,
        // The local proxy accepts a serialized body; protocol builders return plain JSON objects.
        body: request.body === undefined || request.body === null
          ? null
          : (typeof request.body === "string" ? request.body : JSON.stringify(request.body)),
      }),
      signal,
    });
  } catch (err) {
    if (err?.name === "AbortError") throw err;
    throw new Failure({
      kind: "local",
      title: "连不上本地面板服务",
      message: "浏览器没能联系到提供页面的本地服务。",
      hint: networkHint("LOCAL_SERVER"),
      code: "LOCAL_SERVER",
    });
  }
  if (response.headers.get("X-Model-Probe-Error") === "1") {
    let info = null;
    try {
      info = await response.json();
    } catch {
      // fall through to generic transport error
    }
    const code = String(info?.code || "PROXY_ERROR");
    const detail = String(info?.message || "本地代理没能把请求发到上游。");
    throw new Failure({
      kind: "transport",
      title: "请求没有发出去",
      message: safeText(`${detail}${info?.code ? `（${info.code}）` : ""}`, effectiveApiKey(), 700),
      hint: networkHint(code),
      code,
    });
  }
  return response;
}

function protocolFailure(err, key) {
  const raw = err?.message || String(err);
  const message = safeText(raw, key, 1200);
  if (/安全策略/.test(raw)) {
    return new Failure({
      kind: "protocol",
      title: "请求被安全策略拦截",
      message,
      hint: "接口已连通，但模型没有生成内容。换一条正常的测试文本，或检查服务的安全设置。",
    });
  }
  return new Failure({
    kind: "protocol",
    title: "响应格式不符，或上游返回了错误",
    message,
    hint: "上游在响应里给出了错误，或内容不符合所选协议。检查协议格式、模型名、接口地址和网关配置。",
  });
}

function userAbortFailure() {
  return new Failure({
    kind: "aborted",
    title: "已停止",
    message: "你点了停止：面板立即断开连接，不再等待剩余内容。",
    hint: "上面保留了已经收到的部分内容，它可能不完整。主动断开不代表免费，上游可能仍在生成并计费。",
  });
}

function timeoutFailure(config) {
  return new Failure({
    kind: "timeout",
    title: "等待超时",
    message: `超过 ${config.timeout} 秒仍未完成，面板已主动断开连接。`,
    hint: "已保留收到的部分内容。上游可能仍在生成并计费；可以调大超时，或把最大输出改小后重试。",
  });
}

function prepareTest() {
  clearAllInvalid();
  if (!state.baseUrl.trim()) {
    markInvalid(el.baseUrl, "请先填写接口地址（Base URL）。");
    return null;
  }
  try {
    apiRoot(state.protocol, state.baseUrl);
  } catch (err) {
    markInvalid(el.baseUrl, err?.message || "接口地址格式不对。");
    return null;
  }
  if (!state.model.trim()) {
    markInvalid(el.model, "请先填写模型名称；不知道名字可以点「获取模型」。");
    return null;
  }
  if (!state.prompt.trim()) {
    markInvalid(el.prompt, "测试文本不能为空，写一句短的就行。");
    return null;
  }
  const maxTokens = Number(state.maxTokens);
  if (!Number.isInteger(maxTokens) || maxTokens < 1 || maxTokens > 32768) {
    markInvalid(el.maxTokens, "最大输出需要是 1–32768 之间的整数。");
    return null;
  }
  const timeout = Number(state.timeout);
  if (!Number.isInteger(timeout) || timeout < 1 || timeout > 600) {
    markInvalid(el.timeout, "超时需要是 1–600 之间的整数（秒）。", { openAdvanced: true });
    return null;
  }
  const extra = readExtraJson();
  if (!extra.ok) {
    markInvalid(el.extraJson, extra.error, { openAdvanced: true });
    return null;
  }
  const config = {
    protocol: state.protocol,
    baseUrl: state.baseUrl.trim(),
    apiKey: effectiveApiKey(),
    model: state.model.trim(),
    prompt: state.prompt,
    maxTokens,
    stream: state.stream,
    probe: state.probe && state.stream,
    timeout,
    extra: extra.value,
    openAILimitField: state.openAILimitField,
  };
  try {
    const request = buildTestRequest(config);
    return { config, request };
  } catch (err) {
    if (err instanceof InputError) {
      if (/地址|URL|http|账号/.test(err.message)) markInvalid(el.baseUrl, err.message);
      else toast(err.message, "warn", 3600);
    } else {
      toast(`请求无法构造：${err?.message || err}`, "error", 3600);
    }
    return null;
  }
}

function mediaHttpHint(status) {
  if (status === 401 || status === 403) return "Key 被网关拒绝、缺失或无权访问这个模型。确认 Key 属于当前网关，并检查复制时有没有带入多余字符。";
  if (status === 429) return "请求被限流，或账户额度受限；稍后再试。这次没有生成媒体。";
  if (status === 400 || status === 422) return "网关拒绝了这个只读请求。确认 Base URL 指向 OpenAI 兼容网关，并检查模型名与媒体适配是否匹配。";
  if (status >= 500) return "上游或网关暂时异常；稍后再试。这次没有生成媒体。";
  return "读取模型元数据没有成功。确认网关支持 GET /models/{id}；有些通用网关只提供 /models 列表。";
}

function prepareMediaCheck() {
  clearAllInvalid();
  if (!MEDIA_UI[state.taskType]) return null;
  if (!state.baseUrl.trim()) {
    markInvalid(el.baseUrl, "请先填写接口地址（Base URL）。");
    return null;
  }
  try {
    apiRoot("openai-chat", state.baseUrl);
  } catch (err) {
    markInvalid(el.baseUrl, err?.message || "接口地址格式不对。");
    return null;
  }
  if (!state.model.trim()) {
    markInvalid(el.model, "请先填写模型名称；不知道名字可以点「获取模型」。");
    return null;
  }
  const timeout = Number(state.timeout);
  if (!Number.isInteger(timeout) || timeout < 1 || timeout > 600) {
    markInvalid(el.timeout, "超时需要是 1–600 之间的整数（秒）。", { openAdvanced: true });
    return null;
  }
  const config = {
    kind: state.taskType,
    baseUrl: state.baseUrl.trim(),
    apiKey: effectiveApiKey(),
    model: state.model.trim(),
    timeout,
  };
  try {
    const request = buildModelDetailRequest(config);
    return { config, request };
  } catch (err) {
    toast(`只读预检请求无法构造：${err?.message || err}`, "warn", 3600);
    return null;
  }
}

function evaluateMediaDetail(info, expectedKind, modelId) {
  const outputs = info.outputModalities;
  const protocols = info.protocols;
  const lifecycle = info.lifecycle;
  const activeLifecycle = !lifecycle || ["active", "available", "ready", "stable", "ga"].includes(lifecycle);
  const declaredKind = info.kind;
  const base = { modelId, info, declaredKind, activeLifecycle };
  if (declaredKind === expectedKind) {
    if (!activeLifecycle) return { ...base, status: "inactive", tone: "warn", badge: "只读可达 · 非活跃" };
    return { ...base, status: "active", tone: "ok", badge: "只读可达 · 未生成媒体" };
  }
  if (!declaredKind) return { ...base, status: "unknown-kind", tone: "warn", badge: "只读可达 · 类型未知" };
  return { ...base, status: "type-mismatch", tone: "warn", badge: "只读可达 · 类型不符" };
}

async function startMediaCheck() {
  if (state.testing || hasPendingGeneration()) return;
  const prepared = prepareMediaCheck();
  if (!prepared) return;
  const { config, request } = prepared;
  resetGeneration({ render: false });
  const controller = new AbortController();
  const started = performance.now();
  const check = {
    phase: "running",
    token: state.mediaCheck.token + 1,
    controller,
    result: null,
    lastError: null,
    startedAt: started,
    request,
    modelId: config.model,
  };
  state.mediaCheck = check;
  state.testController = controller;
  state.testing = true;
  state.abortReason = null;
  state.phase = "running";
  renderTestControls();
  renderResult();
  const stillCurrent = () => state.mediaCheck === check;
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, config.timeout * 1000);
  const requests = [{ method: "GET", label: "/models/{id}", status: null }];

  try {
    let response = await proxyFetch(request, controller.signal);
    if (!stillCurrent()) return;
    requests[0].status = response.status;
    if (response.ok) {
      let raw;
      try {
        raw = await response.text();
      } catch (err) {
        if (!stillCurrent()) return;
        throw err;
      }
      if (!stillCurrent()) return;
      let data;
      try {
        data = JSON.parse(raw);
      } catch {
        throw new Failure({
          kind: "format",
          title: "预检响应不是合法 JSON",
          message: `单模型详情返回了 HTTP ${response.status}，但内容不是合法 JSON（或响应被截断）。`,
          hint: "确认 Base URL 指向 API 网关而不是网页。本次只发了只读 GET，没有生成媒体。",
          status: response.status,
          code: "BAD_JSON",
        });
      }
      const info = normalizeModelDetail(data);
      if (!info) {
        throw new Failure({
          kind: "format",
          title: "模型详情格式无法识别",
          message: "接口返回了 200，但没有可识别的模型元数据（缺少 protocols、输出模态等字段）。",
          hint: "可以改用「仅目录可见」的通用网关流程；这个响应里没有足够信息核对输出类型。本次没有生成媒体。",
          status: response.status,
          code: "UNKNOWN_DETAIL",
        });
      }
      check.phase = "done";
      check.result = {
        ...evaluateMediaDetail(info, config.kind, config.model),
        httpStatus: response.status,
        elapsedMs: Math.round(performance.now() - started),
        requests,
      };
    } else if (response.status === 404 || response.status === 405) {
      try {
        await response.text();
      } catch (err) {
        if (!stillCurrent()) return;
        throw err;
      }
      if (!stillCurrent()) return;
      const listRequest = buildModelsPageRequest("openai-chat", config.baseUrl, config.apiKey, null);
      requests.push({ method: "GET", label: "/models", status: null });
      let listResponse;
      try {
        listResponse = await proxyFetch(listRequest, controller.signal);
      } catch (err) {
        if (err instanceof Failure) {
          err.title = "详情不可用，回退目录也失败";
          err.message = `单模型详情返回 HTTP ${response.status}；回退 GET /models 时：${err.message}`;
        }
        throw err;
      }
      if (!stillCurrent()) return;
      requests[requests.length - 1].status = listResponse.status;
      let listRaw;
      try {
        listRaw = await listResponse.text();
      } catch (err) {
        if (!stillCurrent()) return;
        throw err;
      }
      if (!stillCurrent()) return;
      if (!listResponse.ok) {
        const detail = parseErrorMessage(listRaw);
        throw new Failure({
          kind: "http",
          title: `回退读取模型目录失败 · HTTP ${listResponse.status}`,
          message: detail
            ? safeText(detail, config.apiKey, 1200)
            : `单模型详情返回 HTTP ${response.status}；回退 GET /models 返回 HTTP ${listResponse.status}。`,
          hint: mediaHttpHint(listResponse.status),
          status: listResponse.status,
          code: `HTTP ${listResponse.status}`,
        });
      }
      let data;
      try {
        data = JSON.parse(listRaw);
      } catch {
        throw new Failure({
          kind: "format",
          title: "回退的模型目录不是合法 JSON",
          message: `详情接口返回 HTTP ${response.status}；回退的 GET /models 返回 HTTP ${listResponse.status}，但内容不是合法 JSON。`,
          hint: "确认 Base URL 指向 API 网关。本次只发了只读 GET，没有生成媒体。",
          status: listResponse.status,
          code: "BAD_CATALOG",
        });
      }
      let parsed;
      try {
        parsed = parseModelsPage("openai-chat", data);
      } catch (err) {
        throw new Failure({
          kind: "format",
          title: "回退的模型目录格式不符",
          message: safeText(err?.message || err, config.apiKey, 800),
          hint: `详情接口返回 HTTP ${response.status}；回退目录也不是 OpenAI 风格的模型列表。本次只发了只读 GET，没有生成媒体。`,
          status: listResponse.status,
          code: "BAD_CATALOG",
        });
      }
      const found = parsed.models.some((model) => model.id === config.model);
      check.phase = "done";
      check.result = {
        status: found ? "listed" : "missing",
        tone: found ? "info" : "warn",
        badge: found ? "仅目录可见" : "目录未找到",
        modelId: config.model,
        kind: config.kind,
        info: null,
        detailStatus: response.status,
        httpStatus: listResponse.status,
        elapsedMs: Math.round(performance.now() - started),
        requests,
      };
    } else {
      let raw = "";
      try {
        raw = await response.text();
      } catch (err) {
        if (!stillCurrent()) return;
        throw err;
      }
      if (!stillCurrent()) return;
      const detail = parseErrorMessage(raw);
      throw new Failure({
        kind: "http",
        title: `只读预检返回 HTTP ${response.status}`,
        message: detail ? safeText(detail, config.apiKey, 1200) : `服务端返回了 HTTP ${response.status}，没有附带错误说明。`,
        hint: mediaHttpHint(response.status),
        status: response.status,
        code: `HTTP ${response.status}`,
      });
    }
  } catch (err) {
    if (!stillCurrent()) return;
    let failure;
    if (err instanceof Failure) {
      failure = err;
    } else if (timedOut) {
      failure = new Failure({
        kind: "timeout",
        title: "只读预检超时",
        message: `超过 ${config.timeout} 秒没有返回，已断开只读 GET。`,
        hint: "没有发送任何生成请求。可以稍后重试或调大超时；超时只说明这次只读请求没在时限内完成。",
        code: "TIMEOUT",
      });
    } else if (controller.signal.aborted && state.abortReason === "user") {
      failure = new Failure({
        kind: "aborted",
        title: "已取消只读预检",
        message: "你点了停止，面板立即断开这次只读 GET。",
        hint: "没有发送任何生成请求；已取得的目录识别结果会保留。",
        code: "CANCELLED",
      });
    } else {
      failure = new Failure({
        kind: "unexpected",
        title: "只读预检失败",
        message: safeText(err?.message || err || "未知错误。", config.apiKey, 900),
        hint: "没有发送任何生成请求。请重试；若持续失败，检查本地面板服务是否仍在运行。",
        code: "UNEXPECTED",
      });
    }
    check.phase = failure.kind === "aborted" || failure.kind === "timeout" ? "aborted" : "error";
    check.lastError = {
      kind: failure.kind,
      title: failure.title,
      message: failure.message,
      hint: failure.hint || "",
      status: failure.status ?? null,
      code: failure.code || "",
    };
    check.result = {
      modelId: config.model,
      kind: config.kind,
      elapsedMs: Math.round(performance.now() - started),
      requests,
    };
  } finally {
    clearTimeout(timer);
    if (stillCurrent()) {
      state.testing = false;
      if (state.testController === controller) state.testController = null;
      state.abortReason = null;
      state.phase = check.phase;
      renderTestControls();
      renderResult();
    }
  }
}

// ---------------------------------------------------------------------------
// Real image / video generation (explicitly confirmed, may cost money)
// ---------------------------------------------------------------------------

function isGenerating() {
  const run = state.mediaRun;
  return Boolean(run && state.testing && GEN_ACTIVE_PHASES.has(run.phase));
}

function hasPendingGeneration() {
  return Boolean(state.mediaRun?.resumeMode);
}

function isGenerationLocked() {
  return isGenerating() || hasPendingGeneration();
}

function isMediaPreflightActive() {
  if (state.taskType === "text") return false;
  const check = state.mediaCheck;
  const result = check.result;
  return check.phase === "done"
    && Boolean(result)
    && result.status === "active"
    && result.declaredKind === state.taskType
    && result.modelId === state.model.trim();
}

function formatBytes(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return "—";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 102400 ? 1 : 0)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(n < 104857600 ? 1 : 0)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

function genParamsForRequest(kind, body, extraKeys) {
  return {
    size: typeof body.size === "string" ? body.size : "",
    n: kind === "image" ? body.n ?? null : null,
    seconds: kind === "video" ? body.seconds ?? null : null,
    responseFormat: kind === "image" ? body.response_format ?? "" : "",
    extraKeys: extraKeys || [],
  };
}

function describeGenParams(kind, params) {
  if (!params) return "";
  const parts = [];
  if (kind === "image") {
    parts.push(`尺寸 ${params.size || "由服务端决定"}`);
    parts.push(`张数 ${params.n ?? "—"}`);
    parts.push(`返回格式 ${params.responseFormat || "由服务端决定"}`);
  } else {
    parts.push(`尺寸 ${params.size || "由网关决定（不发送 size）"}`);
    parts.push(`时长 ${params.seconds ?? "—"} 秒`);
  }
  if (params.extraKeys?.length) parts.push(`附加参数 ${params.extraKeys.length} 项`);
  return parts.join(" · ");
}

function formatGenerationRequests(requests) {
  if (!Array.isArray(requests) || requests.length === 0) return "尚未发出请求";
  const groups = [];
  for (const item of requests) {
    const outcome = item.status !== null && item.status !== undefined ? `HTTP ${item.status}` : "未收到响应";
    const text = `${item.method} ${item.label} → ${outcome}`;
    const last = groups[groups.length - 1];
    if (last && last.text === text) last.count++;
    else groups.push({ text, count: 1 });
  }
  return groups.map((group) => `${group.text}${group.count > 1 ? ` ×${group.count}` : ""}`).join("；");
}

function prepareGenerationConfig() {
  clearAllInvalid();
  if (!MEDIA_UI[state.taskType] || !isMediaPreflightActive()) {
    toast("请先完成只读预检：模型声明输出需与当前任务匹配、生命周期正常，才能真实生成。", "warn", 3800);
    return null;
  }
  const model = state.model.trim();
  if (!model) {
    markInvalid(el.model, "请先填写模型名称。");
    return null;
  }
  if (!state.prompt.trim()) {
    markInvalid(el.prompt, "请先写一段生成提示词，再确认真实生成。");
    el.prompt.focus();
    return null;
  }
  const extra = readExtraJson();
  if (!extra.ok) {
    markInvalid(el.extraJson, extra.error, { openAdvanced: true });
    return null;
  }
  const values = state.media[state.taskType];
  const config = {
    kind: state.taskType,
    baseUrl: state.baseUrl.trim(),
    apiKey: effectiveApiKey(),
    model,
    prompt: state.prompt,
    size: values.size,
    n: values.n,
    seconds: values.seconds,
    responseFormat: values.responseFormat,
    extra: extra.value,
  };
  try {
    const request = buildGenerationRequest({
      kind: config.kind,
      baseUrl: config.baseUrl,
      apiKey: config.apiKey,
      model: config.model,
      prompt: config.prompt,
      size: config.size,
      n: config.kind === "image" ? config.n : undefined,
      seconds: config.kind === "video" ? config.seconds : undefined,
      responseFormat: config.kind === "image" ? config.responseFormat : undefined,
      extra: config.extra,
    });
    const coreKeys = new Set(["model", "prompt", "size", "n", "seconds", "response_format"]);
    const extraKeys = Object.keys(extra.value).filter((key) => !coreKeys.has(key));
    const params = genParamsForRequest(config.kind, request.body, extraKeys);
    const actual = {
      ...config,
      prompt: request.body.prompt,
      model: request.body.model,
      n: request.body.n,
      seconds: request.body.seconds,
      size: params.size,
      responseFormat: params.responseFormat,
    };
    return { config: actual, request, params, signature: connectionSignature() };
  } catch (err) {
    const message = err?.message || String(err);
    if (/提示词/.test(message)) markInvalid(el.prompt, message);
    else if (/张数/.test(message)) markInvalid(el.mediaCount, message);
    else if (/时长/.test(message)) markInvalid(el.mediaSeconds, message);
    else if (/返回格式/.test(message)) markInvalid(el.mediaResponseFormat, message);
    else if (/模型/.test(message)) markInvalid(el.model, message);
    else toast(`生成请求无法构造：${message}`, "warn", 3800);
    return null;
  }
}

function genHttpHint(status, stage, detail = "", kind = "") {
  if (status === 401 || status === 403) {
    return stage === "request"
      ? "Key 被网关拒绝、缺失或无权调用这个模型。检查 Key 的权限、额度与复制时是否带入多余字符。不要用同一个 Key 反复重试。"
      : "读取结果时鉴权失败：链接可能过期或无权访问。任务本身可能仍在上游运行；到网关控制台核对，避免重复提交。";
  }
  if (status === 429) {
    return stage === "request"
      ? "触发了限流、额度或余额限制，生成请求没有成功返回。先到网关核对额度与服务端说明，不要立即重复点击生成。"
      : "状态查询 / 下载被限流；任务可能仍在上游运行。稍后可点「继续查询」或「继续获取结果」（仅 GET），不会重复生成。";
  }
  if (status === 400 || status === 422) {
    if (stage === "request") {
      if (kind === "video" && /video[_\s-]?size[_\s-]?unsupported|size[_\s-]?unsupported|unsupported[_\s-]?size/i.test(detail)) {
        return "网关拒绝了这次视频请求的 size 参数：当前填写的像素宽高不是这个网关接受的值。这是提交阶段的参数校验失败，响应里没有任务 ID，面板没有进入生成等待；通常不会生成或计费，最终以网关账单为准。请把「画面尺寸」留空后重新生成：留空时请求体不再发送 size，由网关使用默认值（如果网关默认分辨率更高，费用可能更高）。若网关文档指定了支持的尺寸或分辨率格式，也可以按文档填写后再试。";
      }
      return "网关拒绝了生成参数。检查模型名、尺寸、张数 / 时长和返回格式；不同模型的字段支持不同，可在高级选项的附加 JSON 里补充参数（核心字段仍以面板为准），或查看网关文档。";
    }
    return "请求参数不被这个只读查询 / 下载接口接受。可在网关控制台查看任务，或确认未产生重复生成请求。";
  }
  if (status === 404 || status === 405 || status === 415) {
    if (stage === "poll") return "状态查询接口不可用（HTTP " + status + "）或任务 ID 无效。任务可能仍在上游运行；请对照网关文档，不要直接重复提交生成。";
    if (stage === "content") return "已完成的任务没有返回可下载内容（HTTP " + status + "）；链接可能过期，或网关不支持该下载路径。";
    if (stage === "asset") return "媒体下载地址返回 HTTP " + status + "：链接可能过期，或需要额外授权。面板下载外部素材时不带 API Key。";
    return "网关可能没有提供这个生成端点，或模型 / 接口地址不匹配。面板默认按 OpenAI 风格 POST /images/generations 或 /videos 发送；不会自动改发别的生成端点，以免重复计费。请对照网关文档。";
  }
  if (status >= 500) {
    if (stage === "asset" || stage === "content") {
      return "取回生成结果时上游暂时异常；生成结果可能已经产生。可点「继续获取结果」（仅 GET）重试，面板不会重新提交生成或重复计费。";
    }
    return stage === "request"
      ? "上游或网关暂时异常。请求可能没有创建任务，也可能已被受理；先到网关控制台核对，再决定是否重试，避免重复计费。"
      : "上游或网关暂时异常；任务可能仍在运行。稍后可点「继续查询」或「继续获取结果」（仅 GET），不会重复提交。";
  }
  return stage === "request"
    ? "生成请求没有成功返回。先查看服务端说明并到网关控制台核对任务与计费，再决定是否重试。"
    : "没有取得结果。任务可能仍在上游运行，请先核对，不要直接重复提交生成。";
}

async function raiseGenerationHttp(response, config, stage) {
  let raw = "";
  try { raw = await response.text(); } catch { /* status alone is still useful */ }
  const detail = parseErrorMessage(raw);
  const stageTitle = stage === "request"
    ? config.kind === "image" ? "真实生图请求失败" : "视频生成任务提交失败"
    : stage === "poll" ? "查询生成状态失败"
      : stage === "content" ? "下载生成视频失败" : "下载生成结果失败";
  throw new Failure({
    kind: "generation-http",
    title: `${stageTitle} · HTTP ${response.status}`,
    message: detail ? safeText(detail, config.apiKey, 1600) : `服务端返回了 HTTP ${response.status}，没有附带错误说明。`,
    hint: genHttpHint(response.status, stage, detail, config.kind),
    status: response.status,
    code: `HTTP ${response.status}`,
  });
}

async function timedProxy({ request, parentSignal, timeoutMs, label, entry, consume, timeoutHint }) {
  const local = new AbortController();
  let timedOut = false;
  const onAbort = () => local.abort();
  if (parentSignal.aborted) local.abort();
  else parentSignal.addEventListener("abort", onAbort, { once: true });
  const timer = setTimeout(() => {
    timedOut = true;
    local.abort();
  }, timeoutMs);
  try {
    const response = await proxyFetch(request, local.signal);
    if (entry) entry.status = response.status;
    return await consume(response, local.signal);
  } catch (err) {
    if (timedOut && !parentSignal.aborted) {
      throw new Failure({
        kind: "timeout",
        title: `${label}超时`,
        message: `${label}超过 ${Math.round(timeoutMs / 1000)} 秒没有完成，面板已停止等待这个请求。`,
        hint: timeoutHint || "请求可能已到达上游；先到网关控制台核对，避免重复提交或计费。",
        code: "GEN_TIMEOUT",
      });
    }
    throw err;
  } finally {
    clearTimeout(timer);
    parentSignal.removeEventListener("abort", onAbort);
  }
}

function sleepAbortable(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    let timer = null;
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };
    timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, Math.max(0, ms));
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function mediaHeaderMime(value) {
  return String(value || "").split(";")[0].trim().toLowerCase();
}

function decodeBase64Bytes(value) {
  let text = String(value ?? "").trim();
  text = text.replace(/^data:[^,]*,/i, "");
  text = text.replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/");
  if (!text) throw new Error("内联 base64 数据为空。");
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(text)) throw new Error("内联 base64 数据格式无效。");
  while (text.length % 4) text += "=";
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function decodeDataUrlBytes(dataUrl) {
  const match = /^data:([^;,]*)((?:;[^,;]*)*),([\s\S]*)$/.exec(dataUrl);
  if (!match) throw new Error("内联媒体数据格式无效。");
  const hint = (match[1] || "").toLowerCase();
  if (/;base64/i.test(match[2])) return { bytes: decodeBase64Bytes(match[3]), hint };
  let decoded;
  try { decoded = decodeURIComponent(match[3]); } catch { throw new Error("内联媒体数据编码无效。"); }
  return { bytes: new TextEncoder().encode(decoded), hint };
}

function inlineMediaToBlob(value, hint, kind) {
  const maxBytes = kind === "video" ? 512 * 1024 * 1024 : 48 * 1024 * 1024;
  if (String(value).length > Math.ceil((maxBytes * 4) / 3) + 2048) {
    throw new Error(`内联${kind === "image" ? "图片" : "视频"}数据超过面板的 ${formatBytes(maxBytes)} 上限。`);
  }
  let bytes;
  let mimeHint = hint || "";
  if (/^data:/i.test(value)) {
    const decoded = decodeDataUrlBytes(value);
    bytes = decoded.bytes;
    mimeHint = decoded.hint || mimeHint;
  } else {
    bytes = decodeBase64Bytes(value);
  }
  if (bytes.length > maxBytes) {
    throw new Error(`内联${kind === "image" ? "图片" : "视频"}数据超过面板的 ${formatBytes(maxBytes)} 上限。`);
  }
  const mime = sniffGeneratedMime(bytes, mimeHint);
  if (!mime || !mime.startsWith(`${kind}/`)) {
    throw new Error(`内联数据不是受支持的${kind === "image" ? "栅格图片" : "视频"}格式。`);
  }
  return new Blob([bytes], { type: mime });
}

async function readAssetBlob(response, kind, signal) {
  const maxBytes = kind === "video" ? 512 * 1024 * 1024 : 48 * 1024 * 1024;
  const headerLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(headerLength) && headerLength > maxBytes) {
    try { await response.body?.cancel(); } catch { /* ignore */ }
    throw new Failure({
      kind: "format",
      title: "生成结果文件超过面板上限",
      message: `响应声明文件约 ${formatBytes(headerLength)}，超过${kind === "video" ? "视频" : "图片"}的 ${formatBytes(maxBytes)} 内存显示上限。`,
      hint: "面板不会把超大文件加载到页面。可到网关控制台查看或下载；没有重新提交生成。",
      code: "MEDIA_TOO_LARGE",
    });
  }
  const mimeHint = mediaHeaderMime(response.headers.get("content-type"));
  let bytes;
  if (!response.body) {
    bytes = new Uint8Array(await response.arrayBuffer());
  } else {
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    while (true) {
      if (signal.aborted) {
        try { await reader.cancel(); } catch { /* ignore */ }
        throw new DOMException("Aborted", "AbortError");
      }
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        try { await reader.cancel(); } catch { /* ignore */ }
        throw new Failure({
          kind: "format",
          title: "生成结果文件超过面板上限",
          message: `下载内容超过 ${formatBytes(maxBytes)}，面板已停止接收，避免占满浏览器内存。`,
          hint: "可到网关控制台查看或下载；没有重新提交生成。",
          code: "MEDIA_TOO_LARGE",
        });
      }
      chunks.push(value);
    }
    bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
  }
  if (!bytes.length) throw new Error("下载到的媒体文件为空。");
  const mime = sniffGeneratedMime(bytes, mimeHint);
  if (!mime || !mime.startsWith(`${kind}/`)) {
    throw new Failure({
      kind: "format",
      title: `生成结果不是可显示的${kind === "image" ? "图片" : "视频"}`,
      message: `取回约 ${formatBytes(bytes.length)} 的 ${mimeHint || "未知类型"} 内容，但文件头不像受支持的${kind === "image" ? "栅格图片" : "视频"}。错误页、JSON、SVG 等不会被当作媒体显示。`,
      hint: "链接可能已过期、需要授权，或上游返回了错误说明。面板下载外部素材时不带 API Key；也不会用重复生成来重试。",
      code: "BAD_MEDIA",
    });
  }
  return new Blob([bytes], { type: mime });
}

async function fetchGeneratedAsset(kind, run, config, { url = null, request = null, label, stage }) {
  const assetRequest = request || buildAssetDownloadRequest(url, kind);
  const entry = { method: "GET", label, status: null };
  run.requests.push(entry);
  const timeoutMs = kind === "video" ? GEN_TIMING.video.contentMs : GEN_TIMING.image.assetMs;
  const timeoutHint = kind === "video"
    ? "下载视频结果超时；面板没有重新提交生成。可点「继续获取结果」重试（仅 GET）。"
    : "下载图片超时；面板没有重新生成。可点「继续获取结果」重试（仅 GET）。";
  return await timedProxy({
    request: assetRequest,
    parentSignal: run.controller.signal,
    timeoutMs,
    label,
    entry,
    timeoutHint,
    consume: async (response, signal) => {
      if (!response.ok) await raiseGenerationHttp(response, config, stage);
      return await readAssetBlob(response, kind, signal);
    },
  });
}

async function materializeImages(entries, run, config) {
  const images = [];
  const failures = [];
  for (const entry of entries) {
    if (run.controller.signal.aborted) throw new DOMException("Aborted", "AbortError");
    const reasons = [];
    let blob = null;
    if (entry.b64) {
      try { blob = inlineMediaToBlob(entry.b64, entry.mimeHint, "image"); }
      catch (err) { reasons.push(err); }
    }
    if (!blob && entry.dataUrl) {
      try { blob = inlineMediaToBlob(entry.dataUrl, entry.mimeHint || mediaHeaderMime(entry.dataUrl.slice(0, entry.dataUrl.indexOf(","))), "image"); }
      catch (err) { reasons.push(err); }
    }
    if (!blob && entry.url) {
      try {
        const resolved = resolveGeneratedAssetUrl(config.baseUrl, entry.url);
        if (/^data:/i.test(resolved)) blob = inlineMediaToBlob(resolved, entry.mimeHint, "image");
        else blob = await fetchGeneratedAsset("image", run, config, { url: resolved, label: "下载返回的图片 URL", stage: "asset" });
      } catch (err) {
        if (run.controller.signal.aborted || err?.name === "AbortError") throw err;
        reasons.push(err);
      }
    }
    if (blob) {
      images.push({
        blob,
        objectUrl: URL.createObjectURL(blob),
        mime: blob.type,
        bytes: blob.size,
        revisedPrompt: entry.revisedPrompt || "",
      });
    } else {
      failures.push(reasons[reasons.length - 1] || new Error("没有可用的图片数据。"));
    }
  }
  return { images, failures };
}

async function fetchImagesResult(run, config) {
  try {
    const { images, failures } = await materializeImages(run.imageEntries || [], run, config);
    if (!images.length) {
      const first = failures[0];
      const firstMessage = first instanceof Error ? first.message : String(first || "所有图片条目都无法下载或解码。");
      // 单个下游素材失败时保留原始错误类型 / HTTP 状态，方便区分“已生成但取不回”。
      if (failures.length === 1 && first instanceof Failure) throw first;
      throw new Failure({
        kind: "asset",
        title: "图片已返回，但面板没能取回可显示的图片",
        message: firstMessage,
        hint: (run.imageEntries || []).some((entry) => entry.url)
          ? "图片可能已真实生成，只是下载或解码失败。可点「继续获取结果」重新下载（只发 GET，不会重复生图），或到网关控制台查看。"
          : "响应里的内联图片数据无法解码。请到网关控制台核对，不要直接重复提交；面板不会自动重新生图。",
        code: "IMAGE_FETCH",
      });
    }
    run.images = images;
    run.notes = [];
    if (failures.length) {
      const firstMessage = failures[0] instanceof Error ? failures[0].message : String(failures[0]);
      run.notes.push(`还有 ${failures.length} 个图片条目未取回：${firstMessage}`);
    }
    if (run.requestedN && images.length < run.requestedN) {
      run.notes.push(`请求 ${run.requestedN} 张，实际返回 ${images.length} 张可显示图片。`);
    }
  } catch (err) {
    if ((run.imageEntries || []).some((entry) => entry.url)) run.resumeMode = "download";
    throw err;
  }
}

function payloadErrorText(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return "";
  if (payload.error !== undefined && payload.error !== null) return parseErrorMessage(JSON.stringify({ error: payload.error }));
  if (payload.success === false) return parseErrorMessage(JSON.stringify(payload));
  return "";
}

function raisePayloadError(payload, config, title) {
  const detail = payloadErrorText(payload);
  if (!detail) return false;
  throw new Failure({
    kind: "provider",
    title,
    message: safeText(detail, config.apiKey, 1500),
    hint: "这是网关在响应里给出的错误说明。若请求可能已经创建任务或被计费，先到网关控制台核对，不要直接重复提交。",
    code: "API_ERROR",
  });
}

function videoJobFailure(job, config) {
  const detail = job.error ? safeText(job.error, config.apiKey, 1400) : "上游把任务标为失败，但没有附带具体原因。";
  return new Failure({
    kind: "provider",
    title: "视频生成任务失败",
    message: detail,
    hint: "可以到网关控制台查看任务详情、失败原因与计费记录。若要重试，需要重新确认并发起新的生成请求，可能再次计费。",
    code: job.rawStatus ? `JOB ${job.rawStatus.toUpperCase()}` : "VIDEO_FAILED",
  });
}

function canResumeVideoResult(job) {
  return Boolean(job && (job.videoUrl || (job.id && job.id !== "" && job.idKind === "video")));
}

async function fetchVideoResult(run, job, config) {
  run.phase = "downloading";
  run.resumeMode = null;
  if (job.rawStatus) run.rawStatus = job.rawStatus;
  if (job.progress !== null && job.progress !== undefined) run.progress = job.progress;
  renderGeneration();
  try {
    let blob = null;
    let sourceError = null;
    if (job.b64) {
      try { blob = inlineMediaToBlob(job.b64, job.mimeHint, "video"); }
      catch (err) { sourceError = err; }
    }
    if (!blob && job.videoUrl) {
      try {
        const resolved = resolveGeneratedAssetUrl(config.baseUrl, job.videoUrl);
        if (/^data:/i.test(resolved)) blob = inlineMediaToBlob(resolved, job.mimeHint, "video");
        else blob = await fetchGeneratedAsset("video", run, config, { url: resolved, label: "下载返回的视频 URL", stage: "asset" });
      } catch (err) {
        if (run.controller.signal.aborted || err?.name === "AbortError") throw err;
        sourceError = err;
      }
    }
    if (!blob && job.id && job.idKind === "video") {
      try {
        const request = buildVideoContentRequest({ baseUrl: config.baseUrl, apiKey: config.apiKey, id: job.id });
        blob = await fetchGeneratedAsset("video", run, config, { request, label: "/videos/{id}/content", stage: "content" });
      } catch (err) {
        if (sourceError && !(err instanceof Failure) && !run.controller.signal.aborted) throw sourceError;
        throw err;
      }
    }
    if (!blob) {
      if (sourceError) throw sourceError;
      const err = new Failure({
        kind: "format",
        title: "视频任务完成，但响应里没有可下载的视频",
        message: job.idKind === "task"
          ? "任务已标记完成，但没有返回 video_url，也不是 OpenAI 风格的视频 ID，面板不知道去哪里下载成品。"
          : "任务已标记完成，但没有返回视频地址，也没有可用的视频 ID 去下载内容。",
        hint: "请检查网关文档或控制台；面板不会猜测其他生成接口，也不会重复 POST。",
        code: "NO_VIDEO",
      });
      run.resumeMode = null;
      throw err;
    }
    run.video = { blob, objectUrl: URL.createObjectURL(blob), mime: blob.type, bytes: blob.size };
    run.resumeMode = null;
  } catch (err) {
    if (err instanceof Failure && err.code === "NO_VIDEO") {
      run.resumeMode = null;
    } else if (canResumeVideoResult(job)) {
      run.resumeMode = "download";
    } else {
      run.resumeMode = null;
    }
    throw err;
  }
}

async function fetchVideoStatusOnce(run, config, job, idKind) {
  const request = buildVideoPollRequest({ baseUrl: config.baseUrl, apiKey: config.apiKey, job, idKind });
  const entry = { method: "GET", label: idKind === "task" ? "/tasks/{id}" : "/videos/{id}", status: null };
  run.requests.push(entry);
  return await timedProxy({
    request,
    parentSignal: run.controller.signal,
    timeoutMs: GEN_TIMING.video.pollMs,
    label: "查询生成状态",
    entry,
    timeoutHint: "查询生成状态超时；任务仍可能在上游运行。可点「继续查询状态」再以只读 GET 获取，不会重复提交生成。",
    consume: async (response) => {
      if (!response.ok) await raiseGenerationHttp(response, config, "poll");
      const raw = await response.text();
      try {
        return JSON.parse(raw);
      } catch {
        throw new Failure({
          kind: "format",
          title: "查询生成状态的响应不是合法 JSON",
          message: `状态接口返回 HTTP ${response.status}，但内容不是合法 JSON（或响应被截断）。`,
          hint: "任务可能仍在上游运行。可点「继续查询状态」重试（只发 GET），不会重复提交生成。",
          code: "BAD_POLL_JSON",
        });
      }
    },
  });
}

async function pollVideoJob(run, config, initialJob) {
  let job = { ...initialJob };
  run.resumeMode = null;
  run.phase = "polling";
  run.pollCount = run.pollCount || 0;
  renderGeneration();
  let waitMs = GEN_TIMING.video.firstPollMs;
  const deadline = performance.now() + GEN_TIMING.video.totalMs;
  while (true) {
    const remaining = deadline - performance.now();
    if (remaining <= 0) {
      run.resumeMode = "poll";
      throw new Failure({
        kind: "timeout",
        title: "等待视频生成超时",
        message: `已等待超过 ${Math.round(GEN_TIMING.video.totalMs / 60_000)} 分钟仍未取回视频，面板停止轮询。`,
        hint: job.id
          ? `任务「${job.id}」没有被取消，上游可能仍在生成并计费。可点「继续查询状态」按原任务 ID 只读查询，或到网关控制台处理。`
          : "上游可能仍在生成并计费。可到网关控制台查看任务状态，避免重复提交。",
        code: "WAIT_TIMEOUT",
      });
    }
    await sleepAbortable(Math.min(waitMs, remaining), run.controller.signal);
    run.pollCount++;
    renderGeneration();
    let data;
    try {
      try {
        data = await fetchVideoStatusOnce(run, config, job, job.idKind === "task" ? "task" : "video");
      } catch (err) {
        // 只读兼容回退：某些网关把 task_id 放在 /videos/{id}，或反过来。只在 HTTP 404/405 时
        // 尝试另一个 GET 查询入口一次；绝不重发 POST。
        if (err instanceof Failure && (err.status === 404 || err.status === 405) && !run.controller.signal.aborted) {
          const alt = job.idKind === "task" ? "video" : "task";
          const altData = await fetchVideoStatusOnce(run, config, job, alt);
          job.idKind = alt;
          data = altData;
        } else {
          throw err;
        }
      }
    } catch (err) {
      // 无论超时、格式还是中止，任务已经存在：允许通过「继续查询状态」只读重试。
      run.resumeMode = "poll";
      renderGeneration();
      throw err;
    }
    const next = extractVideoJob(data);
    if (!next) {
      run.resumeMode = "poll";
      throw new Failure({
        kind: "format",
        title: "无法识别生成状态响应",
        message: "状态查询返回了 HTTP 200 的 JSON，但没有找到 status / task_status / 视频地址等可识别字段。",
        hint: `任务「${job.id || "未知"}」仍可能在上游运行并计费。可点「继续查询状态」再试（只发 GET），或到网关控制台查看。`,
        code: "BAD_POLL_SHAPE",
      });
    }
    const merged = {
      ...job,
      ...next,
      id: next.id || job.id,
      idKind: job.idKind,
      videoUrl: next.videoUrl || job.videoUrl,
      b64: next.b64 || job.b64,
      mimeHint: next.mimeHint || job.mimeHint,
      error: next.error || (next.status === "failed" ? job.error : "") || job.error,
      rawStatus: next.rawStatus || job.rawStatus,
      progress: next.progress ?? job.progress,
    };
    job = merged;
    run.job = job;
    run.rawStatus = job.rawStatus || "";
    run.progress = job.progress ?? null;
    renderGeneration();
    if (job.status === "failed") {
      run.resumeMode = null;
      throw videoJobFailure(job, config);
    }
    if (job.status === "completed" || ((job.status === null || job.status === "unknown") && (job.videoUrl || job.b64))) {
      await fetchVideoResult(run, job, config);
      return;
    }
    waitMs = Math.min(Math.round(waitMs * 1.25), GEN_TIMING.video.maxPollMs);
  }
}

async function runImageGeneration(run, prepared) {
  const { config, request } = prepared;
  run.phase = "submitting";
  renderGeneration();
  const outcome = await timedProxy({
    request,
    parentSignal: run.controller.signal,
    timeoutMs: GEN_TIMING.image.postMs,
    label: "真实生图请求",
    entry: run.requests[0],
    timeoutHint: "真实生图请求在时限内没有返回。请求可能已到达上游并被计费，任务也可能仍在处理；不要直接重复提交，先到网关控制台核对生成记录。",
    consume: async (response, signal) => {
      if (!response.ok) await raiseGenerationHttp(response, config, "request");
      const mime = mediaHeaderMime(response.headers.get("content-type"));
      if (mime.startsWith("image/")) {
        return { directBlob: await readAssetBlob(response, "image", signal) };
      }
      const raw = await response.text();
      let data;
      try { data = JSON.parse(raw); } catch {
        throw new Failure({
          kind: "format",
          title: "真实生图响应不是合法 JSON",
          message: `网关返回 HTTP ${response.status}，但响应不是合法 JSON（或响应被截断），也不是图片二进制。`,
          hint: "先到网关控制台确认是否已经创建任务或被计费，不要直接重复提交。",
          code: "BAD_JSON",
        });
      }
      return { data };
    },
  });
  run.requestedN = config.n;
  if (outcome.directBlob) {
    run.images = [{
      blob: outcome.directBlob,
      objectUrl: URL.createObjectURL(outcome.directBlob),
      mime: outcome.directBlob.type,
      bytes: outcome.directBlob.size,
      revisedPrompt: "",
    }];
    run.notes = ["网关直接返回了图片二进制，而不是 JSON 图片列表。"];
    return;
  }
  const entries = extractImages(outcome.data);
  if (!entries.length) {
    if (raisePayloadError(outcome.data, config, "真实生图返回了错误")) return;
    throw new Failure({
      kind: "format",
      title: "真实生图响应里没有可显示的图片",
      message: "网关返回了 HTTP 200，但面板没有找到支持的图片字段（data[].url、data[].b64_json、images[] 等）。",
      hint: "响应可能是另一种任务格式或自定义结构。先到网关控制台确认是否已生成 / 已计费，不要直接重复提交。",
      code: "NO_IMAGE",
    });
  }
  run.imageEntries = entries;
  run.phase = "downloading";
  renderGeneration();
  await fetchImagesResult(run, config);
}

async function runVideoGeneration(run, prepared) {
  const { config, request } = prepared;
  run.phase = "submitting";
  renderGeneration();
  const outcome = await timedProxy({
    request,
    parentSignal: run.controller.signal,
    timeoutMs: GEN_TIMING.video.postMs,
    label: "提交视频生成任务",
    entry: run.requests[0],
    timeoutHint: "提交视频任务的请求在时限内没有返回。请求可能已到达上游并创建了计费任务；不要直接重复提交，先到网关控制台核对任务记录。",
    consume: async (response, signal) => {
      if (!response.ok) await raiseGenerationHttp(response, config, "request");
      const mime = mediaHeaderMime(response.headers.get("content-type"));
      if (mime.startsWith("video/")) {
        return { directBlob: await readAssetBlob(response, "video", signal) };
      }
      const raw = await response.text();
      let data;
      try { data = JSON.parse(raw); } catch {
        throw new Failure({
          kind: "format",
          title: "视频生成提交响应不是合法 JSON",
          message: `网关返回 HTTP ${response.status}，但响应不是合法 JSON（或响应被截断），也不是视频二进制。`,
          hint: "先到网关控制台确认是否已经创建任务或被计费，不要直接重复提交。",
          code: "BAD_JSON",
        });
      }
      return { data };
    },
  });
  run.submittedAt = performance.now();
  if (outcome.directBlob) {
    run.video = {
      blob: outcome.directBlob,
      objectUrl: URL.createObjectURL(outcome.directBlob),
      mime: outcome.directBlob.type,
      bytes: outcome.directBlob.size,
    };
    run.notes = ["网关直接返回了视频二进制，而不是异步任务。"];
    return;
  }
  const job = extractVideoJob(outcome.data);
  if (!job) {
    if (raisePayloadError(outcome.data, config, "视频生成任务被网关拒绝")) return;
    throw new Failure({
      kind: "format",
      title: "无法识别视频生成提交响应",
      message: "网关返回了 HTTP 200 的 JSON，但没有可识别的任务 ID、status 或视频地址。",
      hint: "先到网关控制台确认是否已创建任务 / 已计费，不要直接重复提交；面板不会把未知格式当作成功或失败任务。",
      code: "UNKNOWN_VIDEO_RESPONSE",
    });
  }
  run.job = job;
  run.rawStatus = job.rawStatus || "";
  run.progress = job.progress ?? null;
  if (job.status === "failed") {
    run.resumeMode = null;
    throw videoJobFailure(job, config);
  }
  const hasInlineMedia = Boolean(job.videoUrl || job.b64);
  if (job.status === "completed" || ((job.status === null || job.status === "unknown") && hasInlineMedia)) {
    await fetchVideoResult(run, job, config);
    return;
  }
  if (!job.id) {
    if (raisePayloadError(outcome.data, config, "视频生成任务没有返回可查询的任务")) return;
    throw new Failure({
      kind: "format",
      title: "视频任务尚未完成，但响应里没有任务 ID",
      message: "网关返回了非完成状态，但面板没有找到 id / task_id，无法继续查询进度。",
      hint: "到网关控制台确认任务是否已经创建并计费，不要直接重复提交；面板不会把未知状态当作成功。",
      code: "NO_VIDEO_JOB_ID",
    });
  }
  // 有任务 ID 但还没有成品：进入只读轮询。
  run.phase = "polling";
  renderGeneration();
  await pollVideoJob(run, config, job);
}

function buildGenerationFailure(err, run, config) {
  if (run.controller?.signal.aborted || state.abortReason === "user") {
    const hasJob = Boolean(run.job?.id);
    const hasMaybeMedia = run.phase === "downloading" && run.kind === "image";
    return {
      kind: "aborted",
      title: "已停止等待生成结果",
      message: hasJob
        ? "你点了「停止等待」：面板不再轮询这个任务，也不再取回结果。"
        : hasMaybeMedia
          ? "你点了停止：面板停止取回已经返回的图片。"
          : "你点了停止：面板已断开，不再等待生成请求返回。",
      hint: hasJob
        ? `任务「${run.job.id}」没有被取消：面板没有发送取消请求，它可能仍在上游生成并计费。可点「继续查询状态」用原任务 ID 只读查询，或到网关控制台处理。`
        : run.resumeMode === "download"
          ? "生成请求已经成功返回，停止不会撤回已产生的费用；可点「继续获取结果」重新取回（仅 GET）。"
          : "如果生成请求已经到达上游，仍可能创建任务并计费；停止等待不等于取消或免费。请到网关控制台核对。",
      code: "CANCELLED",
    };
  }
  if (err instanceof Failure) {
    return {
      kind: err.kind,
      title: err.title,
      message: safeText(err.message, config.apiKey, 1600),
      hint: safeText(err.hint || "", config.apiKey, 1400),
      code: err.code || "",
      status: err.status ?? null,
    };
  }
  return {
    kind: "unexpected",
    title: "真实生成流程异常",
    message: safeText(err?.message || String(err || "未知错误。"), config.apiKey, 1200),
    hint: "检查本地面板服务是否仍在运行。若生成请求已经发出，先到网关控制台核对任务与计费，避免重复提交。",
    code: "UNEXPECTED",
  };
}

async function startGeneration(prepared) {
  if (!prepared || state.testing || hasPendingGeneration()) return;
  const { config, request } = prepared;
  if (!isMediaPreflightActive()
    || prepared.signature !== connectionSignature()
    || config.kind !== state.taskType
    || config.model !== state.model.trim()) {
    toast("配置或只读预检状态已经变化，请重新预检并确认后再生成。", "warn", 3800);
    return;
  }
  const previousToken = state.mediaRun?.token || 0;
  revokeRunMedia(state.mediaRun);
  clearGenerationOutputDom();
  const controller = new AbortController();
  const run = {
    ...freshGeneration(previousToken + 1),
    phase: "submitting",
    controller,
    kind: config.kind,
    model: config.model,
    baseUrl: config.baseUrl,
    signature: prepared.signature,
    prompt: config.prompt,
    params: prepared.params,
    startedAt: performance.now(),
    requestedN: config.n ?? 0,
    requests: [{ method: "POST", label: config.kind === "image" ? "/images/generations" : "/videos", status: null }],
  };
  state.mediaRun = run;
  state.testing = true;
  state.testController = controller;
  state.abortReason = null;
  state.phase = "running";
  renderTestControls();
  renderResult();
  const stillCurrent = () => state.mediaRun === run;
  try {
    if (config.kind === "image") await runImageGeneration(run, prepared);
    else await runVideoGeneration(run, prepared);
    if (!stillCurrent()) return;
    run.phase = "done";
    run.resumeMode = null;
    run.finishedAt = performance.now();
    run.elapsedMs = Math.round(run.finishedAt - run.startedAt);
  } catch (err) {
    if (!stillCurrent()) return;
    const issue = buildGenerationFailure(err, run, config);
    run.lastError = issue;
    run.phase = issue.kind === "aborted" ? "aborted" : "failed";
    run.finishedAt = performance.now();
    run.elapsedMs = Math.round(run.finishedAt - run.startedAt);
  } finally {
    if (stillCurrent()) {
      run.controller = null;
      state.testing = false;
      if (state.testController === controller) state.testController = null;
      state.abortReason = null;
      state.phase = run.phase;
      renderTestControls();
      renderResult();
    }
  }
}

async function resumeGeneration() {
  if (state.testing) return;
  const run = state.mediaRun;
  if (!run || !run.resumeMode) return;
  const mode = run.resumeMode;
  const controller = new AbortController();
  run.controller = controller;
  run.phase = mode === "poll" ? "polling" : "downloading";
  run.lastError = null;
  run.resumeMode = null;
  state.testing = true;
  state.testController = controller;
  state.abortReason = null;
  state.phase = "running";
  renderTestControls();
  renderResult();
  const config = {
    kind: run.kind,
    baseUrl: run.baseUrl,
    apiKey: effectiveApiKey(),
    model: run.model,
    timeout: Number(state.timeout) || 90,
  };
  const stillCurrent = () => state.mediaRun === run;
  try {
    if (run.kind === "image") {
      if (mode !== "download") throw new Error("未知的图片恢复方式。");
      await fetchImagesResult(run, config);
    } else {
      if (!run.job) throw new Error("缺少已提交的视频任务信息，无法继续。");
      if (mode === "download") await fetchVideoResult(run, run.job, config);
      else await pollVideoJob(run, config, run.job);
    }
    if (!stillCurrent()) return;
    run.phase = "done";
    run.resumeMode = null;
    run.lastError = null;
    run.finishedAt = performance.now();
    run.elapsedMs = Math.round(run.finishedAt - run.startedAt);
  } catch (err) {
    if (!stillCurrent()) return;
    const issue = buildGenerationFailure(err, run, config);
    run.lastError = issue;
    run.phase = issue.kind === "aborted" ? "aborted" : "failed";
    run.finishedAt = performance.now();
    run.elapsedMs = Math.round(run.finishedAt - run.startedAt);
  } finally {
    if (stillCurrent()) {
      run.controller = null;
      state.testing = false;
      if (state.testController === controller) state.testController = null;
      state.abortReason = null;
      state.phase = run.phase;
      renderTestControls();
      renderResult();
    }
  }
}

function revokeRunMedia(run) {
  if (!run) return;
  for (const image of run.images || []) {
    if (image.objectUrl) {
      try { URL.revokeObjectURL(image.objectUrl); } catch { /* ignore */ }
    }
  }
  if (run.video?.objectUrl) {
    try { URL.revokeObjectURL(run.video.objectUrl); } catch { /* ignore */ }
  }
}

function clearGenerationOutputDom() {
  if (!el.genOutput) return;
  el.genOutput.hidden = true;
  delete el.genOutput.dataset.token;
  el.genImages.replaceChildren();
  el.genImages.dataset.count = "";
  el.genImages.hidden = true;
  el.genImages.dataset.rendered = "";
  try {
    el.genVideo.pause();
  } catch { /* ignore */ }
  el.genVideo.removeAttribute("src");
  try { el.genVideo.load(); } catch { /* ignore */ }
  el.genVideoWrap.hidden = true;
  el.genSave.hidden = true;
  el.genSave.removeAttribute("href");
}

function resetGeneration({ render = true } = {}) {
  const current = state.mediaRun;
  if (current && state.testing && GEN_ACTIVE_PHASES.has(current.phase)) return false;
  revokeRunMedia(current);
  clearGenerationOutputDom();
  state.mediaRun = freshGeneration((current?.token || 0) + 1);
  if (render && state.taskType !== "text") {
    renderTestControls();
    renderResult();
  }
  return true;
}

function abandonGeneration() {
  if (state.testing || !hasPendingGeneration()) return;
  resetGeneration({ render: true });
  toast("已放弃追踪这个任务。面板不会取消上游任务，它可能仍在运行或计费。", "warn", 4600);
}

function startPrimaryAction() {
  if (state.taskType === "text") void startTest();
  else void startMediaCheck();
}

function scheduleRender() {
  if (state.renderQueued) return;
  state.renderQueued = true;
  requestAnimationFrame(() => {
    state.renderQueued = false;
    renderResult();
  });
}

function startTicker() {
  if (state.ticker) clearInterval(state.ticker);
  state.ticker = setInterval(() => {
    if (!state.run || state.phase !== "running") return;
    el.metricTotal.textContent = formatMs(state.run.elapsed(performance.now()));
  }, 100);
}

function feedRun(run, kind, payload, key) {
  try {
    if (kind === "sse") run.handleSseData(payload, performance.now());
    else run.feedNdjsonLine(payload, performance.now());
  } catch (err) {
    if (err instanceof Failure) throw err;
    throw protocolFailure(err, key);
  }
}

async function startTest() {
  if (state.testing) return;
  const prepared = prepareTest();
  if (!prepared) return;
  const { config, request } = prepared;
  const token = ++state.testToken;
  const run = new ProbeRun({ protocol: config.protocol, stream: config.stream, probe: config.probe });
  run.start(performance.now());
  const controller = new AbortController();
  state.run = run;
  state.phase = "running";
  state.testing = true;
  state.abortReason = null;
  state.lastError = null;
  state.testController = controller;
  delete el.copyAnswer.dataset.original;
  const copyLabel = el.copyAnswer.querySelector("span");
  if (copyLabel) copyLabel.textContent = "复制";
  el.copyAnswer.classList.remove("is-copied");
  el.copyAnswer.hidden = true;
  startTicker();
  renderTestControls();
  renderResult();
  const now = () => performance.now();
  const timer = setTimeout(() => {
    if (state.run === run && state.testing) {
      state.abortReason = "timeout";
      controller.abort();
    }
  }, config.timeout * 1000);

  try {
    const response = await proxyFetch(request, controller.signal);
    if (token !== state.testToken || state.run !== run) return;
    if (!response.ok) {
      let raw = "";
      try {
        raw = await response.text();
      } catch (err) {
        if (state.abortReason) throw err;
      }
      run.markFailed(now());
      const detail = parseErrorMessage(raw);
      throw new Failure({
        kind: "http",
        title: `接口返回 HTTP ${response.status}`,
        message: detail ? safeText(detail, config.apiKey, 1200) : `服务端返回了 HTTP ${response.status}，没有附带错误说明。`,
        hint: httpStatusHint(response.status, detail, config.baseUrl),
        status: response.status,
        code: `HTTP ${response.status}`,
      });
    }
    const contentType = response.headers.get("content-type") || "";
    run.markHeaders(response.status, contentType, now());
    scheduleRender();

    if (run.streamRequested) {
      const lowerType = contentType.toLowerCase();
      const jsonInsteadOfStream = config.protocol !== "ollama"
        && !lowerType.includes("text/event-stream")
        && (lowerType.includes("application/json") || lowerType.includes("+json"));
      if (jsonInsteadOfStream) {
        let raw;
        try {
          raw = await response.text();
        } catch (err) {
          if (state.abortReason) throw err;
          throw err;
        }
        let data;
        try {
          data = JSON.parse(raw);
        } catch {
          throw new Failure({
            kind: "format",
            title: "响应不是合法 JSON",
            message: `请求了流式，但服务端返回了 ${contentType || "未知类型"} 的非 JSON 内容。`,
            hint: "检查接口地址与协议格式是否正确。",
          });
        }
        run.wholeResponseFallback = true;
        run.streamMode = false;
        try {
          run.handleWholeJson(data, now());
        } catch (err) {
          throw protocolFailure(err, config.apiKey);
        }
        run.markFinish(now());
      } else {
        run.streamMode = true;
        const reader = response.body?.getReader();
        if (!reader) {
          throw new Failure({
            kind: "format",
            title: "响应没有可读取的响应体",
            message: "服务端返回了成功状态，但浏览器没有读到任何响应体。",
            hint: "稍后重试，或检查网关是否异常地返回了空响应。",
          });
        }
        const decoder = config.protocol === "ollama"
          ? createNdjsonDecoder((line) => feedRun(run, "ndjson", line, config.apiKey))
          : createSseDecoder((payload) => feedRun(run, "sse", payload, config.apiKey));
        const textDecoder = new TextDecoder("utf-8");
        let stoppedByProbe = false;
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            const text = textDecoder.decode(value, { stream: true });
            if (text) decoder.feed(text);
            scheduleRender();
            if (run.probeStopped) {
              stoppedByProbe = true;
              break;
            }
          }
          if (stoppedByProbe) {
            run.markFinish(now());
            try {
              await reader.cancel();
            } catch {
              // ignore
            }
            controller.abort();
          } else {
            const tail = textDecoder.decode();
            if (tail) decoder.feed(tail);
            decoder.end();
            run.assertStreamUsable();
            run.markFinish(now());
          }
        } catch (err) {
          if (run.probeStopped) {
            if (run.finishAt === null) run.markFinish(now());
          } else {
            throw err;
          }
        }
      }
    } else {
      let raw;
      try {
        raw = await response.text();
      } catch (err) {
        if (state.abortReason) throw err;
        throw err;
      }
      let data;
      try {
        data = JSON.parse(raw);
      } catch {
        throw new Failure({
          kind: "format",
          title: "响应不是合法 JSON",
          message: `服务端返回了 HTTP ${response.status}，但内容不是合法 JSON（或响应被截断）。`,
          hint: "检查接口地址和协议格式；有些网关会用非 JSON 的 HTML 页面报错。",
        });
      }
      run.streamMode = false;
      try {
        run.handleWholeJson(data, now());
      } catch (err) {
        throw protocolFailure(err, config.apiKey);
      }
      run.markFinish(now());
    }
    if (token === state.testToken && state.run === run) state.phase = "done";
  } catch (err) {
    if (token !== state.testToken || state.run !== run) return;
    const failedAt = now();
    let failure = null;
    if (err instanceof Failure) {
      if (run.failedAt === null) run.markFailed(failedAt);
      failure = err;
    } else if (state.abortReason === "user") {
      run.markFailed(failedAt);
      failure = userAbortFailure();
    } else if (state.abortReason === "timeout") {
      run.markFailed(failedAt);
      failure = timeoutFailure(config);
    } else if (run.probeStopped) {
      if (run.finishAt === null) run.markFinish(failedAt);
      state.phase = "done";
    } else if (run.headersAt !== null) {
      run.markFailed(failedAt);
      failure = new Failure({
        kind: "stream",
        title: "流在读取中途断开",
        message: safeText(err?.message || err || "连接被中断。", config.apiKey, 700),
        hint: "已保留收到的部分内容，但它不代表完整回复。可能是上游、网关或网络中断；稍后可重试。",
      });
    } else {
      run.markFailed(failedAt);
      failure = new Failure({
        kind: "unexpected",
        title: "请求测试失败",
        message: safeText(err?.message || err || "未知错误。", config.apiKey, 900),
        hint: "请重试；如果问题持续，检查本地面板服务的窗口是否仍在运行。",
      });
    }
    if (failure) {
      state.lastError = {
        kind: failure.kind,
        title: failure.title,
        message: failure.message,
        hint: failure.hint || "",
        status: failure.status ?? null,
        code: failure.code || "",
      };
      state.phase = failure.kind === "aborted" || failure.kind === "timeout" ? "aborted" : "error";
    }
  } finally {
    clearTimeout(timer);
    if (state.ticker) {
      clearInterval(state.ticker);
      state.ticker = null;
    }
    if (token === state.testToken) {
      state.testing = false;
      if (state.testController === controller) state.testController = null;
      state.abortReason = null;
      renderTestControls();
      renderResult();
    }
  }
}

function stopTest() {
  if (!state.testing || !state.testController) return;
  if (state.abortReason) return;
  state.abortReason = "user";
  el.stopTest.disabled = true;
  state.testController.abort();
}

function renderTestControls() {
  const media = state.taskType !== "text";
  const generating = isGenerating();
  const pending = hasPendingGeneration();
  el.runTest.disabled = state.testing || pending;
  el.runTest.classList.toggle("is-loading", state.testing && (!media || !generating));
  el.runLabel.textContent = media
    ? (state.testing && !generating ? "预检中…" : "只读预检")
    : (state.testing ? "测试中…" : "运行测试");
  el.runTest.title = media
    ? (pending ? "请先处理已提交但尚未取回结果的生成任务" : "只发送只读 GET 查询模型元数据；预检不会提交生成任务或发送提示词")
    : "";
  el.stopTest.hidden = !state.testing;
  el.stopTest.disabled = false;
  el.stopLabel.textContent = generating ? "停止等待" : "停止";
  const probeAvailable = !media && state.stream;
  el.probeToggle.disabled = !probeAvailable;
  el.probeLabel.classList.toggle("is-disabled", !probeAvailable);
  el.probeLabel.title = media ? "首增量即停只适用于文本流式测试" : state.stream ? "" : "先打开「流式」才能使用首增量即停";
  el.probeNote.hidden = media || !(state.stream && state.probe);
  renderGenerateControls();
}

// ---------------------------------------------------------------------------
// Result readout
// ---------------------------------------------------------------------------

function modeLabel(run) {
  if (run.probeStopped) return "探测模式 · 已主动断开";
  if (run.wholeResponseFallback) return "整包返回 · 非流式";
  if (run.streamMode) return run.protocol === "ollama" ? "流式 · NDJSON" : "流式 · SSE";
  if (run.streamRequested) {
    if (state.phase === "running" && run.headersAt === null) return "流式请求 · 等待响应头";
    if (state.phase === "running") return "流式请求 · 判定响应格式";
    return "流式请求 · 未收到流";
  }
  return state.phase === "running" ? "非流式请求 · 等待整包" : "非流式 · 整包";
}

function setPipe(step, stepState, text) {
  const node = el.pipeSteps[step];
  if (!node) return;
  node.dataset.state = stepState;
  const label = node.querySelector(".pipe-state");
  if (label) label.textContent = text;
}

function answerPlaceholder(run, phase) {
  const kind = state.lastError?.kind;
  if (phase === "running") {
    if (run.reasoning) return "模型正在思考，尚未输出正文…";
    if (!run.streamRequested) return "正在等待完整响应…";
    if (run.headersAt === null) return "正在等待响应头…";
    return "等待第一个正文增量…";
  }
  if (kind === "aborted") {
    return run.reasoning ? "已手动停止：只收到了思考增量，还没有可见正文。" : "在收到可见正文前已手动停止。";
  }
  if (kind === "timeout") {
    return run.reasoning ? "等待超时：只收到了思考增量，还没有可见正文。" : "等待超时，没有收到可见正文。";
  }
  if (phase === "done") {
    if (run.probeStopped) {
      return run.firstRealKind === "reasoning"
        ? "探测模式下只取了首个思考增量，还没有可见正文。"
        : "探测模式下取到首个正文增量后就断开了，后续内容未继续接收。";
    }
    if (run.firstRealMs === null) return "没有收到可见正文或思考内容。";
    if (run.firstRealKind === "reasoning") {
      const reason = String(run.finishReason ?? "").toLowerCase();
      if (reason === "length" || reason === "max_tokens" || reason === "max_output_tokens") {
        return "输出上限被思考内容占满，没有可见正文。";
      }
      return "只收到思考内容，没有可见正文。";
    }
    return "没有收到可见正文。";
  }
  return run.reasoning ? "只收到思考内容，还没有可见正文。" : "没有收到可见正文。";
}

function formatUsageText(usage, phase) {
  if (!usage) {
    if (phase === "running") return "等待服务端返回…";
    return "未返回用量数据 · 不代表免费";
  }
  const parts = [];
  const input = usage.input_tokens;
  const output = usage.output_tokens;
  let total = usage.total_tokens;
  let computed = false;
  if (input !== undefined) parts.push(`输入 ${input}`);
  if (output !== undefined) parts.push(`输出 ${output}`);
  if (total === undefined && input !== undefined && output !== undefined) {
    total = input + output;
    computed = true;
  }
  if (total !== undefined) parts.push(`合计 ${total}${computed ? "（分项相加）" : ""}`);
  if (parts.length === 0) return "服务端没有可识别的用量字段 · 不代表免费";
  return parts.join(" · ");
}

function formatMediaRequests(requests) {
  if (!Array.isArray(requests) || requests.length === 0) return "未完成任何只读请求";
  return requests.map((request) => {
    const outcome = request.status !== null && request.status !== undefined ? `HTTP ${request.status}` : "未收到响应";
    return `GET ${request.label} → ${outcome}`;
  }).join("；");
}

function renderGenerateControls() {
  if (!el.generateMedia) return;
  const media = state.taskType !== "text";
  const ready = isMediaPreflightActive();
  const generating = isGenerating();
  const pending = hasPendingGeneration();
  const run = state.mediaRun;
  const copy = media ? GEN_COPY[state.taskType] : null;
  el.generateMedia.hidden = !media;
  el.generateMedia.disabled = !media || state.testing || pending || !ready;
  el.generateMedia.classList.toggle("is-loading", generating);
  el.generateLabel.textContent = generating ? "生成中…" : "真实生成…";
  let reason = "";
  if (media) {
    if (generating) reason = "真实生成进行中，请在下方结果区查看进度或停止等待。";
    else if (pending) reason = "已提交的任务还没有取回结果；请先在结果区继续查询，或放弃追踪，避免重复计费。";
    else if (!ready) reason = "先完成只读预检；只有声明输出与当前任务匹配、生命周期正常时才能真实生成。";
    else reason = "真实调用生成接口，可能产生费用；点击后会先弹出确认并需要勾选，不会直接发送。";
  }
  el.generateMedia.title = reason;
  const showInline = media && ready && run.phase === "idle";
  el.mediaGenGate.hidden = !showInline;
  if (showInline && copy) {
    el.mediaGenGateTitle.textContent = `连通性已确认，可以试真实${copy.verb}`;
    el.mediaGenGateDesc.textContent = state.taskType === "image"
      ? "真实调用会消耗你的网关额度，可能按张数、尺寸计费；点击后还要再确认并勾选。"
      : "真实提交视频任务可能需要等待几十秒到几分钟，并产生费用；点击后还要再确认并勾选，停止等待不会取消已提交的任务。";
    el.genOpenInlineLabel.textContent = copy.inlineButton;
    el.genOpenInline.disabled = state.testing || pending;
    el.genOpenInline.title = el.genOpenInline.disabled ? (pending ? "先前任务还没有结果，请先处理" : "当前不能发起真实生成") : reason;
  } else {
    el.genOpenInline.disabled = true;
  }
  // 真实生成进行中或还有已提交的任务没取回结果时，锁定会影响任务归属的配置。
  const lock = isGenerationLocked();
  for (const node of [el.baseUrl, el.apiKey, el.model, el.prompt, el.extraJson, el.timeout, el.mediaSize, el.mediaCount, el.mediaSeconds, el.mediaResponseFormat, el.maxTokens]) {
    if (node) node.disabled = lock;
  }
  if (el.resetBase) el.resetBase.disabled = lock;
  if (el.resetConnection) el.resetConnection.disabled = lock;
  if (el.goModels) el.goModels.disabled = lock;
  for (const chip of el.taskChips) chip.disabled = lock;
  for (const chip of el.protocolPicker.querySelectorAll(".protocol-chip")) {
    chip.disabled = lock || (media && chip.dataset.protocol !== "openai-chat");
  }
}

function setGenStage(node, textNode, stage, text) {
  if (!node || !textNode) return;
  node.dataset.state = stage;
  textNode.textContent = text;
}

function assetFileStem(run) {
  const model = String(run.model || "model").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "model";
  const date = new Date(run.finishedAt || Date.now());
  const pad = (value) => String(value).padStart(2, "0");
  const stamp = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
  return `modelprobe-${model}-${stamp}`;
}

function extensionForMime(mime) {
  const map = {
    "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif", "image/avif": "avif",
    "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov", "video/ogg": "ogv",
  };
  return map[mime] || "bin";
}

function clearVideoElement() {
  if (!el.genVideo) return;
  try { el.genVideo.pause(); } catch { /* ignore */ }
  el.genVideo.removeAttribute("src");
  try { el.genVideo.load(); } catch { /* ignore */ }
}

function renderGenerationOutput(run) {
  if (el.genOutput.dataset.token === String(run.token)) return;
  el.genImages.replaceChildren();
  clearVideoElement();
  el.genVideoWrap.hidden = true;
  el.genSave.hidden = true;
  el.genSave.removeAttribute("href");
  const stem = assetFileStem(run);
  if (run.kind === "image") {
    el.genImages.hidden = !(run.images && run.images.length);
    el.genImages.dataset.count = String(run.images?.length || 0);
    run.images.forEach((item, index) => {
      const figure = h("figure", "gen-figure");
      const frame = h("div", "gen-image-frame");
      const image = document.createElement("img");
      image.src = item.objectUrl;
      image.alt = `真实生成图片 ${index + 1}（${run.model}）`;
      image.decoding = "async";
      image.loading = "eager";
      const caption = h("figcaption", "gen-figcaption");
      const label = h("span", "gen-figure-label", `${index + 1} / ${run.images.length}`);
      const meta = h("span", "gen-figure-meta", formatBytes(item.bytes));
      const updateMeta = () => {
        if (image.naturalWidth > 0) meta.textContent = `${image.naturalWidth} × ${image.naturalHeight} · ${formatBytes(item.bytes)}`;
      };
      image.addEventListener("load", updateMeta);
      image.addEventListener("error", () => {
        meta.textContent = `无法预览（${formatBytes(item.bytes)}），可尝试保存`;
      });
      const save = document.createElement("a");
      save.className = "gen-save-inline";
      save.href = item.objectUrl;
      save.download = `${stem}-${index + 1}.${extensionForMime(item.mime)}`;
      save.textContent = "保存图片";
      caption.append(label, meta, save);
      frame.append(image);
      figure.append(frame, caption);
      if (item.revisedPrompt) {
        const details = h("details", "gen-revised");
        details.append(h("summary", "", "上游改写后的提示词"), h("p", "", item.revisedPrompt));
        figure.append(details);
      }
      el.genImages.append(figure);
      if (image.complete) updateMeta();
    });
  } else if (run.video) {
    el.genImages.hidden = true;
    el.genVideoWrap.hidden = false;
    el.genVideo.src = run.video.objectUrl;
    el.genVideo.dataset.mime = run.video.mime;
    el.genSave.href = run.video.objectUrl;
    el.genSave.download = `${stem}.${extensionForMime(run.video.mime)}`;
    el.genSave.hidden = false;
    try { el.genVideo.load(); } catch { /* ignore */ }
  }
  el.genOutput.dataset.token = String(run.token);
}

function renderGeneration() {
  renderGenerateControls();
  if (state.taskType === "text") return;
  const run = state.mediaRun;
  if (!run || run.phase === "idle") {
    el.generationBox.hidden = true;
    el.genOutput.hidden = true;
    el.genError.hidden = true;
    el.genResumeActions.hidden = true;
    el.genProgressLine.textContent = "";
    el.genRequestLog.textContent = "";
    return;
  }
  const copy = GEN_COPY[run.kind] || GEN_COPY.image;
  const active = GEN_ACTIVE_PHASES.has(run.phase);
  const firstRequest = run.requests?.[0];
  const firstStatus = firstRequest?.status ?? null;
  const accepted = firstStatus !== null && firstStatus >= 200 && firstStatus < 300;
  el.generationBox.hidden = false;
  el.genKindTag.textContent = copy.tag;
  el.genHeading.textContent = copy.heading;
  el.genRequestSummary.textContent = `${run.model} · ${describeGenParams(run.kind, run.params)} · 已确认的请求`;

  let statusLabel;
  let tone = "running";
  if (run.phase === "submitting") statusLabel = "提交生成请求…";
  else if (run.phase === "polling") statusLabel = "等待生成…";
  else if (run.phase === "downloading") statusLabel = "取回结果…";
  else if (run.phase === "done") {
    tone = "ok";
    statusLabel = run.kind === "image" ? `生成完成 · ${run.images.length} 张` : "视频生成完成";
  } else if (run.phase === "aborted") {
    tone = "warn";
    statusLabel = "已停止等待";
  } else {
    tone = run.resumeMode ? "warn" : "error";
    statusLabel = run.resumeMode ? (run.resumeMode === "poll" ? "任务状态待取回" : "生成结果待取回") : "生成失败";
  }
  el.genStatus.dataset.tone = tone;
  el.genStatusText.textContent = statusLabel;
  // 只要本次页面里有真实生成记录，顶部状态就展示生成状态；预检本身仍保留在下方。
  el.resultStatus.dataset.tone = tone;
  el.resultStatusText.textContent = statusLabel;

  // 阶段一：提交
  if (run.phase === "submitting") {
    setGenStage(el.genStageSubmit, el.genStageSubmitText, "active", `POST ${firstRequest?.label || ""} · 等待响应`);
  } else if (accepted) {
    setGenStage(el.genStageSubmit, el.genStageSubmitText, "done", `HTTP ${firstStatus} · ${run.kind === "image" ? "网关已返回响应" : "任务请求已被受理"}`);
  } else if (run.phase === "aborted" && firstStatus === null) {
    setGenStage(el.genStageSubmit, el.genStageSubmitText, "warn", "已停止等待 · 是否送达未知");
  } else if (firstStatus !== null) {
    setGenStage(el.genStageSubmit, el.genStageSubmitText, "error", `HTTP ${firstStatus} · 未成功`);
  } else {
    setGenStage(el.genStageSubmit, el.genStageSubmitText, "error", "未收到 HTTP 响应");
  }

  // 阶段二：等待生成
  if (run.phase === "submitting") {
    setGenStage(el.genStageWait, el.genStageWaitText, "active", run.kind === "image" ? "等待模型返回图片…" : "等待网关受理任务…");
  } else if (run.phase === "polling") {
    const progressText = run.progress !== null && run.progress !== undefined ? ` · ${run.progress}%` : "";
    setGenStage(el.genStageWait, el.genStageWaitText, "active", `已受理 · ${run.rawStatus || "处理中"}${progressText}`);
  } else if (run.phase === "downloading" || run.phase === "done") {
    setGenStage(el.genStageWait, el.genStageWaitText, "done", run.kind === "image" ? "网关已返回图片结果" : "生成完成");
  } else if (run.phase === "aborted") {
    if (run.job?.id) setGenStage(el.genStageWait, el.genStageWaitText, "warn", "已停止等待 · 任务未取消");
    else if (run.kind === "image" && accepted) setGenStage(el.genStageWait, el.genStageWaitText, "done", "网关已返回结果");
    else setGenStage(el.genStageWait, el.genStageWaitText, "skipped", "未等到生成结果");
  } else {
    if (run.kind === "image" && accepted) setGenStage(el.genStageWait, el.genStageWaitText, "done", "网关已返回响应");
    else if (run.kind === "video" && run.lastError?.title === "视频生成任务失败") setGenStage(el.genStageWait, el.genStageWaitText, "error", "上游报告任务失败");
    else if (run.job?.id) setGenStage(el.genStageWait, el.genStageWaitText, "warn", "任务可能仍在上游运行");
    else setGenStage(el.genStageWait, el.genStageWaitText, "skipped", "未进入生成等待");
  }

  // 阶段三：取回结果
  if (run.phase === "submitting" || run.phase === "polling") {
    setGenStage(el.genStageFetch, el.genStageFetchText, "pending", "等待生成结果");
  } else if (run.phase === "downloading") {
    setGenStage(el.genStageFetch, el.genStageFetchText, "active", run.kind === "image" ? "正在取回图片文件…" : "正在下载视频成品…");
  } else if (run.phase === "done") {
    setGenStage(el.genStageFetch, el.genStageFetchText, "done", run.kind === "image" ? `已取回 ${run.images.length} 张` : `已取回视频 · ${formatBytes(run.video?.bytes)}`);
  } else if (run.phase === "aborted") {
    setGenStage(el.genStageFetch, el.genStageFetchText, "warn", run.kind === "image" && accepted ? "结果未取回 · 可继续获取" : "已停止 · 结果未取回");
  } else if (run.resumeMode) {
    setGenStage(el.genStageFetch, el.genStageFetchText, "warn", "结果待取回 · 可仅 GET 重试");
  } else {
    setGenStage(el.genStageFetch, el.genStageFetchText, "error", "未取回结果");
  }

  const elapsed = run.elapsedMs ?? (run.startedAt ? Math.round(performance.now() - run.startedAt) : null);
  let progressLine = "";
  if (run.phase === "submitting") {
    progressLine = run.kind === "image"
      ? "已发出真实生图请求，等待网关返回图片；模型生成可能需要数十秒。"
      : "已发出 POST /videos，等待网关受理任务。";
  } else if (run.phase === "polling") {
    const percent = run.progress !== null && run.progress !== undefined ? ` · 进度 ${run.progress}%` : "";
    progressLine = `任务 ${run.job?.id || "—"} · 状态 ${run.rawStatus || "等待更新"}${percent} · 已等待 ${formatMs(elapsed)} · 第 ${run.pollCount} 次只读查询`;
  } else if (run.phase === "downloading") {
    progressLine = run.kind === "image" ? "正在取回图片文件…" : "视频已生成，正在取回成品（文件可能较大）…";
  } else if (run.phase === "done") {
    progressLine = run.kind === "image"
      ? `已真实生成并取回 ${run.images.length} 张图片 · 总耗时 ${formatMs(run.elapsedMs)}`
      : `已真实生成并取回视频 · 总耗时 ${formatMs(run.elapsedMs)}`;
  }
  el.genProgressLine.hidden = !progressLine;
  el.genProgressLine.textContent = progressLine;

  const issue = run.lastError;
  el.genError.hidden = !issue;
  if (issue) {
    el.genError.classList.toggle("soft", issue.kind === "aborted");
    el.genErrorHeadline.textContent = issue.title || "生成失败";
    el.genErrorCode.textContent = issue.code || "";
    el.genErrorMessage.textContent = issue.message || "";
    el.genErrorHint.textContent = issue.hint || "";
  }

  const canResume = Boolean(run.resumeMode) && !active;
  el.genResumeActions.hidden = !canResume;
  if (canResume) {
    el.genResume.disabled = state.testing;
    el.genResume.textContent = run.resumeMode === "poll"
      ? "继续查询状态（仅 GET）"
      : run.kind === "image" ? "继续获取图片（仅 GET）" : "继续获取视频（仅 GET）";
  }

  if (run.phase === "done") {
    el.genOutput.hidden = false;
    el.genOutputTitle.textContent = copy.doneTitle;
    el.genOutputMeta.textContent = run.kind === "image"
      ? `${run.images.length} 张 · 耗时 ${formatMs(run.elapsedMs)}`
      : `时长 ${run.params?.seconds ?? "—"} 秒 · ${formatBytes(run.video?.bytes)} · 耗时 ${formatMs(run.elapsedMs)}`;
    el.genOutputNote.textContent = run.notes?.length ? run.notes.join(" ") : "以上是本次真实生成的原始结果。";
    renderGenerationOutput(run);
  } else {
    el.genOutput.hidden = true;
  }
  el.genRequestLog.textContent = `真实请求轨迹：${formatGenerationRequests(run.requests)}`;
}

let pendingGeneration = null;

function openGenerateDialog() {
  if (state.testing) return;
  if (hasPendingGeneration()) {
    toast("已有一个已提交但未取回结果的任务。请先在结果区继续查询，或放弃追踪，避免重复提交与重复计费。", "warn", 4200);
    return;
  }
  if (!isMediaPreflightActive()) {
    toast("请先完成只读预检：模型声明输出需与当前任务匹配、生命周期正常，才能真实生成。", "warn", 3800);
    return;
  }
  const prepared = prepareGenerationConfig();
  if (!prepared) return;
  const { config, request, params } = prepared;
  const copy = GEN_COPY[config.kind];
  let endpoint;
  try { endpoint = new URL(request.url); } catch { endpoint = null; }
  if (!endpoint) {
    toast("生成请求地址无效，请检查 Base URL。", "warn", 3600);
    return;
  }
  pendingGeneration = prepared;
  el.genConfirmTitle.textContent = copy.confirmTitle;
  el.genConfirmWarning.textContent = config.kind === "image"
    ? `下一步会真实调用「${config.model}」生成 ${config.n} 张图片，可能立即扣费或消耗额度。面板不掌握你网关的单价，无法预估金额；请确认这是你愿意付费的测试。`
    : `下一步会真实调用「${config.model}」生成 ${config.seconds} 秒视频，可能立即扣费或预扣额度。视频通常需要等待几十秒到几分钟。面板不掌握你网关的单价，无法预估金额；请确认这是你愿意付费的测试。`;
  const rows = [
    ["动作", `真实${copy.verb} · 会调用模型`],
    ["模型", config.model],
    ["请求地址", `POST ${endpoint.origin}${endpoint.pathname}`],
    ["参数", describeGenParams(config.kind, params)],
    ["提示词", `${Array.from(config.prompt).length} 字符 · 请求体里可查看全文`],
  ];
  el.genConfirmSummary.replaceChildren();
  for (const [name, value] of rows) {
    const row = h("div", "dialog-row");
    row.append(h("span", "dialog-key", name), h("span", "dialog-value", value));
    el.genConfirmSummary.append(row);
  }
  el.genConfirmBody.textContent = JSON.stringify(request.body, null, 2);
  el.genConfirmCheck.checked = false;
  el.genConfirmGo.disabled = true;
  el.genConfirmGoLabel.textContent = copy.confirmButton;
  if (!el.generateDialog.open) el.generateDialog.showModal();
  el.genConfirmCancel.focus();
}

function closeGenerateDialog() {
  if (el.generateDialog.open) el.generateDialog.close();
}

function renderMediaResult() {
  const ui = MEDIA_UI[state.taskType];
  const check = state.mediaCheck;
  const phase = check.phase;
  const result = check.result;
  el.resultCard.dataset.task = state.taskType;
  el.resultCard.dataset.phase = phase;
  el.resultBody.hidden = true;
  el.mediaBody.hidden = true;

  if (phase === "idle") {
    el.resultEmpty.hidden = false;
    el.resultStatus.dataset.tone = "idle";
    el.resultStatusText.textContent = "等待只读预检";
    return;
  }

  el.resultEmpty.hidden = true;
  el.mediaBody.hidden = false;
  el.mediaErrorBox.hidden = true;
  el.mediaErrorBox.classList.remove("soft");
  el.mediaIdCard.hidden = true;
  el.mediaVerdict.hidden = true;
  el.mediaVerdict.dataset.tone = "ok";
  el.mediaOutputLabel.textContent = "声明输出";
  el.mediaMetricOutput.textContent = "—";
  el.mediaMetricOutput.classList.remove("has-value");
  el.mediaMetricProtocols.textContent = "等待模型元数据";
  el.mediaMetricState.classList.add("has-value");
  const elapsed = result?.elapsedMs ?? (check.startedAt ? Math.round(performance.now() - check.startedAt) : null);
  el.mediaMetricTime.textContent = elapsed === null ? "—" : formatMs(elapsed);
  el.mediaMetricTime.classList.toggle("has-value", elapsed !== null);
  const setCheck = (node, textNode, stateName, text) => {
    node.dataset.state = stateName;
    textNode.textContent = text;
  };

  if (phase === "running") {
    el.resultStatus.dataset.tone = "running";
    el.resultStatusText.textContent = "只读预检中…";
    el.mediaMetricState.textContent = "预检中";
    el.mediaMetricHttp.textContent = "GET /models/{id} · 等待响应";
    setCheck(el.mediaCheckHttp, el.mediaCheckHttpText, "active", "等待只读响应");
    setCheck(el.mediaCheckModel, el.mediaCheckModelText, "pending", "等待模型元数据");
    setCheck(el.mediaCheckKind, el.mediaCheckKindText, "pending", "等待核对声明输出");
    el.mediaConfirmedText.textContent = "正在等待只读 GET 返回；只读预检不会发送生成请求或提交提示词。";
    el.mediaTransportNote.textContent = "只读预检进行中 · 仅 GET，不调用生成端点";
    return;
  }

  if (phase === "done" && result) {
    el.resultStatus.dataset.tone = result.tone;
    el.resultStatusText.textContent = result.badge;

    if (result.info) {
      const info = result.info;
      const outputsText = info.outputModalities.length ? info.outputModalities.join(" + ") : "未声明";
      const protocolsText = info.protocols.length ? info.protocols.join(" · ") : "未声明";
      const inputsText = info.inputModalities.length ? info.inputModalities.join(" + ") : "未声明";
      el.mediaMetricState.textContent = "只读可达";
      el.mediaMetricHttp.textContent = `HTTP ${result.httpStatus} · GET /models/{id}`;
      if (info.outputModalities.length) {
        el.mediaMetricOutput.textContent = info.outputModalities.join(" + ");
        el.mediaMetricOutput.classList.add("has-value");
      }
      el.mediaMetricProtocols.textContent = info.protocols.length ? `协议 ${info.protocols.join(" / ")}` : "未声明协议";
      setCheck(el.mediaCheckHttp, el.mediaCheckHttpText, "done", `HTTP ${result.httpStatus} · Key 已被接受`);
      setCheck(el.mediaCheckModel, el.mediaCheckModelText, "done", `模型详情可读 · ${info.id || result.modelId}`);

      let kindCheckState = "done";
      let kindCheckText = `声明 ${outputsText} 输出 · 与「${ui.label}」适配一致`;
      let confirmed = `网关可达、Key 被接受；单模型元数据可读，声明输出为 ${outputsText}。`;
      let verdictText = `只读预检通过：网关可达、Key 被接受，模型元数据声明为${ui.label}输出。预检阶段没有发送提示词，也没有生成或返回任何${ui.label}；只读可达不等于上游一定能成功生成，要验证效果请在下方确认真实生成。`;
      if (result.status === "type-mismatch") {
        const actualLabel = KIND_LABELS[result.declaredKind] || result.declaredKind;
        kindCheckState = "warn";
        kindCheckText = `声明为「${actualLabel}」（输出：${outputsText}），当前是「${ui.label}」适配`;
        confirmed = `网关可达、Key 被接受；元数据可读，但声明类型是「${actualLabel}」（输出：${outputsText}），与当前「${ui.label}」适配不符。`;
        verdictText = `只读可达，但模型声明为「${actualLabel}」（输出：${outputsText}），与当前「${ui.label}」适配不符。请切换测试类型或换模型；预检阶段未发送生成请求。`;
      } else if (result.status === "inactive") {
        kindCheckState = "warn";
        kindCheckText = `输出类型匹配，但生命周期为 ${info.lifecycle || "非活跃"}`;
        confirmed = `网关可达、Key 被接受；元数据可读，声明输出为 ${outputsText}，但生命周期为 ${info.lifecycle || "非活跃"}。`;
        verdictText = `只读可达，但模型生命周期为 ${info.lifecycle || "非活跃"}，可能不可用。预检阶段未发送生成请求；只读可达不代表它现在能生成${ui.label}。`;
      } else if (result.status === "unknown-kind") {
        kindCheckState = "warn";
        kindCheckText = `声明输出：${outputsText}；协议：${protocolsText}。元数据没有声明可识别的输出类型`;
        confirmed = "网关可达、Key 被接受；元数据可读，但没有声明可识别的输出类型。";
        verdictText = `只读可达，但元数据没有声明可识别的输出类型，无法确认它属于当前${ui.label}适配。预检阶段未发送生成请求。`;
      }
      setCheck(el.mediaCheckKind, el.mediaCheckKindText, kindCheckState, kindCheckText);

      el.mediaIdCard.hidden = false;
      el.mediaIdLabel.textContent = "模型元数据";
      el.mediaKindGlyph.textContent = KIND_GLYPHS[result.declaredKind] || "？";
      el.mediaModelName.textContent = info.displayName || info.id || result.modelId;
      el.mediaModelId.textContent = info.id && info.id !== info.displayName ? `ID · ${info.id}` : "";
      el.mediaLifecycle.textContent = info.lifecycle || "生命周期未声明";
      el.mediaLifecycle.dataset.tone = result.status === "active" ? "ok" : "warn";
      el.mediaProtocols.textContent = protocolsText;
      el.mediaInputs.textContent = inputsText;
      el.mediaOutputs.textContent = info.outputModalities.length ? info.outputModalities.join(" + ") : "未声明";
      el.mediaLimits.textContent = info.limitsLabel || "未声明";
      el.mediaConfirmedText.textContent = confirmed;
      el.mediaTransportNote.textContent = `${formatMediaRequests(result.requests)}。预检阶段没有发送 POST、提交提示词或生成媒体。`;
      el.mediaVerdict.hidden = false;
      el.mediaVerdict.dataset.tone = result.tone;
      el.mediaVerdictMark.textContent = result.tone === "ok" ? "✓" : "!";
      el.mediaVerdictText.textContent = verdictText;
      return;
    }

    if (result.status === "listed" || result.status === "missing") {
      const listed = result.status === "listed";
      el.mediaMetricState.textContent = listed ? "仅目录可见" : "未找到";
      el.mediaMetricHttp.textContent = `详情 HTTP ${result.detailStatus} → 目录 HTTP ${result.httpStatus}`;
      el.mediaMetricProtocols.textContent = "列表不返回输出模态";
      setCheck(el.mediaCheckHttp, el.mediaCheckHttpText, "done", `HTTP ${result.httpStatus} · GET /models 可读，Key 已被接受`);
      if (listed) {
        setCheck(el.mediaCheckModel, el.mediaCheckModelText, "warn", `详情返回 HTTP ${result.detailStatus} · 但目录中列出了该名称`);
        setCheck(el.mediaCheckKind, el.mediaCheckKindText, "skipped", "仅目录可见，列表不返回输出模态");
        el.mediaIdCard.hidden = false;
        el.mediaIdLabel.textContent = "目录条目 · 无单模型元数据";
        el.mediaKindGlyph.textContent = KIND_GLYPHS[state.taskType] || "？";
        el.mediaModelName.textContent = result.modelId;
        el.mediaModelId.textContent = "";
        el.mediaLifecycle.textContent = "未提供";
        el.mediaLifecycle.dataset.tone = "warn";
        el.mediaProtocols.textContent = "未提供";
        el.mediaInputs.textContent = "未提供";
        el.mediaOutputs.textContent = "未提供";
        el.mediaLimits.textContent = "未提供";
        el.mediaConfirmedText.textContent = `网关可达、Key 被接受；GET /models 目录中能看到该模型名。单模型详情接口返回 HTTP ${result.detailStatus}，无法核对输出模态、生命周期或实际可用性。`;
        el.mediaVerdict.hidden = false;
        el.mediaVerdict.dataset.tone = "info";
        el.mediaVerdictMark.textContent = "!";
        el.mediaVerdictText.textContent = `仅在目录中可见：通用网关没有提供单模型详情，无法确认它一定是${ui.label}模型，也无法确认实际生成能力，因此不开放真实生成。只读预检没有发送生成请求。`;
      } else {
        setCheck(el.mediaCheckModel, el.mediaCheckModelText, "warn", `详情 HTTP ${result.detailStatus} · 回退目录中也未找到该名称`);
        setCheck(el.mediaCheckKind, el.mediaCheckKindText, "skipped", "未取得模型元数据，未核对输出类型");
        el.mediaConfirmedText.textContent = `网关可达、Key 被接受；但 GET /models/{id} 返回 HTTP ${result.detailStatus}，回退 GET /models 也没有找到「${result.modelId}」。`;
        el.mediaVerdict.hidden = false;
        el.mediaVerdict.dataset.tone = "warn";
        el.mediaVerdictMark.textContent = "!";
        el.mediaVerdictText.textContent = "未能确认这个模型：详情接口不可用，目录里也没有该名称。可能名称有误、已下线，或未对这个 Key 开放。只读预检没有发送生成请求。";
      }
      el.mediaTransportNote.textContent = `${formatMediaRequests(result.requests)}。只读预检阶段没有发送 POST 或生成请求。`;
      return;
    }
  }

  // error / aborted
  const issue = check.lastError || { kind: "unexpected", title: "只读预检失败", message: "未知错误。", hint: "", code: "" };
  const requests = Array.isArray(result?.requests) ? result.requests : [];
  const lastRequest = requests[requests.length - 1];
  const lastStatus = lastRequest?.status ?? null;
  const stopped = phase === "aborted";
  el.resultStatus.dataset.tone = stopped ? "warn" : "error";
  el.resultStatusText.textContent = issue.kind === "timeout" ? "预检超时" : issue.kind === "aborted" ? "已取消" : "预检失败";
  el.mediaMetricState.textContent = issue.kind === "timeout" ? "已超时" : issue.kind === "aborted" ? "已取消" : "未通过";
  el.mediaMetricHttp.textContent = lastStatus !== null ? `HTTP ${lastStatus} · 只读 GET 未通过` : "未收到 HTTP 响应";
  if (lastStatus !== null) {
    const accepted = lastStatus >= 200 && lastStatus < 300;
    let reason;
    if (lastStatus === 401 || lastStatus === 403) reason = "鉴权失败 / 无权访问";
    else if (lastStatus === 404 || lastStatus === 405) reason = "接口不可用";
    else if (lastStatus === 429) reason = "被限流或额度受限";
    else if (lastStatus >= 500) reason = "网关暂时异常";
    else if (accepted) reason = "网关已响应";
    else reason = "请求未成功";
    setCheck(el.mediaCheckHttp, el.mediaCheckHttpText, accepted ? "done" : "error", `HTTP ${lastStatus} · ${reason}`);
    setCheck(
      el.mediaCheckModel,
      el.mediaCheckModelText,
      accepted ? "warn" : "skipped",
      accepted ? "响应内容不是可识别、可用的模型元数据" : "未取得模型元数据",
    );
  } else {
    setCheck(
      el.mediaCheckHttp,
      el.mediaCheckHttpText,
      "error",
      issue.kind === "timeout" ? "等待超时 · 未收到响应" : issue.kind === "aborted" ? "已取消 · 读取未完成" : "未收到响应 · 网络或本地代理错误",
    );
    setCheck(el.mediaCheckModel, el.mediaCheckModelText, "skipped", "未取得模型元数据");
  }
  setCheck(el.mediaCheckKind, el.mediaCheckKindText, "skipped", "未核对输出类型");
  el.mediaErrorBox.hidden = false;
  el.mediaErrorBox.classList.toggle("soft", stopped);
  el.mediaErrorHeadline.textContent = issue.title;
  el.mediaErrorCode.textContent = issue.code || "";
  el.mediaErrorMessage.textContent = issue.message || "";
  el.mediaErrorHint.textContent = issue.hint || "";
  let confirmed;
  if (lastStatus === null) confirmed = "这次只读请求没有取得可用响应，无法确认网关或 Key。";
  else if (lastStatus >= 200 && lastStatus < 300) confirmed = "网关有响应，但返回内容不足以完成只读预检。";
  else confirmed = "只读请求未成功，没有取得可确认的模型能力。";
  el.mediaConfirmedText.textContent = confirmed;
  el.mediaTransportNote.textContent = `${formatMediaRequests(requests)}。没有发送 POST 或生成请求。`;
}

function renderResult() {
  if (state.taskType !== "text") {
    renderMediaResult();
    renderGeneration();
    return;
  }
  const run = state.run;
  const phase = state.phase;
  el.resultCard.dataset.phase = phase;
  el.resultCard.dataset.task = "text";
  el.mediaBody.hidden = true;

  if (!run || phase === "idle") {
    el.resultEmpty.hidden = false;
    el.resultBody.hidden = true;
    el.resultStatus.dataset.tone = "idle";
    el.resultStatusText.textContent = "等待测试";
    return;
  }
  el.resultEmpty.hidden = true;
  el.resultBody.hidden = false;

  // Status pill
  let tone = "running";
  let badge = "等待响应头…";
  if (phase === "running") {
    tone = "running";
    if (run.headersAt === null) badge = run.probeRequested ? "探测中 · 等待响应头…" : "等待响应头…";
    else if (run.firstRealMs === null) badge = run.streamRequested ? "已收到响应头 · 等待增量…" : "已收到响应头 · 等待整包…";
    else badge = run.probeStopped ? "已收到增量 · 正在断开…" : "生成中…";
  } else if (phase === "done") {
    const summary = summarizeProbe(run);
    tone = summary.tone;
    badge = summary.badge;
  } else if (phase === "aborted") {
    tone = "warn";
    badge = state.lastError?.kind === "timeout" ? "等待超时" : "已停止";
  } else {
    tone = "error";
    badge = state.lastError?.kind === "stream" ? "流已中断" : "请求失败";
  }
  el.resultStatus.dataset.tone = tone;
  el.resultStatusText.textContent = badge;

  // Metrics
  const whole = !run.streamRequested || run.wholeResponseFallback;
  el.metricFirstLabel.textContent = whole ? "整包有效内容" : "首个有效增量";
  if (run.firstRealMs !== null) {
    el.metricFirst.textContent = formatMs(run.firstRealMs);
    el.metricFirst.classList.add("has-value");
    const kindText = run.firstRealKind === "reasoning" ? "思考" : "正文";
    el.metricFirstKind.textContent = `${whole ? "整包 · " : ""}${kindText} · ${run.firstRealField || "content"}`;
  } else {
    el.metricFirst.textContent = "—";
    el.metricFirst.classList.remove("has-value");
    let sub;
    if (phase === "running") {
      if (whole) sub = "等待整包返回";
      else if (run.headersAt === null) sub = "等待模型开始生成";
      else if (run.metaChunks > 0) sub = `已忽略 ${run.metaChunks} 个空增量包，继续等待`;
      else sub = "等待模型开始生成";
    } else if (phase === "done") {
      sub = run.metaChunks > 0 ? `只有 ${run.metaChunks} 个空增量包，没有有效内容` : "没有收到有效内容";
    } else if (state.lastError?.kind === "aborted") {
      sub = "在首个增量前手动停止";
    } else if (state.lastError?.kind === "timeout") {
      sub = "超时前没有收到有效增量";
    } else if (run.headersAt === null) {
      sub = "请求没有收到响应头";
    } else {
      sub = "没有收到有效增量";
    }
    el.metricFirstKind.textContent = sub;
  }
  if (run.headersAt !== null) {
    el.metricHeaders.textContent = formatMs(run.headersAt);
    el.metricHeaders.classList.add("has-value");
    el.metricHttp.textContent = `HTTP ${run.httpStatus}`;
  } else {
    el.metricHeaders.textContent = "—";
    el.metricHeaders.classList.remove("has-value");
    el.metricHttp.textContent = phase === "running" ? "等待响应头" : "未收到响应头";
  }
  let totalMs = null;
  if (run.finishAt !== null) totalMs = run.finishAt;
  else if (phase === "running") totalMs = run.elapsed(performance.now());
  else if (run.failedAt !== null) totalMs = run.failedAt;
  el.metricTotal.textContent = totalMs === null ? "—" : formatMs(totalMs);
  el.metricTotal.classList.toggle("has-value", totalMs !== null);
  el.metricMode.textContent = modeLabel(run);

  // Pipeline
  const firstTitle = whole ? "整包有效内容" : "首个有效增量";
  if (el.stepFirstTitle) el.stepFirstTitle.textContent = firstTitle;

  setPipe("send", "done", phase === "running" ? "已发起请求 · 等待响应" : "请求已发起");
  if (run.headersAt !== null) {
    setPipe("headers", "done", `${formatMs(run.headersAt)} · HTTP ${run.httpStatus}`);
  } else if (phase === "running") {
    setPipe("headers", "active", "等待响应头…");
  } else if (phase === "aborted" && state.lastError?.kind === "aborted") {
    setPipe("headers", "skipped", "在收到响应头前停止");
  } else if (phase === "aborted") {
    setPipe("headers", "error", "等待超时，未收到响应头");
  } else {
    setPipe("headers", "error", "未收到响应头");
  }

  if (run.firstRealMs !== null) {
    setPipe("first", "done", run.probeStopped ? "已收到首个有效增量" : `${whole ? "整包" : "首个"}${run.firstRealKind === "reasoning" ? "思考" : "正文"}增量已到`);
  } else if (phase === "running") {
    let sub;
    if (whole) sub = "等待整包返回";
    else if (run.headersAt === null) sub = "等待响应头";
    else if (run.metaChunks > 0) sub = `已忽略 ${run.metaChunks} 个空包，继续等待`;
    else sub = "等待思考或正文增量";
    setPipe("first", "active", sub);
  } else if (phase === "done") {
    setPipe("first", "warn", "未收到非空思考或正文");
  } else if (phase === "aborted") {
    if (state.lastError?.kind === "timeout") setPipe("first", "error", "超时前未收到有效增量");
    else setPipe("first", "skipped", "在首个增量前停止");
  } else if (run.headersAt === null) {
    setPipe("first", "skipped", "未开始接收响应");
  } else {
    setPipe("first", "error", "未收到有效增量");
  }

  if (run.probeStopped) {
    setPipe("finish", "skipped", "探测模式已主动断开");
  } else if (phase === "done") {
    if (run.finishReason !== null) setPipe("finish", "done", `finish · ${run.finishReason}`);
    else if (run.doneSeen) setPipe("finish", "done", "已收到结束标记");
    else setPipe("finish", "warn", "流已关闭 · 未见结束标记");
  } else if (phase === "running") {
    setPipe("finish", "active", "等待完整收尾");
  } else if (phase === "aborted") {
    if (state.lastError?.kind === "timeout") setPipe("finish", "error", "等待超时 · 未正常收尾");
    else setPipe("finish", "warn", "已主动停止 · 未完整收尾");
  } else if (state.lastError?.kind === "stream") {
    setPipe("finish", "error", "上游连接中途断开");
  } else {
    setPipe("finish", "error", "未正常收尾");
  }

  // Notes
  const notes = [];
  if (run.wholeResponseFallback) {
    notes.push("网关返回了整包 JSON，而不是增量事件流。这里显示的是整包到达时间，不能当作首 token 延迟（TTFT）。");
  }
  if (run.metaChunks > 0) {
    notes.push(`已忽略 ${run.metaChunks} 个不含文本的增量包（角色声明、结束包等）；它们不计入首个有效增量。`);
  }
  if (run.invalidEvents > 0) {
    notes.push(`收到 ${run.invalidEvents} 条无法解析的事件片段，已跳过。`);
  }
  el.resultNote.hidden = notes.length === 0;
  if (notes.length) el.resultNote.textContent = notes.join("\n");

  // Error / stop notice
  if (state.lastError) {
    const issue = state.lastError;
    el.errorBox.hidden = false;
    el.errorBox.classList.toggle("soft", issue.kind === "aborted" || issue.kind === "timeout");
    el.errorHeadline.textContent = issue.title;
    el.errorCode.textContent = issue.code || "";
    el.errorMessage.textContent = issue.message || "";
    el.errorHint.textContent = issue.hint || "";
  } else {
    el.errorBox.hidden = true;
  }

  // Thinking / answer transcript
  const hasThinking = run.reasoning.length > 0;
  el.thinkingBlock.hidden = !hasThinking;
  if (hasThinking) {
    el.thinkingField.textContent = run.reasoningField || "reasoning";
    el.thinkingCount.textContent = `${run.reasoning.length} 字符`;
    if (el.thinkingContent.textContent !== run.reasoning) {
      el.thinkingContent.textContent = run.reasoning;
      el.thinkingContent.scrollTop = el.thinkingContent.scrollHeight;
    }
  }
  const hasContent = run.content.length > 0;
  el.answerCount.textContent = `${run.content.length} 字符`;
  el.answerField.textContent = hasContent ? (run.contentField || "content") : "content";
  el.copyAnswer.hidden = !hasContent;
  if (hasContent) {
    el.answerContent.classList.remove("is-placeholder");
    if (el.answerContent.textContent !== run.content) {
      el.answerContent.textContent = run.content;
      el.answerContent.scrollTop = el.answerContent.scrollHeight;
    }
  } else {
    el.answerContent.classList.add("is-placeholder");
    const placeholder = answerPlaceholder(run, phase);
    if (el.answerContent.textContent !== placeholder) el.answerContent.textContent = placeholder;
  }

  // Finish line + usage
  let finishText;
  if (phase === "running") {
    finishText = "结束标记：等待…";
  } else if (run.probeStopped) {
    finishText = "结束标记：探测模式在首个有效增量后主动断开";
  } else if (run.finishReason !== null) {
    const hint = finishReasonHint(run.finishReason);
    finishText = `结束标记：${run.finishReason}${hint ? ` · ${hint}` : ""}`;
  } else if (run.doneSeen) {
    finishText = run.protocol === "ollama" ? "结束标记：done: true" : "结束标记：已收到完成 / 结束标记";
  } else if (phase === "done") {
    finishText = "结束标记：连接已关闭，但没有看到结束标记";
  } else if (state.lastError?.kind === "aborted") {
    finishText = "结束标记：未完成（用户主动停止）";
  } else if (state.lastError?.kind === "timeout") {
    finishText = "结束标记：未完成（等待超时）";
  } else {
    finishText = "结束标记：未正常收尾";
  }
  el.finishLine.textContent = finishText;
  el.usageText.textContent = formatUsageText(run.usage, phase);

  // Verdict
  if (phase === "done") {
    const summary = summarizeProbe(run);
    el.verdictBox.hidden = false;
    el.verdictBox.dataset.tone = summary.tone;
    el.verdictMark.textContent = summary.tone === "ok" ? "✓" : summary.tone === "error" ? "×" : "!";
    el.verdictText.textContent = summary.verdict;
  } else {
    el.verdictBox.hidden = true;
  }
}

// ---------------------------------------------------------------------------
// View switching + events
// ---------------------------------------------------------------------------

function setView(view) {
  if (view !== "test" && view !== "models") return;
  state.view = view;
  const copy = VIEW_COPY[view];
  el.pageTitle.innerHTML = copy.title;
  el.pageLede.textContent = copy.lede;
  document.title = copy.docTitle;
  el.tabTest.classList.toggle("is-active", view === "test");
  el.tabModels.classList.toggle("is-active", view === "models");
  el.tabTest.setAttribute("aria-selected", String(view === "test"));
  el.tabModels.setAttribute("aria-selected", String(view === "models"));
  el.tabTest.tabIndex = view === "test" ? 0 : -1;
  el.tabModels.tabIndex = view === "models" ? 0 : -1;
  el.viewTest.hidden = view !== "test";
  el.viewModels.hidden = view !== "models";
  el.viewTest.classList.toggle("is-active", view === "test");
  el.viewModels.classList.toggle("is-active", view === "models");
  if (view === "models") renderCatalog();
}

function bindEvents() {
  el.tabTest.addEventListener("click", () => setView("test"));
  el.tabModels.addEventListener("click", () => setView("models"));
  for (const tab of [el.tabTest, el.tabModels]) {
    tab.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      const next = state.view === "test" ? "models" : "test";
      setView(next);
      (next === "test" ? el.tabTest : el.tabModels).focus();
    });
  }

  el.protocolPicker.addEventListener("click", (event) => {
    const chip = event.target.closest("[data-protocol]");
    if (!chip) return;
    selectProtocol(chip.dataset.protocol);
  });
  el.protocolPicker.addEventListener("keydown", (event) => {
    if (state.taskType !== "text") return;
    const keys = ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "Home", "End"];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    const current = PROTOCOL_ORDER.indexOf(state.protocol);
    let next = current;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") next = (current + 1) % PROTOCOL_ORDER.length;
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = (current - 1 + PROTOCOL_ORDER.length) % PROTOCOL_ORDER.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = PROTOCOL_ORDER.length - 1;
    selectProtocol(PROTOCOL_ORDER[next]);
    const chip = el.protocolPicker.querySelector(`[data-protocol="${PROTOCOL_ORDER[next]}"]`);
    if (chip) chip.focus();
  });

  el.baseUrl.addEventListener("input", () => {
    state.baseUrl = el.baseUrl.value;
    clearInvalid(el.baseUrl);
    syncConnectionDependent();
  });
  el.resetBase.addEventListener("click", () => resetBaseToDefault(false));
  el.resetConnection.addEventListener("click", () => resetBaseToDefault(false));
  el.apiKey.addEventListener("input", () => {
    state.apiKey = el.apiKey.value;
    syncConnectionDependent();
  });
  el.apiKey.addEventListener("change", () => {
    const raw = state.apiKey;
    const clean = normalizeApiKey(raw);
    if (clean === raw) return;
    state.apiKey = clean;
    el.apiKey.value = clean;
    syncConnectionDependent();
    const trimmed = raw.trim();
    const wrapped = trimmed.length >= 2 && (trimmed[0] === '"' || trimmed[0] === "'" || trimmed[0] === "`") && trimmed.endsWith(trimmed[0]);
    if (raw.includes("\\") || wrapped) {
      toast("已整理 API Key：去掉了复制时带进来的转义反斜杠或外层引号。", "ok", 4200);
    }
  });
  el.toggleKey.addEventListener("click", () => {
    state.keyVisible = !state.keyVisible;
    updateKeyToggle();
  });
  el.model.addEventListener("input", () => {
    state.model = el.model.value;
    clearInvalid(el.model);
    if (state.taskType !== "text" && state.mediaCheck.phase !== "idle") {
      resetMediaCheck({ render: false });
      renderTestControls();
      renderResult();
    }
    renderPreview();
  });
  el.goModels.addEventListener("click", () => setView("models"));

  el.timeout.addEventListener("input", () => {
    state.timeout = el.timeout.value;
    clearInvalid(el.timeout);
  });
  el.tokenParam.addEventListener("change", () => {
    state.openAILimitField = el.tokenParam.value;
    renderPreview();
  });
  el.extraJson.addEventListener("input", () => {
    state.extraJson = el.extraJson.value;
    clearInvalid(el.extraJson);
    renderPreview();
  });
  el.copyRequest.addEventListener("click", async () => {
    const preview = buildPreviewText();
    if (preview.error) {
      toast(preview.text, "warn", 3600);
      return;
    }
    const ok = await copyText(preview.text);
    if (ok) {
      flashPlainLabel(el.copyRequest, "已复制 ✓");
      if (state.taskType === "text") toast("请求模板已复制，Key 已遮住", "ok", 2000);
      else toast("生成请求模板已复制（仅模板，未发送；Key 已遮住）", "ok", 3000);
    } else {
      toast("复制失败：浏览器不允许访问剪贴板，请手动选择预览文本复制。", "error", 3600);
    }
  });

  el.prompt.addEventListener("input", () => {
    state.prompt = el.prompt.value;
    clearInvalid(el.prompt);
    updatePromptCount();
    renderPreview();
  });
  el.maxTokens.addEventListener("input", () => {
    state.maxTokens = el.maxTokens.value;
    clearInvalid(el.maxTokens);
    renderPreview();
  });
  el.streamToggle.addEventListener("change", () => {
    state.stream = el.streamToggle.checked;
    renderTestControls();
    renderPreview();
  });
  el.probeToggle.addEventListener("change", () => {
    state.probe = el.probeToggle.checked;
    renderTestControls();
  });

  el.taskSwitch.addEventListener("click", (event) => {
    const chip = event.target.closest("[data-task]");
    if (!chip) return;
    selectTaskType(chip.dataset.task);
  });
  el.taskSwitch.addEventListener("keydown", (event) => {
    const keys = ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "Home", "End"];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    const order = ["text", "image", "video"];
    const current = order.indexOf(state.taskType);
    let next = current;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") next = (current + 1) % order.length;
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = (current - 1 + order.length) % order.length;
    else if (event.key === "Home") next = 0;
    else next = order.length - 1;
    if (selectTaskType(order[next])) el.taskChips[next].focus();
  });
  el.mediaSize.addEventListener("input", () => {
    if (state.taskType !== "text") state.media[state.taskType].size = el.mediaSize.value;
    renderPreview();
  });
  el.mediaCount.addEventListener("input", () => {
    state.media.image.n = el.mediaCount.value;
    renderPreview();
  });
  el.mediaSeconds.addEventListener("input", () => {
    state.media.video.seconds = el.mediaSeconds.value;
    renderPreview();
  });
  el.mediaResponseFormat.addEventListener("change", () => {
    state.media.image.responseFormat = el.mediaResponseFormat.value;
    renderPreview();
  });
  el.runTest.addEventListener("click", () => {
    startPrimaryAction();
  });
  el.stopTest.addEventListener("click", stopTest);
  el.generateMedia.addEventListener("click", openGenerateDialog);
  el.genOpenInline.addEventListener("click", openGenerateDialog);
  el.genAgain.addEventListener("click", openGenerateDialog);
  el.genResume.addEventListener("click", () => {
    void resumeGeneration();
  });
  el.genAbandon.addEventListener("click", abandonGeneration);
  el.genDialogClose.addEventListener("click", closeGenerateDialog);
  el.genConfirmCancel.addEventListener("click", closeGenerateDialog);
  el.generateDialog.addEventListener("click", (event) => {
    if (event.target === el.generateDialog) closeGenerateDialog();
  });
  el.generateDialog.addEventListener("close", () => {
    pendingGeneration = null;
    el.genConfirmCheck.checked = false;
    el.genConfirmGo.disabled = true;
  });
  el.genConfirmCheck.addEventListener("change", () => {
    el.genConfirmGo.disabled = !el.genConfirmCheck.checked || !pendingGeneration;
  });
  el.genConfirmGo.addEventListener("click", () => {
    if (!el.genConfirmCheck.checked || !pendingGeneration) return;
    const prepared = pendingGeneration;
    if (!isMediaPreflightActive()
      || prepared.signature !== connectionSignature()
      || prepared.config.kind !== state.taskType
      || prepared.config.model !== state.model.trim()) {
      closeGenerateDialog();
      toast("配置或只读预检状态已经变化，请重新预检并确认后再生成。", "warn", 3800);
      return;
    }
    closeGenerateDialog();
    void startGeneration(prepared);
  });

  el.copyAnswer.addEventListener("click", async () => {
    const text = state.run?.content || "";
    if (!text) return;
    const ok = await copyText(text);
    if (ok) {
      flashIconLabel(el.copyAnswer, "已复制 ✓");
      toast("正文已复制", "ok", 1900);
    } else {
      toast("复制失败：浏览器不允许访问剪贴板，请手动选择正文复制。", "error", 3600);
    }
  });

  el.fetchModels.addEventListener("click", () => {
    void fetchModels();
  });
  el.retryModels.addEventListener("click", () => {
    void fetchModels();
  });
  el.modelSearch.addEventListener("input", () => {
    catalog.query = el.modelSearch.value;
    renderCatalogBody();
  });
  el.clearSearch.addEventListener("click", () => {
    catalog.query = "";
    el.modelSearch.value = "";
    el.clearSearch.hidden = true;
    renderCatalogBody();
    el.modelSearch.focus();
  });
  el.catalogFilters.addEventListener("click", (event) => {
    const chip = event.target.closest("[data-kind]");
    if (!chip) return;
    catalog.filter = chip.dataset.kind;
    renderCatalogBody();
  });
  el.enrichModels.addEventListener("click", () => {
    if (catalog.enrich.running) cancelEnrichment({ render: true, notify: true });
    else void enrichCatalog();
  });

  // 长视频播放出错时只提示，不自动重新生成或重新下载。
  el.genVideo.addEventListener("error", () => {
    if (state.mediaRun?.video && state.mediaRun.phase === "done") {
      el.genOutputNote.textContent = `${state.mediaRun.notes?.length ? `${state.mediaRun.notes.join(" ")} ` : ""}浏览器无法直接解码这个视频容器；可点「保存视频」后用本地播放器打开。`;
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.isComposing) return;
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      if (state.view !== "test") return;
      event.preventDefault();
      startPrimaryAction();
    }
  });
}

function init() {
  cacheElements();
  buildProtocolPicker();
  el.baseUrl.value = state.baseUrl;
  el.apiKey.value = state.apiKey;
  el.model.value = state.model;
  el.prompt.value = state.prompt;
  el.maxTokens.value = state.maxTokens;
  el.streamToggle.checked = state.stream;
  el.probeToggle.checked = state.probe;
  el.timeout.value = state.timeout;
  el.tokenParam.value = state.openAILimitField;
  el.extraJson.value = state.extraJson;
  updateKeyToggle();
  updatePromptCount();
  bindEvents();
  setView("test");
  renderTaskType();
  renderCatalog();
}

init();
