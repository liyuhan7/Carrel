# Carrel 统一索引与链接模型设计

> **文档类型：** 架构与实现设计  
> **状态：** 已实现（核心设计基线）  
> **适用范围：** 课件阅读、AI 聊天、笔记管理及三者间的索引、引用、来源回溯与导航  
> **核心原则：** 内容独立存在；索引自动生成；锚点按需创建；链接按明确语义建立；课件快速摘录可直接插入并撤销；AI 回答经用户整理确认后进入正式笔记。

## 1. 目标与边界

Carrel 需要让用户在课件、AI 聊天和笔记之间自由切换，既能单独阅读、提问和记录，也能在需要时为具体内容建立来源链接，并准确返回原始位置。

系统提供以下能力：

1. **统一检索。** 即使完全没有建立链接，课件文本、聊天消息和笔记内容也能被索引、检索和定位。
2. **精确引用。** 链接既能指向整份资源，也能指向 PDF 选区、某条聊天消息或笔记中的特定内容块。
3. **双向回溯。** 既能从笔记或对话打开被引用内容，也能查看某个内容片段有哪些入链（反向引用）。
4. **来源语义清晰。** 提问、直接引用、参考、加工整理和一般关联是不同关系；链接不自动代表知识正确性。
5. **AI 辅助而不替代笔记整理。** 用户可以从 AI 回答中摘录、重写、合并多个来源；编辑并确认后才进入正式笔记，来源关系可选。
6. **稳定、可恢复。** 文件更新、消息折叠、笔记编辑或来源暂时缺失时，不静默跳转到错误内容。

### 1.1 不在本模型中实现

- 不强制每个 Resource、ContentUnit 都创建 Anchor 或 Link。
- 不将全文搜索结果、语义相似度或 AI 的猜测直接写成正式链接。
- 不将课件、聊天和笔记改造成同一种编辑器或存储格式。
- 不在首版建设图数据库、向量数据库、自动知识图谱或复杂的来源推理系统。
- 不直接把 AI 回答当作笔记正文或经过验证的事实。
- 不修改原始 PDF/PPTX 文件来实现链接或批注。

### 1.2 术语区分

| 概念 | 含义 | 是否必须存在 |
|---|---|---|
| `Resource` | 一份课件、一场 AI 会话或一篇笔记的稳定身份 | 是，对受管理内容而言 |
| `ContentUnit` | 用于索引和导航的页面、消息或内容块 | 索引时生成，不要求全部持久保存为业务对象 |
| `Anchor` | 对资源或具体片段的持久化定位描述 | 否，仅在标注、引用或关联等场景创建 |
| `ContentLink` | 两个 Anchor 之间明确的、有方向的关系 | 否，没有关联时可以为零 |
| `ContentIndex` | 从内容提取的全文检索索引 | 派生数据，可重建 |
| `RelationIndex` | 加速正反向链接查询的索引 | 派生数据，可重建 |
| `Annotation` | 阅读器中可见的高亮、下划线、区域图形或批注 | 与 Link 独立，必要时指向 Anchor |
| `CaptureDraft` | 笔记模块管理的素材整理草稿 | 按需产生，不是正式笔记；唯一结构见笔记设计 §7.2 |

## 2. 架构设计

```mermaid
flowchart TB
    DOC[课件 / 文件] --> REG[Resource Registry]
    CHAT[AI 会话 / 消息] --> REG
    NOTE[笔记 / 内容块] --> REG
    REG --> UNIT[ContentUnit Extractors]
    UNIT --> CI[Content Index / Search Service]
    REG --> AS[Anchor Service]
    AS <--> LS[Link Service]
    LS --> RI[Relation Index]
    AS --> NAV[Navigation / Resolve Service]
    CI --> NAV
    RI --> NAV
    NAV --> UI[阅读器 / 聊天 / 笔记 UI]
```

### 2.1 逻辑模块职责

| 模块 | 职责 | 不负责 |
|---|---|---|
| `ResourceRegistry` | 将现有 `FileRec`、会话、笔记映射到统一身份 | 替代原始文件和消息存储 |
| `ContentUnitExtractor` | 生成页面文本、消息文本和笔记块等可索引单元 | 建立来源关系 |
| `ContentIndex` | 全文检索、分类型过滤、搜索结果定位、增量更新 | 保存权威内容或推断链接 |
| `AnchorService` | 创建、复用、查询锚点及维护版本快照 | 决定 UI 展现方式 |
| `LinkService` | 创建、撤销、查询正式关系；管理关系语义 | 修改笔记正文或验证 AI 观点真实性 |
| `RelationIndex` | 按源、目标、资源反查链接 | 成为唯一关系数据源 |
| `AnchorResolver` | 调用格式适配器，定位锚点并判定失效状态 | 静默覆盖原始锚点 |
| `NavigationService` | 打开资源、解除折叠、滚动定位、临时高亮 | 持久化搜索结果 |
| 笔记模块的 `CaptureDraft` 流程 | 将 AI 回答和多条素材交给用户编辑，确认后保存 | 在统一索引层定义或持久化另一套草稿 |

