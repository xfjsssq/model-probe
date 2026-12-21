// 图片 / 视频适配：纯函数，不依赖 DOM。
// 只负责「描述能力」「构造只读元数据请求」「构造生成模板」。
// 生成模板只用于预览和复制；面板的媒体预检不会发送它。

import { apiRoot } from "./protocols.js";

export const TASK_TYPES = Object.freeze(["text", "image", "video"]);

export const KIND_LABELS = Object.freeze({
  text: "文本 / 对话",
  image: "图片生成",
  video: "视频生成",
  audio: "音频",
  embedding: "向量",
  rerank: "重排",
  other: "其他能力",
  unknown: "未识别",
});

export const KIND_GROUPS = Object.freeze(["all", "text", "image", "video", "other"]);

function isObj(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function stringList(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const text = item.trim().toLowerCase();
    if (text && !out.includes(text)) out.push(text);
  }
  return out;
}

function firstText(...values) {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

function positiveNumber(...values) {
  for (const value of values) {
    const n = Number(value);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return null;
}

/**
 * 把网关返回的「协议 / 输出模态」映射为面板类型。
 * 输入模态（例如 input 包含 image）不代表模型会生成图片。
 */
export function kindFromProtocols(protocols) {
  const list = stringList(protocols);
  let text = false;
  for (const token of list) {
    if (/^videos?(?:[\/._-]|$)|video[-_ ]?generation|text[-_ ]?to[-_ ]?video/.test(token)) return "video";
    if (/^images?(?:[\/._-]|$)|image[-_ ]?generation|text[-_ ]?to[-_ ]?image/.test(token)) return "image";
    if (/embedding/.test(token)) return "embedding";
    if (/rerank/.test(token)) return "rerank";
    if (/^(?:audio|speech|tts)(?:[\/._-]|$)|text[-_ ]?to[-_ ]?speech/.test(token)) return "audio";
    if (/^(?:chat|completions?|responses?|messages?|generatecontent|generate_content|text)(?:[\/._-]|$)/.test(token)) text = true;
  }
  return text ? "text" : null;
}

export function kindFromOutputModalities(outputs) {
  const list = stringList(outputs);
  if (list.some((item) => item === "video" || item.startsWith("video"))) return "video";
  if (list.some((item) => item === "image" || item.startsWith("image"))) return "image";
  if (list.some((item) => /embedding/.test(item))) return "embedding";
  if (list.some((item) => /rerank/.test(item))) return "rerank";
  if (list.some((item) => /audio|speech|voice|sound/.test(item))) return "audio";
  if (list.some((item) => /text|chat|message|completion/.test(item))) return "text";
  return null;
}

function kindFromMetadata(info) {
  const fromOutputs = kindFromOutputModalities(info.outputModalities);
  const fromProtocols = kindFromProtocols(info.protocols);
  // 输出模态比协议名更具体（例如同一个模型可以同时声明 chat 与 images）。
  if (fromOutputs && fromOutputs !== "text") return fromOutputs;
  if (fromProtocols) return fromProtocols;
  if (fromOutputs) return fromOutputs;
  // 网关确实声明了协议或输出，只是不在对话 / 图片 / 视频 / 音频 / 向量 / 重排里
  // （例如 protocols: ["decision"], output: ["decisions"]）。这是可用的权威元数据，
  // 应归入「其他能力」，不能当成读取失败而退回名称猜测。
  const declaredOutputs = Array.isArray(info.outputModalities) ? info.outputModalities.length : 0;
  const declaredProtocols = Array.isArray(info.protocols) ? info.protocols.length : 0;
  if (declaredOutputs || declaredProtocols) return "other";
  return null;
}

/**
 * 仅用于目录刚拉回、还没有详情时的「可能类型」。界面必须把这部分标成推测。
 * 文字模型即使接受图片输入（vision / VL），也不应被当作图片生成模型。
 */
export function heuristicKind(id) {
  const s = String(id || "").trim().toLowerCase();
  if (!s) return "unknown";
  if (/(?:^|[-_/ .])(?:tts|audio|speech|whisper|transcribe|realtime|voice)(?:$|[-_/ .])|qwen[-_ ]?audio|audio[-_]?[a-z]/i.test(s)) return "audio";
  if (/rerank/.test(s)) return "rerank";
  if (/embed|bge[-_]|(?:^|[-_/ .])e5(?:[-_/ .]|$)/i.test(s)) return "embedding";
  if (/seedance(?![-_ ]?image)|veo[-_ ]?\d|(?:^|[-_/ .])sora(?:$|[-_/ .])|kling|hailuo|vidu|runway|(?:^|[-_/ .])pika(?:$|[-_/ .])|cogvideox?|hunyuan[-_ ]?video|(?:^|[-_/ .])wanx?(?:[-_.\d]|$)|text[-_ ]?to[-_ ]?video|image[-_ ]?to[-_ ]?video|(?:^|[-_/ .])video[-_ ]?(?:gen|generation|preview)|(?:^|[-_/ .])[a-z0-9.-]*video(?:$|[-_/ .])/i.test(s)) return "video";
  if (/seedream|seededit|flux|midjourney|dall[-_ ]?e|stable[-_ ]?diffusion|sdxl|sd3(?:\.\d|$)|imagen|recraft|ideogram|kolors|cogview|hunyuan[-_ ]?image|qwen[-_ ]?image|wanx|nano[-_ ]?banana|gpt-image|doubao[-_ ]?seedream|(?:^|[-_/ .])(?:image[-_ ]?(?:gen|generation|preview)|draw(?:ing)?)(?:$|[-_/ .])|text[-_ ]?to[-_ ]?image|img2img|image2image|reference2image/i.test(s)) return "image";
  if (/(?:^|[-_/ .])image(?:$|[-_/ .])/i.test(s) && !/(?:^|[-_/ .])(?:vision|vl|ocr|understand|understanding|caption|describe)(?:$|[-_/ .])/i.test(s)) return "image";
  if (/deepseek|(?:^|[-_/ .])gpt|claude|gemini|qwen|glm|chatglm|kimi|moonshot|minimax|abab|step[-_]?\d|doubao|(?:^|[-_/ .])seed(?:$|[-_/ .])|mimo|(?:^|[-_/ .])yi(?:[-_/ .]|$)|llama|mistral|mixtral|gemma|phi[-_ ]?\d|command[-_]|cohere|ernie|hunyuan|baichuan|internlm|chat|instruct|reason|thinking|coder|(?:^|[-_/ .])text(?:$|[-_/ .])|(?:^|[-_/ .])o[134](?:[-_/ .]|$)/i.test(s)) return "text";
  return "unknown";
}

export function classifyModel(item) {
  if (!isObj(item)) return { kind: "unknown", source: "unknown", label: KIND_LABELS.unknown, short: "未识别" };
  let kind = null;
  let source = "unknown";
  if (item.kindSource === "meta" && KIND_LABELS[item.kind]) {
    kind = item.kind;
    source = "meta";
  } else {
    const fromItem = kindFromMetadata({
      protocols: item.protocols,
      outputModalities: item.outputModalities,
    });
    if (fromItem) {
      kind = fromItem;
      source = "meta";
    } else {
      const guess = heuristicKind(item.id);
      if (guess !== "unknown") {
        kind = guess;
        source = "name";
      } else {
        kind = "unknown";
      }
    }
  }
  const label = KIND_LABELS[kind] || KIND_LABELS.unknown;
  const shortMap = { text: "文本", image: "图片", video: "视频", audio: "音频", embedding: "向量", rerank: "重排", other: "其他", unknown: "未识别" };
  return {
    kind,
    source,
    label,
    short: shortMap[kind] || "未识别",
    tag: source === "meta" ? label : source === "name" ? `可能${shortMap[kind]}` : "类型未识别",
  };
}

export function kindGroup(kind) {
  return kind === "text" || kind === "image" || kind === "video" ? kind : "other";
}

function compactNumber(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return "";
  if (n >= 1_000_000) return `${Number((n / 1_000_000).toFixed(1))}M`;
  if (n >= 1000) return `${Number((n / 1000).toFixed(1))}K`;
  return String(Math.round(n));
}

export function normalizeModelDetail(raw) {
  if (!isObj(raw)) return null;
  const detail = !raw.id && isObj(raw.data) ? raw.data : raw;
  if (!isObj(detail)) return null;
  if (raw.error !== undefined && !detail.id) return null;
  if (raw.error !== undefined && detail.error !== undefined && !detail.protocols && !detail.gateway) return null;

  const gateway = isObj(detail.gateway) ? detail.gateway : {};
  const modalities = isObj(gateway.modalities) ? gateway.modalities : isObj(detail.modalities) ? detail.modalities : {};
  const architecture = isObj(detail.architecture) ? detail.architecture : {};
  const protocols = stringList(detail.protocols ?? detail.supported_protocols ?? detail.protocols_supported);
  const outputModalities = stringList(modalities.output ?? modalities.output_modalities ?? detail.output_modalities ?? architecture.output_modalities);
  const inputModalities = stringList(modalities.input ?? modalities.input_modalities ?? detail.input_modalities ?? architecture.input_modalities ?? architecture.modality?.split?.("->")?.[0]?.split?.("+"));
  const limitsRaw = isObj(gateway.limits) ? gateway.limits : isObj(detail.limits) ? detail.limits : {};
  const contextWindow = positiveNumber(limitsRaw.context_window_tokens, limitsRaw.context_window, detail.context_window_tokens, detail.context_window, detail.context_length);
  const maxOutput = positiveNumber(limitsRaw.max_output_tokens, limitsRaw.max_output, detail.max_output_tokens, detail.max_tokens);

  const info = {
    id: typeof detail.id === "string" ? detail.id : "",
    displayName: firstText(detail.display_name, detail.displayName, detail.name, detail.id),
    description: firstText(detail.description),
    owner: firstText(detail.owned_by, detail.owner, detail.provider),
    lifecycle: firstText(detail.lifecycle, detail.status, detail.state).toLowerCase(),
    protocols,
    outputModalities,
    inputModalities,
    contextWindow,
    maxOutput,
  };
  info.kind = kindFromMetadata(info);
  info.limitsLabel = [contextWindow ? `上下文 ${compactNumber(contextWindow)}` : "", maxOutput ? `输出 ${compactNumber(maxOutput)}` : ""].filter(Boolean).join(" · ");
  return info;
}

export function applyModelDetail(item, raw) {
  const info = normalizeModelDetail(raw);
  if (!info) return { ...item };
  const merged = { ...item, detailLoaded: true };
  if (info.displayName && (!item.displayName || item.displayName === item.id)) merged.displayName = info.displayName;
  if (info.description && !item.description) merged.description = info.description;
  if (info.owner && !item.owner) merged.owner = info.owner;
  if (info.lifecycle) merged.lifecycle = info.lifecycle;
  if (info.protocols.length) merged.protocols = info.protocols;
  if (info.outputModalities.length) merged.outputModalities = info.outputModalities;
  if (info.inputModalities.length) merged.inputModalities = info.inputModalities;
  if (info.contextWindow) merged.contextWindow = info.contextWindow;
  if (info.maxOutput) merged.maxOutput = info.maxOutput;
  if (info.limitsLabel) merged.limitsLabel = info.limitsLabel;
  if (info.kind) {
    merged.kind = info.kind;
    merged.kindSource = "meta";
  }
  return merged;
}

function rootUrl(baseUrl) {
  return new URL(apiRoot("openai-chat", baseUrl));
}

function withSuffix(baseUrl, suffix) {
  const url = rootUrl(baseUrl);
  url.pathname = url.pathname.replace(/\/+$/, "") + suffix;
  return url.toString();
}

function authHeaders(apiKey) {
  const key = typeof apiKey === "string" ? apiKey.trim() : "";
  return key ? { Authorization: `Bearer ${key}` } : {};
}

/**
 * 只读单模型元数据：GET {Base URL}/models/{id}。
 * 不发送 prompt、附加参数或任何生成请求。
 */
export function buildModelDetailRequest({ baseUrl, apiKey = "", model }) {
  const id = String(model ?? "").trim();
  if (!id) throw new Error("模型名称不能为空。");
  return {
    kind: "model-detail",
    method: "GET",
    url: withSuffix(baseUrl, `/models/${encodeURIComponent(id)}`),
    headers: { Accept: "application/json", ...authHeaders(apiKey) },
    body: null,
  };
}

/**
 * 生成请求模板（Images / Videos，OpenAI 兼容形态）。
 * 这份对象只给预览 / 复制用；预检不会调用它。
 */
export function buildMediaRequest(cfg = {}) {
  const kind = cfg.kind;
  if (kind !== "image" && kind !== "video") throw new Error("媒体类型只能是图片或视频。");
  const model = String(cfg.model ?? "").trim();
  if (!model) throw new Error("请填写模型名称，或到「模型目录」选择后再预览模板。");
  const prompt = typeof cfg.prompt === "string" ? cfg.prompt : "";
  if (!prompt.trim()) throw new Error("提示词不能为空。");
  if (cfg.extra !== undefined && cfg.extra !== null && !isObj(cfg.extra)) throw new Error("附加参数必须是一个 JSON 对象（用 { } 包起来）。");
  const extra = cfg.extra ?? {};
  const suffix = kind === "image" ? "/images/generations" : "/videos";
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json",
    ...authHeaders(cfg.apiKey),
  };
  const body = { ...extra, model, prompt };
  if (kind === "image") {
    const size = String(cfg.size ?? "").trim();
    if (size) body.size = size;
    const n = Number(cfg.n);
    if (!Number.isInteger(n) || n < 1 || n > 10) throw new Error("图片张数需要是 1–10 之间的整数。");
    body.n = n;
    const format = String(cfg.responseFormat ?? "").trim();
    if (format) {
      if (format !== "url" && format !== "b64_json") throw new Error("返回格式只能选择 URL、b64_json 或省略。");
      body.response_format = format;
    }
  } else {
    const size = String(cfg.size ?? "").trim();
    if (size) body.size = size;
    const seconds = Number(cfg.seconds);
    if (!Number.isInteger(seconds) || seconds < 1 || seconds > 60) throw new Error("视频时长需要是 1–60 之间的整数（秒）。");
    body.seconds = seconds;
  }
  return {
    kind,
    protocol: kind === "image" ? "openai-images" : "openai-videos",
    method: "POST",
    url: withSuffix(cfg.baseUrl, suffix),
    headers,
    body,
  };
}
