# Model Probe · 模型 API 测试面板

**先确认连通，再谈效果。** 一个在本机运行的轻量模型测试面板：**文本模型**发一句短请求，观察首增量和收尾；**图片 / 视频模型**先只读预检，再经显式费用确认后，**直接在面板里真实生成、预览与保存**。

![Model Probe 界面截图](docs/screenshot.png)

## 下载（Windows）

**[⬇️ 下载最新版](https://github.com/xfjsssq/model-probe/releases/latest)** — 两种包，任选其一：

| 包 | 大小 | 说明 |
| --- | --- | --- |
| `Model-Probe-v0.1.0-win-x64-portable.zip` | 约 36 MB | **不想装 Node 就用这个**：自带 Windows x64 Node.js 运行时，解压即用 |
| `Model-Probe-v0.1.0-win-x64-lite.zip` | 约 113 KB | 电脑已有 Node.js 18+：只有程序本体，启动器会从 PATH 找 `node` 并检查版本 ≥ 18 |

1. 解压到任意文件夹（路径可以含中文或空格）。
2. 双击解压出来的 **启动模型API测试面板.cmd**。
3. 会弹出一个终端窗口并自动打开浏览器；使用期间终端窗口不要关，按 `Ctrl+C` 或关闭窗口即停止。

- 两种包的程序代码完全一样。轻量版找不到 Node 或版本低于 18 时，启动器会直接提示去 <https://nodejs.org>，不会静默失败。
- 不需要 `npm install`，没有外部 CDN、字体或统计脚本。
- 面板只监听 `127.0.0.1` 的随机空闲端口；API Key 只保存在页面内存中，不写盘。
- 包内有 `SHA256SUMS.txt` 可校验；每个 Release 正文也列出两个 zip 的 SHA-256。
- 首次运行如果弹出「Windows 已保护你的电脑」：点 **更多信息 → 仍要运行**。程序没有代码签名，这是未签名程序的正常提示。
- 不是 Windows？源码跨平台，见下面的「从源码运行」。

## 从源码运行

需要 Node.js 18+（用到内置 `fetch`），零依赖，无需 `npm install`：

```bash
node server.mjs                     # 随机空闲端口，自动打开浏览器
node server.mjs --port 8765 --no-open
node server.mjs --help
```

`npm start` 等同于 `node server.mjs`；`npm test` 跑一个不联网的冒烟测试。

## 怎么用

1. 在左侧选协议格式，填 Base URL / API Key。Base URL 填到版本前缀即可，例如 `https://example.com/v1`；误贴了完整的 `/chat/completions`、`/responses` 等端点也会自动还原。Key 只在本页内存中。
2. 在测试页的 **测试类型** 选「文本」「图片」或「视频」。三种任务各有独立提示词草稿，切换只改界面和本地预览，不会发送请求。
3. 打开 **模型目录** → 点「获取模型列表」。可以搜索；每一行都有 **复制名称**。「用它测试 / 用它预检」只把模型名填回测试页（图片 / 视频会自动切到对应适配），不会自动发送请求。
4. 回测试页确认模型名和参数，按主按钮运行。

### 文本任务（原来的行为）

选好协议、模型名、提示词、最大输出，按 **运行测试**（`Ctrl+Enter`）。流式开启时，可以再开 **首增量即停**：拿到第一个有效增量后客户端主动断开，用来测“模型到底有没有开始回”。

观测结果会区分首个有效增量、响应头耗时、总耗时、结束标记、用量以及思考/正文。未收到可见内容、没有结束标记、整包 JSON 回包、流中断、用户停止、超时都会明确标出，不会把空包说成“已连通”。

| 协议格式 | 测试请求 | 模型目录 |
| --- | --- | --- |
| OpenAI Chat | `POST /chat/completions` | `GET /models` |
| OpenAI Responses | `POST /responses` | `GET /models`（同一份列表） |
| Anthropic Messages | `POST /v1/messages` | `GET /v1/models`（`after_id` 分页） |
| Gemini | `POST /v1beta/models/{model}:generateContent` 或 `:streamGenerateContent?alt=sse` | `GET /v1beta/models`（`pageToken` 分页） |
| Ollama | `POST /api/chat`（NDJSON） | `GET /api/tags` |

各协议使用各自的原生鉴权头；Ollama 本地服务可以不填 Key。Gemini 列表中不支持 `generateContent` 的模型（例如只做 embedding 的模型）仍可复制名称，但「用它测试」会被禁用，也不会出现在测试页的模型输入建议里。

### 能拉到模型列表，测试却报 401？（Deploy 等网关）

有些网关的 `GET /models` 是**公开**的：不带 Key 也能返回 200 和模型列表。因此「获取模型列表成功」并不证明 Key 有效；真正的鉴权发生在 `POST /chat/completions`。

以 Deploy（`https://api-cdn.deploy.com/api/v1`）为例：如果测试返回 `HTTP 401` 且正文为 `Token is invalid or expired`，不是面板或 Base URL 写错，而是鉴权用的 Key 不对或已失效。特别容易混淆的是：**Service API Keys 列表里显示的是 Access Key ID，不能当 Bearer Key 用**；真正需要的是创建成功弹窗里的 **Secret Key**（默认以圆点遮住，点眼睛或复制按钮获取）。Deploy 文档也说明：Secret Key 只在创建时显示一次，之后页面只列 Access Key ID、不再显示 Secret Key。新 Key 最多可能需要约 1 分钟激活。

如果之前只复制了列表里的 Access Key ID，或已经忘了 Secret Key，请登录 [Deploy Portal](https://portal.deploy.com/?api_keys=1) → **Service API Keys** → **Create API Key** 新建一把，并复制创建弹窗里的 **Secret Key**（不是旁边的 Access Key ID）；旧 Key 不能再取回 Secret。若新 Secret Key 仍然 401，等一分钟后重试；仍失败请联系 support@deploy.com。若组织余额不足，Deploy 可能返回 `405`，需到控制台核对余额。

另外，Deploy 文档里的输出上限字段是 `max_completion_tokens`，而面板默认发送 `max_tokens`。如果新 Key 后返回 `400 Invalid payload`，在左侧 **高级选项与请求预览** 里把「最大输出」字段切换为 `max_completion_tokens（推理模型）` 再试。面板不会自动改发请求或自动重试，避免重复计费。

### 图片 / 视频：先只读预检，再确认后真实生成

媒体适配使用 OpenAI Images / Videos 形态。切到「图片」或「视频」时，协议固定在 OpenAI Chat 适配（其他协议按钮置灰）；自定义 Base URL 会保留，只有原本是官方默认地址时才切到默认地址。

#### 1）只读预检（不花钱、不提交提示词）

点 **「只读预检」**（或按 `Ctrl+Enter`）：只发送只读 GET，用来核对网关、Key、模型与声明输出类型。

- 正常只读取 `GET {Base URL}/{encodeURIComponent(模型名)}`（`Accept` + Bearer Key，无请求体）。
- 仅当详情接口返回 404 / 405 时，才回退一次 `GET /models` 看模型名是否在目录里。一次预检最多两次只读 GET，不自动重试。
- 预检**不需要提示词**，也不会把提示词、尺寸、张数、时长或附加 JSON 放进任何预检请求。
- 结果区分：「只读可达 · 未生成媒体」「只读可达 · 非活跃」「只读可达 · 类型不符」「只读可达 · 类型未知」「仅目录可见」「目录未找到」及 HTTP / 超时 / 取消 / 格式失败。
- **只读可达只证明元数据层面可达与声明匹配，不证明实际生成链路可用、余额是否足够或质量如何。**

#### 2）真实生成（可能产生费用，需要二次确认）

只有当前预检通过（`active`：声明输出与所选任务匹配、生命周期正常）时，**真实生成…** 按钮和结果区下方的 **生成图片… / 生成视频…** 入口才会启用。预检失败、类型不符、非活跃或仅目录可见时不开放真实生成。`Ctrl+Enter` 永远只触发文本测试或只读预检，不会发起真实生成。

点击入口后会先弹出确认框，显示：模型、真实 POST 地址、尺寸 / 张数 / 时长 / 返回格式、提示词字数、将发送的完整请求体（含提示词、不含 Key）。**必须勾选“我确认这是我要发起的真实生成，并知悉可能消耗账户额度或产生费用…”后，“确认并生成”才可点击。** 取消、关闭、Esc 都不会发送。

- **图片真实生成**：`POST {Base URL}/images/generations`，JSON 字段为 `model`、`prompt`、`size`、`n`（1–10）、可选 `response_format`（`url` / `b64_json` / 省略），以及「高级选项」里的附加 JSON（核心字段以面板为准，不能被附加 JSON 覆盖）。尺寸字符串原样发送，面板不校验模型是否支持。
- **视频真实生成**：`POST {Base URL}/videos`，JSON 字段为 `model`、`prompt`、`seconds`（1–60），以及可选的 `size` 和附加 JSON（同样核心字段优先）。**视频的「画面尺寸」默认留空，留空时请求体不发送 `size`，由网关使用默认值**；不同网关接受的 `size` 格式 / 值不同（例如像素宽高或分辨率标签），要指定时请先按网关文档填写，否则可能得到 `400 video_size_unsupported`。收到这类参数错误时，面板会提示清空画面尺寸重试；请求在提交阶段被拒绝，响应没有任务 ID，不会进入轮询。不同网关对时长字段也可能有要求，可在高级选项的附加 JSON 里补充，或查看网关文档。
- 面板**不掌握你网关的单价，无法预估金额**；确认框会如实提示可能立即扣费、预扣额度或按秒 / 按张计费。价格、计费与授权以你的网关为准。

#### 3）生成过程、结果展示与错误

- 生成开始后顶部状态和「真实生成」面板会显示阶段：**提交请求 → 等待生成 → 取回结果**；视频会持续展示任务 ID、原始状态、进度（如果网关提供）、已等待时间与本轮只读查询次数。真实生成的请求轨迹（方法 + 路由模板 + HTTP 状态）会列在面板底部，不包含完整 URL 或 Key。
- **图片响应**：支持 OpenAI 风格 `{ data: [{ url, b64_json, revised_prompt }] }`、`images[]`、`output.images / output.results`、`result.*` 等常见形态，也支持网关直接返回图片二进制。`url` 通过本机代理取回为内存中的 Blob；`b64_json` / `data:` 在浏览器本地解码；不把 HTML 错误页或 SVG 当生成图显示（校验文件头）。
- **视频响应**：支持 OpenAI Videos 异步任务（创建返回 `id` + `status`，只读轮询 `GET /videos/{id}`，完成后取 `video_url` 或带 Bearer 下载 `GET /videos/{id}/content`）；也支持常见的 DashScope 风格 `output.task_id + task_status`（只读轮询 `GET /tasks/{id}`）。若轮询路径 404/405，会尝试另一个只读查询入口（`/videos/{id}` ↔ `/tasks/{id}`）一次，绝不重发 POST。直接返回 `video_url`、`data[].url` / `b64_json` 或视频二进制也可显示。状态支持 `queued / pending / in_progress / processing / completed / succeeded / failed / cancelled` 等常见值。
- **结果可预览**：图片以网格显示（标明实际像素尺寸、体积，可查看上游改写后的提示词）；视频带播放器，可播放。**只有你点「保存图片」/「保存视频」时浏览器才下载文件**；否则结果只存在页面内存中，关闭或刷新即清除。
- **失败与恢复**：HTTP 400/401/403/429/5xx、超时、非法 JSON、无法识别的响应、下载到 HTML / 空内容等都会给出标题、错误码、服务端说明（会脱敏 Key）与下一步提示。**一次真实生成只发一次 POST，绝不自动重试 POST**。如果上游任务已创建 / 已返回但轮询或下载失败，面板会标明「任务状态待取回 / 生成结果待取回」，并提供 **继续查询状态（仅 GET）** / **继续获取视频或图片（仅 GET）**；这不会重复生成或重复计费。也可以点 **放弃追踪此任务** 只清理本页面内存。若在提交阶段就失败或网关没有返回任务 ID，则无法恢复，只能重新确认后再发起（会再次计费）。
- **停止等待 / 放弃追踪不等于取消**：面板不会向上游发送取消 / 删除任务的请求。已到达上游的生成任务可能继续执行并计费，素材也可能仍由网关计费或保留。立即断开也不代表免费。确认框、停止提示与结果面板都会再次说明。
- **等待与资源上限**：图片提交单次最多等 180 秒；视频提交 75 秒、每次状态查询 45 秒、内容下载 300 秒、每轮等待生成最多 15 分钟（点继续查询会重新获得一轮）。单张 / 整组内联图片与单张图片素材上限 48 MB，视频上限 512 MB；超出会提示而不加载到页面。网络错误或超时都不会自动重试。

### 隐私与费用（请先看）

- **Key 只在本页面内存中**：不写盘、不进 `localStorage`/`sessionStorage`、不进地址栏、不记录历史，关闭或刷新即丢失。请求预览、生成确认框与复制的模板里 Key 都遮成 `••••••••`；上游错误里若回显 Key，会先脱敏再显示。
- 从 Markdown、聊天或富文本复制 Key 时多带的转义反斜杠（例如把下划线变成 `\\_`）、外层引号或零宽字符会自动整理；失焦后显示清理后的内容并给出提示，普通 Key 原样保留。
- 上游请求由本机 Node 服务经同源的 `/api/proxy` 转发；每次请求由浏览器发给本机服务再转给上游。服务不写磁盘、不记录请求日志、只监听 `127.0.0.1`。面板自身不保存对话、历史或生成素材。浏览器下载目录里的文件只会在你明确点保存时产生。
- **外部素材下载不带 API Key**：对生成结果里的外部图片 / 视频 URL，本机代理只发普通 `GET`，不带 Authorization，浏览器只加载内存 `blob:` 地址；对需要鉴权的 OpenAI 风格 `/videos/{id}/content` 才把 Bearer 发给填写的网关。CSP 限制脚本、连接与媒体来源，不直接连接外部页面。
- **只读操作**：模型目录获取、类型识别（每模型一次详情 GET）、文本/媒体预检都不会调用生成端点。真实生成只在确认框内勾选并点确认后发一次 POST；文本测试也只在你点运行时发请求。
- **费用**：只读接口通常不计费，但是否计费、限流或统计由网关决定，本面板不作免费承诺；真实生图 / 生视频必然可能产生费用。停止、超时、断网、关闭页面或放弃追踪都不撤回已提交的上游任务，也不代表不收费。视频若失败后重新发起，会创建新任务并可能再次计费。请使用你有权使用的地址和 Key，并先了解对方的价格与条款。
- 本地代理接口没有额外鉴权，只适合本机使用，不要把端口暴露到公网；确认框不是网关侧的授权，真正的额度保护请依靠你的 Key 权限、限额与网关控制台。

## 模型目录与类型识别

- 列表只做列表接口的只读 GET（分页自动跟随，最多 20 页，按模型 id 去重）。每行初始类型徽章**只是按名称推测**（「可能图片」「可能视频」「可能文本」等，虚线样式）；输入模态含 `image` 不代表它是图片生成模型（例如视觉理解文本模型可能也能收图）。
- 对 OpenAI 兼容目录，可点 **「识别输出类型（只读）」**：在已加载的当前目录上，以有界并发对每个模型各发一次 `GET /models/{id}`（和预检相同的单模型详情请求，只读、无请求体、无重试），用网关声明的 `protocols`、输出 / 输入模态、生命周期、上限更新徽章、详情和筛选计数。成功识别后徽章变为「图片生成」「视频生成」「文本 / 对话」「向量」「音频」「重排」「其他能力」等；不在常见类别内但有明确声明的模型（例如只声明 `decision` / `decisions` 的模型）会如实归入「其他能力」，不会当成读取失败。只有请求失败、非 JSON 或没有可用元数据的模型才保留原来的名称推测徽章，并在状态行说明成功 / 失败数量。运行中按钮变为取消；刷新列表或改连接会取消旧任务，过期结果不会覆盖新目录。
- 目录支持按类型筛选（全部 / 文本 / 图片 / 视频 / 其他）并与搜索叠加，计数跟随当前识别结果。纯向量、音频、重排等非对话生成类模型可以复制名称，但「用它测试」明确禁用；图片 / 视频模型的入口文案是「用它预检」。搜索、筛选、复制、识别类型都不会调用生成端点。
- 模型目录跟随连接配置：协议、Base URL 或 Key 改了之后，旧列表会标明“已过期”且不再提供输入建议，点刷新才按新连接重新获取。点击才获取，不会在打开页面或切页时自动拉取。


## 目录

```text
server.mjs                  零依赖本地服务：静态文件 + 同源代理 + 严格 CSP
public/
  index.html                页面结构与中文文案
  styles.css                界面样式、暗色观测卡、费用确认框与响应式布局
  app.js                    交互、模型目录、只读预检、确认真实生成与结果渲染
  media.js                  图片 / 视频类型分类、详情归一化、只读请求与模板构造（无 DOM 依赖）
  generation.js             真实生成请求构造、图片 / 视频响应解析、轮询 / 下载请求与文件头识别（无 DOM 依赖）
  protocols.js              五种文本协议的请求构造、流式解析与判定（无 DOM 依赖）
docs/screenshot.png         界面截图
packaging/                  便携版外壳：启动器 .cmd、使用说明.txt、README.txt
packaging/lite/             轻量版外壳（需要系统 Node 18+）
scripts/build-portable.ps1  打 Windows zip：默认便携版，-Lite 打轻量版
test/smoke.mjs              不联网冒烟测试（语法检查 + 起服务 + 路由 / 安全头）
.github/workflows/ci.yml    CI（Ubuntu / Windows × Node 18–24）
```

## 打包 Windows 发布包

`scripts/build-portable.ps1` 把源码和 `packaging\` 组装成 Release 里那种 zip。

- **便携版**（默认）还需要 Windows x64 的 Node.js 运行时：从 <https://nodejs.org/en/download> 下载 `node-v24.x.x-win-x64.zip`，把里面的 `node.exe` 和 `LICENSE` 放到仓库的 `runtime\node.exe` 与 `runtime\NODE-LICENSE.txt`（`runtime/` 已被 `.gitignore` 忽略，不会进 git）。
- **轻量版**（`-Lite`）不需要运行时。

在仓库根目录运行：

```powershell
pwsh -File scripts\build-portable.ps1 -Version 0.1.0
# 产物：release\Model-Probe-v0.1.0-win-x64-portable.zip

pwsh -File scripts\build-portable.ps1 -Version 0.1.0 -Lite
# 产物：release\Model-Probe-v0.1.0-win-x64-lite.zip（不需要 Node 运行时）
```

脚本会按实际文件重算包内 `SHA256SUMS.txt`，并打印 zip 的 SHA-256。

## 许可

[MIT](LICENSE)