系统以原有业务数据为权威来源。`Resource` 是它们的统一目录；`ContentUnit`、内容索引和关系索引可以作为派生视图维护。`Anchor` 与 `ContentLink` 是需持久化的业务数据。

## 3. 统一身份与内容单元

### 3.1 Resource

```ts
export type ResourceKind = 'document' | 'conversation' | 'note'

export interface Resource {
  id: string
  kind: ResourceKind
  sourceId: string
  title: string
  revision: string
  createdAt: number
  updatedAt: number
  availability: 'available' | 'missing' | 'deleted'
}
```

- `sourceId` 对应现有 `FileRec.id`、`conversationId`、`noteId`；资源不因改名、移动文件或折叠消息而更换身份。
- `Resource.id` 由 `ResourceRegistry` 统一分配并持久保存；`sourceId` 保留既有主键。注册表维护 `(kind, sourceId) → Resource.id` 的唯一映射，可以在内部使用类型前缀，但业务模块不得拼接、拆解或把 `noteId/fileId/conversationId` 直接当作 `resourceId`。
- `revision` 是资源内容变化的版本标识。文档优先使用内容哈希；聊天和笔记可使用单调版本或内容修订号。
- `availability` 区分可访问、暂时缺失和被删除；相关链接的来源快照不因资源暂时不可访问而被删除。

```ts
export interface ResourceRef {
  kind: ResourceKind
  sourceId: string
}

export interface ResourceRegistry {
  ensureResource(ref: ResourceRef): Promise<Resource>
  getResource(resourceId: string): Resource | undefined
}
```

`ensureResource()` 对同一 `ResourceRef` 返回同一身份；首次注册由数据层保存映射后才返回。阅读模块以 `{ kind: 'document', sourceId: fileId }` 注册，笔记模块以 `{ kind: 'note', sourceId: noteId }` 注册；聊天以会话 ID 注册，具体消息仍由 `messageId` 定位。跨模块选区、Anchor、Link 查询和事件统一传 `Resource.id`，只有笔记操作入口使用业务 `noteId`。

### 3.2 ContentUnit

```ts
export type ContentUnitKind = 'page' | 'message' | 'block'

export interface ContentUnit {
  id: string
  resourceId: string
  kind: ContentUnitKind
  parentId?: string
  order: number
  revision: string
  text: string
}
```

| 内容 | 切分粒度 | ID 策略 | 定位注意事项 |
|---|---|---|---|
| PDF / PPTX | 每页 / 每张幻灯片 | 文件版本 + 页码构成版本内标识 | 页码跨版本不稳定；不能单独作为永久锚点 |
| AI 会话 | 每条消息 | 永久 `messageId` | 折叠、重新排序不改变 ID |
| Markdown 笔记 | 逻辑内容块 | 笔记模块 `NoteBlockRegistry` 分配的稳定 `blockId` | 编辑、移动、拆分和合并遵循笔记设计 §4.4 |

`ContentUnit.text` 是从源内容提取的索引材料，不是原文的权威副本。笔记模块以 `NoteBlockRegistry` 在 Markdown 正文之外持久保存块 ID、范围与正文版本，并负责块身份的全部生命周期；统一索引只消费块 ID、块文本与提交后的更新事件，不分配或重新生成笔记块 ID。旧笔记尚未建立块映射时，只能以整篇笔记及引文快照降级定位，不得依赖段落数组下标。DOCX/Markdown 原文由阅读适配器维护流式定位，不归入笔记块注册表。

PDF 的文本提取与 DOM 文本层可能切分不同。统一匹配服务应维护规范化文本到原始字符位置的偏移映射；匹配确定候选范围后，再由 PDF 适配器求取准确几何矩形。

## 4. 统一 Anchor 协议

### 4.1 文本与位置选择器

