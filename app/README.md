# Carrel 应用架构

Electron 主进程 + React 渲染层的本地优先桌面应用。界面只负责交互与渲染；文件、凭证、模型请求、资料检索与联网搜索都在主进程完成，应用状态以单个 JSON 文档落盘。

## 进程与职责

| 层 | 位置 | 职责 |
| --- | --- | --- |
| 渲染层 | `src/` | React 19 + zustand：左侧图标导航、四页桌面工作台、可重排三栏学习空间、阅读器、所见即所得笔记、学习工坊、六套四层主题与设置 |
| 预加载 | `electron/preload.cjs`、`printPreload.cjs` | `contextBridge` 暴露的主窗口与隔离打印窗口 API；渲染层不开启 `nodeIntegration` |
| 主进程 | `electron/main.cjs`、`closeGuard.cjs`、`editMenu.cjs` | 窗口、IPC、`app://` 协议（含 `__note_assets__` 本地插图读取）、右键编辑菜单、CSP、单实例、关闭前安全落盘 |
| 导入导出 | `electron/folderImport.cjs`、`noteTransfer.cjs` | 课程文件夹递归扫描与拖拽路径展开、Markdown 笔记导入与图片迁移、Markdown（`.assets/`）及隔离窗口视觉卡片 PDF 导出 |
| 存储 | `electron/store.cjs`、`environmentKey.cjs` | `state.json` 原子落盘与备份恢复、大文件哈希探测缓存、逐页文本、`note-assets/` 本地插图、转换 PDF 缓存、`safeStorage` 加密密钥与环境变量回退 |
| 出站网络 | `electron/http.cjs` | 基于 Electron `net.fetch` 的网络请求封装，自动遵循系统代理与证书信任链 |
| 办公转换 | `electron/office.cjs`、`officeRuntime.cjs` | Microsoft Office COM / LibreOffice 探测、应用内按需下载与校验私有 LibreOffice 运行时、PDF 转换缓存、Markdown 本地相对图片安全读取 |
| 模型目录 | `electron/modelCatalog.cjs` | `models.dev` 远端模型目录抓取、裁剪与 24 小时本地缓存（`model-catalog.json`） |
| 请求层 | `electron/ai.cjs`、`ai.mjs` | AI SDK v7 流式请求、多步工具循环、思考深度参数映射、模型列表与协议适配 |
| 工具与联网 | `electron/studyTools.cjs`、`webSearch.cjs` | 白名单只读资料检索与翻页工具、原生联网路由探测、内置 Exa / DuckDuckGo 搜索与网页正文提取 |
| 凭证 | `electron/oauth.cjs`、`subscriptions.cjs` | ChatGPT PKCE 回环 OAuth、本机 `Codex CLI` 凭证导入与自动续期写回 |

渲染层只通过 `window.cs` 调 IPC；主进程回传结果与事件，密钥不进入渲染层。

## 一次问答的链路

1. `store.sendQuestion` 调用 `src/lib/contextEngine.ts`（`assembleContext`），按当前模型的上下文窗口自动分配资料与历史对话预算：支持选区、当前页、整份资料、当前页批注、视觉页图及智能学习卡片挂载；长资料超预算时切换本地 BM25 + CJK 二元组召回，并支持 Anthropic 前缀缓存、滚动摘要及会话内「新上下文」分隔线（`contextResetAfterId`）。
2. `window.cs.startAI(reqId, payload)` → 主进程 `ai:start`：按 `ModelRoute` 读取凭证，附带思考深度（`reasoningEffort`）、授权资料工具范围与联网开关，交由 `ai.mjs` 执行。
3. `ai.mjs` 使用 Vercel AI SDK `streamText` 发起最多 5 步的工具循环请求（`stepCountIs(5)`），按协议映射推理强度参数，并按需挂载只读资料工具与联网搜索工具；主进程遍历 `fullStream`，将正文增量（`ai:delta`）、思考过程（`ai:reasoning`）、工具步骤（`ai:tool`）、结束事件（`ai:done`，含 `usage` 与 `webSources`）和异常（`ai:error`）回传渲染层。
4. 渲染层将完整文本交给 `parseAnswerMulti`：剥离 `@cite` 台账行，在本地提取文本中逐字比对并记录核验状态与页码，在回答气泡中通过折叠式引用详情展示（`src/evidence/Evidence.tsx`）；整理入笔记时在对应段落原地保留行内 `csref:` 来源锚点。
5. 消息、引用、上下文回执、网页来源与阅读位置随状态持久化：写入防抖，窗口关闭前补一次 flush。

