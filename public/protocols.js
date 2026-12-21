// 协议适配与流式解析：纯函数 / 纯类，不依赖 DOM，浏览器与 Node 测试都可直接导入。

export const PROTOCOL_ORDER = [
  "openai-chat",
  "openai-responses",
  "anthropic",
  "gemini",
  "ollama",
];

export const PROTOCOLS = Object.freeze({
  "openai-chat": {
    id: "openai-chat",
    label: "OpenAI Chat",
    name: "OpenAI Chat Completions",
    shortPath: "/chat/completions",
    endpointHint: "POST /chat/completions",
    authHint: "Bearer",
    defaultBaseUrl: "https://api.openai.com/v1",
    basePlaceholder: "https://你的网关/v1",
    summary: "兼容面最广的对话格式；多数中转站、DeepSeek 和云厂商都走这个。",
    streamNote: "SSE · choices[0].delta 的 content / reasoning_content",
    catalogHint: "GET {Base URL}/models",
    accent: "lime",
  },
  "openai-responses": {
    id: "openai-responses",
    label: "OpenAI Responses",
    name: "OpenAI Responses API",
    shortPath: "/responses",
    endpointHint: "POST /responses",
    authHint: "Bearer",
    defaultBaseUrl: "https://api.openai.com/v1",
    basePlaceholder: "https://你的网关/v1",
    summary: "OpenAI 新版 Responses 格式；请求体、事件名和 Chat Completions 不同。",
    streamNote: "SSE · response.output_text.delta / response.reasoning_*.delta",
    catalogHint: "GET {Base URL}/models",
    accent: "lime",
  },
  anthropic: {
    id: "anthropic",
    label: "Anthropic",
    name: "Anthropic Messages",
    shortPath: "/v1/messages",
    endpointHint: "POST /v1/messages",
    authHint: "x-api-key + anthropic-version",
    defaultBaseUrl: "https://api.anthropic.com",
    basePlaceholder: "https://api.anthropic.com 或中转根地址",
    summary: "Anthropic 原生 Messages 格式；思考是 thinking_delta，正文是 text_delta。",
    streamNote: "SSE · content_block_delta（thinking_delta / text_delta）",
    catalogHint: "GET {根地址}/v1/models",
    accent: "amber",
  },
  gemini: {
    id: "gemini",
    label: "Gemini",
    name: "Google Gemini generateContent",
    shortPath: "/v1beta/models/{model}:generateContent",
    endpointHint: "POST /v1beta/models/{model}:generateContent",
    authHint: "x-goog-api-key",
    defaultBaseUrl: "https://generativelanguage.googleapis.com",
    basePlaceholder: "https://generativelanguage.googleapis.com 或中转根地址",
    summary: "Google Gemini 原生格式；流式用 :streamGenerateContent?alt=sse，思考 part 带 thought: true。",
    streamNote: "SSE · candidates[0].content.parts[]，thought:true 视为思考",
    catalogHint: "GET {根地址}/v1beta/models",
    accent: "sky",
  },
  ollama: {
    id: "ollama",
    label: "Ollama",
    name: "Ollama Chat",
    shortPath: "/api/chat",
    endpointHint: "POST /api/chat",
    authHint: "本地通常无需 Key",
    defaultBaseUrl: "http://127.0.0.1:11434",
    basePlaceholder: "http://127.0.0.1:11434",
    summary: "Ollama 本地模型原生格式；流式返回 NDJSON，每行一个 JSON 对象。",
    streamNote: "NDJSON · message.thinking / message.content，结束时 done:true",
    catalogHint: "GET {根地址}/api/tags",
    accent: "sage",
  },
});

export class InputError extends Error {
  constructor(message, hint = "") {
    super(message);
    this.name = "InputError";
    this.hint = hint;
  }
}

function isObj(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function trimPath(pathname) {
  return String(pathname || "").replace(/\/+$/, "");
}

function parseBaseUrl(baseInput) {
  const raw = String(baseInput ?? "").trim();
  if (!raw) throw new InputError("请先填写接口地址（Base URL）。");
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new InputError("接口地址格式不对，需要以 http:// 或 https:// 开头。");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new InputError("接口地址只支持 http:// 或 https://。");
  }
  if (url.username || url.password) {
    throw new InputError("不要把账号或 Key 写在地址里，请填到 API Key 一栏。");
  }
  url.hash = "";
  return url;
}

function assertProtocol(protocol) {
  if (!Object.hasOwn(PROTOCOLS, protocol)) {
    throw new InputError(`不支持的协议格式：${protocol}`);
  }
}

// 把用户填的 Base URL 归一成“版本根地址”，容忍粘贴了完整测速端点的情况。
export function apiRoot(protocol, baseInput) {
  assertProtocol(protocol);
  const url = parseBaseUrl(baseInput);
  let path = trimPath(url.pathname);
  if (protocol === "openai-chat" || protocol === "openai-responses") {
    path = path.replace(/\/(?:chat\/completions|completions|responses|models)$/i, "");
    if (!path) path = "/v1";
  } else if (protocol === "anthropic") {
    path = path.replace(/\/(?:messages|models)$/i, "");
    if (!/\/v1$/i.test(path)) path += "/v1";
  } else if (protocol === "gemini") {
    path = path.replace(/\/models(?:\/[^/]*)?$/i, "");
    if (!/\/v\d+(?:(?:beta|alpha)\d*)?$/i.test(path)) path += "/v1beta";
  } else if (protocol === "ollama") {
    path = path.replace(/\/api\/(?:chat|tags)$/i, "");
  }
  url.pathname = path || "/";
  return url.toString();
}