```ts
export interface TextQuote {
  exact: string
  prefix?: string
  suffix?: string
}

export type Rect = [number, number, number, number] // x, y, w, h; 0..1
export type Point = [number, number]

export type ShapeGeometry =
  | { type: 'rect' | 'ellipse'; rect: Rect }
  | { type: 'arrow'; from: Point; to: Point }
  | { type: 'ink'; points: Point[] }

export type ContentSelector =
  | { type: 'resource' }
  | {
      type: 'document-text'
      page: number // 1-based
      quote: TextQuote
      rects?: Rect[]
      rotation?: 0 | 90 | 180 | 270
    }
  | {
      type: 'document-region'
      page: number
      geometry: ShapeGeometry
      rotation?: 0 | 90 | 180 | 270
    }
  | {
      type: 'document-flow'
      blockId?: string
      quote: TextQuote
      start?: number
      end?: number
    }
  | {
      type: 'message'
      messageId: string
      quote?: TextQuote
      start?: number
      end?: number
    }
  | {
      type: 'note-block'
      blockId: string
      quote?: TextQuote
      start?: number
      end?: number
    }
```

选择器与资源类型存在约束：PDF/PPTX 主要使用分页选择器，DOCX/Markdown 原文使用流式文本选择器，会话使用消息选择器，笔记使用笔记块选择器。运行时必须校验这些组合，防止错误数据进入存储。

文本偏移只作加速和候选提示；消息或笔记正文一旦变化，必须使用 `quote` 复核。`document-text.rects` 坐标相对于应用页面固有旋转后的页面盒子；源文件或转换产物变化后不得直接信任旧矩形。

### 4.2 Anchor 实体与版本

```ts
export interface Anchor {
  id: string
  resourceId: string
  unitId?: string // 当前版本的快捷定位提示，不是唯一依据

  // 原始创建位置永久保存
  origin: {
    revision: string
    selector: ContentSelector
  }

  // 经用户确认的最近有效位置；首次与 origin 相同
  accepted: {
    revision: string
    selector: ContentSelector
  }

  snapshot?: {
    text?: string
    prefix?: string
    suffix?: string
    label?: string
  }
  createdAt: number
  updatedAt: number
}
```

设计规则：

1. Anchor 只在用户保存标注、引用、内容关联等需要永久定位的操作中创建；普通阅读、聊天、笔记或搜索不要求 Anchor。
2. 同一资源、同一版本、同一位置的锚点可复用；不可只按 `quote.exact` 去重，因为同页可能有多处相同文字。
3. 解析器返回运行时位置，不修改 `origin` 和 `accepted`。只有用户确认重定位，才更新 `accepted`。
4. 资源改名或移动不影响 Anchor；源内容消失时仍保留最初的引用快照。
5. PDF 标注复用现有 `quote + rects/shape + rotation` 模型。`Annotation` 负责标记样式和批注，Anchor 负责位置，两者不合并。
6. PPTX 使用 PDF 预览时，`revision`/渲染身份还需包含转换产物的指纹（源文件哈希、转换器/渲染配置、页面几何），避免源文件未变但版面发生变化时误用坐标。

## 5. ContentLink：关系语义与建立规则

### 5.1 数据结构

```ts
export type LinkRelation =
  | 'asks_about'   // 提问针对某片段
  | 'quotes'       // 直接摘录原文
  | 'cites'        // 明确引用以支持陈述
  | 'references'   // 参考或主动关联来源
  | 'derived_from' // 整理、改写或综合形成
  | 'related_to'   // 人工确认的一般相关

export type NoteSourceRelation = Extract<
  LinkRelation, 'quotes' | 'references' | 'derived_from'
>

export interface ContentLink {
  id: string
  fromAnchorId: string
  toAnchorId: string
  relation: LinkRelation
  createdBy: 'user' | 'system'
  verification: 'user_confirmed' | 'system_verified' | 'unverified'
  createdAt: number
  metadata?: { note?: string }
}
```

**统一方向：** `fromAnchorId --relation--> toAnchorId`。例如“笔记块 → `derived_from` → AI 消息”，“用户问题 → `asks_about` → PDF 选区”。

笔记来源统一使用 `NoteSourceRelation`：`quotes` 表示直接摘录原文，`references` 表示参考或主动关联，`derived_from` 表示改写、整理或综合形成。三模块导入同一类型，不另写联合类型；完整 `LinkRelation` 中的 `cites / asks_about / related_to` 不作为笔记捕获入口的默认来源关系。加工后的正文不得继续自动标为直接原文引用。

`user_confirmed` 仅表示用户接受这条关联，并不等于声明原文支持所有事实判断。`system_verified` 也只能表示完成了规定范围内的来源定位/引文匹配校验，不表示 AI 回答在逻辑或事实层面必然正确。

### 5.2 何时建立链接

