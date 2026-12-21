#!/usr/bin/env node
// Model Probe 本地面板服务：零依赖 Node.js 18+。
// 只监听 127.0.0.1，提供静态页面与同源代理（避免浏览器 CORS），不写磁盘、不记日志、不存 Key。

import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(HERE, "public");
const STATIC_FILES = new Map([
  ["/index.html", "text/html; charset=utf-8"],
  ["/styles.css", "text/css; charset=utf-8"],
  ["/app.js", "text/javascript; charset=utf-8"],
  ["/protocols.js", "text/javascript; charset=utf-8"],
  ["/media.js", "text/javascript; charset=utf-8"],
  ["/generation.js", "text/javascript; charset=utf-8"],
]);
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "connect-src 'self'",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ");

const MAX_BODY_BYTES = 2 * 1024 * 1024;
const MAX_UPSTREAM_BODY_CHARS = 1024 * 1024;
const FORBIDDEN_HEADERS = new Set([
  "host",
  "connection",
  "content-length",
  "transfer-encoding",
  "upgrade",
  "te",
  "trailer",
  "keep-alive",
  "proxy-authorization",
  "proxy-connection",
]);

let listeningPort = null;

function parseArgs(argv) {
  let port = 0;
  let noOpen = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--no-open") noOpen = true;
    else if (arg === "--help" || arg === "-h") {
      console.log("Model Probe 本地面板服务\n用法: node server.mjs [--port 端口] [--no-open]\n默认监听 127.0.0.1 的随机空闲端口，并自动打开默认浏览器。");
      process.exit(0);
    } else if (arg === "--port" || arg.startsWith("--port=")) {
      const raw = arg === "--port" ? argv[++i] : arg.slice("--port=".length);
      port = Number(raw);
      if (!Number.isInteger(port) || port < 0 || port > 65535) {
        console.error("端口需要是 0–65535 的整数。");
        process.exit(2);
      }
    } else {
      console.error(`不认识的参数：${arg}`);
      process.exit(2);
    }
  }
  return { port, noOpen };
}

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function allowedOrigins() {
  if (listeningPort === null) return new Set();
  return new Set([`http://127.0.0.1:${listeningPort}`, `http://localhost:${listeningPort}`]);
}

function originAllowed(req) {
  const origin = req.headers.origin;
  if (!origin) return true; // 同源 GET 或本地 curl/测试；浏览器跨站请求一定会带 Origin
  return allowedOrigins().has(origin);
}

function securityHeaders(extra = {}) {
  return {
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "X-Frame-Options": "DENY",
    ...extra,
  };
}

function sendJson(res, status, payload, extra = {}) {
  if (res.destroyed || res.writableEnded) return;
  const body = Buffer.from(JSON.stringify(payload), "utf8");
  res.writeHead(status, securityHeaders({
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": body.length,
    ...extra,
  }));
  res.end(body);
}

function sendText(res, status, text, extra = {}) {
  if (res.destroyed || res.writableEnded) return;
  const body = Buffer.from(text, "utf8");
  res.writeHead(status, securityHeaders({
    "Content-Type": "text/plain; charset=utf-8",
    "Content-Length": body.length,
    ...extra,
  }));
  res.end(body);
}

function proxyError(res, status, code, message) {
  sendJson(res, status, { proxy_error: true, code, message }, { "X-Model-Probe-Error": "1" });
}

function describeTransportError(err) {
  const cause = err?.cause;
  const first = cause?.errors?.[0];
  const code = cause?.code || first?.code || err?.code || err?.name || "FETCH_FAILED";
  const message = cause?.message || first?.message || err?.message || String(err);
  return { code: String(code), message: String(message) };
}

function readRequestBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let tooLarge = false;
    req.on("data", (chunk) => {
      if (tooLarge) return;
      total += chunk.length;
      if (total > limit) {
        tooLarge = true;
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (tooLarge) reject(new Error("BODY_TOO_LARGE"));
      else resolve(Buffer.concat(chunks).toString("utf8"));
    });
    req.on("error", reject);
  });
}

