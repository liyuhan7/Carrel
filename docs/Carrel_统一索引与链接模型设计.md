# Carrel 统一索引与链接模型设计

> - **文档类型：** 架构与实现设计
> - **状态：** 现行设计基线
> - **适用范围：** 课件阅读、AI 会话、笔记管理三类资源的统一身份、全文检索、结构化锚点、来源链接与跨视图导航
> - **核心原则：** 内容独立存储；全文索引自动派生；锚点按需创建；链接语义明确；课件摘录可直接原子插入并撤销；AI 回答经草稿整理确认后写入正式笔记。

## 1. 目标与边界

Carrel 需要让用户在课件、AI 会话和个人笔记之间流畅切换：既能独立阅读、提问和写作，也能在需要时为具体片段建立精准来源链接，并随时回跳原位置。

本层提供四项核心能力：

1. **统一全文检索**：无需先手动建立链接，课件逐页文本、AI 会话消息与笔记内容均自动纳入本地索引，支持按资源分组浏览与跨页定位。
2. **精确位置锚点**：既可指向整份资源，也可指向 PDF/Office 转换页选区、框选区域、单条聊天消息或笔记中的稳定内容块。
3. **清晰来源语义**：严格区分提问对象（`asks_about`）、直接摘录（`quotes`）、参考引用（`references`）与加工整理（`derived_from`）；来源链接记录信息流转，不代表事实必然正确。
4. **稳定可恢复导航**：文件替换、版本变化、笔记编辑或来源缺失时，给出明确状态反馈与快照，不静默跳向错误位置。

### 1.1 不在本模型中实现

- 不强制每个 `Resource` 或 `ContentUnit` 预先生成 Anchor 或 Link。
- 不把全文检索命中、文本相似度或 AI 推测自动写入正式 `ContentLink`。
- 不把课件、聊天与笔记改造成同一种编辑器或存储格式，也不修改原始 PDF/Office 文件字节。
- 不引入图数据库、向量数据库或自动知识图谱推理。

### 1.2 核心概念区分

| 概念 | 含义 | 存储属性 |
| --- | --- | --- |
| `Resource` | 课件文档、单场 AI 会话或一篇笔记的稳定身份 | 持久映射 |
| `ContentUnit` | 用于全文检索与定位的页面、消息或笔记块 | 派生对象，按需重建 |
| `Anchor` | 对资源或具体片段的持久化定位描述 | 仅在标注、疑问、提问选区或来源引用时创建 |
| `ContentLink` | 两个 Anchor 之间有方向的显式语义关系 | 按需创建，零链接时系统照常工作 |
| `ContentIndex` | 面向三类内容的本地全文检索索引 | 派生内存索引，随状态防抖同步 |
| `RelationIndex` | 按端点与资源组织的关系查询索引 | 派生内存索引，可从 `links` 重建 |
| `Annotation` | 阅读器可见标记、批注、图形与疑问 | 独立业务实体，通过 `anchorId` 引用位置 |
| `CaptureDraft` | 笔记模块维护的素材/AI 回答整理草稿 | 临时交互状态，确认后才入库 |

## 2. 架构设计

```mermaid
flowchart TB
    DOC[课件 / 文件] --> REG[ResourceRegistry]
    CHAT[AI 会话 / 消息] --> REG
    NOTE[笔记 / 稳定内容块] --> REG
    REG --> UNIT[ContentUnit Extractors]
    UNIT --> CI[ContentIndex / SearchPanel]
    REG --> AS[AnchorService]
    AS <--> LS[LinkService]
    LS --> RI[RelationIndex]
    AS --> RES[AnchorResolver / Relocation]
    RES --> NAV[NavigationService / Runtime Router]
    CI --> NAV
    NAV --> UI[阅读器 / AI 会话 / 笔记编辑器]
```