## 界面架构、主题与课程书封

- **导航与工作台**：全局主导航为左侧固定竖向图标栏（`TopBar.tsx`），包含「弦月纸境」品牌标（`BrandMark.tsx`）、历史前进/后退（`navigation/History.tsx`）、「首页 / 课程 / 资料 / 笔记」四视图、动态「空间」入口以及底部的全局检索与设置。
- **三栏空间布局**：`Workspace.tsx` 与 `src/lib/workspaceLayout.ts` 支持原文阅读、AI 问答与个人笔记三栏的自由水平拖拽重排、方向键调序、分隔条缩放与独立折叠（收起为竖向标尺），并将面板顺序与宽度比例持久化到本地。
- **六套四层主题体系**：`src/themes.css` 与 `src/lib/theme.ts` 定义松柏绿（`pine`，默认）、砚蓝（`ink`）、鸢尾紫（`iris`）、桑葚（`mulberry`）、陶土（`clay`）与麦棕（`wheat`）六套低饱和浅色主题，通过根元素 `data-theme` 在首帧前恢复。主题仅联动外框画布、主操作、选中态、焦点与引用样式；原文纸面、PDF 阅读舞台与中性次表面保持稳定，状态色采用高彩度色板隔离。
- **课程书封与类型图标**：`src/courses/covers.ts` 与 `public/covers/` 提供 6 大系列共 36 款 3∶4 原创 SVG 书封，新建课程按学期轮换防重自动分配，并在创建后与课程菜单中支持可视化换封（`CourseCover.tsx`）。文档类型标识采用 6 套矿物双色矢量图标（`TypeBadge.tsx`）。

## 课程、会话与来源索引

- 资料、会话、笔记、自测题库与知识导图各自记录 `courseId`，`null` 表示未归类。修改归属不会连带移动关联内容。归档课程保留归属，删除课程后相关资料、会话、笔记、工坊产物与回收站项统一移至「未归类」。
- 课程页采用左侧学期目录 + 右侧详情双栏，左侧目录支持快速编辑课程名称、学期与书封（`EditCourseDialog.tsx`），右侧提供「概览 / 资料 / 会话 / 笔记 / 疑问 / 学习工坊」六个标签页：概览展示前 3 份资料（超出时以第 4 张叠放卡片直达全部资料）、前 2 场会话与 2 篇笔记，并在右上角提供「检索本课」单课全文检索；资料支持多文件与文件夹一键导入及网格/列表切换；资料、会话、笔记均支持即时筛选、排序与实时让位拖拽排序（`src/courses/order.ts`、`src/components/useDragReorder.ts`，支持 FLIP 过渡与边缘自动滚动并持久化手动顺序），会话与笔记支持置顶与行内重命名。资料页同样支持手动拖拽排序，资料页和笔记页可按「已归类」「未归类」或具体课程筛选，并提供文件/笔记双回收站恢复与永久清理。
- 学习工坊的「当前课程」决定可选来源和新生成内容的归属。已保存的题库和导图可通过列表中的文件夹按钮单独移动，保留原始来源和答题记录。
- 每份资料可以有多场独立会话，记录标题、资料范围（`scopeFileIds`）、批注开关、滚动摘要、上下文重置点与置顶/归档状态。打开资料时恢复包含该资料的最近会话，发出首条消息时创建会话；新会话在首次提问时继承当前资料课程，之后可在会话菜单或课程页修改归属。
- 统一索引和链接服务（`src/shared/services/`、`src/index/`）维护资料、会话消息与笔记块的结构化锚点与全文检索：点击笔记中的 `csref:` 来源锚点或旁注条目可跨视图直达原页高亮或具体聊天消息；`Ctrl/Cmd + Shift + F` 全局统一检索同时覆盖课件正文、会话消息与笔记内容，点击命中项直接跳转定位。

## 阅读与定位

