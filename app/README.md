# Carrel 应用架构

Electron 主进程 + React 渲染层的本地优先桌面应用。界面只负责交互与渲染；文件、凭证、模型请求都在主进程，应用状态以单个 JSON 文档落盘。

## 进程与职责

| 层 | 位置 | 职责 |
| --- | --- | --- |
| 渲染层 | `src/` | React 19 + zustand：三栏布局、阅读器、笔记、课程、资料库、设置 |
| 预加载 | `electron/preload.cjs` | contextBridge 暴露的窗口 API；渲染层不开 nodeIntegration |
| 主进程 | `electron/main.cjs` | 窗口、IPC、`app://` 协议、CSP、单实例、关闭前落盘 |
| 存储 | `electron/store.cjs` | `state.json`、逐页文本、转换 PDF 缓存、safeStorage 加密密钥 |
| 办公转换 | `electron/office.cjs` | Microsoft Office COM / LibreOffice 探测、PDF 转换缓存、Markdown 本地相对图片安全读取 |
| 请求层 | `electron/ai.cjs`、`ai.mjs` | AI SDK 流式请求、模型列表、协议适配与请求头修正 |
| 凭证 | `electron/oauth.cjs`、`subscriptions.cjs` | PKCE 回环 OAuth、CLI 凭证导入与续期、Copilot 设备码 |

渲染层只通过 `window.cs` 调 IPC；主进程回传结果与事件，密钥不进入渲染层。

## 一次问答的链路

1. `store.sendQuestion` 用当前资料、页码、选区拼上下文（`buildContext`），视觉模型可选附带页面截图。
2. `window.cs.startAI(reqId, payload)` → 主进程 `ai:start`：按 `ModelRoute` 取凭证，交给 `ai.mjs`。
3. `ai.mjs` 用 AI SDK 的 `streamText` 请求；增量走 `ai:delta`，结束 `ai:done`，异常 `ai:error`。
4. 渲染层把整段文本交给 `parseAnswer`：抽走 `@cite` 行（页码写成 `p3` 或 `3` 都认），用 `locateQuote` 在已提取的页面文本里逐字比对；找到则标为已验证并记录页码，找不到标为「未核实」。`@cite` 行属于台账，不进回答正文，复制和整理到笔记时也不会带出。
5. 消息、引用与阅读位置随状态持久化：写入防抖，关闭前补一次 flush。

## 课程、会话与笔记

- 课程是顶层容器；资料、会话、笔记各自记录 `courseId`，`null` 表示未归类。
- 每份资料可以有多场会话；会话记录标题、范围、置顶与归档状态。打开资料时恢复包含该资料的最近会话，首条消息发出时才创建会话。
- 旧版本的单条对话在启动时按资料拆成「历史对话」会话，消息内容不变；迁移只执行一次。
- 统一索引按会话注册 `conversation` 资源，检索结果能定位到会话消息。

## 阅读与定位

- pdf.js 渲染页面，所有页在一个滚动容器里连续排布，滚动即翻页；只保留当前页与相邻页的画布和文本层，其余页只占位。
- 当前页由滚动位置推出并写回阅读状态，页码输入、上下页按钮和引用跳转都定位到对应页；缩放时保持当前页在视口内的位置。
- 文本层提供选区；拖到行尾或页边空白时，选区吸附到指针所在行，不会吞掉后面的行。单击（含轻微手抖）不产生选区，也不弹菜单；按下时即关闭已打开的菜单。页内查找高亮命中，缩放与适应宽度只改视口。
- 放大到页面宽于视口后可以抓住纸面平移：工具栏切到「拖拽」后任意位置拖动、按住空格拖动、按中键拖动，或直接拖页边、页间空白；停在文字上左键拖动仍然是选中，方便边放大边标注。
- 标注保存为页面归一化坐标 `[x, y, w, h]`，与缩放无关；窗口尺寸变化后按当前视口重新投影。
- 每份文件的逐页文本存在 `texts/<fileId>.json`，同时作为问答上下文和引文核对依据。
- 多格式预览：Markdown 渲染支持 KaTeX 数学公式、highlight.js 代码高亮、目录大纲、源码切换、CSS Highlight 逐处查找、选区提问与本地相对图片；DOCX/PPTX 在主进程按顺序探测转换引擎（优先本机 Microsoft Office COM，其次应用内置 `resources/libreoffice` / `vendor/libreoffice`、本地运行时 `userData/runtime/libreoffice` 与本机 LibreOffice），自动转换为 PDF 并缓存于 `previews/`，完整复用 `PdfViewer` 的阅读、批注与视觉识图能力。
- 引文定位先做归一化（空白、标点、全半角），再按选区提示页 → 当前页 → 全文的顺序查找；定位失败会提示，不把引用挂到别的内容上。
- 笔记来源锚点形如 `csref:r1`，由链接服务解析成「文件 + 页码 + 摘录」，点击时打开对应资料并定位。