| 逻辑模块 | 职责 |
| --- | --- |
| `ResourceRegistry` | 维护 `(kind, sourceId) → Resource.id` 稳定映射与资源可用状态 |
| `ContentUnitExtractors` (`index/units.ts`) | 从逐页文本、会话消息与笔记块生成可索引单元 |
| `ContentIndex` (`index/contentIndex.ts`) | 全文检索、类型过滤、按资源分组结果（`searchDetailed`）与索引健康状态追踪 |
| `AnchorService` (`shared/services/anchors.ts`) | 创建、复用、查询与按引用计数回收 Anchor |
| `LinkService` (`shared/services/links.ts`) | 在事务内创建、查询与删除正式 `ContentLink` |
| `RelationIndex` (`index/relations.ts`) | 维护 `fromAnchor / toAnchor / resource` 维度查询视图 |
| `AnchorResolver` (`index/resolver.ts`、`relocation.ts`) | 校验版本、执行文本/区域重定位并输出状态，不静默写回 |
| `NavigationService` 与路由桥 (`shared/services/navigation.ts`、`index/runtime.ts`) | 解析 `csref:` 链接与检索结果，打开对应视图、滚动定位并高亮 |

## 3. 统一身份与内容单元

### 3.1 `Resource`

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

export interface ResourceRef {
  kind: ResourceKind
  sourceId: string
}

export interface ResourceRegistry {
  ensureResource(ref: ResourceRef & { title?: string }, tx?: StateTransaction): Resource
  getResource(resourceId: string): Resource | undefined
}
```

- `sourceId` 分别对应 `FileRec.id`、`Session.id`（一会话一资源）与 `Note.id`。文件改名、改归属或移入回收站均不更换 `Resource.id`。
- 业务模块通过 `(kind, sourceId)` 查重复用身份，不假定 `Resource.id` 的字符串前缀格式。
- `availability` 区分 `available / missing / deleted`，资源暂时不可访问时保留历史快照。

### 3.2 `ContentUnit`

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
  cardRevision?: string
  searchText?: string
}
```

| 内容类型 | 切分粒度 | 标识策略 |
| --- | --- | --- |
| PDF / Office 转换缓存 | 每页 | 文件版本 + 1-based 页码 |
| AI 会话 | 每条消息 | 永久 `messageId`（交互式学习卡片附 `cardRevision` 与 `searchText`） |
| 个人笔记 | 逻辑内容块 | 优先使用笔记模块 `NoteBlockRegistry` 持久化的 `blockId`；历史笔记尚无块映射时，索引器按块序生成临时定位提示 `blk-${index}` |

## 4. 统一 Anchor 协议

### 4.1 位置选择器（`ContentSelector`）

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
      page: number
      quote: TextQuote
      rects?: Rect[]
      rotation?: 0 | 90 | 180 | 270
      annotationId?: string
    }
  | {
      type: 'document-region'
      page: number
      geometry: ShapeGeometry
      point?: Point
      rotation?: 0 | 90 | 180 | 270
      annotationId?: string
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
      cardRevision?: string
    }
  | {
      type: 'note-block'
      blockId: string
      quote?: TextQuote
      start?: number
      end?: number
    }
```

### 4.2 Anchor 实体与版本策略

```ts
export interface Anchor {
  id: string
  resourceId: string
  unitId?: string
  origin: { revision: string; selector: ContentSelector }
  accepted: { revision: string; selector: ContentSelector }
  snapshot?: { text?: string; prefix?: string; suffix?: string; label?: string }
  createdAt: number
  updatedAt: number
}
```

- `origin` 永久记录首次创建时的版本与定位器；`accepted` 记录经确认的有效定位，仅在显式重绑定时更新。
- 复用 Anchor 时必须同时校验资源、版本与定位坐标/范围，不单凭 `quote.exact` 合并同页重复句子。
- Office 转 PDF 预览的有效版本号合入源文件哈希与转换 PDF 哈希，防止版面重排后误用旧矩形。

## 5. `ContentLink` 语义与创建边界

### 5.1 关系模型

```ts
export type LinkRelation =
  | 'asks_about'   // 提问针对某课件片段
  | 'quotes'       // 笔记直接摘录原文
  | 'cites'        // 引用支持陈述（契约保留）
  | 'references'   // 笔记参考或主动插入来源
  | 'derived_from' // 笔记由 AI 回答整理形成
  | 'related_to'   // 一般关联（契约保留）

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

方向统一为 `fromAnchorId --relation--> toAnchorId`（例如「笔记块 → `derived_from` → AI 消息」、「用户问题 → `asks_about` → 课件选区」）。

### 5.2 实际持久化的链接场景