function waitForDrainOrClose(res) {
  return new Promise((resolve) => {
    const done = () => {
      res.off("drain", done);
      res.off("close", done);
      resolve();
    };
    res.once("drain", done);
    res.once("close", done);
  });
}

async function handleProxy(req, res) {
  if (!originAllowed(req)) {
    return proxyError(res, 403, "ORIGIN_FORBIDDEN", "只接受来自本面板页面的请求。");
  }
  if (req.method !== "POST") {
    return sendJson(res, 405, { proxy_error: true, code: "METHOD_NOT_ALLOWED", message: "代理接口只支持 POST。" }, { Allow: "POST" });
  }
  let raw;
  try {
    raw = await readRequestBody(req, MAX_BODY_BYTES);
  } catch (err) {
    if (err?.message === "BODY_TOO_LARGE") return proxyError(res, 413, "BODY_TOO_LARGE", "请求体超过 2 MB 限制。");
    return proxyError(res, 400, "BODY_READ_FAILED", "读取本地请求失败。");
  }
  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return proxyError(res, 400, "INVALID_JSON", "本地代理收到的请求不是合法 JSON。");
  }
  if (!isObject(payload)) return proxyError(res, 400, "INVALID_PAYLOAD", "本地代理请求格式无效。");
  if (typeof payload.url !== "string" || payload.url.length > 8192) {
    return proxyError(res, 400, "INVALID_URL", "目标地址为空或过长。");
  }
  let target;
  try {
    target = new URL(payload.url);
  } catch {
    return proxyError(res, 400, "INVALID_URL", "目标地址不是合法 URL。");
  }
  if (target.protocol !== "http:" && target.protocol !== "https:") {
    return proxyError(res, 400, "INVALID_URL", "目标地址只支持 http:// 或 https://。");
  }
  if (target.username || target.password) {
    return proxyError(res, 400, "INVALID_URL", "目标地址里不能包含账号或密码。");
  }
  target.hash = "";
  const method = String(payload.method || "GET").toUpperCase();
  if (method !== "GET" && method !== "POST") {
    return proxyError(res, 400, "INVALID_METHOD", "代理只支持 GET 与 POST。");
  }
  let body;
  if (method === "POST" && payload.body !== undefined && payload.body !== null) {
    if (typeof payload.body !== "string") return proxyError(res, 400, "INVALID_BODY", "请求体必须是字符串。");
    if (payload.body.length > MAX_UPSTREAM_BODY_CHARS) return proxyError(res, 400, "BODY_TOO_LARGE", "请求体过大。");
    body = payload.body;
  }
  let outHeaders;
  try {
    outHeaders = new Headers();
    if (isObject(payload.headers)) {
      for (const [name, value] of Object.entries(payload.headers)) {
        if (value === undefined || value === null) continue;
        const lower = name.toLowerCase();
        if (FORBIDDEN_HEADERS.has(lower)) continue;
        outHeaders.set(name, String(value));
      }
    }
  } catch {
    return proxyError(res, 400, "INVALID_HEADERS", "请求头格式无效。");
  }

  const controller = new AbortController();
  let clientGone = false;
  res.on("close", () => {
    if (!res.writableEnded) {
      clientGone = true;
      controller.abort();
    }
  });

  let upstream;
  try {
    upstream = await fetch(target.toString(), {
      method,
      headers: outHeaders,
      body: method === "POST" ? body : undefined,
      redirect: "follow",
      signal: controller.signal,
    });
  } catch (err) {
    if (clientGone || res.destroyed) return;
    const info = describeTransportError(err);
    return proxyError(res, 502, info.code, info.message);
  }
  if (clientGone || res.destroyed) {
    try {
      await upstream.body?.cancel();
    } catch {
      // ignore
    }
    return;
  }

  const responseHeaders = securityHeaders({
    "Content-Type": upstream.headers.get("content-type") || "application/octet-stream",
  });
  const retryAfter = upstream.headers.get("retry-after");
  if (retryAfter) responseHeaders["Retry-After"] = retryAfter;
  res.writeHead(upstream.status, responseHeaders);
  if (!upstream.body || upstream.status === 204 || upstream.status === 304) {
    res.end();
    return;
  }
  try {
    for await (const chunk of upstream.body) {
      if (clientGone || res.destroyed || res.writableEnded) {
        controller.abort();
        return;
      }
      if (!res.write(chunk)) {
        await waitForDrainOrClose(res);
        if (clientGone || res.destroyed) {
          controller.abort();
          return;
        }
      }
    }
    if (!res.writableEnded) res.end();
  } catch {
    if (!res.destroyed && !res.writableEnded) res.destroy();
  }
}

