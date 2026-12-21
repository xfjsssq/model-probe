// 不联网的冒烟测试：语法检查 + 起本机服务 + 基础路由与安全头。Node 18+。
// 用法：node test/smoke.mjs
import { spawn, spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let failures = 0;

function ok(cond, label) {
  console.log(`${cond ? "ok  " : "FAIL"}  ${label}`);
  if (!cond) failures++;
}

for (const file of ["server.mjs", "public/app.js", "public/protocols.js", "public/media.js", "public/generation.js"]) {
  const r = spawnSync(process.execPath, ["--check", path.join(root, file)], { encoding: "utf8" });
  ok(r.status === 0, `syntax: ${file}`);
  if (r.status !== 0) console.error(r.stderr);
}

const child = spawn(process.execPath, ["server.mjs", "--no-open", "--port", "0"], {
  cwd: root,
  stdio: ["ignore", "pipe", "pipe"],
});
let out = "";
child.stdout.setEncoding("utf8");
child.stderr.setEncoding("utf8");
child.stdout.on("data", (d) => { out += d; });
child.stderr.on("data", (d) => { out += d; });

function waitForUrl(timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    const deadline = Date.now() + timeoutMs;
    const tick = () => {
      const m = out.match(/http:\/\/127\.0\.0\.1:\d+/);
      if (m) return resolve(m[0]);
      if (child.exitCode !== null) return reject(new Error(`server exited early (${child.exitCode})\n${out}`));
      if (Date.now() > deadline) return reject(new Error(`server did not start in ${timeoutMs}ms\n${out}`));
      setTimeout(tick, 50);
    };
    tick();
  });
}

let url;
try {
  url = await waitForUrl();
} catch (err) {
  console.error(err.message);
  process.exit(1);
}

try {
  const health = await (await fetch(`${url}/api/health`)).json();
  ok(health.ok === true && health.service === "model-probe", "GET /api/health");

  const page = await fetch(`${url}/`);
  const html = await page.text();
  ok(page.status === 200 && html.includes("Model Probe"), "GET / returns the panel page");
  ok((page.headers.get("content-security-policy") || "").includes("default-src 'self'"), "index carries a CSP header");

  const js = await fetch(`${url}/app.js`);
  ok(js.status === 200 && (await js.text()).length > 1000, "GET /app.js");

  const missing = await fetch(`${url}/nope`);
  ok(missing.status === 404, "unknown static path -> 404");

  const apiMissing = await fetch(`${url}/api/nope`);
  ok(apiMissing.status === 404, "unknown api path -> 404");

  const bad = await fetch(`${url}/api/proxy`, {
    method: "POST",
    headers: { origin: "http://evil.example", "content-type": "application/json" },
    body: JSON.stringify({ url: "http://127.0.0.1:1/" }),
  });
  ok(bad.status === 403, "cross-origin proxy request -> 403");

  const invalid = await fetch(`${url}/api/proxy`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ url: "not-a-url" }),
  });
  const invalidBody = await invalid.json();
  ok(invalid.status === 400 && invalidBody.code === "INVALID_URL", "proxy rejects an invalid URL without any network call");
} catch (err) {
  console.error(err);
  failures++;
} finally {
  child.kill();
}

console.log(failures === 0 ? "\nall smoke checks passed" : `\n${failures} smoke check(s) failed`);
process.exitCode = failures === 0 ? 0 : 1;
