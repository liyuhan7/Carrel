# Carrel 课程阅读与标注模块统一设计

> **文档类型**：产品交互与技术实现设计  
> **状态**：已实现（核心设计基线）  
> **适用范围**：课程资料组织、阅读器、多格式预览、文本与区域标注、阅读上下文操作及来源导航  
> **外部依赖**：《Carrel 统一索引与链接模型设计》中的 `Resource / ContentUnit / Anchor / ContentLink` 及 `AnchorService / LinkService / NavigationService` 契约  
> **设计原则**：课程组织不改变资源身份；原文件只读；标注与笔记分离；定位不确定不静默修正；阅读、提问和记录不强制建立链接。

## 1. 目标、范围与核心决策

### 1.1 产品目标

Carrel 为课程学习提供一处可持续使用的阅读工作区。用户能够按课程管理课件，打开原始资料、恢复上次阅读位置，对文字或图表进行标记和批注；需要时，从选区发起 AI 提问，或将课件选区直接插入目标笔记的当前写作落点并可撤销；AI 回答则先进入可编辑整理草稿，确认后插入笔记，再通过可选来源链接返回原文。

完整体验不以“创建链接”作为阅读前提。打开文件、翻页、搜索、独立记录和普通 AI 问答均可单独完成；只有保存标注、建立来源引用或带来源发问等明确行为才创建持久锚点或链接。

### 1.2 本模块交付的能力

| 能力域 | 模块负责 | 不负责 |
|---|---|---|
| 课程资料 | 课程分组、资料归属、阅读入口、最近阅读 | 学校教务课程同步、内容智能分类 |
| 阅读 | 文件打开、预览、缩放、跳页、查找、恢复阅读状态 | 编辑原始 PDF/PPTX 字节 |
| 标注 | 高亮、线条、图形、批注、标注列表与编辑、隐藏、撤销 | 笔记正文写作或来源关系推理 |
| 锚点 | 选区捕获、格式专用定位、跨版本定位候选 | 自建另一套全局 `Anchor` 存储 |
| 来源操作 | 为 AI 提问或笔记整理提供准确的选区上下文 | 自动把 AI 回答当成笔记或事实证据 |
| 导航 | 打开资料、定位到原文、显示失效状态 | 重复实现全局 `LinkService` |

### 1.3 关键设计决策

1. **课程仅是资源组织关系。** `Course` 与 `CourseMaterial` 记录归属和顺序，不复制文件，不影响 `Resource.id` 或原文件路径。
2. **渲染器按格式保留。** PDF 使用现有 PDF.js 阅读器；图片用图片视图；PPTX 经本地转换为 PDF 预览；DOCX、Markdown 采用流式适配器，不将所有格式强塞到分页接口。
3. **一个 `Annotation` 模型。** 视觉形态由 `kind` 决定；文字批注由 `body` 承载；持久位置通过统一 `anchorId` 引用，不另存第二份权威 Anchor。
4. **选择是临时状态，保存才持久化。** 仅选中文字、发起复制、打开快捷菜单不会创建持久 Anchor。保存标注或发送带选区上下文的问题时才创建。
5. **标注不自动变成链接或笔记。** 高亮只产生 Annotation 与 Anchor；用户选择插入来源、带选区提问时才建立对应 `ContentLink`；AI 回答要先在笔记草稿中加工。
6. **定位解析只读。** 文件变化后得到新位置也不能静默覆盖旧位置；用户确认后才修改 Anchor 的 `accepted` 版本和定位器。
7. **原始资料不写回。** PDF/PPTX 标注存于 Carrel 自有数据；带标注导出属于另存副本。

## 2. 场景与页面信息架构

### 2.1 课程资料组织

课程工作区包含课程列表、资料列表和阅读器。课程可以按用户习惯命名；一份资料可以同时归属多门课程，底层只维护一个文档资源和一份标注集合。课程内可按章节或用户自定义顺序排列资料，章节仅是组织元数据，不改变文件自身分页。

推荐页面结构：

```text
Carrel
├─ 课程列表 / 最近阅读
│  └─ 某门课程
│     ├─ 资料分组与文件列表
│     ├─ 阅读进度 / 最近打开
│     └─ 打开资料
└─ 学习工作空间（打开资料或会话后进入）
   ├─ 左：阅读视口（页缩略图、文内查找、按需显示的标注工具栏）
   ├─ 中：AI 问答（选区上下文、会话消息）
   ├─ 右：个人笔记（阅读预览与 Markdown 编辑）
   └─ 顶：文件名、页码、缩放、显示选项、返回
```

桌面端以 1440×900 起为标准分辨率，三栏并行：左阅读、中 AI 问答、右个人笔记。标注工具栏、页面缩略图和文内查找条按需显隐，避免长期占用阅读视野；标注列表收进阅读视口的侧栏或工具栏展开层，不单独占用第四列。

窄窗口或专注模式下，三栏可折叠为单栏：阅读视口优先，AI 问答与笔记以抽屉或聚焦扩展打开，阅读视口始终保留完整的文本选择能力。折叠与展开不丢失面板状态和阅读位置。

