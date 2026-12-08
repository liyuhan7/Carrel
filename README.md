<p align="center">
  <img src="./assets/readme/hero.svg" width="100%" alt="Carrel — 面向大学生自主学习的本地优先桌面端 AI 学习工作空间，集成课件阅读标注、逐字核验 @cite 问答与可回溯 csref 笔记">
</p>

<p align="center">
  <a href="#实机界面">实机界面</a> ·
  <a href="#为什么不一样可核验的溯源闭环">核心机制</a> ·
  <a href="#核心能力">核心能力</a> ·
  <a href="#本地优先与多模型接入">多模型接入</a> ·
  <a href="#快速开始">快速开始</a> ·
  <a href="#数据与安全边界">数据与安全</a> ·
  <a href="app/README.md">架构文档</a>
</p>

---

## 实机界面

左侧阅读并高亮批注课程讲义，中间针对当前页或选区提问并核验出处，右侧整理带来源锚点的个人笔记——三张纸页同屏展开，不打断阅读上下文。

<p align="center">
  <img src="./assets/workspace.png" width="100%" alt="Carrel 三栏学习空间实机截图：左侧《人机交互导论》第四讲可用性启发式评估 PDF 与高亮批注，中间带已核验第 1 页与第 2 页出处芯片的 AI 问答，右侧阅读态 Markdown 笔记与暖赭色来源回跳锚点">
</p>

---

## 为什么不一样：可核验的溯源闭环

普通对话工具把文档丢进上下文后，回答里的页码与引文往往难以核对，整理进笔记后也会与原文脱节。Carrel 把「阅读 → 问答 → 笔记」串成一条**本地可核验、双向可回跳**的闭环：

<p align="center">
  <img src="./assets/readme/trace-loop.svg" width="100%" alt="Carrel 核心机制示意图：多格式课件提取逐页文本，AI 回答附带 @cite 页码与原文摘录逐字核验，笔记保留 csref 来源锚点并可点击回跳原页高亮">
</p>

- **不默许“编造页码”**：回答末尾的 `@cite 页码 | 原文摘录` 会与本地 `texts/<fileId>.json` 逐字比对，仅核验通过的出处才显示为可点来源芯片；比对失败时显式标为「未核实」。
- **笔记随时能回到原文**：摘录与 AI 回答写入右侧 Markdown 笔记时自动附带 `csref:` 锚点，阅读态呈现为暖赭色来源标签，点击即打开对应资料、跳转页码并脉冲高亮原文。
- **同一份资料支持多场独立会话**：按问题主题拆分会话，彼此上下文不串台，再次打开资料自动回到最近一场会话。

---

## 更多书桌视图

<p align="center">
  <img src="./assets/readme/showcase-views.png" width="100%" alt="Carrel 首页课程书册与 Markdown 学术阅读视图：左侧为按课程归类的书册卡片、最近资料与实时缩略预览，右侧为支持 KaTeX 数学公式与 TypeScript 代码高亮的实验文档阅读器">
</p>

---

## 核心能力

### 1. 多格式课件阅读与归一化标注
- 导入 **PDF、Word（`.docx`）、PowerPoint（`.pptx`）、Markdown、图片** 后直接阅读。
- **Office 本地转换缓存**：`.docx` / `.pptx` 在主进程自动探测本机 Microsoft Office COM 或 LibreOffice 转为缓存 PDF，与原生 PDF 共用连续滚动、缩放、拖拽平移、页内查找、文本选区、归一化坐标批注（高亮、下划线、删除线、批注、图形与手写）及视觉页图能力。
- **Markdown 学术阅读**：原生支持 KaTeX 数学公式、highlight.js 代码高亮、目录大纲、源码切换、页内查找与本地相对图片读取。

### 2. 带出处核验的 AI 问答
- 自动感知当前阅读文件、页码与高亮选区，视觉模型可按需附带当前页截图。
- `@cite` 台账行由应用自动解析与剥离，不会污染正文，复制或整理到笔记时保持干净。

