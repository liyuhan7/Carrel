# Carrel 课程阅读与标注模块统一设计

> - **文档类型：** 产品交互与技术实现设计
> - **状态：** 现行设计基线
> - **适用范围：** 课程资料组织、多格式阅读器、文本与区域标注、疑问管理、框选截屏上下文及来源导航
> - **外部依赖：**《Carrel 统一索引与链接模型设计》中的 `Resource / ContentUnit / Anchor / ContentLink` 及共享服务契约
> - **核心原则：** 课程归属不改变资源身份；原文件只读；标注与笔记分离；定位不确定不静默修正；阅读、提问和记录不强制建立链接。

## 1. 目标、范围与核心决策

### 1.1 产品目标

Carrel 为课程学习提供可持续使用的桌面阅读工作区。用户按课程管理课件，打开原始资料并恢复上次阅读位置，对文字或图表进行标记、批注或标记为疑问；需要时，从选区或框选截图发起 AI 提问，或将课件片段插入目标笔记并支持单步撤销；AI 回答经草稿加工确认后进入正式笔记，再通过 `csref:` 来源锚点随时回跳原文。

打开文件、翻页、查找、独立记录和普通 AI 问答均可单独完成，不以创建链接为前提；只有保存标注、发起带选区提问或保留来源插入笔记时，才创建持久化锚点或链接。

### 1.2 模块职责边界

| 能力域 | 模块负责 | 不负责 |
| --- | --- | --- |
| 课程资料 | 课程归属展示、资料打开入口、阅读进度恢复与零配置缩略图选页 | 教务系统同步、自动分类 |
| 多格式阅读 | PDF、Office 转 PDF、Markdown 与图片预览、连续滚动、缩放、拖拽平移、页内查找 | 修改原始 PDF / Office / Markdown 字节 |
| 标注与疑问 | 高亮、下划线、删除线、批注、图形、手写、选区/框选/整页疑问、标注侧栏与撤销 | 笔记正文编辑、跨资源关系推理 |
| 锚点与定位 | 选区与区域采集、PDF 文本偏移映射、跨版本重定位候选与可视投影 | 另建独立全局 Anchor 存储 |
| 上下文协同 | 向 AI 提问构造选区/框选截图上下文，向笔记捕获入口移交 `SelectionDraft` | 把 AI 回答直接写入正式笔记 |

### 1.3 关键设计决策

1. **课程归属与资源身份解耦。** `FileRec.courseId` 仅记录单课程归属（`null` 表示未归类），调整归属不复制文件，不改变 `Resource.id` 与已有标注。
2. **办公文档统一转 PDF 复用标注引擎。** PDF 使用 PDF.js 分页阅读器；DOCX 与 PPTX 在主进程经本机 Microsoft Office COM 或 LibreOffice 转为本地缓存 PDF，完整复用 PDF 标注、文内查找、框选截屏与疑问能力；Markdown 与图片使用各自专用只读阅读器。
3. **单一 `Annotation` 模型承载标记、批注与疑问。** 视觉形态由 `kind` 决定，纯文本批注由可选 `body` 承载，疑问状态由 `doubt` 与 `wholePage` 表达，持久化位置统一指向 `anchorId`。
4. **选区是临时状态，保存才持久化。** 划词、复制或展开浮层不创建 Anchor；仅在保存标注、标记疑问、发送带选区提问或保留来源写入笔记时创建或复用 Anchor。
5. **定位解析只读，不静默改写旧锚点。** 文件内容变化后，仅在内存中给出重定位候选与状态提示，不静默覆盖原 `accepted` 位置。
6. **原文件始终只读。** 全部标注、疑问与阅读进度保存在 Carrel 本地状态中，不回写原始文件字节。

## 2. 界面布局与主要流程

### 2.1 阅读区在桌面架构中的位置

全局导航位于窗口左侧固定竖向图标栏（首页 / 课程 / 资料 / 笔记 / 空间 / 检索 / 设置）。进入学习空间后：

- **工作空间页眉（`.ws-head`）**：展示面包屑路径（如「课程 / 高等数学 / 第二章 导数.pdf」或「资料 / 未归类 / 文件名」）、当前页码、保存状态、学习工坊、重置布局与导入资料。
- **三栏可重排布局**：阅读、AI 助手与个人笔记三栏支持自由水平拖拽重排（或方向键调序）、分隔条缩放与独立折叠为竖向标尺，至少保留一栏展开。
- **阅读栏（`ReaderPane`）**：顶部包含文件标签栏、翻页/页码输入、缩放、`阅读 | 标注` 分段开关、标注工具栏开关与页内查找；正文区为连续滚动视口（按可视窗口动态渲染，不设独立页缩略图栏）；切换至「标注」分段在阅读栏内部展开 `AnnotationSidebar`；底部状态栏提供「标记本页 / 解决本页」与「疑问清单」入口。