export function testEndpoint(protocol, baseInput, model, stream) {
  assertProtocol(protocol);
  const url = new URL(apiRoot(protocol, baseInput));
  let path = trimPath(url.pathname);
  if (protocol === "openai-chat") {
    path += "/chat/completions";
  } else if (protocol === "openai-responses") {
    path += "/responses";
  } else if (protocol === "anthropic") {
    path += "/messages";
  } else if (protocol === "gemini") {
    const id = String(model ?? "").trim().replace(/^models\//i, "");
    if (!id) throw new InputError("Gemini 协议需要填写模型名称。");
    path += `/models/${encodeURIComponent(id)}:${stream ? "streamGenerateContent" : "generateContent"}`;
    if (stream) url.searchParams.set("alt", "sse");
    else url.searchParams.delete("alt");
  } else if (protocol === "ollama") {
    path += "/api/chat";
  }
  url.pathname = path;
  return url.toString();
}

// Copying a key from Markdown/chat can leave literal escaping behind, e.g. `cpa\_abc\_def`,
// wrapping quotes/backticks, or invisible zero-width characters. Treat those as copy artifacts,
// not as part of the credential. Backslashes that merely escape punctuation are removed; an
// ordinary key (letters, digits, `_`, `-`) passes through unchanged.
export function normalizeApiKey(raw) {
  const zeroWidth = /[\u200B-\u200D\u2060\uFEFF]/g;
  let key = String(raw ?? "").replace(zeroWidth, "").trim();
  if (key.length >= 2) {
    const first = key[0];
    const last = key[key.length - 1];
    if ((first === '"' && last === '"') || (first === "'" && last === "'") || (first === "`" && last === "`")) {
      key = key.slice(1, -1).replace(zeroWidth, "").trim();
    }
  }
  // Unescape backslash + ASCII punctuation (Markdown-style escapes such as \_ and \-).
  key = key.replace(/\\([!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~])/g, "$1");
  return key.replace(zeroWidth, "").trim();
}

export function authHeaders(protocol, apiKey) {
  const key = normalizeApiKey(apiKey);
  if (protocol === "openai-chat" || protocol === "openai-responses") {
    return key ? { Authorization: `Bearer ${key}` } : {};
  }
  if (protocol === "anthropic") {
    return {
      ...(key ? { "x-api-key": key } : {}),
      "anthropic-version": "2023-06-01",
    };
  }
  if (protocol === "gemini") {
    return key ? { "x-goog-api-key": key } : {};
  }
  return {};
}

export function buildTestRequest(cfg) {
  const protocol = cfg.protocol;
  assertProtocol(protocol);
  const model = String(cfg.model ?? "").trim();
  if (!model) throw new InputError("请填写模型名称，或到「模型目录」获取后再选择。");
  const prompt = cfg.prompt;
  if (typeof prompt !== "string" || !prompt.trim()) throw new InputError("测试文本不能为空，写一句短的就行。");
  const maxTokens = Number(cfg.maxTokens);
  if (!Number.isInteger(maxTokens) || maxTokens < 1 || maxTokens > 32768) {
    throw new InputError("最大输出需要是 1–32768 之间的整数。");
  }
  const extra = cfg.extra ?? {};
  if (!isObj(extra)) throw new InputError("附加参数必须是一个 JSON 对象（用 { } 包起来）。");
  const stream = Boolean(cfg.stream);
  const url = testEndpoint(protocol, cfg.baseUrl, model, stream);
  const headers = {
    "Content-Type": "application/json",
    Accept: protocol === "ollama" && stream ? "application/x-ndjson" : stream ? "text/event-stream" : "application/json",
    ...authHeaders(protocol, cfg.apiKey),
  };
  const messages = [{ role: "user", content: prompt }];
  let body;

  if (protocol === "openai-chat") {
    const limitField = cfg.openAILimitField === "max_completion_tokens" ? "max_completion_tokens" : "max_tokens";
    body = { ...extra, model, messages, stream, [limitField]: maxTokens };
    // 只发面板选定的那个上限字段，避免附加 JSON 里残留的另一个字段造成冲突。
    delete body[limitField === "max_tokens" ? "max_completion_tokens" : "max_tokens"];
  } else if (protocol === "openai-responses") {
    body = { ...extra, model, input: prompt, max_output_tokens: maxTokens, stream, store: false };
  } else if (protocol === "anthropic") {
    body = { ...extra, model, max_tokens: maxTokens, messages, stream };
  } else if (protocol === "gemini") {
    const extraGeneration = isObj(extra.generationConfig) ? extra.generationConfig : {};
    body = {
      ...extra,
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { ...extraGeneration, maxOutputTokens: maxTokens },
    };
  } else {
    const extraOptions = isObj(extra.options) ? extra.options : {};
    body = {
      ...extra,
      model,
      messages,
      stream,
      options: { ...extraOptions, num_predict: maxTokens },
    };
  }

  return { protocol, url, method: "POST", headers, body };
}

export function buildModelsPageRequest(protocol, baseUrl, apiKey, cursor = null) {
  assertProtocol(protocol);
  const url = new URL(apiRoot(protocol, baseUrl));
  let path = trimPath(url.pathname);
  path += protocol === "ollama" ? "/api/tags" : "/models";
  url.pathname = path;
  if (protocol === "anthropic") {
    url.searchParams.set("limit", "1000");
    if (cursor) url.searchParams.set("after_id", cursor);
    else url.searchParams.delete("after_id");
  } else if (protocol === "gemini") {
    url.searchParams.set("pageSize", "1000");
    if (cursor) url.searchParams.set("pageToken", cursor);
    else url.searchParams.delete("pageToken");
  }
  return {
    protocol,
    url: url.toString(),
    method: "GET",
    headers: { Accept: "application/json", ...authHeaders(protocol, apiKey) },
    body: null,
  };
}

export function formatErrorDetail(err) {
  if (err === null || err === undefined) return "未知错误";
  if (typeof err === "string") return err;
  if (!isObj(err)) return String(err);
  const label = err.code ?? err.type ?? err.status ?? "";
  const message = err.message ?? err.msg ?? err.detail ?? err.error ?? "";
  const text = typeof message === "string" ? message : JSON.stringify(message);
  const line = `${label !== "" ? `[${label}] ` : ""}${text || JSON.stringify(err)}`;
  return line.replace(/\s+/g, " ").trim();
}

export function sanitizeSecret(text, secret) {
  const value = String(text ?? "");
  const key = String(secret ?? "").trim();
  if (!key) return value;
  let safe = value.split(key).join("***");
  try {
    const encoded = encodeURIComponent(key);
    if (encoded !== key) safe = safe.split(encoded).join("***");
  } catch {
    // ignore encode edge cases
  }
  return safe;
}

export function parseErrorMessage(raw) {
  const text = String(raw ?? "").trim();
  if (!text) return "";
  try {
    const data = JSON.parse(text);
    if (isObj(data)) {
      if (data.error !== undefined) return formatErrorDetail(data.error);
      if (data.message !== undefined || data.msg !== undefined) return formatErrorDetail(data);
    }
  } catch {
    // raw body is not JSON
  }
  return text.replace(/\s+/g, " ").trim();
}

function isDeployGateway(baseUrl) {
  try {
    const host = new URL(String(baseUrl ?? "")).hostname.toLowerCase();
    return host === "deploy.com" || host.endsWith(".deploy.com");
  } catch {
    return false;
  }
}

export function httpStatusHint(status, detail = "", baseUrl = "") {
  const s = Number(status);
  const message = String(detail ?? "");
  if (s === 401 || s === 403) {
    if (s === 401 && isDeployGateway(baseUrl)) {
      return "Deploy 的 GET /models 是公开的：不带 Key 也会返回模型列表，能拉到模型不代表 Key 有效。另外，控制台列表里显示的是 Access Key ID，不能当 Bearer 用；需要的是创建成功弹窗里的 Secret Key（只显示一次，忘了就新建；新 Key 最多约 1 分钟生效）。请到 portal.deploy.com → Service API Keys → Create API Key；仍是 401 就联系 support@deploy.com。";
    }
    if (/token is invalid or expired|invalid or expired token|incorrect api key|invalid api key/i.test(message)) {
      return "网关拒绝了这把 Key（无效、过期或已被撤销）。有些网关的 /models 是公开的，能拉到模型列表并不代表 Key 有效；请重新创建或复制完整 Key 后再试。";
    }
    return "检查 API Key、权限和鉴权头是否与所选协议一致；有些网关的 /models 可能无需鉴权，能拉到列表不代表 Key 有效。有些 Key 只对特定协议或模型有效。";
  }
  if (s === 404) return "检查接口地址、协议格式和模型名称；原生 Anthropic / Gemini 不能走 OpenAI 的路径。";
  if (s === 400 || s === 422) {
    return "检查模型名、协议格式和参数限制；OpenAI 推理模型（以及 Deploy 文档）可能要求把上限字段改成 max_completion_tokens，可在高级选项切换。";
  }
  if (s === 405) return "HTTP 405 通常是该地址不接受这个请求方法；部分网关（例如 Deploy）也用 405 表示组织暂停 / 余额不足，请先看服务端原始说明并核对余额。";
  if (s === 429) return "触发了限流、额度或余额限制；稍后再试或检查服务商额度。";
  if (s >= 500) return "上游或网关服务异常，稍后再试，或查看原始错误说明。";
  return "查看服务端原始说明，重点检查协议格式、地址、模型名和参数。";
}

export function networkHint(code) {
  const hints = {
    ENOTFOUND: "域名解析失败，检查接口地址、DNS 或网络。",
    ECONNREFUSED: "目标拒绝连接，检查服务是否已启动、地址和端口是否正确。",
    ECONNRESET: "连接被重置，可能是代理、网络或上游中断；稍后再试。",
    ETIMEDOUT: "连接超时，检查网络、代理或防火墙。",
    UND_ERR_CONNECT_TIMEOUT: "连接超时，检查网络、代理或防火墙。",
    UND_ERR_SOCKET: "连接被对端断开，可能是网络、代理或上游问题。",
    CERT_HAS_EXPIRED: "TLS 证书过期，检查系统时间或网关证书。",
    DEPTH_ZERO_SELF_SIGNED_CERT: "TLS 证书不被系统信任；检查本地网关证书，不建议关闭校验。",
    SELF_SIGNED_CERT_IN_CHAIN: "TLS 证书链里有自签证书，检查网关证书配置。",
    ERR_TLS_CERT_ALTNAME_INVALID: "TLS 证书域名不匹配，检查接口地址里的主机名。",
    LOCAL_SERVER: "本地测试服务没有响应，请确认启动面板的窗口还开着，或刷新页面重试。",
  };
  return hints[code] || "检查接口地址、网络、代理、证书或服务是否正在运行。";
}

// ---------------------------------------------------------------------------
// 模型目录格式转换
// ---------------------------------------------------------------------------

function createdAtString(value) {
  if (typeof value === "number" && Number.isFinite(value)) {
    const date = new Date(value * 1000);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }
  if (typeof value === "string" && value.trim()) return value;
  return null;
}

function compactNumber(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  if (n >= 1_000_000) return `${Number((n / 1_000_000).toFixed(2))}M`;
  if (n >= 1000) return `${Number((n / 1000).toFixed(1))}K`;
  return String(n);
}

function formatBytes(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  const units = ["B", "KB", "MB", "GB", "TB"];
  let v = n;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 10 || i === 0 ? v.toFixed(0) : v.toFixed(1)} ${units[i]}`;
}

function modelItem(partial) {
  return {
    id: partial.id,
    displayName: partial.displayName || partial.id,
    description: partial.description || "",
    owner: partial.owner || "",
    createdAt: partial.createdAt || null,
    badges: partial.badges || [],
    meta: partial.meta || [],
    canTest: partial.canTest !== false,
  };
}

function noModelError(data) {
  if (isObj(data) && data.error !== undefined) throw new Error(formatErrorDetail(data.error));
}

export function parseModelsPage(protocol, data) {
  assertProtocol(protocol);
  noModelError(data);
  const models = [];
  let nextCursor = null;

  if (protocol === "openai-chat" || protocol === "openai-responses") {
    const list = Array.isArray(data) ? data : data?.data ?? data?.models;
    if (!Array.isArray(list)) throw new Error("模型列表里没有 data 或 models 数组，返回格式不符合 OpenAI 风格。");
    for (const item of list) {
      const rawId = typeof item === "string" ? item : item?.id ?? item?.name ?? item?.model;
      if (rawId === null || rawId === undefined || String(rawId).trim() === "") continue;
      const id = String(rawId).trim();
      models.push(modelItem({
        id,
        displayName: item?.display_name || item?.displayName || id,
        description: item?.description || "",
        owner: item?.owned_by || item?.owned_by_name || item?.provider || "",
        createdAt: createdAtString(item?.created),
      }));
    }
  } else if (protocol === "anthropic") {
    const list = Array.isArray(data) ? data : data?.data;
    if (!Array.isArray(list)) throw new Error("模型列表里没有 data 数组，返回格式不符合 Anthropic 风格。");
    for (const item of list) {
      if (!isObj(item) || !item.id) continue;
      models.push(modelItem({
        id: String(item.id),
        displayName: item.display_name || item.displayName || String(item.id),
        owner: "Anthropic",
        createdAt: createdAtString(item.created_at),
        badges: item.type === "model" ? [] : [String(item.type || "")].filter(Boolean),
      }));
    }
    if (data?.has_more === true && data?.last_id) nextCursor = String(data.last_id);
  } else if (protocol === "gemini") {
    const list = data?.models;
    if (!Array.isArray(list)) throw new Error("模型列表里没有 models 数组，返回格式不符合 Gemini 风格。");
    for (const item of list) {
      if (!isObj(item) || !(item.name || item.model)) continue;
      const id = String(item.name || item.model).replace(/^models\//i, "").trim();
      if (!id) continue;
      const methods = Array.isArray(item.supportedGenerationMethods) ? item.supportedGenerationMethods : null;
      const canGenerate = methods ? methods.includes("generateContent") : true;
      const meta = [];
      const input = compactNumber(item.inputTokenLimit);
      const output = compactNumber(item.outputTokenLimit);
      if (input) meta.push(`输入 ${input}`);
      if (output) meta.push(`输出 ${output}`);
      models.push(modelItem({
        id,
        displayName: item.displayName || item.display_name || id,
        description: item.description || "",
        owner: "Google Gemini",
        createdAt: createdAtString(item.createTime),
        badges: methods ? [canGenerate ? "可生成" : "仅其他能力"] : [],
        meta,
        canTest: canGenerate,
      }));
    }
    if (typeof data?.nextPageToken === "string" && data.nextPageToken) nextCursor = data.nextPageToken;
  } else {
    const list = data?.models;
    if (!Array.isArray(list)) throw new Error("模型列表里没有 models 数组，返回格式不符合 Ollama 风格。");
    for (const item of list) {
      if (!isObj(item)) continue;
      const id = String(item.name || item.model || item.model_name || "").trim();
      if (!id) continue;
      const details = isObj(item.details) ? item.details : {};
      const badges = [details.parameter_size, details.quantization_level].filter(Boolean).map(String);
      const meta = [];
      const size = formatBytes(item.size);
      if (size) meta.push(size);
      if (details.family) meta.push(String(details.family));
      models.push(modelItem({
        id,
        displayName: id,
        owner: "Ollama",
        createdAt: createdAtString(item.modified_at),
        badges,
        meta,
      }));
    }
  }
  return { models, nextCursor };
}

// ---------------------------------------------------------------------------
// 流式文本解码器
// ---------------------------------------------------------------------------

export function createSseDecoder(onPayload) {
  let buffer = "";
  let dataLines = [];

  function payloadComplete(text) {
    const value = text.trim();
    if (!value) return true;
    if (value === "[DONE]") return true;
    try {
      JSON.parse(value);
      return true;
    } catch {
      return false;
    }
  }

  function flush() {
    if (dataLines.length === 0) return;
    const payload = dataLines.join("\n").trim();
    dataLines = [];
    if (payload) onPayload(payload);
  }

  function processLine(raw) {
    let line = raw;
    if (line.endsWith("\r")) line = line.slice(0, -1);
    if (line === "") {
      flush();
      return;
    }
    if (line.startsWith(":")) return; // SSE 注释/心跳
    const colon = line.indexOf(":");
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? "" : line.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (field === "data") {
      // 容忍不规范的网关：多个 data 行之间漏了空行时，前一个完整 JSON 先派发。
      if (dataLines.length > 0 && payloadComplete(dataLines.join("\n"))) flush();
      dataLines.push(value);
    }
  }

  return {
    feed(chunk) {
      if (!chunk) return;
      if (buffer.length === 0 && chunk.charCodeAt(0) === 0xfeff) chunk = chunk.slice(1);
      buffer += chunk;
      let index;
      while ((index = buffer.indexOf("\n")) !== -1) {
        processLine(buffer.slice(0, index));
        buffer = buffer.slice(index + 1);
      }
    },
    end() {
      if (buffer.length > 0) {
        processLine(buffer);
        buffer = "";
      }
      flush();
    },
  };
}

export function createNdjsonDecoder(onLine) {
  let buffer = "";

  function emit(line) {
    const cleaned = line.replace(/\r$/, "");
    if (cleaned.trim()) onLine(cleaned);
  }

  return {
    feed(chunk) {
      if (!chunk) return;
      if (buffer.length === 0 && chunk.charCodeAt(0) === 0xfeff) chunk = chunk.slice(1);
      buffer += chunk;
      let index;
      while ((index = buffer.indexOf("\n")) !== -1) {
        emit(buffer.slice(0, index));
        buffer = buffer.slice(index + 1);
      }
    },
    end() {
      if (buffer.length > 0) emit(buffer);
      buffer = "";
    },
  };
}

// ---------------------------------------------------------------------------
// 单次测试的状态机与协议解析
// ---------------------------------------------------------------------------

function firstFinite(...values) {
  for (const value of values) {
    if (typeof value === "number" && Number.isFinite(value)) return value;
  }
  return undefined;
}

function mergeUsage(target, patch) {
  if (!patch) return;
  const next = target.usage ? { ...target.usage } : {};
  let changed = false;
  for (const key of ["input_tokens", "output_tokens", "total_tokens"]) {
    if (typeof patch[key] === "number" && Number.isFinite(patch[key])) {
      next[key] = patch[key];
      changed = true;
    }
  }
  if (changed) target.usage = next;
}

function payloadError(detail) {
  return new Error(formatErrorDetail(detail));
}

function extractOpenAIFields(source) {
  let reasoning = "";
  let reasoningField = "";
  for (const key of ["reasoning_content", "reasoning", "thinking"]) {
    const value = source[key];
    if (typeof value === "string" && value.length > 0) {
      reasoning += value;
      if (!reasoningField) reasoningField = key;
    }
  }
  let content = "";
  let contentField = "content";
  if (typeof source.content === "string") {
    content = source.content;
  } else if (Array.isArray(source.content)) {
    for (const part of source.content) {
      if (typeof part === "string") {
        content += part;
        continue;
      }
      if (!isObj(part) || typeof part.text !== "string") continue;
      const type = String(part.type || "").toLowerCase();
      if (part.thought === true || type.includes("reasoning") || type.includes("thinking")) {
        reasoning += part.text;
        if (!reasoningField) reasoningField = type || "thought";
      } else {
        content += part.text;
      }
    }
  }
  if (!content && typeof source.refusal === "string" && source.refusal.length > 0) {
    content = source.refusal;
    contentField = "refusal";
  }
  return { reasoning, reasoningField, content, contentField };
}

function openAIUsage(usage) {
  if (!isObj(usage)) return null;
  return {
    input_tokens: firstFinite(usage.prompt_tokens, usage.input_tokens),
    output_tokens: firstFinite(usage.completion_tokens, usage.output_tokens),
    total_tokens: firstFinite(usage.total_tokens),
  };
}

function geminiUsage(usage) {
  if (!isObj(usage)) return null;
  const input = firstFinite(usage.promptTokenCount);
  const thoughts = firstFinite(usage.thoughtsTokenCount);
  const candidates = firstFinite(usage.candidatesTokenCount);
  let output;
  if (candidates !== undefined || thoughts !== undefined) output = (candidates || 0) + (thoughts || 0);
  let total = firstFinite(usage.totalTokenCount);
  if (output === undefined && total !== undefined && input !== undefined) output = Math.max(0, total - input);
  if (total === undefined && input !== undefined && output !== undefined) total = input + output;
  return { input_tokens: input, output_tokens: output, total_tokens: total };
}

function extractResponsesText(response) {
  let reasoning = "";
  let content = "";
  const output = Array.isArray(response.output) ? response.output : [];
  for (const item of output) {
    if (!isObj(item)) continue;
    if (item.type === "reasoning") {
      let itemReasoning = "";
      for (const key of ["summary", "content"]) {
        if (!Array.isArray(item[key])) continue;
        for (const part of item[key]) {
          if (typeof part === "string") itemReasoning += part;
          else if (isObj(part) && typeof part.text === "string") itemReasoning += part.text;
        }
      }
      if (!itemReasoning && typeof item.text === "string") itemReasoning += item.text;
      reasoning += itemReasoning;
    } else if (item.type === "message") {
      if (Array.isArray(item.content)) {
        for (const part of item.content) {
          if (typeof part === "string") content += part;
          else if (isObj(part)) {
            if (typeof part.text === "string") content += part.text;
            else if (typeof part.refusal === "string") content += part.refusal;
          }
        }
      } else if (typeof item.content === "string") {
        content += item.content;
      }
    }
  }
  return { reasoning, content };
}

export class ProbeRun {
  constructor({ protocol, stream = true, probe = false }) {
    assertProtocol(protocol);
    this.protocol = protocol;
    this.streamRequested = Boolean(stream);
    this.probeRequested = Boolean(stream) && Boolean(probe);
    this.streamMode = false;
    this.wholeResponseFallback = false;

    this.startedAt = null;
    this.headersAt = null;
    this.finishAt = null;
    this.failedAt = null;
    this.httpStatus = null;
    this.contentType = "";

    this.firstRealMs = null;
    this.firstRealKind = null;
    this.firstRealField = null;
    this.firstDeltaText = "";
    this.reasoning = "";
    this.content = "";
    this.reasoningField = "";
    this.contentField = "";

    this.finishReason = null;
    this.doneSeen = false;
    this.metaChunks = 0;
    this.usage = null;
    this.validEvents = 0;
    this.invalidEvents = 0;
    this.badPreview = "";
    this.probeStopped = false;
  }

  start(now = performance.now()) {
    this.startedAt = now;
  }

  elapsed(now = performance.now()) {
    return this.startedAt === null ? 0 : Math.max(0, now - this.startedAt);
  }

  markHeaders(status, contentType, now = performance.now()) {
    this.httpStatus = status;
    this.contentType = contentType || "";
    this.headersAt = this.elapsed(now);
  }

  markFinish(now = performance.now()) {
    this.finishAt = this.elapsed(now);
  }

  markFailed(now = performance.now()) {
    this.failedAt = this.elapsed(now);
  }

  deliver(kind, text, field, now) {
    if (typeof text !== "string" || text.length === 0) return false;
    if (this.probeStopped) return false;
    if (this.firstRealMs === null) {
      this.firstRealMs = this.elapsed(now);
      this.firstRealKind = kind;
      this.firstRealField = field;
      this.firstDeltaText = text.length > 120 ? `${text.slice(0, 120)}…` : text;
    }
    if (kind === "reasoning") {
      this.reasoning += text;
      if (!this.reasoningField) this.reasoningField = field;
    } else {
      this.content += text;
      if (!this.contentField) this.contentField = field;
    }
    if (this.probeRequested && this.streamMode && !this.probeStopped) this.probeStopped = true;
    return true;
  }

  handleSseData(payload, now = performance.now()) {
    if (this.probeStopped) return;
    const text = String(payload ?? "").trim();
    if (!text) return;
    if (text === "[DONE]") {
      this.doneSeen = true;
      return;
    }
    let obj;
    try {
      obj = JSON.parse(text);
    } catch {
      this.invalidEvents++;
      if (!this.badPreview) this.badPreview = text.slice(0, 160);
      return;
    }
    this.validEvents++;
    this.dispatch(obj, "stream", now);
  }

  feedNdjsonLine(line, now = performance.now()) {
    if (this.probeStopped) return;
    const text = String(line ?? "").trim();
    if (!text) return;
    let obj;
    try {
      obj = JSON.parse(text);
    } catch {
      this.invalidEvents++;
      if (!this.badPreview) this.badPreview = text.slice(0, 160);
      return;
    }
    this.validEvents++;
    this.dispatch(obj, "stream", now);
  }

  handleWholeJson(obj, now = performance.now()) {
    this.validEvents++;
    this.dispatch(obj, "whole", now);
  }

  assertStreamUsable() {
    if (this.validEvents === 0 && this.invalidEvents > 0) {
      throw new Error(`流式响应不是可解析的 ${PROTOCOLS[this.protocol].name} 事件：${JSON.stringify(this.badPreview)}`);
    }
    if (this.validEvents === 0 && !this.doneSeen) {
      throw new Error("流式响应里没有收到任何可识别的事件（可能是空响应，或网关没有按流式协议返回）。");
    }
  }

  dispatch(obj, mode, now) {
    if (!isObj(obj)) throw new Error("服务端返回的 JSON 不是对象，无法识别。");
    if (this.protocol === "openai-chat") this.handleOpenAIChat(obj, mode, now);
    else if (this.protocol === "openai-responses") this.handleOpenAIResponses(obj, mode, now);
    else if (this.protocol === "anthropic") this.handleAnthropic(obj, mode, now);
    else if (this.protocol === "gemini") this.handleGemini(obj, mode, now);
    else this.handleOllama(obj, mode, now);
  }

  handleOpenAIChat(obj, mode, now) {
    if (obj.error !== undefined) throw payloadError(obj.error);
    if (mode === "stream") {
      const usage = openAIUsage(obj.usage);
      if (usage) mergeUsage(this, usage);
      if (!Array.isArray(obj.choices) || obj.choices.length === 0) return;
      const choice = isObj(obj.choices[0]) ? obj.choices[0] : {};
      const delta = isObj(choice.delta) ? choice.delta : isObj(choice.message) ? choice.message : {};
      const fields = extractOpenAIFields(delta);
      if (fields.reasoning) this.deliver("reasoning", fields.reasoning, fields.reasoningField, now);
      if (fields.content) this.deliver("content", fields.content, fields.contentField, now);
      if (!fields.reasoning && !fields.content) this.metaChunks++;
      if (choice.finish_reason !== null && choice.finish_reason !== undefined) {
        this.finishReason = String(choice.finish_reason);
      }
      return;
    }
    if (!Array.isArray(obj.choices) || obj.choices.length === 0) {
      throw new Error("返回里没有 choices，不是有效的 OpenAI Chat Completions 响应。");
    }
    const choice = isObj(obj.choices[0]) ? obj.choices[0] : {};
    const message = isObj(choice.message) ? choice.message : {};
    const fields = extractOpenAIFields(message);
    if (fields.reasoning) this.deliver("reasoning", fields.reasoning, fields.reasoningField, now);
    if (fields.content) this.deliver("content", fields.content, fields.contentField, now);
    if (choice.finish_reason !== null && choice.finish_reason !== undefined) {
      this.finishReason = String(choice.finish_reason);
    }
    const usage = openAIUsage(obj.usage);
    if (usage) mergeUsage(this, usage);
  }

  applyResponsesFinal(response, status, now, fromStream) {
    const r = isObj(response) ? response : {};
    const usage = openAIUsage(r.usage);
    if (usage) mergeUsage(this, usage);
    if (status === "failed") throw payloadError(r.error || { message: "Responses 请求失败。" });
    let reason = status || "completed";
    if (status === "incomplete") reason = r.incomplete_details?.reason || "incomplete";
    if (reason) this.finishReason = String(reason);
    if (status === "completed" || status === "incomplete") this.doneSeen = true;

    if (fromStream) {
      // 有些网关忽略 stream，只在 response.completed 里给整段 output；仅在没有流式增量时补读一次。
      if (this.firstRealMs === null) {
        const finalText = extractResponsesText(r);
        const fallback = typeof r.output_text === "string" ? r.output_text : "";
        if (finalText.reasoning) this.deliver("reasoning", finalText.reasoning, "output.reasoning", now);
        if (finalText.content) this.deliver("content", finalText.content, "output_text", now);
        else if (fallback) this.deliver("content", fallback, "output_text", now);
      }
    } else {
      const finalText = extractResponsesText(r);
      const fallback = typeof r.output_text === "string" ? r.output_text : "";
      if (finalText.reasoning) this.deliver("reasoning", finalText.reasoning, "output.reasoning", now);
      if (finalText.content) this.deliver("content", finalText.content, "output_text", now);
      else if (fallback) this.deliver("content", fallback, "output_text", now);
    }
  }

  handleOpenAIResponses(obj, mode, now) {
    if (mode === "whole") {
      this.applyResponsesFinal(obj, typeof obj.status === "string" ? obj.status : "completed", now, false);
      return;
    }
    const type = typeof obj.type === "string" ? obj.type : "";
    if (type === "error" || obj.error !== undefined) throw payloadError(obj.error || obj);
    if (type === "response.failed") {
      throw payloadError(obj.response?.error || obj.error || { message: "Responses API 返回了 response.failed。" });
    }
    if (type === "response.output_text.delta" && typeof obj.delta === "string") {
      this.deliver("content", obj.delta, "output_text.delta", now);
    } else if (type === "response.refusal.delta" && typeof obj.delta === "string") {
      this.deliver("content", obj.delta, "refusal.delta", now);
    } else if (
      (type === "response.reasoning_summary_text.delta" || type === "response.reasoning_text.delta") &&
      typeof obj.delta === "string"
    ) {
      this.deliver("reasoning", obj.delta, type.replace(/^response\./, ""), now);
    } else if (type === "response.completed" || type === "response.incomplete" || type === "response.done") {
      const response = isObj(obj.response) ? obj.response : {};
      const status = typeof response.status === "string"
        ? response.status
        : type === "response.incomplete" ? "incomplete" : "completed";
      this.applyResponsesFinal(response, status, now, true);
    }
  }

  handleAnthropic(obj, mode, now) {
    if (mode === "whole") {
      if (obj.error !== undefined) throw payloadError(obj.error);
      if (!Array.isArray(obj.content)) throw new Error("返回里没有 content 数组，不是有效的 Anthropic Messages 响应。");
      let reasoning = "";
      let content = "";
      for (const block of obj.content) {
        if (!isObj(block)) continue;
        if (block.type === "thinking" && typeof block.thinking === "string") reasoning += block.thinking;
        else if (block.type === "text" && typeof block.text === "string") content += block.text;
      }
      if (reasoning) this.deliver("reasoning", reasoning, "content.thinking", now);
      if (content) this.deliver("content", content, "content.text", now);
      if (obj.stop_reason !== null && obj.stop_reason !== undefined) this.finishReason = String(obj.stop_reason);
      this.doneSeen = true;
      mergeUsage(this, {
        input_tokens: firstFinite(obj.usage?.input_tokens),
        output_tokens: firstFinite(obj.usage?.output_tokens),
        total_tokens: firstFinite(obj.usage?.total_tokens),
      });
      return;
    }

    if (obj.type === "error") throw payloadError(obj.error || obj);
    if (obj.type === "message_start") {
      const usage = isObj(obj.message?.usage) ? obj.message.usage : {};
      mergeUsage(this, {
        input_tokens: firstFinite(usage.input_tokens),
        output_tokens: firstFinite(usage.output_tokens),
      });
      if (obj.message?.stop_reason) this.finishReason = String(obj.message.stop_reason);
    } else if (obj.type === "content_block_start") {
      const block = isObj(obj.content_block) ? obj.content_block : {};
      if (block.type === "text" && typeof block.text === "string" && block.text) {
        this.deliver("content", block.text, "content_block.text", now);
      } else if (block.type === "thinking" && typeof block.thinking === "string" && block.thinking) {
        this.deliver("reasoning", block.thinking, "thinking", now);
      }
    } else if (obj.type === "content_block_delta") {
      const delta = isObj(obj.delta) ? obj.delta : {};
      if (delta.type === "text_delta" && typeof delta.text === "string") {
        this.deliver("content", delta.text, "text_delta", now);
      } else if (delta.type === "thinking_delta" && typeof delta.thinking === "string") {
        this.deliver("reasoning", delta.thinking, "thinking_delta", now);
      }
    } else if (obj.type === "message_delta") {
      if (obj.delta?.stop_reason !== null && obj.delta?.stop_reason !== undefined) {
        this.finishReason = String(obj.delta.stop_reason);
      }
      if (isObj(obj.usage)) {
        mergeUsage(this, {
          input_tokens: firstFinite(obj.usage.input_tokens),
          output_tokens: firstFinite(obj.usage.output_tokens),
        });
      }
    } else if (obj.type === "message_stop") {
      this.doneSeen = true;
    }
  }

  handleGemini(obj, mode, now) {
    if (obj.error !== undefined) throw payloadError(obj.error);
    const blockReason = obj.promptFeedback?.blockReason;
    if (blockReason && blockReason !== "BLOCK_REASON_UNSPECIFIED") {
      throw new Error(`请求被 Gemini 安全策略拦截：${blockReason}`);
    }
    if (mode === "whole" && !Array.isArray(obj.candidates) && !obj.promptFeedback) {
      throw new Error("返回里没有 candidates，不是有效的 Gemini generateContent 响应。");
    }
    if (Array.isArray(obj.candidates)) {
      for (const candidate of obj.candidates) {
        if (!isObj(candidate)) continue;
        const parts = candidate.content?.parts;
        if (Array.isArray(parts)) {
          for (const part of parts) {
            if (!isObj(part) || typeof part.text !== "string" || !part.text) continue;
            if (part.thought === true) this.deliver("reasoning", part.text, "part.thought", now);
            else this.deliver("content", part.text, "part.text", now);
          }
        }
        if (candidate.finishReason !== null && candidate.finishReason !== undefined) {
          this.finishReason = String(candidate.finishReason);
        }
      }
    }
    const usage = geminiUsage(obj.usageMetadata);
    if (usage) mergeUsage(this, usage);
  }

  handleOllama(obj, mode, now) {
    if (obj.error !== undefined) throw payloadError(obj.error);
    const message = isObj(obj.message) ? obj.message : {};
    const patch = {
      input_tokens: firstFinite(obj.prompt_eval_count),
      output_tokens: firstFinite(obj.eval_count),
    };
    const total = firstFinite(obj.total_tokens);
    if (total !== undefined) patch.total_tokens = total;
    if (patch.input_tokens !== undefined || patch.output_tokens !== undefined || total !== undefined) mergeUsage(this, patch);
    if (typeof message.thinking === "string" && message.thinking) {
      this.deliver("reasoning", message.thinking, "message.thinking", now);
    }
    if (typeof message.content === "string" && message.content) {
      this.deliver("content", message.content, "message.content", now);
    }
    if (obj.done === true) {
      this.doneSeen = true;
      if (obj.done_reason !== null && obj.done_reason !== undefined) this.finishReason = String(obj.done_reason);
    }
  }
}

export function finishReasonHint(reason) {
  if (reason === null || reason === undefined) return "";
  const value = String(reason).toLowerCase();
  if (value === "length" || value === "max_tokens" || value === "max_output_tokens") {
    return "达到输出上限，短测中很常见，不代表接口故障";
  }
  if (value === "stop" || value === "end_turn" || value === "stop_sequence" || value === "completed") {
    return "正常结束";
  }
  if (value === "tool_calls" || value === "tool_use") return "模型想调用工具，本次没有提供工具";
  if (["content_filter", "safety", "recitation", "prohibited_content", "blocklist"].includes(value)) {
    return "被内容或安全策略截断";
  }
  if (value === "incomplete") return "响应未完整结束";
  return "";
}

export function summarizeProbe(run) {
  if (run.firstRealMs === null) {
    let reason;
    if (run.metaChunks > 0) {
      reason = `只收到 ${run.metaChunks} 个空包或仅角色声明，没收到非空正文或思考增量；不能凭它判定模型已开始生成。`;
    } else if (run.finishReason !== null || run.doneSeen) {
      reason = "接口有响应并结束了，但没有收到任何非空正文或思考增量，无法确认模型能正常生成。";
    } else {
      reason = "没有收到有效的正文或思考增量。";
    }
    return { code: 1, badge: "未确认连通", tone: "warn", verdict: `未确认连通：${reason}` };
  }
  if (run.probeStopped) {
    const what = run.firstRealKind === "reasoning" ? "思考内容（还不是最终正文）" : "正文内容";
    return {
      code: 0,
      badge: "探测通过",
      tone: "ok",
      verdict: `连通已确认：已收到${what}的首个有效增量，随后由面板主动断开。只证明模型开始生成，不代表完整回复成功，也不代表免费。`,
    };
  }
  if (run.streamMode && !run.doneSeen && run.finishReason === null) {
    return {
      code: 2,
      badge: "可能未完整",
      tone: "warn",
      verdict: "不确定：收到过有效增量，但流在结束标记或 finish_reason 出现前就结束了，不能确认完整回复。",
    };
  }
  if (run.firstRealKind === "reasoning" && !run.content) {
    return {
      code: 0,
      badge: "已连通 · 仅思考",
      tone: "info",
      verdict: "连通已确认：收到了思考增量，但没有可见正文。可能是思考占满了输出上限，或服务端只下发了思考内容。",
    };
  }
  const reason = String(run.finishReason ?? "").toLowerCase();
  if (reason === "length" || reason === "max_tokens" || reason === "max_output_tokens") {
    return {
      code: 0,
      badge: "已连通",
      tone: "ok",
      verdict: "连通已确认：收到有效增量；因达到输出上限而结束，短测中很常见，调大「最大输出」可看更完整的回复。",
    };
  }
  if (run.wholeResponseFallback) {
    return {
      code: 0,
      badge: "已连通",
      tone: "ok",
      verdict: "连通已确认：服务端按整包 JSON 返回了有效内容。本次无法测首 token 时刻，探测模式也不会提前生效。",
    };
  }
  if (!run.streamMode) {
    return { code: 0, badge: "已连通", tone: "ok", verdict: "连通已确认：整包返回了有效内容。" };
  }
  return { code: 0, badge: "已连通", tone: "ok", verdict: "连通已确认：收到了有效增量，回复正常结束。" };
}