| 行为 | ContentIndex | Anchor / Link |
|---|---|---|
| 单纯阅读课件、创建笔记 | 内容可被索引 | 不创建链接 |
| 普通 AI 提问、追问 | 消息可被索引 | 不创建链接 |
| 从 PDF 选区发起提问 | 消息与课件进入索引 | 生成消息 → 选区的 `asks_about` |
| 用户在笔记中插入原文摘录 | 笔记内容更新索引 | 可创建 `quotes` |
| 用户将 AI 内容加工为笔记 | 正式保存后更新笔记索引 | 仅对用户选中的来源创建 `derived_from` |
| AI 回答引用经过回验的课件文本 | 消息照常索引 | 可建立带验证状态的 `cites` |
| 系统发现文本相似 | 照常显示搜索结果 | 不自动创建正式 Link |

AI 提出的“可能相关”只应保存在建议状态，待用户确认后才成为正式链接。检索命中与链接建立严格分离。

### 5.3 关系不自动传递

若笔记 A `derived_from` 回答 B，回答 B `cites` 课件 C，系统可以把 C 显示为“间接来源线索”，但不得自动生成 A `cites` C。这是来源链导航，不是推理证明链。

删除高亮 `Annotation` 不应自动删除其他笔记引用使用的 Anchor；只有链接、标注等引用均不存在且符合回收策略时才清理孤立锚点。

## 6. 统一索引与查询

### 6.1 两类索引

**内容索引 `ContentIndex`** 负责检索文本；**关系索引 `RelationIndex`** 负责查询显式建立的链接，两者互不替代。

```ts
export interface IndexRecord {
  unitId: string
  resourceId: string
  resourceKind: ResourceKind
  title: string
  text: string
  revision: string
  indexedAt: number
}

export interface SearchQuery {
  text: string
  resourceKinds?: ResourceKind[]
  resourceIds?: string[]
  limit?: number
}

export interface SearchResult {
  unitId: string
  resourceId: string
  score: number
  snippet: string
  locator: ContentSelector // 临时定位，不是持久化 Anchor
}

export interface SearchService {
  search(query: SearchQuery): Promise<SearchResult[]>
}
```

索引记录由源内容重建；`IndexRecord` 不应成为聊天消息、笔记内容或文件文本的唯一存储位置。所有普通内容都能检索，即使 `ContentLink` 数量为零。

关系索引至少需要：`fromAnchorId -> linkIds`、`toAnchorId -> linkIds`、`resourceId -> anchorIds`。后者用于查询整份课件、整场会话或整篇笔记的全部相关链接；查单个片段时则只取对应 Anchor 的出入链。

### 6.2 增量更新

| 事件 | 内容索引 | 关系索引与锚点 |
|---|---|---|
| 导入 PDF/PPTX | 提取页面文本并构建索引 | 不创建链接 |
| 替换文档 | 按资源版本刷新页面索引 | 保留旧锚点并触发按需重定位 |
| 新增聊天消息 | 增量添加消息记录 | 仅在明确带选区上下文时新增关系 |
| 修改/删除消息 | 更新或移除索引记录 | 链接标记失效，不默默重指向其他消息 |
| 保存笔记 | 更新变化的块 | 对保留的来源维护链接 |
| 删除笔记 | 删除相关内容索引 | 按删除策略处理出入链与快照 |
| 新增/删除链接 | 不重建全文索引 | 增量维护关系索引 |

索引构建应记录 `pending / ready / failed` 状态。大文档可分批提取；尚未完成索引的资源不能被误报为“没有搜索结果”。扫描 PDF 无可提取文字时，首版只检索文件元数据及可用批注文本，OCR 单独扩展。

### 6.3 存储选择与共享事务

现阶段可继续使用 `state.json` 持久化 Resource 映射、笔记及块映射、Annotation、Anchor 与 Link；索引先使用内存结构及可重建的本地缓存。统一数据层负责临时文件写入、结构校验、原子替换和恢复备份，各模块不得分别写同一状态文件。

```ts
// 统一数据层提供；tx 是服务共同识别的暂存上下文，不是数据库连接。
export interface StateTransaction {
  readonly operationId: string
}

export interface StateTransactionService {
  run<T>(
    operationId: string,
    prepare: (tx: StateTransaction) => T
  ): Promise<T>
}

export interface AnchorCreateInput {
  id: string                 // 调用方预分配；复用时可返回既有 Anchor.id
  resourceId: string
  revision: string
  selector: ContentSelector
  snapshot?: Anchor['snapshot']
}

export interface AnchorService {
  createOrReuse(input: AnchorCreateInput, tx: StateTransaction): Anchor
  getAnchor(anchorId: string, tx?: StateTransaction): Anchor | undefined
  removeIfUnused(anchorId: string, tx: StateTransaction): void
}

export interface LinkQuery {
  anchorId?: string
  resourceId?: string
  direction?: 'outgoing' | 'incoming' | 'both'
}

export interface LinkService {
  createLink(input: ContentLink, tx: StateTransaction): ContentLink
  removeLink(linkId: string, tx: StateTransaction): void
  getLink(linkId: string, tx?: StateTransaction): ContentLink | undefined
  getLinks(query: LinkQuery, tx?: StateTransaction): ContentLink[]
}
```