### 2.2 典型阅读交互流程

| 场景 | 用户操作 | 数据结果 |
| --- | --- | --- |
| 普通阅读 | 打开课件、连续滚动、缩放、拖拽平移、页内查找 | 更新 `ReadingState`，不创建 Anchor 或 Link |
| 文本标记 | 划词 → 高亮 / 下划线 / 删除线 | 创建或复用 `document-text` Anchor，保存 Annotation |
| 批注 | 划词或点选位置 → 批注（允许留空正文） | 保存 `kind: 'note'` Annotation，可后续补充或编辑 `body` |
| 疑问标记 | 划词、框选或点击底栏「标记本页」 | 保存带 `doubt: 'open'` 的 Annotation（整页标记 `wholePage: true`），汇总至首页与课程「疑问」标签 |
| 选区/框选提问 | 划词或框选图表 → 向 AI 提问 → 发送 | 支持视觉模型时附带区域裁剪图，文本模型提取框内文本；发送后建立 `asks_about` Link |
| 课件摘录入笔记 | 划词或框选 → 加入笔记 → 选择目标笔记与落点 | 经 `insertCapture()` 原子插入并支持单步撤销，可选建立 `quotes` / `references` Link |
| 来源回跳 | 点击笔记 `csref:` 锚点、旁注或聊天引用 | 调用导航服务打开对应资料、翻页并短暂高亮原选区 |

## 3. 模块架构与职责

```mermaid
flowchart TB
    Nav[左侧导航 / 课程与资料页] --> Shell[ReaderPane]
    Shell --> Viewer[DocViewer]
    Viewer --> PDF[PdfViewer: PDF / DOCX / PPTX 转换缓存]
    Viewer --> MD[MarkdownViewer]
    Viewer --> IMG[ImageViewer]
    PDF --> Win[pdfWindow 可视页窗口]
    PDF --> Overlay[AnnotationOverlay / HitTest]
    Shell --> Bar[ReaderToolbar / SelectionMenu / Doubts]
    Shell --> Ann[AnnotationService / textMarks]
    Ann --> Shared[统一索引与链接服务]
    Shell --> Region[region 框选截图]
    Region --> AI[AiPane 上下文]
    Shell --> Capture[ReaderCaptureEntry → NoteInsertService]
    Shared --> Shell
```

| 模块 | 核心职责 |
| --- | --- |
| `ReaderPane` | 阅读壳层、工具栏状态、缩放、查找、标注侧栏切换、疑问底栏与选区菜单协调 |
| `DocViewer` / `PdfViewer` / `MarkdownViewer` | 分格式路由；PDF.js 连续分页渲染、文本层与标注叠加；Markdown 渲染与公式/高亮/查找；图片缩放预览 |
| `pdfWindow` | 根据视口上下边界与缓冲预算动态计算渲染页范围（`visibleRenderRange`），确保窄视口与大幅缩放均及时渲染 |
| `AnnotationOverlay` / `AnnotationSidebar` / `AnnotationPopover` | 视觉绘制、指针命中测试、标注列表筛选/编辑/跳转与悬浮操作 |
| `AnnotationService` / `textMarks` / `doubts` | 标注 CRUD、已有文本标记的重新划选拆分/取消（`replaceMarks`）及疑问状态管理 |
| `region` | 区域框选坐标裁剪、离屏渲染截图与 `note-asset:` 存储衔接 |
| `previewPage` | 零配置自动选取非空白封面页用于资料库与首页缩略图 |
| `readingState` | 记录并恢复每份文档的页码、缩放、纵横滚动比例与标注显隐 |

## 4. 数据模型

### 4.1 课程与资料归属

业务层采用单课程归属模型（定义于 `app/src/types.ts`）：

```ts
interface Course {
  id: string
  name: string
  term?: string
  coverId?: string
  color: string
  createdAt: number
  archivedAt?: number
}

interface FileRec {
  id: string
  name: string
  path: string
  type: 'pdf' | 'docx' | 'pptx' | 'md' | 'image'
  hash: string
  courseId: string | null
  pdfPreview?: { sourceHash: string; pdfHash: string; path: string }
  // 其余元信息字段
}
```

资料在统一内容层通过 `ResourceRegistry.ensureResource({ kind: 'document', sourceId: fileId })` 注册并复用 `Resource.id`；移动课程或移入/恢复回收站均不更换 `Resource.id`。