| 用户行为 | 索引状态 | 持久化关系 |
| --- | --- | --- |
| 普通阅读、独立记笔记、常规 AI 提问 | 纳入全文索引 | 不创建 Link |
| 从阅读选区或框选发起 AI 提问并发送 | 纳入全文索引 | 创建消息 → 选区的 `asks_about` |
| 从阅读选区/框选加入笔记（勾选保留来源） | 更新笔记索引 | 创建笔记块 → 课件选区的 `quotes` 或 `references` |
| 从 AI 回答经草稿整理入笔记（勾选保留来源） | 更新笔记索引 | 创建笔记块 → 消息/课件的 `derived_from` / `quotes` / `references` |
| 在笔记工具栏主动「插入来源」 | 更新笔记索引 | 创建笔记块 → 目标来源的 `references` |
| AI 回答附带 `@cite` 引文 | 消息照常索引 | 由消息自身的 `citations` 与 `evidence/` 逐字核验并折叠展示，不额外写入全局 `links` |

关系不自动传递：若笔记 `derived_from` 某条 AI 回答，而该回答引用了课件，系统不自动推断笔记直接证明自课件。删除高亮 `Annotation` 时，若其 Anchor 仍被 `ContentLink` 使用，保留该 Anchor。

## 6. 统一检索与增量同步

### 6.1 分组全文检索

`ContentIndex` 提供 `search()` 与 `searchDetailed()`，后者返回按资源分组的命中集合（`groups`）以及索引状态诊断（`incompleteResourceIds`、`failedResourceIds`）：

- 全局快捷键为 **`Ctrl/Cmd + Shift + F`**（光标不在阅读器内时 `Ctrl/Cmd + F` 亦可唤起），也可从左侧导航栏底部「检索」按钮打开 `SearchPanel`。
- 支持按全部、课件、会话、笔记过滤；同一资源内多处命中支持前后逐条切换预览摘要；尚未完成提取的大文档不会误报为无结果。

### 6.2 同步机制与事务边界

- **防抖同步**：`useIndexRuntime()`（`app/src/index/runtime.ts`）监听 Zustand 状态中文件、逐页文本、会话消息与笔记的引用变化，以 **400ms 防抖**触发增量 `runtime.sync()`，无需依赖独立事件总线即可保持内存索引与业务状态一致。
- **共享事务**：`StateTransactionService.run(operationId, prepare)` 在同一状态批次中校验并提交 `Anchor`、`ContentLink`、笔记正文及块映射的联动更新；提交失败不留半成品。TipTap / ProseMirror 编辑器事务与持久化状态更新通过笔记插入服务协同，不互相覆盖输入。
- **落盘保证**：`electron/store.cjs` 使用 `.tmp` 临时文件写入 + 原子 `rename` 及 `state.json.bak` 备份恢复维护 `state.json`，关闭窗口前由 `closeGuard.cjs` 强制 flush。

## 7. 解析、定位与跨视图导航

### 7.1 解析状态

`AnchorResolver` 对每个锚点输出只读 `ResolveResult`：

- `ok`：版本与定位器匹配。
- `relocated`：文档更新后匹配到唯一可信候选（内存中提示，不覆盖 `accepted`）。
- `ambiguous`：存在多个难以区分的候选。
- `orphaned`：资源存在但原片段已消失。
- `unlocatable`：无文本依据的区域锚点在改版后无法自动重定位。
- `missing`：源文件、会话或笔记缺失或已删除。

### 7.2 内部来源协议与导航路由

- **笔记内来源链接**：统一采用 **`csref:<linkId>`** 协议，不向正文暴露本机绝对文件路径。点击正文芯片或独立笔记页旁注中的「回到原文 / 回到会话」时，经 `NavigationService.navigateToLink(linkId)` 读取关系并跳转至 `toAnchorId` 所在资源、页码或消息，滚动视口并短暂高亮。
- **统一检索跳转**：`openSearchResult()`（`app/src/index/runtime.ts`）对文档命中调用 `NavigationService.navigateToSearchResult()` 打开阅读器并高亮命中句；对笔记与会话命中直接路由至对应笔记块或会话消息并滚动定位。
- **历史回退**：所有跨视图来源跳转均接入左侧导航栏前进/后退栈与 `Alt + ←` / `Alt + →`。