`run()` 在同一暂存状态中验证并提交所有领域变更，提交完成后才返回成功；`prepare` 只写暂存上下文，不直接写磁盘或改动可见编辑器。读取带 `tx` 时必须能看到本事务已暂存的 Anchor/Link。失败不发布部分状态；关联数据不得使用多次独立 `run()` 保存。CodeMirror 事务不等于持久化事务，笔记模块通过自己的提交适配器将正文变更、块映射和撤销记录纳入同一次逻辑操作。

`createLink()` 校验两端 Anchor 在已提交状态或当前 `tx` 中存在。`getLinks()` 的 `anchorId/resourceId` 至少提供一项；方向默认 `both`，资源查询按该资源全部 Anchor 过滤，两个条件同时提供时取交集。`removeIfUnused()` 只处理没有 Annotation、Link 或其他正式使用者的 Anchor；撤销不能删除其他操作创建或仍被使用的 Anchor。

当统一全文检索、增量更新和多窗口写入成为稳定需求时，可将派生内容索引迁移至 **SQLite FTS5**，同时为链接端点添加普通数据库索引；无需改动 Resource / Anchor / Link 的业务协议。首版不需要图数据库和向量数据库。

## 7. 定位解析与统一导航

### 7.1 统一解析结果

```ts
export type ResolveStatus =
  | 'ok'
  | 'relocated'
  | 'ambiguous'
  | 'orphaned'
  | 'unlocatable'
  | 'missing'

export interface ResolveResult {
  anchorId: string
  status: ResolveStatus
  selector?: ContentSelector
  candidates?: ContentSelector[]
}

export interface AnchorResolver {
  supports(resource: Resource, selector: ContentSelector): boolean
  resolve(anchor: Anchor): Promise<ResolveResult>
}
```

- `ok`：资源版本与已确认位置相符，或稳定 ID 及片段文本复核通过。
- `relocated`：在新版本中找到可信候选，但尚未替换持久化位置。
- `ambiguous`：存在多个无法可靠区分的候选，需用户选择。
- `orphaned`：资源仍在，但原片段已无法匹配。
- `unlocatable`：例如扫描页区域标注在文件变更后无可用依据自动恢复。
- `missing`：源文件、消息或笔记当前不可访问。

PDF 文本解析优先确认版本与坐标，版本变化时在当前页及邻近页结合原文、前后文和二维几何位置搜索，低置信度不绘制。消息优先使用永久 `messageId`；笔记优先使用 `blockId`，再使用引文快照恢复。所有解析流程只读，不因一次候选匹配自动覆盖原 Anchor。

### 7.2 统一导航

```ts
export interface NavigationService {
  navigateToAnchor(anchorId: string): Promise<void>
  navigateToLink(linkId: string): Promise<void>
  navigateToSearchResult(result: SearchResult): Promise<void>
}
```

导航服务执行：查找资源 → 解析 Anchor 或临时搜索定位器 → 打开对应阅读器/会话/笔记 → 展开被折叠的消息或笔记分组 → 滚动定位与短暂高亮。失败时显示保存的摘录与重新关联入口，不静默跳到同名内容的第一处。

内部地址使用两种不同语义的协议，不直接暴露本地文件绝对路径：

| 用途 | 地址 | 导航入口 |
|---|---|---|
| 指向一个持久内容位置 | `carrel://anchor/<anchorId>` | `navigateToAnchor(anchorId)` |
| 笔记正文中的来源关系 | `csref:<linkId>` | `navigateToLink(linkId)` |

`navigateToLink()` 先以 `LinkService.getLink(linkId)` 取得关系，再调用 `navigateToAnchor(link.toAnchorId)` 定位来源；`fromAnchorId` 代表引用该来源的笔记块。反向链接列表要返回笔记块时，显式调用 `navigateToAnchor(link.fromAnchorId)`。不能把 Link ID 当成 Anchor ID，不能让编辑器自行解释 PDF 位置。Link 或端点缺失时显示来源失效及现存快照，不另猜测目标。搜索结果通过临时选择器导航，不需要先持久化 Anchor。