### 3. 回得去的个人笔记
- 编辑与预览共用同一份 Markdown 正文，默认阅读态展示清晰排版与可点击的 `csref:` 来源标签。
- 选中笔记中的任意片段可调用 **「AI 整理」** 流式改写，确认后仅替换选区，保留其余段落与来源锚点；支持即时撤销。

### 4. 按课程组织与全局检索
- 以**课程**为顶层容器组织资料、会话与笔记，首页以书册卡片呈现各门课的进度与最近文件。
- 全局统一检索（`Ctrl+Shift+F`）一次覆盖课件正文、历史会话与个人笔记，点击结果直达目标位置。

---

## 本地优先与多模型接入

Carrel 开箱内置**离线演示模式**，无需先配置密钥即可体验完整的阅读、问答与笔记闭环；接入真实模型时，内置 **28 家服务商**目录与 **4 类协议**（OpenAI 兼容 / OpenAI Responses / Anthropic Messages / Google Gemini），支持：

- **API Key**：通过 Electron `safeStorage` 加密存放在本机；
- **官方 OAuth / 订阅通道**：PKCE 本地回环 OAuth、本机 CLI 凭证导入与续期（Claude Code / Codex / Grok Build）、GitHub Copilot 设备码；
- **在线模型发现**：自动拉取服务商 `/models` 真实可用模型列表，亦支持自定义兼容端点。

<p align="center">
  <img src="./assets/readme/models-hub.png" width="76%" alt="Carrel 模型服务配置面板：展示本地离线演示模式、订阅通道、国内直连与自定义服务入口">
</p>

---

## 快速开始

### 环境要求
- **Node.js 22+**、**npm 10+**
- **Windows** 或 **macOS**
- 如需阅读 `.docx` / `.pptx`，本机需安装 Microsoft Office（Windows）或 LibreOffice（未安装时 PDF / Markdown / 图片仍可正常使用）

### 安装与运行

```bash
cd app
npm install
npm run dev
```

生产构建与测试：

```bash
npm run build && npm start   # 生产模式启动
npm test                     # 运行引文校验、模型提供商、笔记、阅读状态与课程迁移测试
```

> **预期结果**：终端仅打印 Vite 开发服务地址，应用会在独立的 **Electron 桌面窗口** 中打开（无需手动打开浏览器）。首页展示问候语、课程书册与最近资料，顶部导航可在「首页 / 课程 / 资料 / 笔记」之间切换。

### 3 分钟最小体验闭环

无需配置 API Key，使用默认「本地演示」模式即可直接走通：

1. 在「课程」页新建一门课程，点击 **「导入资料」** 选择一份 PDF 或 Markdown 进入三栏学习空间。
2. 在左侧阅读区选中一段正文，中间输入框会自动提示「针对第 N 页提问」，输入问题并发送。
3. 查看回答末尾附带的已核验来源标签，点击即可跳回原页并高亮对应位置。
4. 点击回答下方的 **「整理到笔记」**，将结论连同 `csref:` 锚点写入右侧笔记；点击笔记里的暖赭色来源芯片验证回跳。
5. 点击中间会话栏的 **「＋」** 为同一份资料开启第二场独立会话，旧会话保留在下拉列表中随时切换。

---

## 数据与安全边界

所有学习资料索引、对话、笔记与密钥均保存在本机，无云端托管依赖：

| 本地文件 | 存储内容 |
| --- | --- |
| `state.json` | 课程、资料元信息、多会话记录、笔记、归一化标注、布局与阅读位置 |
| `texts/<fileId>.json` | 逐页提取文本，同时作为问答上下文与 `@cite` 核验依据 |
| `secrets.json` | 经系统 `safeStorage` 加密后的 API Key 与 OAuth 令牌 |

- **数据目录**：Windows `%APPDATA%/Carrel`，macOS `~/Library/Application Support/Carrel`。
- **进程隔离**：渲染层通过 `app://` 协议加载，不开启 `nodeIntegration`，CSP 限定 `connect-src 'self'`，所有文件读写与模型网络请求均在主进程经 `contextBridge` 完成，密钥不进入渲染层。

更详细的进程分工、一次问答完整链路、阅读器定位机制与目录结构，见 [app/README.md](app/README.md)。