### 4.2 阅读状态（`ReadingState`）

```ts
interface ReadingState {
  resourceId: string
  courseId?: string
  location: {
    kind: 'page' | 'flow'
    page?: number
    blockId?: string
    scrollRatio?: number
    scrollLeftRatio?: number
    fitsViewport?: boolean
  }
  zoom: number
  layout: 'continuous'
  showAnnotations: boolean
  lastOpenedAt: number
  updatedAt: number
}
```

PDF 与 Office 转换预览固定采用连续滚动（`layout: 'continuous'`）；横向放大超出视口时同步保存 `scrollLeftRatio` 与 `fitsViewport`。翻页、缩放与滚动写入经过节流，窗口关闭前统一落盘。

### 4.3 标注与疑问（`Annotation`）

```ts
type AnnotationKind =
  | 'highlight'
  | 'underline'
  | 'strikethrough'
  | 'note'
  | 'rect'
  | 'ellipse'
  | 'arrow'
  | 'ink'

interface AnnotationStyle {
  color: string
  opacity?: number
  strokeWidth?: number
  lineStyle?: 'solid' | 'dashed' | 'wavy'
}

interface Annotation {
  id: string
  resourceId: string
  anchorId: string
  kind: AnnotationKind
  body?: string
  doubt?: 'open' | 'resolved'
  wholePage?: boolean
  style: AnnotationStyle
  createdAt: number
  updatedAt: number
}
```

校验与约束：

- `resourceId` 必须与对应 `Anchor.resourceId` 一致。
- `highlight / underline / strikethrough` 关联 `document-text` 锚点，要求非空 `quote.exact`，支持跨行多矩形。
- `rect / ellipse / arrow / ink` 关联 `document-region` 锚点，`geometry.type` 与工具对应。
- `note` 批注支持关联文本锚点、页面点位置或区域锚点，**允许空正文**（仅保存位置标记，侧栏显示「（空批注）」并可随时补写正文）。
- 任意文本、区域或整页位置均可设置 `doubt: 'open' | 'resolved'` 作为学习疑问跟踪，解决后可重新打开。
- 删除标注前若其 `anchorId` 仍被正式 `ContentLink` 引用，则保留 Anchor 避免破坏笔记或对话来源。

### 4.4 临时选区（`SelectionDraft`）

定义于 `app/src/shared/contracts/reader.ts`：

```ts
export type SelectionDraft =
  | {
      kind: 'text'
      resourceId: string
      revision: string
      selector: Extract<ContentSelector, { type: 'document-text' | 'document-flow' }>
      text: string
    }
  | {
      kind: 'region'
      resourceId: string
      revision: string
      selector: Extract<ContentSelector, { type: 'document-region' }>
      previewImageId?: string
    }
```

选区仅驻留内存，关闭浮层或切换文档时清空；仅在持久化标注、疑问、发送带选区提问或保留来源写入笔记时转换为持久 Anchor。

## 5. 格式支持矩阵与 PDF 页面分层

### 5.1 格式支持现状

| 格式 | 预览实现 | 文本选区与查找 | 标注 / 疑问 / 框选截图 | 稳定定位依据 |
| --- | --- | --- | --- | --- |
| PDF | PDF.js 连续滚动 + 可视窗口渲染 | 支持 | 完整支持（标记、批注、图形、手写、框选、疑问） | 页码 + 引文 + 上下文 + 归一化多矩形 |
| PPTX / DOCX | 主进程探测 Office COM 或 LibreOffice 转缓存 PDF | 支持（基于转换后文本层） | 完整复用 PDF 标注、框选与疑问能力 | 页码 + 引文/区域 + `${file.hash}:${pdfHash}` 转换指纹 |
| Markdown | `MarkdownViewer`（markdown-it + KaTeX + highlight.js + 目录 + 源码切换 + 本地相对图） | 支持选区、CSS Highlight 逐处查找、标为疑问、问 AI 与加入笔记 | 不落盘持久化高亮/图形标注（只读查看） | 流式引文与滚动位置 |
| 图片（PNG/JPEG/WebP 等） | `ImageViewer`（等比展示、缩放与滚动位置记忆） | 不适用 | 只读浏览（暂不提供 SVG 标注） | 滚动位置 |

- **坐标归一化**：PDF 标注坐标基于应用页面固有旋转后的页面盒子归一化到 `[0, 1]`，缩放与窗口变化只重新投影视图，不改写 Anchor；跨行选区保留逐行多矩形数组。
- **Office 转换指纹**：转换缓存保存在 `previews/`，探测顺序为本机 Microsoft Office COM → 应用内置 LibreOffice → 本地运行时 LibreOffice → 系统 LibreOffice；有效版本指纹由源文件哈希与转换 PDF 哈希共同构成，转换失败展示可重试提示而不阻断导入。