早期稿曾把右侧写成“标注 / 关联内容 / AI 对话 / 笔记入口”的混合标签栏，与三栏并行的口径冲突，该形态不再采用；右侧固定为个人笔记，标注相关操作收进阅读视口的工具栏与标注层。

### 2.2 主要使用流程

| 场景 | 行为 | 数据结果 |
|---|---|---|
| 普通阅读 | 打开课件、翻页、搜索 | 记录阅读状态；不创建 Link |
| 文字高亮 | 选区 → 高亮 | 创建/复用 Anchor，保存 Annotation；无 Link |
| 标注批注 | 选区或区域 → 批注 → 保存 | Annotation 增加或更新 `body` |
| 选区提问 | 选中课件 → 向 AI 提问 → 发送 | 用户消息与选区建立 `asks_about`；普通提问不建立 |
| 原文摘录 | 选区 → 加入《目标笔记》 | 直接插入当前写作落点并可撤销；来源可选 `quotes` / `references` |
| AI 回答整理 | AI 回答 → 摘录到笔记 → 改写、合并、保存 | 笔记独立保存；来源可选 `derived_from` |
| 来源跳转 | 点击笔记/聊天来源 | 调用 NavigationService 打开并定位，不创建新 Link |
| 文件更新 | 再次打开已变更文件 | 逐条标注重定位或提示，不自动覆盖旧锚点 |

## 3. 模块架构与职责边界

```mermaid
flowchart TB
    Course[课程与资料列表] --> Shell[ReaderShell]
    Shell --> Reader[ReadingViewport]
    Reader --> Adapter[DocumentAdapter Registry]
    Adapter --> PDF[PDF PagedAdapter]
    Adapter --> Image[Image PagedAdapter]
    Adapter --> PPT[PPTX to PDF Preview]
    Adapter --> Flow[FlowAdapter: DOCX / Markdown]
    Reader --> Selection[SelectionService]
    Reader --> Overlay[AnnotationOverlay / HitTest]
    Selection --> Annotation[AnnotationService]
    Annotation --> AnchorPort[AnchorService / AnchorResolver]
    AnchorPort --> Shared[统一内容索引与链接层]
    Selection --> AI[AI Context Composer]
    Selection --> Capture[Note Capture Entry: 快速摘录 / 主动整理]
    Shared --> Nav[NavigationService]
    Nav --> Shell
    Shell --> Progress[ReadingState Store]
    Annotation --> Persist[PersistedState Store]
```

### 3.1 模块接口职责

| 模块 | 输入 | 输出 / 职责 |
|---|---|---|
| `CourseLibrary` | 课程和资料归属 | 课程排序、资料展示与打开动作 |
| `ReaderShell` | `resourceId`、可选课程上下文 | 统一布局、工具栏、侧栏、阅读状态恢复 |
| `DocumentAdapter` | 文档资源与版本 | 页面/内容节点、选区采集、页面坐标或 DOM 范围转换 |
| `SelectionService` | 用户选区/框选事件 | 暂存 `SelectionDraft`，供工具操作复用 |
| `AnnotationService` | 选区、工具类型、批注内容 | 创建/修改/删除 Annotation，联动 AnchorService |
| `AnnotationOverlay` | `ResolvedAnnotation[]` | 绘制标注、交互命中、选中状态反馈 |
| `AnnotationResolver` | Anchor 与当前文档版本 | 将统一解析结果映射为当前可渲染的矩形或 DOM 范围 |
| `AIContextComposer` | SelectionDraft / 当前页上下文 | 构造提问上下文，发送后再按协议写来源关系 |
| `ReadingStateStore` | 翻页、缩放、滚动、视图配置 | 保存每份文档的阅读进度和显示选项 |

**依赖方向：** 阅读模块调用统一 Anchor/Link/Navigation 接口，不在阅读器内建立一套 `NoteRef`、`ContextRef`、PDF 专用链接数据库。全局索引只接收本模块提供的 `ContentUnit` 提取结果与更新事件。

## 4. 业务数据模型

### 4.1 课程与资料关系

```ts
interface Course {
  id: string
  title: string
  description?: string
  createdAt: number
  updatedAt: number
}

interface CourseMaterial {
  courseId: string
  resourceId: string      // document Resource.id
  sectionId?: string      // 可选逻辑章节
  order: number
  addedAt: number
}

interface CourseSection {
  id: string
  courseId: string
  title: string
  order: number
}
```

- 资料资源身份沿用统一 `Resource`；以 `ResourceRegistry.ensureResource({ kind: 'document', sourceId: fileId })` 取得并复用 `Resource.id`，不得使用 `courseId + fileName` 或自行拼接类型前缀作为文件主键。跨模块传 `resourceId`，不把 `fileId` 或 `noteId` 直接代入。
- 移除某门课程下的一份资料只删除 `CourseMaterial` 关系，不删除 Resource、Annotation、Anchor 或 Link。
- 删除 Resource 是独立操作，需要明确提示文件缺失与引用影响，默认保留来源快照。

### 4.2 阅读会话与进度

```ts
interface ReadingState {
  resourceId: string
  courseId?: string        // 最近从哪门课程进入，仅是 UI 上下文
  location: {
    kind: 'page' | 'flow'
    page?: number
    blockId?: string
    scrollRatio?: number
  }
  zoom: number             // 视图缩放，而非标注坐标
  layout: 'single' | 'continuous'
  showAnnotations: boolean
  lastOpenedAt: number
  updatedAt: number
}
```