## 8. AI 回答与笔记加工

### 8.1 区分课件快速摘录与 AI 整理

```mermaid
flowchart TB
    A[课件选区] --> B[选择目标笔记与写作落点]
    B --> C[直接插入摘录并提供撤销]
    D[AI 回答 / 用户主动整理多条素材] --> E[笔记模块 CaptureDraft]
    E --> F[用户改写、删减、合并、补充]
    F --> G{确认插入?}
    G -- 否 --> E
    G -- 是 --> H[选择目标笔记与写作落点]
    H --> I[提交正式笔记插入]
    C --> J[同次事务保存用户选中的来源]
    I --> J
```

普通笔记创建和编辑无需草稿。课件“加入《目标笔记》”直接插入该笔记的当前写作落点，可随后编辑、撤销；用户主动选择整理多条素材时才进入草稿。AI 回答无论单段还是整条，都先进入可编辑整理草稿，确认后才写正式笔记。

### 8.2 草稿归属与笔记插入事务

`CaptureDraft` 仅由笔记模块定义、编辑和按需恢复，权威结构见《Carrel 笔记记录与编辑交互设计》§7.2；统一索引模块不定义草稿 Schema。候选来源使用共享 `ContentSelector` 与 `NoteSourceRelation`，在草稿确认前不是正式 Anchor 或 Link，也不进入正式笔记索引。

`NoteInsertService` 协调以下同一逻辑操作，公共命令和多块返回值见笔记设计 §11.1：

1. 以 `operationId` 检查同一笔记的既有提交结果，读取当前文档版本、`NoteBlockRegistry` 和可靠写作落点。版本变化时重新按稳定块定位，不使用旧字符偏移。
2. 解析待插入 Markdown 的逻辑块；由笔记模块预分配新增 `blockId`，预分配所需 Anchor ID 和 Link ID。来源 Anchor 可复用；在暂存上下文中取得实际 Anchor ID 后再构造 Link。
3. 使用预分配的 Link ID 生成 `csref:<linkId>` 正文，按每个来源对应的内容块生成“笔记块 → 来源”的关系，准备 CodeMirror 变更、块映射及撤销信息。
4. 通过一次 `StateTransactionService.run()` 提交正文、笔记版本、块映射、此次新建的 Anchor/Link 和操作结果。正文所引用的 Link、其两端 Anchor 与笔记块在同一提交中成立。
5. 提交成功后以同一 `operationId` 更新编辑器状态和撤销历史，发布内容及关系更新事件，再显示成功反馈。同一笔记的输入与外部命令按事务顺序映射，不能用准备时的全文覆盖后续输入。

取消草稿不执行上述提交。未选择来源时只插入正文和块映射，不创建来源 Anchor、Link 或 `csref:` 标记。来源版本在提交前已变化且无法确认所选片段时，中止该次提交，让用户重新选择；不得悄悄省略已勾选的来源。

撤销和重做同样通过一次共享事务处理正文、块映射及本操作的 Link；只回收本操作新建且当前无其他使用者的 Anchor，保留复用 Anchor、原始资料和 Annotation。重做恢复同一组块及关系 ID；同一 `operationId` 的重试返回既有结果，不重复插入。正常编辑造成的来源链接删除也须通过笔记变更适配器同步关系，不能只改正文。

### 8.3 交互入口

| 界面 | 入口 | 行为 |
|---|---|---|
| PDF 阅读器 | 选中 → 向 AI 提问 | 创建 `asks_about`，聊天消息可跳回选区 |
| PDF 阅读器 | 选中 → 加入《目标笔记》 | 直接插入当前写作落点并可撤销，来源可选 `quotes/references` |
| AI 回答 | 继续追问 | 正常聊天，不强制建立任何来源链接 |
| AI 回答 | 摘录到笔记 | 打开可编辑整理区，不直接写正式笔记 |
| 笔记编辑器 | 添加来源 | 用户主动选择已存在的文档片段/消息/笔记块 |
| 任一来源 | 查看关联内容 | 展示已建立的正向/反向链接，不展示未经确认的推测关系 |

## 9. 与现有 Carrel 实现集成