- pdf.js 渲染页面，所有页在一个滚动容器里连续排布，滚动即翻页；`src/reader/pdfWindow.ts`（`visibleRenderRange`）根据当前视口与缓冲策略动态维持已渲染页范围，兼顾窄视口多页可见性与大图内存占用。
- 当前页由滚动位置推出并写回阅读状态，页码输入、上下页按钮和引用跳转都定位到对应页；缩放时保持当前页在视口内的位置。
- 文本层提供选区；拖到行尾或页边空白时，选区吸附到指针所在行，不会吞掉后面的行。单击（含轻微手抖）不产生选区，也不弹菜单；按下时即关闭已打开的菜单。页内查找高亮命中，缩放与适应宽度只改视口。
- 放大到页面宽于视口后可以抓住纸面平移：工具栏切到「拖拽」后任意位置拖动、按住空格拖动、按中键拖动，或直接拖页边、页间空白；停在文字上左键拖动仍然是选中，方便边放大边标注。
- 标注保存为页面归一化坐标 `[x, y, w, h]`，与缩放无关；窗口尺寸变化后按当前视口重新投影。支持高亮、下划线、删除线、批注、图形、手写、区域框选截图提问，以及选区/框选/整页「疑问」（`src/reader/doubts.ts`）。
- 零配置缩略图预览：`FilePreview.tsx`、`src/reader/previewPage.ts` 与 `MarkdownThumbnail.tsx` 异步生成并按文件版本缓存资料封面；`electron/store.cjs` 对大文件哈希探测结果做内存与状态缓存以减少重复 I/O。
- 每份文件的逐页文本存在 `texts/<fileId>.json`，同时作为问答上下文、本地检索和引文核对依据。
- 多格式预览：Markdown 渲染支持 KaTeX 数学公式、highlight.js 代码高亮、目录大纲、源码切换、CSS Highlight 逐处查找、选区提问与本地相对图片；DOCX/PPTX 在主进程按顺序探测转换引擎（优先本机 Microsoft Office COM，其次应用私有运行时 `userData/runtime/libreoffice` 与本机 LibreOffice），未检测到可用引擎时由阅读区引导在应用内一键下载校验并静默解压私有 LibreOffice 运行时（免管理员权限），自动转换为 PDF 并缓存于 `previews/`，完整复用 `PdfViewer` 的阅读、批注与视觉识图能力。
- 引文定位先做归一化（空白、标点、全半角），再按选区提示页 → 当前页 → 全文的顺序查找；定位失败会提示，不把引用挂到别的内容上。
- 笔记来源锚点形如 `csref:r1`，由链接服务解析成「文件 + 页码 + 摘录」，点击时打开对应资料并定位。

## 笔记

- 新建笔记时先填写标题并选择所属课程，也可保留「未归类」。笔记页和学习空间支持 `Ctrl/Cmd + N` 新建、`Ctrl/Cmd + J` 快速切换。从课程、资料或会话发起时会预选相应课程，确认创建前可修改，取消不会生成笔记。
- 编辑器基于 TipTap v3 实现所见即所得块级编辑（`src/notes/WysiwygEditor.tsx`、`editorNodes.tsx`、`markdownCodec.ts`、`blockFormats.ts`），底层持久化始终为标准 Markdown 文本，可随时切换源码视图查看或复制；`src/notes/session.ts` 在跨页切换后自动恢复上次编辑与阅读位置。
- 支持 `/` 块级菜单、选中文本悬浮格式条、工具栏「插入来源」、KaTeX 行内/块级公式、表格与任务列表；课件摘录与聊天回答均渲染为可点击的 `csref:` 原子来源芯片。独立笔记页配备吸顶工具栏与可折叠右侧旁注栏（`src/notes/NoteSources.tsx`，默认收起并记住上次展开状态）；学习空间笔记页签 `+` 菜单支持打开当前课程/最近笔记、导入 Markdown 或新建笔记。
- 导入与导出：`src/notes/noteImport.ts` 解析 Markdown Frontmatter、避免标题重复并迁移相对路径本地图片与 Base64 内嵌图；`src/notes/noteExport.ts`、`cardExport.ts`、`PrintNoteView.tsx` 与 `electron/noteTransfer.cjs` 支持单篇/批量导出为干净 Markdown（剥离应用内 `csref:` 链接、卡片转为结构化 Markdown、图片写入 `.assets/`）或自包含 PDF（内联图片并在隐藏打印窗口通过 `IntelligentUiWidget mode="print"` 展开渲染 14 类学习卡片）。
- 粘贴、拖拽或通过工具栏选取本地图片时，主进程将图片写入 `userData/note-assets/`，正文以 `note-asset:<id>` 引用，渲染层经 `notes:readImage` 与内存 Blob URL 缓存加载。
- 「AI 整理」将选中片段与指令发送给模型并流式预览；确认后只替换选区文本，保留其余段落与来源锚点，并支持即时撤销。

## 学习工坊