## 8. 捕获与笔记插入事务协同

`NoteInsertService` 与共享事务协同处理课件摘录、AI 回答整理草稿与学习工坊沉淀：

1. 按 `operationId` 查重，读取目标笔记的当前版本与写作落点。
2. 预分配新增块标识、所需 Anchor ID 与 Link ID，生成带 `csref:<linkId>` 的 Markdown 片段。
3. 通过单次 `StateTransactionService.run()` 原子提交笔记正文、块映射、Anchor 与 `ContentLink`，返回包含单个 `insertedBlockId`、`insertedRange` 与 `createdLinkIds` 的结果对象。
4. 通过 `undoInsert` 撤销单次捕获时，同步回退该次插入的正文块与新建 Link，并仅回收不再被引用的新建 Anchor。

## 9. 模块代码边界

| 目录 / 文件 | 职责 |
| --- | --- |
| `app/src/shared/contracts/content.ts` | `Resource`、`ContentUnit`、`ContentSelector`、`Anchor`、`ContentLink`、`NoteSourceRelation` 与服务契约 |
| `app/src/shared/contracts/reader.ts` | `ReadingState`、`Annotation`、`SelectionDraft` 契约 |
| `app/src/shared/contracts/state.ts` | 事务状态切片与基础信封类型定义 |
| `app/src/shared/services/` | `resources.ts`、`anchors.ts`、`links.ts`、`relations.ts`、`navigation.ts`、`transactions.ts`、`port.ts` |
| `app/src/index/` | `contentIndex.ts`、`relations.ts`、`units.ts`、`resources.ts`、`resourceSync.ts`、`resolver.ts`、`relocation.ts`、`search.ts`、`migrate.ts`、`runtime.ts`、`SearchPanel.tsx` |
| `app/src/notes/` | `contracts.ts`、`insertService.ts`、`blockRegistry.ts`、`openSource.ts`、`sourceStatus.ts`、`NoteSources.tsx` |
| `app/src/evidence/` | AI 回答 `@cite` 核验折叠详情与悬停预览（独立于 `ContentLink`） |
| `app/src/store.ts`、`app/electron/store.cjs` | 应用状态装配、幂等迁移与原子持久化 |

## 10. 数据一致性、安全与已知边界

### 10.1 一致性与隐私约束

- 权威业务数据（文件元信息、消息、笔记、Annotation、Anchor、Link）与派生检索索引严格分离；索引随时可从业务数据与 `texts/*.json` 重建。
- 资料移入回收站或缺失时默认保留来源快照并提示失效，不静默清理引用记录。
- 全文索引完全在本地构建与查询，不因建立索引而自动把用户资料、会话或笔记发送给外部模型服务。

### 10.2 已知边界与后续演进

- **统一文档/笔记/会话导航收敛**：当前 `NavigationService.navigateToSearchResult` 仅直接覆盖文档命中，笔记与会话搜索结果在 `index/runtime.ts` 中由 store action 路由；后续可统一收敛至单一导航接口。
- **编辑删芯片同步删链**：单步捕获撤销（`undoInsert`）会同步回收新建 `ContentLink`，但在编辑器中直接手动删掉正文里的 `csref:` 节点暂不会自动删除 `store.links` 中的历史链接记录，后续可补齐编辑删除同步清理。
- **状态版本信封与检索后端**：当前迁移在 `store.hydrate()` 与 `index/runtime.ts` 中幂等执行，尚未启用运行时 `schemaVersion` 顺序信封；当本地资料规模显著增长时，可将内存 `ContentIndex` 平滑替换为 SQLite FTS5，无需变更 `Resource / Anchor / Link` 业务契约。

## 11. 外部设计参考

- [W3C Web Annotation Data Model](https://www.w3.org/TR/annotation-model/)：Target、Selector 与 TextQuoteSelector 定位思想。
- [W3C Web Annotation Vocabulary](https://www.w3.org/TR/annotation-vocab/)：选择器与标注语义术语。
- [Mozilla PDF.js](https://github.com/mozilla/pdf.js)：PDF 文本层、页面视口与文本定位基础。
- [SQLite FTS5](https://www.sqlite.org/fts5.html)：大规模本地全文索引的可选演进方案。