### 5.2 PDF 页面渲染层级与动态窗口

每页由下至上分层：

1. 页面 `canvas`：PDF 原文渲染。
2. PDF.js `TextLayer`：文本选区与字符偏移映射（行尾与页边空白拖动自动吸附当前行，过滤轻微单击手抖）。
3. 视觉 `AnnotationOverlay`：高亮、下划线、删除线、图形与手写（`pointer-events: none`）。
4. 交互命中层：批注标记、选中控制点与单击命中判定，避免遮挡文本拖选与复制。
5. 浮层：选区菜单、批注编辑弹层与状态提示。

`visibleRenderRange`（`app/src/reader/pdfWindow.ts`）依据容器可视区上下边界加邻页缓冲（上限 12 页）动态挂载画布和文本层，其余页以精确占位高度撑开，既防止窄视口下底部可见页漏渲染，又限制极端缩小时的内存开销。

## 6. 文本映射、标注工具与疑问体系

### 6.1 统一页面文本匹配

`textMapping.ts` 维护规范化文本到原始字符偏移的可逆映射，统一服务于 PDF 文本选区捕获、页内查找与 `@cite` 引文回跳定位。面对同页重复出现的句子，结合上下文前后文与选区二维坐标消歧，避免错误跳到首次出现位置。

### 6.2 阅读工具栏与手势

`ReaderToolbar.tsx` 提供以下交互工具：

| 工具 | 行为 |
| --- | --- |
| 拖拽（`pan`） | 放大页面超出视口时任意位置拖动画布平移；常规模式下亦可按住空格、中键或拖动页边空白平移 |
| 选择（`select`） | 默认模式，拖选文字弹出选区菜单，单击已有标记弹出编辑/删除/换色浮层 |
| 框选（`box`） | 拖拽框选公式、图表或扫描页区域，生成局部截图供多模态 AI 提问、标为疑问、加入笔记或添加批注 |
| 高亮 / 下划线 / 删除线 | 保存文本标记；重新划选覆盖已有标记时支持自动拆分或局部清除（`replaceMarks`） |
| 批注（`note`） | 选中文字或点击页面位置添加批注（正文允许留空） |
| 图形与手写 | 矩形、椭圆、箭头与连续手写轨迹，使用归一化 SVG 几何保存 |

标注侧栏位于阅读栏内部（通过顶部「阅读 | 标注」切换），支持按类型/颜色/疑问状态筛选、定位跳转、编辑与删除，以及全局显隐切换与按文档维度的撤销栈（不抢占文本框内 `Ctrl/Cmd + Z`）。

### 6.3 疑问管理（Doubts）

- 用户可通过划词菜单「标为疑问」、框选菜单「标为疑问」或阅读底栏「标记本页」记录学习卡点，并可选补充问题描述。
- 疑问可在阅读底栏「疑问清单」、课程详情「疑问」标签以及首页「待解决的疑问」中集中查看、一键定位原页，并随时在「未解决 / 已解决」之间切换。

## 7. 锚点解析、重定位与异常处理

1. 校验 Anchor 的 `accepted.revision` 与当前有效文档版本：一致且几何合法时直接返回 `ok`。
2. 版本变更后，文本锚点依次在原页、邻近页与全文基于引文、前后文和二维位置搜索候选：唯一可信候选返回 `relocated`（仅内存态提示），多候选返回 `ambiguous`，无匹配返回 `orphaned`，无文本依据的区域锚点返回 `unlocatable`，源文件不可访问返回 `missing`。
3. 解析结果不静默覆盖原 `accepted`；默认不将失效或歧义锚点误绘为正常高亮。
4. 源文件移入回收站、暂时丢失或被外部修改时，保留原标注与来源快照，页面明确提示「文件缺失」或「已修改」并提供重试或定位入口。

## 8. 与 AI 问答及笔记的协同

- **向 AI 提问**：选区或框选截图通过 `SelectionDraft` 传入 AI 输入区预览条，发送前可随时移除；多模态模型直接接收区域裁剪图，纯文本模型回退读取框内文本。仅在实际发送包含选区的消息后，才创建消息 Anchor、课件 Anchor 与 `asks_about` Link。
- **加入笔记**：点击选区菜单「加入笔记」展开 `ReaderCaptureEntry` / `CaptureMenu`，选择目标笔记（默认当前活动笔记，支持切换或新建）与落点（上次光标 / 开头 / 文末 / 指定段落之后），统一调用 `insertCapture()` 原子写入，不抢占阅读焦点并支持单步撤销；框选区域捕获时同步保存局部截图为 `note-asset:`。
- **来源回跳**：笔记中的 `csref:<linkId>` 与聊天引用通过统一导航服务调用阅读器定位接口，自动打开资料、切页、按归一化坐标滚动视口并短暂高亮目标片段。