- 模块位于 `src/studio/`（`StudyStudio.tsx`、`QuizRunner.tsx`、`MindMapCanvas.tsx`、`engine.ts`），支持从课程页「学习工坊」标签和三栏工作空间弹窗双入口打开，自由勾选课程课件与个人笔记作为素材。
- **自测题库**支持选择题、概念阐释与情景主观题，提供参考解析、模型或离线要点判分和来源回跳。配置模型后可在题目下多轮追问、停止或清空。对话仅保留到本次工坊关闭，切换题库或课程时保留各题草稿。
- **沉淀到笔记**时可以勾选题目、作答、解析和追问记录，编辑预览后写入已有笔记，也可填写标题和所属课程创建笔记。导图分支共用这个弹窗。写入后可点击「前往查看」定位到新内容。
- **知识脉络导图**：基于交互式 SVG 渲染层级树图，支持缩放、拖拽、一键适配视图、节点折叠与节点学习卡片（概念摘要、来源回跳、继续追问、生成笔记）。
- 本地演示模式内置一套《人机交互导论》演示题库与知识导图；生成的题库与导图随 `quizzes`、`mindMaps` 字段持久化在 `state.json`。

## 模型服务与工具链

- 目录：`src/lib/catalog.ts` 基于 `@cherrystudio/provider-registry`（MIT）与 `catalog/gcmp.ts` 构建 14 个精选服务入口（覆盖国内直连、海外直连、订阅通道、聚合套餐与本地演示），并为智谱 GLM、Kimi、阿里云百炼、火山方舟与 MiniMax 提供多线路切换（如 `标准 API` / `Coding Plan` / `Kimi Code` / `M Plan`），每条线路可独立保存密钥。
- 动态目录同步：`electron/modelCatalog.cjs` 在后台按 24 小时周期抓取 `https://models.dev/api.json` 并裁剪缓存至 `model-catalog.json`，热补充各模型的上下文窗口、视觉输入与推理能力元数据；离线启动自动回退本地缓存或内置快照。
- 协议与网络：支持 OpenAI 兼容、OpenAI Responses、Anthropic Messages 与 Google Gemini 四类协议，支持按线路或模型级覆盖协议；所有出站请求统一走 `electron/http.cjs`（Electron `net.fetch`），自动遵循系统代理配置。
- 凭证：API Key（按线路独立经 `safeStorage` 加密）、ChatGPT 官方 OAuth（PKCE + 本地回环回调）与本机 `Codex CLI` 凭证导入和自动续期写回。Codex 订阅走 ChatGPT 后端并附带会话头与 `instructions` 字段适配；OpenCode 线路自动附带 `x-opencode-*` 追踪头。
- 模型发现：支持按服务商调用 `/models` 拉取当前可用对话模型并过滤非对话模型，同时在设置面板提供手动「更新列表」入口。
- 只读资料工具与联网搜索：`electron/studyTools.cjs` 提供 `search_course_materials` 与 `read_document_page` 两个只读工具，严格限制在当前会话授权的文档与笔记白名单内，不接受任意文件路径；`electron/webSearch.cjs` 在 OpenAI Responses、Anthropic 与 Google 官方端点优先启用原生联网搜索，其余线路回退免配置 Exa + DuckDuckGo 检索与带内网/私有 IP 过滤（SSRF 防护）的网页正文精简读取。

## 数据与安全

| 路径 | 内容 |
| --- | --- |
| `state.json` | 课程、资料元信息、会话与对话、笔记、归一化标注、自测题库、知识导图、布局、阅读位置 |
| `texts/<fileId>.json` | 逐页提取的文本 |
| `note-assets/` | 笔记中粘贴、拖拽或选取的本地图片资源 |
| `model-catalog.json` | 后台同步的远端模型目录元数据快照（24 小时刷新） |
| `secrets.json` | `safeStorage` 加密后的密钥与令牌 |

数据目录：Windows `%APPDATA%/Carrel`，macOS `~/Library/Application Support/Carrel`。渲染层经 `app://` 加载，CSP 为 `connect-src 'self'`，网络请求与本地文件读写只在主进程发起。

## 构建与测试

```bash
npm run dev     # Vite + Electron 开发模式
npm run build   # 复制 pdf.js 资源、tsc --noEmit、vite build
npm start       # 以生产构建启动
npm test        # 引文核验、上下文引擎、联网搜索、推理参数、模型服务、笔记编解码、双向关联、学习工坊与阅读状态测试
```

`scripts/assets.mjs` 把 pdf.js 的 cmaps 与标准字体复制到 `public/`；构建产物在 `dist/`，由 `app://` 协议加载。

## 桌面安装包

推送到 `main` 后，GitHub Actions 的 **Desktop packages** 工作流在 Windows x64、macOS Apple Silicon 和 macOS Intel 上分别执行测试、构建和打包。在运行页的 **Artifacts** 下载对应的 `.exe` 或 `.dmg`。验收包保留 14 天，名称包含对应提交 SHA。