## 笔记

- 正文是 Markdown，编辑与预览共用同一份内容；保存走 store 的持久化队列。
- 「AI 整理」把选中片段与指令发给模型，流式预览；确认后只替换选区文本，锚点与其余段落不动。
- 插入来源时写入锚点与摘录；撤销条由笔记 UI 的 undo 状态管理，超时自动收起。

## 模型服务

- 目录：`src/lib/catalog.ts` 合并 `@cherrystudio/provider-registry`（MIT）与 GCMP（MIT）的厂商配置，得到 28 个服务的端点、模型与能力；`catalog/gcmp.ts` 保存 Cherry 目录未覆盖的厂商数据。
- 协议：OpenAI 兼容、OpenAI Responses、Anthropic Messages、Google Gemini。部分服务在一个 provider 内混用协议，`ModelPreset.protocol` 覆盖连接级协议，`routeOf` 据此生成路由。
- 凭证：API Key（safeStorage）、官方 OAuth（PKCE + 回环回调）、本机 CLI 导入（Claude Code / Codex / Grok Build，含续期与写回）、GitHub Copilot 设备码。
- 请求头修正：Codex 走 ChatGPT 后端，带 `originator` / `version` / `chatgpt-account-id`，请求体 `store: false` 且 system 作为 `instructions`；OpenCode 带 `x-opencode-*` 会话头；Anthropic OAuth 带 `anthropic-beta`。
- 模型发现：调服务商 `/models` 拉取真实模型列表，标记来源（目录 / 发现 / 手填）；`modelList: registry` 的服务跳过网络。拉取后的列表取代内置目录快照，已启用但服务端不再提供的模型自动剔除，目录 id 与线上 id 不同的模型按线上 id 归一。打开服务设置、保存密钥时若尚未拉过，以及启动时当前模型所属服务尚未拉过，都会自动拉取一次。
- 联网搜索与工具调用不在请求链路上：`src/lib/search.ts` 只定义契约。

## 数据与安全

| 路径 | 内容 |
| --- | --- |
| `state.json` | 课程、资料元信息、会话与对话、笔记、标注、布局、阅读位置 |
| `texts/<fileId>.json` | 逐页提取的文本 |
| `secrets.json` | safeStorage 加密后的密钥与令牌 |

数据目录：Windows `%APPDATA%/Carrel`，macOS `~/Library/Application Support/Carrel`。渲染层经 `app://` 加载，CSP 为 `connect-src 'self'`，网络请求只在主进程发起。

## 构建与测试

```bash
npm run dev     # Vite + Electron 开发模式
npm run build   # 复制 pdf.js 资源、tsc --noEmit、vite build
npm start       # 以生产构建启动
npm test        # 引文校验、模型提供商、笔记、阅读状态与课程迁移
```

`scripts/assets.mjs` 把 pdf.js 的 cmaps 与标准字体复制到 `public/`；构建产物在 `dist/`，由 `app://` 协议加载。

## 目录

```text
app/
├─ electron/
│  ├─ main.cjs           窗口、IPC、app:// 协议、CSP、关闭前落盘
│  ├─ preload.cjs        contextBridge 暴露的窗口 API
│  ├─ store.cjs          state.json、逐页文本、加密密钥
│  ├─ ai.cjs / ai.mjs    AI SDK 请求层、模型列表、协议适配
│  ├─ oauth.cjs          PKCE 回环 OAuth
│  └─ subscriptions.cjs  CLI 凭证导入/续期、Copilot 设备码
├─ src/
│  ├─ store.ts           zustand 状态、导入、问答、笔记与引用
│  ├─ components/        三栏工作空间、首页、资料库、笔记、设置
│  ├─ reader/            阅读器与标注
│  ├─ notes/             笔记块、捕获与插入
│  ├─ shared/            资源、锚点、链接与阅读状态的契约和实现
│  └─ lib/               pdf、文本层定位、引文校验、提供商目录、模型解析、Markdown
├─ scripts/              资源复制与开发启动
└─ test/                 引文校验、提供商、笔记与阅读状态测试
```