`ReadingState` 应按 `resourceId` 保存主要进度，同一资料从不同课程打开默认恢复同一进度；课程上下文用于返回上一层目录。页面与布局恢复时必须校验范围，例如文件页数减少后应回退到最后有效页。阅读进度写入采用节流，关闭窗口时应刷新待保存状态。

### 4.3 Annotation：仅描述标记与批注

**统一 Anchor 的实体结构以外部模型为准**，此处只定义阅读模块自身的 Annotation，不重复定义另一套锚点。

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
  anchorId: string         // 统一 Anchor.id；权威位置不重复存放
  kind: AnnotationKind
  body?: string           // 纯文本批注，可选；note 类型必填
  style: AnnotationStyle
  createdAt: number
  updatedAt: number
}

interface ResolvedAnnotation {
  annotation: Annotation
  status: 'ok' | 'relocated' | 'ambiguous'
        | 'orphaned' | 'unlocatable' | 'missing'
  page?: number
  rects?: Rect[]
  geometry?: ShapeGeometry
  confidence?: number     // 匹配打分，不代表经过校准的概率
}
```

不变式与校验：

- `resourceId` 必须与 `Anchor.resourceId` 一致；写入与迁移时校验。
- `highlight / underline / strikethrough` 使用文本锚点：分页格式关联 `document-text`，流式格式关联 `document-flow`，两者均要求非空 `quote.exact`；分页选区允许多行多矩形。
- `rect / ellipse / arrow / ink` 关联 `document-region` Anchor，`geometry.type` 与工具同名；该映射只适用于这四类图形工具。
- `note` 是批注工具，不与 `ShapeGeometry.type` 一一对应。`body` 必须为非空纯文本；允许关联 `document-text / document-flow` 文本锚点，或 `document-region` 页面位置锚点。页面位置批注使用非零面积的小矩形作为点击区；不得要求 `geometry.type === 'note'`，也不得因文本锚点缺少 geometry 而拒绝批注。
- `Annotation` 只有显示样式和批注正文；来源链接并非其天然属性。
- 一个 Anchor 可被 Annotation 与 Link 共同引用。删除 Annotation 时仅在没有其他引用后才允许回收 Anchor。
- 在运行时校验颜色、透明度、矩形边界、有限数值、页面范围与合法联合类型，不依赖 TypeScript 编译期校验替代数据校验。

### 4.4 SelectionDraft：临时选区模型

```ts
// 唯一定义：app/src/shared/contracts/reader.ts，由阅读模块维护。
// ContentSelector、Rect、ShapeGeometry 从 shared/contracts/content.ts 导入。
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
      previewImageId?: string      // 仅在确实取得截图时填写
    }
```

选区只保存在阅读会话内存中，关闭选区菜单或失效时清除。显示快捷菜单、复制选区、在页面内查找不必持久化 Anchor。保存标注、实际发送带来源问题、或执行保留来源的笔记插入时，才由对应操作的协调服务通过 `AnchorService` 创建或复用 Anchor。课件快速摘录无需草稿确认；笔记正文与来源的创建由笔记模块在同一事务中完成。

## 5. 文档适配与格式边界

### 5.1 分页与流式接口分开

```ts
interface ReaderAdapter {
  resourceId: string
  getCapabilities(location?: ReaderLocation): AdapterCapabilities
  getRevision(): Promise<string>
  captureSelection(): SelectionDraft | null
  focusResolved(selector: ContentSelector): Promise<boolean>
}

interface PagedAdapter extends ReaderAdapter {
  pageCount: number
  getPage(page: number): Promise<PageModel>
  captureRegion(page: number, rect: Rect): SelectionDraft
  projectToViewport(selector: ContentSelector): Promise<Rect[] | null>
}

interface FlowAdapter extends ReaderAdapter {
  focusBlock(blockId: string): Promise<boolean>
  rangeFor(selector: ContentSelector): Range | null
}