| 现有概念 | 统一模型中的位置 | 改造原则 |
|---|---|---|
| `FileRec` | Document Resource | 保留原 ID 与文件元数据，增加统一 Resource 映射 |
| `PdfViewer`、PDF 文本层 | Document Resolver | 继续用 PDF.js 渲染，只统一匹配与定位接口 |
| `Annotation` | 独立视觉标注实体 | 关联 `anchorId`；删除标注不得级联删除仍被引用的来源 |
| `Note` | Note Resource | Markdown 为权威正文，稳定块映射由笔记模块 `NoteBlockRegistry` 管理 |
| `NoteRef` | 由 Anchor + Link 承载的来源视图 | 旧快照迁移保留；避免形成第二套权威链接数据 |
| `ChatMessage` | Message ContentUnit | 增加或确认永久消息 ID，支持折叠展开后精确定位 |
| `ContextRef` | `asks_about` 的来源输入 | 只有真正使用来源上下文发问才建立对应链接 |
| AI `Citation` | 可选 `cites` Link | 回验只确认定位/文本匹配；未验证的不写入正式引用 |
| 阅读器/聊天/笔记 UI | Navigation + Link Panels | 共享定位服务，不直接跨组件调用 DOM 细节 |

**迁移规则：** 旧 `NoteRef` 中已有的 `fileId/page/quote` 创建带快照的 Anchor；缺少可靠上下文时不猜测位置或版本。已有 `Annotation` 优先按其原始版本与选区生成 Anchor。已有聊天若没有明确的引用关系，不应从相似文本或历史上下文自动补建链接。迁移必须可重复运行、可回退并保留原始数据备份。

## 10. 数据一致性、删除与安全

1. **权威数据与索引分离。** 文件、消息、笔记以及 Anchor / Link 是业务数据；`ContentIndex`、`RelationIndex` 可重建。
2. **链接完整性。** 创建 Link 时确认双方 Anchor 在已提交状态或同一暂存事务中存在；正文、块映射、Anchor/Link 与撤销作为同一个可恢复操作，不以先保存正文、再补建关系的方式提交。
3. **非破坏性删除。** 从资料库移除课件时默认保留原引用快照，展示“来源缺失”；永久清理另行确认。
4. **锚点垃圾回收。** 只有没有 Annotation、Link 或其他正式对象引用的 Anchor，才允许按策略回收。
5. **编辑冲突。** 笔记块修改、消息编辑与文件替换应更新版本并使受影响的解析缓存失效。
6. **隐私边界。** 统一索引默认本地维护；不能因为索引存在就自动向 AI 服务发送用户全部聊天与笔记。AI 上下文注入仍由用户操作和上下文策略控制。
7. **搜索与链接权限一致。** 被删除或不可访问的内容不能通过全文缓存被意外泄露；必要时从搜索索引移除，链接可只展示受限元数据或历史快照。

### 10.1 共享契约、持久化与文件所有权

以下路径是并行开发的职责边界；若复用已有文件，按同一所有权执行，不由多个模块各写一套状态入口。

| 范围 / 推荐路径 | 唯一负责方 | 使用方式 |
|---|---|---|
| `app/src/shared/contracts/content.ts` | 统一索引链接模块 | Resource、Selector、Anchor、Link、`NoteSourceRelation`、导航与事件类型；其他模块只导入 |
| `app/src/shared/contracts/reader.ts` | 阅读标注模块 | `SelectionDraft` 公共类型；统一内容层只消费数据，不接收 DOM/PDF.js 对象 |
| `app/src/notes/contracts.ts` | 笔记模块 | `CapturePlacement / CaptureDraft / InsertCaptureCommand / InsertCaptureResult` 与笔记服务接口 |
| `app/src/shared/anchor/`、`shared/link/`、资源映射与索引 | 统一索引链接模块 | 提供共享服务，实现当前文档契约 |
| `app/src/reader/`、Annotation、课程及阅读状态 | 阅读标注模块 | 通过共享服务保存 Anchor，提供选区和阅读定位 |
| `app/src/notes/`、NoteBlockRegistry、NoteInsertService | 笔记模块 | 维护正文、块映射、写作位置、草稿与插入撤销 |
| `app/src/shared/contracts/state.ts`、应用总 Schema 与迁移入口 | 统一数据层 / 集成负责人 | 提供共享事务和状态适配器，集中分配 `schemaVersion` |
| `app/src/shared/contracts/index.ts`、`app/src/types.ts`、`app/src/store.ts`、`app/electron/store.cjs` | 集成负责人 | 统一导出、接线及状态持久化；模块负责人提供类型和适配实现，不同时修改入口 |

`schemaVersion` 表示整个应用状态格式，不等于 `Resource.revision` 或笔记 `docRevision`。新版本号由统一数据层基于现有版本集中分配，只有一个顺序迁移入口；各模块提供自己的迁移函数，由该入口统一调用、备份和提交，不单独保存模块版本号作为应用版本。笔记正文与块映射必须同版本持久化；写作位置可单独节流保存；草稿若需恢复，存于笔记模块的独立草稿分区，不作为正式笔记索引。