本地打包用 Node.js 24。在 `app/` 运行 `npm ci` 后，Windows x64 可运行 `npm run package -- --win nsis --x64`，macOS 可运行 `npm run package -- --mac dmg -c.mac.identity=- -c.mac.hardenedRuntime=false` 生成当前架构的轻量验收包（不内置 LibreOffice，首次预览 Word / PPT 且本机无转换引擎时在应用内按需下载并校验私有运行时）。产物在 `local/release/`。

正式签名包从 **Desktop packages → Run workflow** 在 `main` 上手动选择 `signed`。Windows 使用 `WIN_CSC_LINK` 和 `WIN_CSC_KEY_PASSWORD`，macOS 使用 `MAC_CSC_LINK`、`MAC_CSC_KEY_PASSWORD`、`APPLE_ID`、`APPLE_APP_SPECIFIC_PASSWORD` 和 `APPLE_TEAM_ID`，通过仓库 Actions Secrets 提供。签名工作流会验证 Windows 安装包和应用的签名及时间戳，并验证 macOS 磁盘映像的签名和公证票据。通过干净系统的安装与离线阅读验收后，将对应安装包手动上传到 GitHub Release。

## 目录

桌面端视觉体系、六套主题色板与页面规格详见 [DESIGN.md](DESIGN.md)。

```text
app/
├─ electron/
│  ├─ main.cjs           窗口、IPC、app:// 协议、CSP、关闭前落盘
│  ├─ closeGuard.cjs     关闭前状态刷新保护
│  ├─ editMenu.cjs       原生中文右键编辑菜单
│  ├─ environmentKey.cjs 环境变量模型密钥读取
│  ├─ preload.cjs        contextBridge 暴露的窗口 API
│  ├─ printPreload.cjs   隔离 PDF 打印窗口预加载桥
│  ├─ folderImport.cjs   文件夹递归扫描与拖拽导入路径展开
│  ├─ noteTransfer.cjs   笔记 Markdown 导入导出与隔离窗口 PDF 打印
│  ├─ store.cjs          state.json 原子落盘、大文件哈希缓存、逐页文本、本地插图、加密密钥
│  ├─ http.cjs           基于 Electron net.fetch 的系统代理出站封装
│  ├─ office.cjs         Office COM / LibreOffice 转换与相对图片读取
│  ├─ modelCatalog.cjs   models.dev 远端模型目录抓取与 24 小时缓存
│  ├─ ai.cjs / ai.mjs    AI SDK v7 流式请求、工具循环、推理深度与协议适配
│  ├─ studyTools.cjs     白名单只读课程资料检索与翻页工具
│  ├─ webSearch.cjs      原生联网路由探测、内置搜索与防 SSRF 网页读取
│  ├─ oauth.cjs          ChatGPT PKCE 回环 OAuth
│  └─ subscriptions.cjs  本机 Codex CLI 凭证导入与自动续期
├─ public/
│  ├─ covers/            6 大系列 36 款原创 SVG 课程书封
│  └─ icons/             弦月纸境品牌矢量标与松柏微光桌面应用图标
├─ src/
│  ├─ store.ts           zustand 状态、导入、问答、上下文压缩、笔记、索引与学习工坊
│  ├─ themes.css         六套四层主题语义色表
│  ├─ components/        左侧图标导航、首页、课程、资料库、笔记、可重排三栏空间、气泡问答、设置与品牌标
│  ├─ courses/           课程书封目录、学期分组、排序重排、回收站与会话标题管理
│  ├─ evidence/          回答引文核验展示与悬停预览
│  ├─ index/             全文内容索引、资源同步与统一检索面板
│  ├─ navigation/        跨页面历史前进/后退与断点恢复
│  ├─ reader/            阅读器、可视窗口渲染、标注、疑问体系与自动封面选页
│  ├─ notes/             所见即所得块级编辑器、块格式转换、Markdown 导入导出、PDF 打印视图、本地插图与旁注栏
│  ├─ studio/            学习工坊（自测题库、交互式知识脉络导图与生成/判分引擎）
│  ├─ shared/            资源、锚点、链接、关系与跨资源导航的契约和实现
│  └─ lib/               pdf、文本层定位、引文核验、上下文引擎、主题偏好、空间布局、提供商目录与 Markdown
├─ scripts/              资源复制与开发启动
└─ test/                 引文核验、主题色、上下文引擎、联网搜索、推理参数、提供商、笔记、阅读器与学习工坊测试
```