interface AdapterCapabilities {
  textSelection: boolean
  regionSelection: boolean
  shapes: boolean
  comments: boolean
  textSearch: boolean
  reflow: boolean
}
```

`ReaderLocation` 与 `PageModel` 是适配器层的类型：位置可表示页码或流式块；页面模型记录尺寸、旋转、文本索引及可渲染状态。`getCapabilities` 允许按页变化，以适配混合可提取文本与扫描图片的 PDF。

### 5.2 格式矩阵与实施策略

| 格式 | 预览实现 | 文本选区 | 区域/图形 | 稳定定位依据 | 交付优先级 |
|---|---|---|---|---|---|
| PDF | 现有 PDF.js | 可提取文字页 | 支持 | 页 + 引文 + 上下文 + 多矩形 | P0 |
| PNG/JPEG 等图片 | 原生图片容器 + SVG 层 | 不支持 | 支持 | 原图坐标 + 文件版本 | P0 |
| PPTX | LibreOffice headless 转 PDF | 转换后存在文本层时支持 | 支持 | 幻灯片页 + 引文/区域 + 渲染指纹 | P1 |
| DOCX | 专用文档预览 | 视渲染器支持 | 暂不承诺 | 文本块/引文 + 上下文 | P2 |
| Markdown | HTML/Markdown 渲染 | 支持 | 不承诺几何标注 | 稳定块 ID + 引文 | P2 |

PDF 坐标按**应用页面固有旋转后的页面盒子**归一化到 `[0,1]`；缩放和窗口尺寸变化只作用于视图投影，不修改 Anchor。`rects` 表示多个文字行矩形，不能把跨行选区强行压成一个大框。

图片坐标归一化于图片固有尺寸。`object-fit: contain` 模式下绘制层必须映射到实际可见图片框，不能使用外层容器尺寸直接计算。

PPTX 预览使用转换缓存，保留源文件哈希、转换器版本、渲染选项以及必要的页面几何指纹。源文件未变但转换输出发生变化时，原几何位置同样应视为过期。转换失败不阻断文件入库，应展示可操作错误并允许重试。

DOCX 和 Markdown 是流式文本，不制造一个虚假的永久 `page=1` 作为所有锚点的基础。它们由块 ID、引文与上下文定位，渲染时动态转换到 DOM Range。内容编辑与原文标注分离。

### 5.3 PDF 页面结构

由下至上：

1. 页面 `canvas`：PDF 原文显示。
2. PDF.js `TextLayer`：文本选择和字符范围映射。
3. 视觉 `AnnotationOverlay`：高亮、线条、框、箭头与手写；通常 `pointer-events: none`。
4. 交互命中层：批注图标、选中标注控制点及必要的命中区域，不整体遮盖文本层。
5. 浮层：选区菜单、颜色选择、批注编辑、歧义定位确认。

针对已有高亮的点击不能仅依赖第 3 层的 DOM 点击事件。推荐在选择模式下，于指针抬起时区分“拖动选字”和“单击标注”，再由命中测试服务按点与矩形重叠返回候选标注；重叠时允许用户选择，不阻断文本复制。

## 6. 文本选区与可靠锚点生成

### 6.1 统一页面文本匹配

原有 PDF 内容文本（`getTextContent()`）与 DOM 文本层可能有不同的文本项切分、空格或换行。仅对两者分别调用 `normalize()` 不能保证字符偏移一致。为此需要一个共享匹配模块：

```ts
interface PageTextIndex {
  raw: string
  normalized: string
  normalizedToRaw: number[]
  // 视图渲染完成后可关联原始偏移与 DOM 文本节点位置
  domPositionMap?: Array<{ node: Text; offset: number } | null>
}

interface QuoteMatch {
  rawStart: number
  rawEnd: number
  page: number
  contextScore: number
  spatialScore?: number
}
```

规范化必须生成**可回溯的字符映射**。例如进行 NFKC、大小写转换或忽略空白时，仍能从规范化结果恢复原始文本片段，再定位到 DOM Range 和实际矩形。对 PDF 中无法可靠建立映射的字符，不应该随意使用“第一次出现”的 DOM 匹配代替。

### 6.2 捕获选区

文字选区创建流程：

1. 校验 TextLayer 已就绪，取得浏览器 Range、真实选中文本与跨行 `getClientRects()`。
2. 将视口矩形映射为页面归一化多矩形，过滤零面积和选区外矩形。
3. 在统一页面文本索引中寻找原文候选，利用选区的二维位置（x、y）选择候选。
4. 提取适量的 `TextQuote.exact / prefix / suffix`；引文必须保留原文字形，规范化只用于搜索。
5. 将格式选择器与当前有效渲染版本封装为 `SelectionDraft`。
6. 用户执行持久化操作时，由协调服务预分配 ID，在一次 `StateTransactionService.run()` 中调用 `AnchorService.createOrReuse(input, tx)` 并暂存 Annotation 或 Link；笔记插入统一交给 `NoteInsertService`，不由阅读器先行保存 Anchor。

区域选择流程：使用页面坐标记录矩形或图形；页面外拖动应裁剪至有效区域。无文字的扫描页仍可框选图表、公式和图片。区域所代表的内容并非天然可供文本模型理解。

### 6.3 Anchor 版本约束

外部统一模型定义 `Anchor.origin`（创建时不可变）和 `Anchor.accepted`（用户确认后可更新）。本模块向它们传递文档的**有效定位版本**：原生 PDF 可基于源文件哈希与坐标规则版本；PPTX 还需合入转换产物指纹。

- 相同有效版本且当前页面有效时，可以直接使用已确认几何信息。
- 版本改变后，必须进入重定位，不能仅凭原页码或原矩形继续绘制。
- `origin` 不因确认位置而改写；新位置只更新 `accepted`。
- 即使某个引文唯一匹配，也先作为内存 `relocated` 结果展示；持久化重绑定需要用户确认。

## 7. 标注系统设计

### 7.1 工具与交互行为

| 工具 | 输入 | 结果 | 创建后行为 |
|---|---|---|---|
| 高亮 | 文本选区 | 多矩形透明覆盖 | 保存并保持选择模式 |
| 下划线 | 文本选区 | 按各行基线绘线 | 保存并保持选择模式 |
| 删除线 | 文本选区 | 各行中线 | 保存并保持选择模式 |
| 批注 | 文本选区或页面位置 | 标注 + 纯文本 `body` | 打开编辑弹层；确认后保存 |
| 矩形、椭圆 | 拖拽区域 | SVG 几何 | 完成后保存；不强制写评论 |
| 箭头 | 起点与终点 | SVG 线与箭头 | 完成后保存；不强制写评论 |
| 手写 | 连续指针轨迹 | SVG 路径点集 | 结束笔画后保存；必要时分笔画 |

`kind` 仅表示视觉形态；任何图形或文本类标注可以附加 `body`。默认颜色由类型决定，用户最后使用的颜色仅作为本地工具偏好。P0 批注使用纯文本，不支持富文本或直接修改课件内容。

### 7.2 编辑、删除、显示与撤销

- 点击已存标注：显示原文摘要、批注、颜色、编辑、删除、向 AI 提问、整理到笔记等动作。
- 空白页面批注仅在保存非空正文后成立；取消不创建空批注。
- 高亮的 `body` 清空只移除批注文字，不删除高亮。
- 删除标注前优先提供撤销；若仍有正式 Link 使用该 Anchor，保留 Anchor 和来源引用。
- 提供全局“显示/隐藏标注”，以及按类型、颜色、状态筛选；隐藏不影响存储或来源导航。
- 撤销栈按当前文档的 Annotation 操作组织，支持创建、修改、删除；在文本编辑框内优先由编辑器接收 `Ctrl/Cmd+Z`，不能抢占正文撤销。

### 7.3 标注列表与反向链接区分

右侧 **标注** 页签展示当前资料的所有 Annotation，按页码或创建时间排序，显示类型、颜色、摘要、批注和定位状态。

右侧 **关联内容** 页签从全局 LinkService 查询 `resourceId` 或当前 Anchor 的已建立关系，包括来自笔记和聊天的引用。高亮不会因为视觉上存在就自动生成 `related_to`。两套列表可使用同一 NavigationService 跳转，但含义、来源和删除行为保持不同。

### 7.4 标注操作 API

```ts
interface AnnotationService {
  create(input: {
    selection: SelectionDraft
    kind: AnnotationKind
    style: AnnotationStyle
    body?: string
  }): Promise<Annotation>