共享事件只在完整提交后发布；事件是通知，不能替代权威状态保存。块的创建、编辑、移动和删除由笔记模块转换为 `ContentUnitChanged`，其他模块不根据 DOM 自行重建块身份。

```ts
export type ContentChangeEvent =
  | { type: 'ResourceChanged'; resourceId: string; revision: string }
  | {
      type: 'ContentUnitChanged'
      resourceId: string
      revision: string
      upsertedUnitIds: string[]
      removedUnitIds: string[]
    }
  | { type: 'AnchorChanged'; anchorIds: string[] }
  | { type: 'LinkChanged'; linkIds: string[] }
```

共享 Anchor 的重绑定先检查 Annotation 和 Link 的使用者：改变所有使用者的位置必须明确确认；仅修正单个使用者时创建新 Anchor，并在同一事务中替换该使用者的引用，不移动其他对象。

## 11. 页面交互规范

- **默认状态轻量。** 普通聊天、独立笔记和阅读不出现强制“添加来源”流程。
- **内容引用可见但不喧宾夺主。** 在笔记中用简短来源标记；悬停显示标题、摘录及位置，点击再导航。
- **反向链接以用户已建立的关系为准。** 可按来源类型分类展示相关课件、聊天和笔记；可从资源级列表逐步展开到锚点级位置。
- **聊天定位适应折叠。** 被引用消息即使位于折叠对话组中，导航也先展开所在组再滚动高亮。
- **定位不确定必须明确。** 对 `relocated`、`ambiguous`、`missing` 等状态提供对应反馈，不把旧锚点的错误坐标渲染为有效高亮。
- **来源不等于事实认证。** 来源标签可显示“整理自”“直接引用”“已匹配原文”等准确语义，不统一显示成“已验证”。

## 12. 能力层次与实现约束

| 能力层次 | 设计内容 | 必要依赖 |
|---|---|---|
| 核心模型 | Resource、ContentUnit、Anchor、ContentLink | 现有文件、消息、笔记 ID |
| 精确链接 | 标注/选区创建锚点、消息引用、笔记引用、统一跳转 | PDF / Message / Note Resolver |
| 来源交互 | 双向链接、反向链接、草稿加工及可选来源 | Link Service、笔记编辑器 |
| 统一检索 | 三类内容全文索引、分类过滤、搜索结果跳转 | ContentUnit 提取与增量索引 |
| 后续增强 | 语义相似检索、相关关系建议、知识图谱可视化 | 可选向量索引与用户确认机制 |

首版不必使用向量库和图数据库，也无需一次实现复杂的 DOCX 流式定位。关键是保持四个核心对象和三种适配器的职责稳定，使新增格式及检索后端不改变既有链接语义。

并行开发以 §6.3、§7.2、§10.1 及笔记设计 §11.1 的契约为共同前置。统一模型与服务、PDF 阅读和标注、CodeMirror 编辑内核可并行实现；共享入口由集成负责人接线。笔记模块先建立 CodeMirror 基础事务和 NoteBlockRegistry，再接入捕获。集成先验收“PDF 选区 → 当前落点插入 → 可选来源关系 → 保存/撤销/重做 → 点击来源回原文”，不以全文检索或全部格式适配完成作为前提。

## 13. 外部设计参考

以下资料作为设计与实现参考，具体版本兼容性应在接入时单独核查：

- **W3C Web Annotation Data Model**：Target、Selector、TextQuoteSelector 等内容定位思想。https://www.w3.org/TR/annotation-model/
- **W3C Web Annotation Vocabulary**：选择器与标注语义术语。https://www.w3.org/TR/annotation-vocab/
- **Obsidian Links**：内部链接与知识引用交互。https://help.obsidian.md/links
- **Zotero Notes**：文献摘录、笔记来源与回溯。https://www.zotero.org/support/notes
- **Mozilla PDF.js**：PDF 文本层、页面视口与文本定位基础。https://github.com/mozilla/pdf.js
- **SQLite FTS5**：本地全文索引及增量检索的可选实现。https://www.sqlite.org/fts5.html

---

**设计结论：** Carrel 统一的是内容身份、可持久化定位、显式关系、跨资源检索与导航协议；内容本身继续由课件阅读、AI 聊天和笔记模块独立管理。用户无需为普通阅读、提问或记录建立链接；需要关联时再创建 Anchor 和 ContentLink。AI 输出始终是可加工的素材，只有经过用户编辑和确认后才成为正式笔记，来源链接可选且语义明确。
