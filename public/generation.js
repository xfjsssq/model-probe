// 真实图片 / 视频生成的数据适配：纯函数，不依赖 DOM。
// 这里只负责构造请求（不含确认流程）与解析响应；是否发送由界面在用户显式确认后决定。

import { apiRoot } from "./protocols.js";
import { buildMediaRequest } from "./media.js";

function isObj(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function nonEmpty(value) {
  return typeof value === "string" && value.trim() ? value.trim() : "";
}

function firstNonEmpty(...values) {
  for (const value of values) {
    const text = nonEmpty(value);
    if (text) return text;
  }
  return "";
}

function rootUrl(baseUrl) {
  return new URL(apiRoot("openai-chat", baseUrl));
}

function withSuffix(baseUrl, suffix) {
  const url = rootUrl(baseUrl);
  url.pathname = url.pathname.replace(/\/+$/, "") + suffix;
  url.search = "";
  url.hash = "";
  return url.toString();
}

function authHeaders(apiKey) {
  const key = typeof apiKey === "string" ? apiKey.trim() : "";
  return key ? { Authorization: `Bearer ${key}` } : {};
}

/**
 * 构造真实生成请求。真正的确认和发送在 app.js；这个函数不会发网络请求。
 * 图片 → POST {Base URL}/images/generations；视频 → POST {Base URL}/videos。
 */
export function buildGenerationRequest(cfg = {}) {
  const request = buildMediaRequest(cfg);
  return {
    ...request,
    headers: {
      Accept: "application/json",
      ...request.headers,
    },
  };
}

// ---------------------------------------------------------------------------
// 图片响应解析
// ---------------------------------------------------------------------------

function mimeFromFormat(value) {
  const token = String(value ?? "").trim().toLowerCase().replace(/^image\//, "");
  if (!token) return "";
  if (token === "png") return "image/png";
  if (token === "jpg" || token === "jpeg") return "image/jpeg";
  if (token === "webp") return "image/webp";
  if (token === "gif") return "image/gif";
  if (token === "avif") return "image/avif";
  if (token === "bmp") return "image/bmp";
  return /^image\/[a-z0-9.+-]+$/.test(token) ? token : "";
}

function looksLikeBase64(value) {
  if (typeof value !== "string") return false;
  const compact = value.replace(/\s+/g, "");
  return compact.length >= 64 && /^[A-Za-z0-9+/]+={0,2}$/.test(compact);
}

function urlCandidate(value) {
  if (typeof value === "string") {
    const text = value.trim();
    if (/^data:image\//i.test(text)) return { dataUrl: text };
    if (/^https?:\/\//i.test(text) || /^\/|^\.\.?\//.test(text)) return { url: text };
    if (looksLikeBase64(text)) return { b64: text };
    return {};
  }
  if (isObj(value)) {
    const nested = firstNonEmpty(value.url, value.href, value.src);
    if (nested) return urlCandidate(nested);
  }
  return {};
}

function normalizeImageEntry(item) {
  if (typeof item === "string") {
    const parsed = urlCandidate(item);
    return Object.keys(parsed).length ? { ...parsed, revisedPrompt: "", mimeHint: "" } : null;
  }
  if (!isObj(item)) return null;
  const mimeHint = mimeFromFormat(firstNonEmpty(item.mime_type, item.mimeType, item.content_type, item.output_format, item.format));
  const revisedPrompt = firstNonEmpty(item.revised_prompt, item.revisedPrompt, item.revisedPromptText);
  let b64 = firstNonEmpty(item.b64_json, item.b64, item.base64, item.image_base64, item.imageBase64);
  if (/^data:image\/[^;,]+;base64,/i.test(b64)) {
    const comma = b64.indexOf(",");
    return { dataUrl: b64, revisedPrompt, mimeHint, url: "" };
  }
  let url = "";
  const candidates = [item.url, item.image_url, item.imageUrl, item.output_url, item.download_url, item.src, item.image];
  for (const candidate of candidates) {
    const value = typeof candidate === "string" ? candidate : isObj(candidate) ? firstNonEmpty(candidate.url, candidate.href) : "";
    if (!value) continue;
    const text = value.trim();
    if (/^data:image\//i.test(text)) return { url: "", b64: "", dataUrl: text, revisedPrompt, mimeHint };
    if (/^https?:\/\//i.test(text) || /^\/|^\.\.?\//.test(text)) {
      url = text;
      break;
    }
    if (!b64 && looksLikeBase64(text)) b64 = text;
  }
  if (!b64 && !url) return null;
  return { url, b64, revisedPrompt, mimeHint };
}

/**
 * 从常见同步图片响应中抽取可显示的图片条目：
 *   - OpenAI Images: { data: [{ url }] } 或 { data: [{ b64_json }] }
 *   - 部分网关: { images: [...] } / { output: { images: [...] } } / { result: { data: [...] } }
 * 只返回数据，不把未知字段当图片；不打印或内联任何 base64。
 */
export function extractImages(payload) {
  const out = [];
  const seen = new Set();
  const push = (raw) => {
    const entry = normalizeImageEntry(raw);
    if (!entry) return;
    const key = entry.url || entry.dataUrl || (entry.b64 ? `b64:${entry.b64.slice(0, 96)}:${entry.b64.length}` : "");
    if (!key || seen.has(key)) return;
    seen.add(key);
    out.push(entry);
  };
  const pushList = (value) => {
    if (Array.isArray(value)) for (const item of value) push(item);
    else if (isObj(value)) push(value);
  };
  if (Array.isArray(payload)) {
    pushList(payload);
  } else if (isObj(payload)) {
    pushList(payload.data);
    pushList(payload.images);
    if (isObj(payload.output)) {
      pushList(payload.output.images);
      pushList(payload.output.results);
      pushList(payload.output.data);
    }
    if (isObj(payload.result)) {
      pushList(payload.result.images);
      pushList(payload.result.data);
    }
    if (!extractFromTopImageFields(payload, push)) {
      // 常见顶层字段里没有图片时，再看一些网关的直接输出字段。
      push(payload.image_url);
      push(payload.image);
      if (payload.b64_json) push(payload);
    }
  }
  return out;
}

function extractFromTopImageFields(payload, push) {
  let found = false;
  for (const item of [payload.image_url, payload.image, payload]) {
    if (!item) continue;
    const entry = normalizeImageEntry(item);
    if (entry) {
      push(item);
      found = true;
    }
  }
  return found;
}

// ---------------------------------------------------------------------------
// 视频任务响应解析
// ---------------------------------------------------------------------------

const QUEUED_STATUSES = new Set(["queued", "pending", "submitted", "waiting", "created", "scheduled", "accepted"]);
const PROCESSING_STATUSES = new Set(["processing", "running", "in_progress", "in-progress", "generating", "started", "working"]);
const COMPLETED_STATUSES = new Set(["completed", "succeeded", "success", "done", "finished", "complete"]);
const FAILED_STATUSES = new Set(["failed", "failure", "error", "cancelled", "canceled", "expired", "rejected"]);

export function normalizeVideoStatus(status) {
  const token = String(status ?? "").trim().toLowerCase();
  if (!token) return null;
  if (QUEUED_STATUSES.has(token)) return "queued";
  if (PROCESSING_STATUSES.has(token)) return "processing";
  if (COMPLETED_STATUSES.has(token)) return "completed";
  if (FAILED_STATUSES.has(token)) return "failed";
  return "unknown";
}

function findStatus(root, wrappers) {
  // DashScope 风格的 task_status 优先；其次嵌套对象里的 status；最后才是顶层状态，
  // 避免把外层信封的 status:"success" 误判为任务已完成。
  const ordered = [
    root.output?.task_status,
    root.task_status,
    root.output?.status,
    root.data?.task_status,
    root.data?.status,
    root.result?.task_status,
    root.result?.status,
    root.video?.status,
    root.status,
    ...wrappers.map((w) => w.task_status),
  ];
  for (const value of ordered) {
    const raw = firstNonEmpty(value);
    if (raw) return raw;
  }
  return "";
}

function numericProgress(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(String(value).replace(/%$/, "").trim());
  if (!Number.isFinite(n) || n < 0) return null;
  const pct = n > 0 && n <= 1 && !Number.isInteger(n) ? n * 100 : n;
  return Math.min(100, Math.max(0, Math.round(pct)));
}

function extractJobError(root, wrappers) {
  const candidates = [];
  const add = (value) => {
    if (!value) return;
    if (typeof value === "string") {
      const text = value.trim();
      if (text) candidates.push(text);
    } else if (isObj(value)) {
      const code = firstNonEmpty(value.code, value.type);
      const message = firstNonEmpty(value.message, value.msg, value.detail, value.reason);
      if (message || code) candidates.push([code, message].filter(Boolean).join(" · "));
    }
  };
  for (const wrapper of wrappers) {
    add(wrapper.error);
    add(wrapper.fail_reason);
    add(wrapper.failReason);
    add(wrapper.failure_reason);
  }
  add(root.error);
  add(root.message);
  add(root.msg);
  if (root.output) {
    add(root.output.error);
    add(root.output.message);
    add(root.output.msg);
  }
  return candidates[0] || "";
}

/**
 * 把 OpenAI Videos 风格（id + status，完成后 GET /videos/{id}/content）以及常见的
 * DashScope 任务风格（output.task_id + task_status，随后 GET /tasks/{id}）归一化。
 * 不认识的字段不会被当作状态或结果。
 */
export function extractVideoJob(payload) {
  if (!isObj(payload) && !Array.isArray(payload)) return null;
  const root = Array.isArray(payload) ? { data: payload } : payload;
  const wrappers = [root, root.data, root.output, root.result, root.video, root.videos, root.media]
    .filter((value) => isObj(value));
  // 只有一个元素时也允许它是直接的任务对象；否则保留有实际任务字段的候选。
  const rawStatus = findStatus(root, wrappers);

  const taskId = firstNonEmpty(
    root.output?.task_id, root.task_id, root.data?.task_id, root.result?.task_id,
    root.output?.taskId, root.taskId, root.data?.taskId,
  );
  const videoId = firstNonEmpty(
    root.id, root.video_id, root.videoId, root.data?.id, root.data?.video_id,
    root.output?.video_id, root.result?.id, root.video?.id, root.output?.id,
  );
  const taskStyle = Boolean(
    firstNonEmpty(root.output?.task_status, root.task_status, root.output?.task_id, root.task_id, root.data?.task_status, root.data?.task_id),
  );
  let id = "";
  let idKind = "";
  if (taskStyle && taskId) {
    id = taskId;
    idKind = "task";
  } else if (videoId) {
    id = videoId;
    idKind = "video";
  } else if (taskId) {
    id = taskId;
    idKind = "task";
  }

  // 媒体字段：先找嵌套 output / result，再找根对象。
  const orderedSources = [root.output, root.result, root.data, root.video, root];
  let videoUrl = "";
  let b64 = "";
  let mimeHint = "";
  const urlKeys = ["video_url", "videoUrl", "output_url", "download_url", "content_url", "url", "src"];
  const b64Keys = ["video_base64", "videoBase64", "b64_json", "b64", "base64"];
  outer: for (const source of orderedSources) {
    if (!isObj(source)) continue;
    const nestedVideo = isObj(source.video) ? source.video : null;
    for (const candidate of [
      ...urlKeys.map((key) => source[key]),
      nestedVideo?.url, nestedVideo?.video_url,
    ]) {
      const text = typeof candidate === "string" ? candidate.trim() : isObj(candidate) ? firstNonEmpty(candidate.url, candidate.video_url) : "";
      if (!text) continue;
      if (/^data:video\//i.test(text)) {
        mimeHint = firstNonEmpty(text.match(/^data:([^;,]+)/i)?.[1]);
        b64 = text;
        break outer;
      }
      if (/^https?:\/\//i.test(text) || /^\/|^\.\.?\//.test(text)) {
        videoUrl = text;
        break outer;
      }
    }
    for (const key of b64Keys) {
      const value = nonEmpty(source[key]);
      if (value) {
        b64 = value;
        mimeHint = firstNonEmpty(source.mime_type, source.mimeType, source.content_type, mimeHint);
        break outer;
      }
    }
  }
  if (!videoUrl && !b64) {
    for (const source of [root, root.output, root.result]) {
      if (!isObj(source)) continue;
      for (const key of ["data", "videos"]) {
        const list = Array.isArray(source[key]) ? source[key] : [];
        for (const item of list) {
          if (typeof item === "string" && (/^https?:\/\//i.test(item) || /^\//.test(item) || /^data:video\//i.test(item))) {
            if (/^data:video\//i.test(item)) b64 = item;
            else videoUrl = item;
            break;
          }
          if (isObj(item)) {
            const url = firstNonEmpty(item.video_url, item.videoUrl, item.url, item.download_url, item.content_url);
            const inline = firstNonEmpty(item.video_base64, item.b64_json, item.b64);
            if (url) {
              if (/^data:video\//i.test(url)) b64 = url;
              else videoUrl = url;
              mimeHint = firstNonEmpty(item.mime_type, item.mimeType, mimeHint);
              break;
            }
            if (inline) {
              b64 = inline;
              mimeHint = firstNonEmpty(item.mime_type, item.mimeType, mimeHint);
              break;
            }
          }
        }
        if (videoUrl || b64) break;
      }
      if (videoUrl || b64) break;
    }
  }

  const error = extractJobError(root, wrappers);
  let status = normalizeVideoStatus(rawStatus);
  if (!status) {
    if (b64 || videoUrl) status = (id && (QUEUED_STATUSES.has((rawStatus || "").toLowerCase()) || PROCESSING_STATUSES.has((rawStatus || "").toLowerCase()))) ? normalizeVideoStatus(rawStatus) : "completed";
    else if (error) status = "failed";
    else status = null;
  } else if (status === "completed" && rawStatus && !id && !videoUrl && !b64) {
    // 保留 completed，交给调用方报告“完成但没有结果”。
  }
  const progressSource = [root.progress, root.output?.progress, root.data?.progress, root.result?.progress, root.video?.progress];
  let progress = null;
  for (const candidate of progressSource) {
    progress = numericProgress(candidate);
    if (progress !== null) break;
  }
  if (status === "completed") progress = 100;
  if (!id && !videoUrl && !b64 && !rawStatus && !error) return null;
  if (!id && !videoUrl && !b64 && !rawStatus) return null;
  return {
    id,
    idKind,
    rawStatus,
    status,
    progress,
    videoUrl,
    b64,
    mimeHint,
    error,
  };
}

/** 轮询任务状态：只读 GET，不带请求体。idKind=task 用 /tasks/{id}，否则用 /videos/{id}。 */
export function buildVideoPollRequest({ baseUrl, apiKey = "", job, idKind }) {
  const id = firstNonEmpty(job?.id);
  if (!id) throw new Error("视频任务没有可查询的任务 ID。");
  const kind = idKind || job?.idKind || "video";
  const suffix = kind === "task" ? `/tasks/${encodeURIComponent(id)}` : `/videos/${encodeURIComponent(id)}`;
  return {
    kind: "video-poll",
    method: "GET",
    url: withSuffix(baseUrl, suffix),
    headers: { Accept: "application/json", ...authHeaders(apiKey) },
    body: null,
  };
}

/** 下载 OpenAI Videos 风格任务的成品：GET /videos/{id}/content，带网关 Bearer。 */
export function buildVideoContentRequest({ baseUrl, apiKey = "", id }) {
  const value = firstNonEmpty(id);
  if (!value) throw new Error("视频任务缺少视频 ID，无法下载内容。");
  return {
    kind: "video-content",
    method: "GET",
    url: withSuffix(baseUrl, `/videos/${encodeURIComponent(value)}/content`),
    headers: {
      Accept: "video/mp4,video/webm,video/*;q=0.9,*/*;q=0.5",
      ...authHeaders(apiKey),
    },
    body: null,
  };
}

/**
 * 解析网关返回的素材地址。只允许 HTTP(S) 或 data:image / data:video；
 * 相对地址用当前 Base URL 的 origin / root 解析。不会把 API Key 拼进 URL。
 */
export function resolveGeneratedAssetUrl(baseUrl, value) {
  const text = firstNonEmpty(value);
  if (!text) throw new Error("媒体地址为空。");
  if (/^data:(image|video)\//i.test(text)) return text;
  const root = rootUrl(baseUrl);
  const relativeBase = root.href.endsWith("/") ? root.href : `${root.href}/`;
  let url;
  try {
    url = new URL(text, relativeBase);
  } catch {
    throw new Error("素材地址格式无效。");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("素材地址只支持 HTTP(S) 或内联图片 / 视频。");
  if (url.username || url.password) throw new Error("素材地址不能包含账号或密码。");
  return url.toString();
}

/** 下载生成结果里的外部素材 URL：不带 API Key，只发 GET。 */
export function buildAssetDownloadRequest(url, kind = "image") {
  const accept = kind === "video" ? "video/mp4,video/webm,video/*;q=0.9,*/*;q=0.5" : "image/png,image/jpeg,image/webp,image/gif,image/avif,*/*;q=0.5";
  return {
    kind: "generated-asset",
    method: "GET",
    url,
    headers: { Accept: accept },
    body: null,
  };
}

/**
 * 根据文件头识别媒体类型，避免把 HTML 错误页或 SVG 当生成结果显示。
 * 返回 image/png、image/jpeg、image/webp、image/gif、image/avif、video/mp4、video/webm、video/quicktime、video/ogg 或 ""。
 */
export function sniffGeneratedMime(bytes, hint = "") {
  if (!bytes || typeof bytes.length !== "number" || bytes.length < 4) return "";
  const b = bytes;
  const ascii = (start, end) => String.fromCharCode(...Array.from(b.subarray(start, Math.min(end, b.length))));
  let kind = "";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) kind = "image/png";
  else if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) kind = "image/jpeg";
  else if (ascii(0, 4) === "GIF8") kind = "image/gif";
  else if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") kind = "image/webp";
  else if (ascii(4, 8) === "ftyp") {
    const brand = ascii(8, 16).trim();
    if (/^avif|^avis/i.test(brand)) kind = "image/avif";
    else if (/^heic|^heix|^mif1/i.test(brand)) kind = "";
    else if (/^qt/i.test(brand)) kind = "video/quicktime";
    else kind = "video/mp4";
  } else if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) kind = "video/webm";
  else if (ascii(0, 4) === "OggS") kind = "video/ogg";
  // Content-Type 可能把错误页也标成 image/png；必须看到受支持的文件头才接受。
  return kind || "";
}