  update(
    annotationId: string,
    changes: { style?: AnnotationStyle; body?: string }
  ): Promise<void>

  remove(annotationId: string): Promise<void>
  list(resourceId: string): Annotation[]
}
```

创建过程校验选区仍属于当前文件版本，预分配 Annotation/Anchor ID，在一次 `StateTransactionService.run()` 中创建或复用 Anchor 并保存 Annotation；提交前不发布任何一半数据。批注取消不创建 Anchor；撤销仅回收本操作新建且不再被使用的 Anchor。由于 `Anchor` 可能被多个对象复用，更新标注样式不应修改 Anchor；用户重新指定标注位置时，应审查该 Anchor 是否共享，必要时创建新 Anchor 并只替换该标注的 `anchorId`，避免意外移动其他引用。

## 8. 锚点解析、重定位与异常处理

### 8.1 解析顺序

1. 根据 Annotation 的 `anchorId` 取得统一 Anchor，获取当前 Resource 与有效定位版本。
2. 若 `accepted.revision` 与当前有效定位版本一致且几何有效，返回 `ok` 与当前矩形。
3. 若版本变化：文本锚点先在原页查找引文，再查邻近页，必要时扩展到全文；用 `prefix/suffix`、二维旧位置和页面邻近性消歧。
4. 有可信唯一候选时返回 `relocated`，候选仅在内存中用于提示；不更新持久化 Anchor。
5. 多个候选不能区分时返回 `ambiguous`；文本不存在返回 `orphaned`。
6. 无引文的区域锚点在版本变化后通常返回 `unlocatable`；资源不可访问返回 `missing`。
7. 用户确认候选或手工重新框选后，才更新 Anchor 的 `accepted` 定位。共享锚点重新绑定必须作为对全部使用者可见的显式操作，或按场景新建锚点。

**禁止**仅凭匹配打分高就宣称数学意义上的“高置信概率”；打分用于候选排序。默认不绘制 `ambiguous / orphaned / unlocatable / missing`。对 `relocated` 应采用与已确认高亮不同的边框和状态提示。

### 8.2 失效与缓存

缓存键至少包含 `(anchorId, effectiveRevision, rendererFingerprint, resolverVersion)`；旋转、坐标规则、文本层重建或转换器升级时必须失效。只解析当前可视页及用户打开的标注条目，避免启动时扫描整个课程资料库。

### 8.3 文件缺失与替换

- 重命名和移动：只更新文件定位路径；若内容版本未变，维持 Resource 与 Anchor 身份。
- 外部替换：只有用户明确以新版本替换同一资料时，继续复用 Resource，并触发重定位；完全不同的文件应作为新 Resource 导入。
- 仅从课程移除：只删课程归属。
- 从资料库移除/文件暂时丢失：保留 Annotation、Anchor 和 Link，展示来源缺失，不静默级联删除。

## 9. 课程阅读与 AI、笔记的交互协议

### 9.1 向 AI 提问

阅读器菜单提供“向 AI 提问”“解释所选内容”。有选区时将 `SelectionDraft` 的原文、文件标题、页码和必要上下文传入 AI 上下文构造器；用户可以在发送前删除该引用。**只有用户实际发送包含该选区的消息后**，才创建消息 Anchor、课件 Anchor 与 `asks_about` Link；普通自由提问不建链接。

区域提问必须检查模型和上下文是否真正具备图像输入能力：如果无法生成页面裁剪图或模型不支持图像，则不能把“第 N 页框选区域”冒充已读到的图表内容。P0 可以禁用区域图像解释，或只允许将其作为用户显式提供的页面位置提示。

### 9.2 课件片段进入笔记

选区菜单使用 `加入《当前目标笔记》 ▾`。主按钮直接把原文摘录插入目标笔记的当前写作落点；下拉可切换、搜索或新建笔记，并选择是否保留来源。此操作不强制进入草稿、不抢阅读焦点，完成后显示目标笔记及“打开 / 撤销”。主动选择整理多条素材时，才打开笔记模块的整理草稿。

阅读模块把 `SelectionDraft` 交给笔记捕获入口；该入口调用 `NoteInsertService.getCaptureTarget(targetNoteId)` 获得 `placement` 与 `expectedDocRevision`，生成一次操作的 `operationId`，再调用 `insertCapture(command)`。命令与多块结果的唯一签名见笔记设计 §11.1；稳定笔记块 ID 由笔记模块的 `NoteBlockRegistry` 管理，阅读器不自建插入接口，也不自行分配或重建块 ID。

来源关系使用从共享内容契约导入的 `NoteSourceRelation`：直接原文为 `quotes`，仅附来源或参考为 `references`，主动改写、整理后为 `derived_from`。选区的 `resourceId/revision/selector` 原样作为来源候选输入；候选通过 `blockIndexes` 对应待插入 Markdown 的内容块。正文、稳定块映射、来源 Anchor/Link 和 `csref:` 标记由笔记服务预分配 ID 后一次提交，失败不遗留正文或关系的半成品。

文本选区由笔记捕获入口转换成保留原文的 Markdown 摘录，并计算内容块对应关系。区域选区仅在确有裁剪图时使用图像素材；没有可用图像或文字时可插入页面位置的来源说明，关系为 `references`，不伪造 OCR 文字或标为 `quotes`。

关闭来源选项时只保存正文，不创建 Anchor/Link 或来源标记；选区捕获不自动生成 Annotation。一次捕获作为笔记历史中的一个动作撤销和重做，不进入阅读标注撤销栈。

### 9.3 AI 回答进入笔记

AI 回答属于 Chat 模块，不由阅读器直接写笔记。阅读器仅保留通用的“打开整理草稿”入口：用户可从一条或多条回答、原文摘录和自己的补充内容组织草稿；确认保存时，由笔记模块在同一插入事务中按用户所选来源建立 `derived_from`（整理自 AI）及 `quotes/references`（引用原文或参考）等关系。`CaptureDraft` 的唯一结构和恢复状态归笔记模块，阅读与聊天只调用草稿入口；关系类型统一导入 `NoteSourceRelation`。

引用关系只记录内容流转，不证明所有整理后的结论正确。禁止通过“AI 回答引用了课件”自动推导出“笔记引用并受课件证明”的新关系。

### 9.4 引用导航与反向链接

阅读器对外暴露统一 `focusResolved` 能力，由全局 `NavigationService` 调用。笔记来源 `csref:<linkId>` 调用 `navigateToLink(linkId)`：读取 Link → 取 `toAnchorId` → `navigateToAnchor()` → 打开 Resource 并定位来源。直接位置地址 `carrel://anchor/<anchorId>` 调用 `navigateToAnchor(anchorId)`；搜索结果调用 `navigateToSearchResult(result)`，不创建持久 Anchor。失败时保留原摘录与手动重新关联入口；反向链接返回笔记时显式定位 `fromAnchorId`。