## 9. 持久化与代码落点

- **权威存储与原子落盘**：`electron/store.cjs` 采用临时文件写入（`.tmp`）+ 原子替换（`rename`）与 `state.json.bak` 备份恢复维护应用状态，并对大文件哈希探测结果做缓存以避免重复读取；逐页提取文本存在 `texts/<fileId>.json`，Office 转换缓存存在 `previews/`，笔记本地插图存在 `note-assets/`。
- **旧标注迁移**：`app/src/reader/migrate.ts` 在 `store.hydrate()` 中幂等执行，将早期扁平高亮记录转换为统一 `Anchor + Annotation` 结构，按文件修改时间判断能否信任当前哈希或标记为 `legacy:unknown`。
- **安全边界**：Office 转换通过主进程受控子进程执行，不拼接不可信 Shell 字符串；Markdown 与 PDF 预览禁止执行文档脚本；本地索引与缓存不未经用户操作发送至外部模型。

主要代码落点：

```text
app/src/
├─ components/
│  ├─ ReaderPane.tsx              # 阅读壳层、工具栏、缩放、查找与疑问底栏
│  ├─ PdfViewer.tsx               # PDF.js 连续分页渲染与文本层
│  ├─ DocViewer.tsx               # PDF / Office 缓存 / Markdown / 图片路由
│  ├─ FilePreview.tsx             # 异步缩略图渲染与版本缓存
│  └─ viewers/
│     ├─ MarkdownViewer.tsx       # Markdown 渲染、公式、高亮、目录与逐处查找
│     └─ MarkdownThumbnail.tsx    # Markdown 封面缩略图
├─ reader/
│  ├─ adapters/pdfAdapter.ts      # PDF 分页定位与选区适配
│  ├─ components/                 # AnnotationOverlay / Popover / Sidebar / Doubts / ReaderToolbar / SelectionMenu
│  ├─ pdfWindow.ts                # 可视窗口动态页范围计算
│  ├─ previewPage.ts              # 零配置非空白封面页选择
│  ├─ annotationService.ts        # Annotation CRUD 与事务写入
│  ├─ annotationResolve.ts        # 跨版本解析与视图投影
│  ├─ textMapping.ts / textMarks.ts / geometry.ts / hitTest.ts / validate.ts
│  ├─ doubts.ts / doubtActions.ts # 疑问状态与操作
│  ├─ readingState.ts / readingProgress.ts / migrate.ts
└─ region/                        # 区域框选坐标裁剪与截图资源
app/electron/
├─ office.cjs                     # Office COM / LibreOffice 探测与 PDF 转换缓存
└─ store.cjs                      # 原子落盘、备份恢复与大文件哈希缓存
```

## 10. 核心验收场景与已知边界

### 10.1 核心验收

1. PDF 及转换后的 DOCX/PPTX 连续滚动、缩放、拖拽平移流畅；窄视口下底部可见页及时渲染无大片空白。
2. 同页重复语句按真实选区高亮与回跳，不误跳首次出现位置；跨行选区与旋转页坐标贴合准确。
3. 划词标记、空正文/非空批注、图形、手写、标记拆分/清除及按文档撤销均行为准确，删除标注不误删仍被引用的 Anchor。
4. 划词、框选与整页疑问可在阅读底栏、课程「疑问」标签和首页「待解决的疑问」同步查看并解决/重开。
5. 框选图表发送至多模态模型可准确附带裁剪图；点击「加入笔记」可将原文或截图插入目标笔记指定落点且不抢焦点。
6. 源文件变更或缺失时明确展示状态提示，保留原标注与摘录快照，不静默错位绘制。

### 10.2 已知边界与后续规划

- **图片 SVG 标注**：当前图片阅读器仅支持等比查看与缩放，区域图形标注与批注留作后续扩展。
- **Markdown 持久化标注**：当前 Markdown 阅读器支持选区提问、标为疑问与加入笔记，暂不落盘持久高亮。
- **PDF 带标注副本导出**：当前全部标注保存在应用状态中，原文件只读；导出带视觉标注的独立 PDF 副本与扫描件 OCR 留作后续演进。