async function serveStatic(req, res) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    return sendText(res, 405, "Method Not Allowed", { Allow: "GET, HEAD" });
  }
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname);
  } catch {
    return sendText(res, 400, "Bad Request");
  }
  if (pathname === "/") pathname = "/index.html";
  if (!STATIC_FILES.has(pathname)) return sendText(res, 404, "Not found");
  let data;
  try {
    data = await fs.readFile(path.join(PUBLIC_DIR, pathname.slice(1)));
  } catch {
    return sendText(res, 500, "Static file missing");
  }
  const headers = securityHeaders({
    "Content-Type": STATIC_FILES.get(pathname),
    "Content-Length": data.length,
  });
  if (pathname === "/index.html") {
    headers["Content-Security-Policy"] = CSP;
    headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()";
  }
  res.writeHead(200, headers);
  if (req.method === "HEAD") res.end();
  else res.end(data);
}

const server = http.createServer((req, res) => {
  (async () => {
    let pathname;
    try {
      pathname = new URL(req.url, "http://127.0.0.1").pathname;
    } catch {
      return sendText(res, 400, "Bad Request");
    }
    if (pathname === "/api/proxy") {
      if (req.method === "OPTIONS") {
        if (!originAllowed(req)) return sendText(res, 403, "Origin not allowed");
        return sendText(res, 204, "", { Allow: "POST" });
      }
      return handleProxy(req, res);
    }
    if (pathname === "/api/health") {
      return sendJson(res, 200, { ok: true, service: "model-probe" });
    }
    if (pathname.startsWith("/api/")) return sendJson(res, 404, { proxy_error: true, code: "NOT_FOUND", message: "接口不存在。" });
    return serveStatic(req, res);
  })().catch(() => {
    if (!res.headersSent) sendText(res, 500, "Internal error");
    else if (!res.writableEnded) res.destroy();
  });
});

server.requestTimeout = 0;
server.headersTimeout = 60_000;
server.keepAliveTimeout = 5_000;

function openBrowser(url) {
  let child;
  try {
    if (process.platform === "win32") {
      child = spawn("cmd.exe", ["/d", "/c", "start", "", url], { detached: true, stdio: "ignore", windowsHide: true });
    } else if (process.platform === "darwin") {
      child = spawn("open", [url], { detached: true, stdio: "ignore" });
    } else {
      child = spawn("xdg-open", [url], { detached: true, stdio: "ignore" });
    }
    child.on("error", () => {});
    child.unref();
  } catch {
    // 自动打开失败不影响服务；控制台已打印地址。
  }
}

const { port, noOpen } = parseArgs(process.argv.slice(2));

server.on("error", (err) => {
  if (err.code === "EADDRINUSE") console.error(`端口 ${port} 已被占用，请换一个端口，或去掉 --port 使用自动端口。`);
  else if (err.code === "EACCES") console.error(`没有权限监听端口 ${port}，请换一个大于 1024 的端口。`);
  else console.error(`面板启动失败：${err.message}`);
  process.exit(1);
});

server.listen(port, "127.0.0.1", () => {
  listeningPort = server.address().port;
  const url = `http://127.0.0.1:${listeningPort}`;
  console.log("");
  console.log("  Model Probe · 模型 API 测试面板");
  console.log("  ----------------------------------------------");
  console.log(`  面板地址  ${url}`);
  console.log("  仅监听本机 127.0.0.1；Key 只在浏览器内存中，不写入磁盘。");
  console.log("  关闭此窗口，或按 Ctrl+C，即可停止面板。");
  console.log("");
  if (!noOpen) openBrowser(url);
});

function shutdown() {
  console.log("\n  面板已停止。");
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 500).unref();
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