在阅读器中查看“此处有哪些相关笔记/讨论”时，从 `LinkService` 查当前 Anchor 的入链，以及资源级的已建立关系；不存在链接时显示空状态，不从关键词相似度自动生成虚假来源。

## 10. 检索与阅读定位的协作边界

统一索引模块负责 `ContentUnit`、全文检索和 Link 查询。本模块只负责提供文档页面的可索引文本、索引更新事件、以及从检索命中定位到阅读器的实现。

```ts
interface DocumentIndexProvider {
  extractUnits(resourceId: string): AsyncIterable<{
    unitId: string
    order: number
    text: string
    revision: string
  }>
}

interface ReaderNavigationPort {
  openResource(resourceId: string): Promise<void>
  focusSelector(selector: ContentSelector): Promise<boolean>
}
```

普通内容检索不需要创建持久 Anchor；搜索结果自带临时 `ContentSelector`。PDF 文本提取结果与标注引文匹配应复用相同的规范化及原文映射工具，避免“搜索能找到，点击却跳错位置”。

## 11. 持久化、迁移与数据安全

### 11.1 权威数据及派生数据

- 原文文件及现有 FileRec：源文件和资料元信息。
- Course/CourseMaterial、ReadingState、Annotation：阅读模块业务数据。
- Anchor/ContentLink：统一内容层权威数据，由共享服务维护。
- 页面文本索引、命中缓存、页缩略图、转换产物：可重建的派生数据，和权威数据分目录管理。

首版可沿用 `state.json`，应用总 Schema、`schemaVersion`、临时文件写入、原子替换及迁移备份由统一数据层维护。一次“创建标注”的 Anchor 与 Annotation 经共享 `StateTransactionService.run()` 提交；笔记捕获由笔记服务协调同一机制。阅读模块只提供自己的状态适配器，不另开磁盘写入入口。

共享类型从 `shared/contracts/content.ts` 导入；`SelectionDraft` 唯一定义于 `shared/contracts/reader.ts`；笔记插入、落点和草稿类型从 `notes/contracts.ts` 导入。`ResourceChanged / ContentUnitChanged / AnchorChanged / LinkChanged` 使用统一内容设计 §10.1 的同一事件联合，完整提交后才发布，不传递 DOM、EditorView 或 PDF.js 页面对象。

### 11.2 旧 Annotation 迁移

已知旧模型形如：

```ts
// Legacy
{ id, fileId, page, rects, text, comment?, createdAt }
```

迁移步骤：

1. 确认旧 `fileId` 对应的 Document Resource；保留其原标识。
2. 从 `page + text + rects` 构造 `document-text` Selector；旧 Comment 映射为 `body`，样式补默认高亮。
3. 在统一 AnchorService 中生成 Anchor；Annotation 改为保存 `resourceId + anchorId`。
4. 如果能够确定旧数据对应的真实内容版本，则写入 `origin/accepted`；否则标记为历史版本未知、需要验证，不能将当前哈希伪装为创建时版本。
5. 旧 `NoteRef` 的迁移由统一索引链接模块负责，本模块不再生成独立笔记引用表。
6. 迁移需幂等：按旧对象 ID 建立迁移映射；失败时不替换原始数据，允许恢复。

应用 `schemaVersion` 的下一个数值由统一数据层基于实际现有版本集中分配；阅读模块只提交 Annotation/Course/ReadingState 的迁移函数，由应用唯一迁移入口按顺序执行，不另定应用版本，也不把 Resource 内容修订号当作 Schema 版本。

### 11.3 安全与隐私

文档读取与转换在本地执行；如果转换器位于 Electron 主进程，则使用受控子进程、限定输入输出目录、清理临时产物，禁止通过任意用户输入拼接 Shell 命令。阅读器页面显示不应执行文档中不受信任的脚本。原始课件、笔记和聊天不会因为建立本地索引而自动发送给外部 AI；只有用户明确发起相关操作时才提供相应上下文。

## 12. 代码落点与开发组织

以下目录为推荐模块边界，不要求全部按同名新建文件；应先复用现有组件。

```text
app/src/
├─ components/
│  ├─ ReaderPane.tsx              # 阅读壳层与动作入口
│  ├─ PdfViewer.tsx               # PDF.js 分页阅读
│  ├─ DocViewer.tsx               # 其他格式预览入口
│  ├─ AnnotationOverlay.tsx       # 视觉标注与命中区域
│  ├─ AnnotationSidebar.tsx       # 标注列表、筛选、编辑
│  └─ ReaderToolbar.tsx           # 工具状态、缩放与查找
├─ reader/
│  ├─ adapters/                   # PDF / Image / PPTX / Flow
│  ├─ selection.ts                # 选区捕获与临时草稿
│  ├─ textMapping.ts              # PDF 文本映射与匹配
│  ├─ annotationService.ts        # Annotation CRUD
│  ├─ annotationResolve.ts        # 页面解析与渲染数据
│  ├─ readingState.ts             # 阅读位置与用户偏好
│  └─ documentIndexProvider.ts    # 接统一索引层
└─ shared/                        # 复用全局 Anchor/Link/Navigation 契约
app/electron/
└─ store.cjs                       # 持久化入口；需做版本化与原子写入
```

原有实现中的 `ReaderPane.tsx`、`PdfViewer.tsx`、`DocViewer.tsx`、`textLayer.ts` 是阅读模块优先接入入口。具体文件位置、React/PDF.js 版本与第三方库兼容性以本地代码核查为准。

并行开发时，阅读负责人维护 `reader/`、阅读组件及 `shared/contracts/reader.ts`；统一索引负责人维护 `shared/contracts/content.ts`、资源映射、Anchor/Link/Navigation；笔记负责人维护 `notes/`、笔记公共契约及块映射。`shared/contracts/state.ts`、公共导出 `shared/contracts/index.ts`、`types.ts`、`store.ts` 和 `electron/store.cjs` 由统一数据层/集成负责人集中修改。完整所有权表见统一内容设计 §10.1；各模块提供适配器，不同时改共享入口。

## 13. 实施计划与验收标准

### 13.1 开发阶段

| 阶段 | 交付内容 | 完成标准 |
|---|---|---|
| 0. 契约与迁移 | 冻结共享类型、事务、资源映射和所有权；Annotation 改 `anchorId`、Course/ReadingState；由统一数据层迁移 | 原有高亮与引用仍能使用；没有重复 Anchor 真相来源 |
| 1. PDF 核心阅读 | 阅读状态、文本映射、选区、高亮/下划线/删除线、批注、列表、撤销 | 复杂 PDF 选区准确；缩放、翻页、重开不偏移 |
| 2. 区域与图片 | 区域框、箭头、椭圆、手写、图片适配、命中检测 | 扫描页与图表标注可用；不阻断文本选择 |
| 3. 版本与跨模块 | 重定位候选、确认写回、AI 选区提问、笔记快速摘录与 AI 草稿入口、来源跳转 | 旧内容变化不静默错位；链接可从聊天和笔记返回 |
| 4. PPTX | 本地 PDF 预览、转换指纹、幻灯片标注 | 转换异常可恢复；重新转换后旧坐标不误用 |
| 5. 扩展格式与导出 | DOCX/Markdown 流式适配、PDF 视觉标注副本 | 受控重排定位；原文件字节不改变 |

阶段 0–3 是统一阅读标注体系的主体。首版不引入大型绘图框架、向量数据库或图数据库；复杂图层编辑、协作同步、OCR、原生 PDF 注释对象互操作均作为后续增强。

### 13.2 功能验收

| 用例 | 预期 |
|---|---|
| 同一资料加入两门课程 | 共享同一 Resource 与 Annotation，不复制文件或产生两份标注 |
| 纯阅读 / 普通 AI 提问 | 没有无意义的 Anchor/Link，阅读进度和消息仍正常保存 |
| 两处相同句子 | 选中哪一处就标注哪一处，点击标注不跳到首次出现位置 |
| 缩放与旋转 | 高亮、多行矩形、图形稳定贴合内容；切换旋转后正确转换或重定位 |
| 图片 `contain` 缩放 | 区域标注跟随真实图片边界，不随容器留白偏移 |
| PDF 文本与 DOM 不同切分 | 能通过偏移映射定位，失败时明确降级而不是画错 |
| 批注编辑 / 删除 / 撤销 | 操作可恢复；删除 Annotation 不删除仍被引用的 Anchor |
| 文件改版 | 仅可信候选标记 `relocated`；不确定位置不画、不自动写回 |
| 扫描页区域 | 可保存框选；文件更新后提示无法自动重定位 |
| 选区提问 | 发送后建立 `asks_about`；取消发送不产生正式 Link |
| 课件快速摘录 | 直接插入目标笔记当前写作落点；不抢焦点；撤销同步正文、块映射和本次来源关系 |
| 多块摘录与重试 | 返回全部新增非空块 ID 及范围；来源对应正确块；同一 operationId 不重复插入 |
| 页面批注 note | 文本或非零区域锚点均可保存；不要求 geometry.type 为 note；空正文不保存 |
| AI 回答整理 | 用户先加工草稿再保存笔记；来源可不选；取消不留正文、Anchor 或 Link |
| 笔记来源回跳 | 打开正确资料和选区；关联不存在时不伪造链接 |
| 外部文件丢失 | 保留原标注/来源快照，展示缺失状态 |
| 数据异常退出 / 迁移中断 | 原数据可恢复，Annotation 与 Anchor 不出现半成品关系 |

### 13.3 质量验证与性能

测试资料至少包括：中文讲义、双栏论文、公式密集页、跨行选区、含重复引文 PDF、旋转页、扫描页、图片、转换后 PPTX、更新前后两个文档版本。解析与命中服务应有纯函数单元测试，渲染坐标应有真实浏览器/Electron 集成测试。

性能以实际测量为准：只渲染可视页面及必要邻页、延迟加载缩略图、按需解析标注；监控打开大课件耗时、翻页 P95、标注渲染耗时、文本索引命中率和保存失败率。不应把任意标注数量阈值直接当作更换数据库的依据。

## 14. 外部参考

以下项目与标准用于实现选型和接口核对；具体库版本、API 与兼容性在接入时复核。

- [Mozilla PDF.js](https://github.com/mozilla/pdf.js)：文本层、页面渲染、坐标与旋转。
- [W3C Web Annotation Data Model](https://www.w3.org/TR/annotation-model/)：TextQuoteSelector、目标选择器与来源定位。
- [react-pdf-highlighter](https://github.com/agentcooper/react-pdf-highlighter)：交互模式与高亮数据表示，仅作参考，不替换已有 PDF.js 阅读器。
- [react-pdf-highlighter-extended](https://github.com/DanielArnould/react-pdf-highlighter-extended)：分层交互与标注组件设计参考，接入前需核查兼容性。
- [pdf-lib](https://github.com/Hopding/pdf-lib)：后续 PDF 视觉标注导出；原生注释互操作能力需另行评估。
- [LibreOffice CLI](https://help.libreoffice.org/latest/en-US/text/shared/guide/start_parameters.html)：后续 PPTX 本地预览转换流程。

---

**实施结论：** 本模块只负责课程阅读和视觉标注的完整体验，以现有统一索引链接层作为稳定依赖。课程归属不更换资源身份，标注通过 `anchorId` 取得位置，链接只在明确的阅读上下文操作中建立；AI 内容必须经用户加工确认后才能进入正式笔记。源文件、标注、链接和派生检索索引各守其职责，避免重复存储与静默错链。
