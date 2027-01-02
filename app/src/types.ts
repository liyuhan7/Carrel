import type { Anchor, ContentLink, Resource } from './shared/contracts/content'
// >>> integration:note-capture-editing
import type { NoteBlock, WritingPosition } from './notes/contracts'
// <<< integration:note-capture-editing
// >>> integration:course-reading-annotation
import type { Annotation as ReaderAnnotation, ReadingState } from './shared/contracts/reader'
import type { LegacyAnnotationRecord } from './reader/migrate'
import type { MindMapArtifact, QuizSet } from './studio/types'
// <<< integration:course-reading-annotation

export type FileKind = 'pdf' | 'docx' | 'pptx' | 'md' | 'image' | 'other'

export type OfficeEngine = 'libreoffice-bundled' | 'libreoffice-runtime' | 'libreoffice-system' | 'office-com'

export interface PdfPreviewCache {
  path: string
  sourceHash: string
  pdfHash: string
  engine: OfficeEngine
  pageCount: number
  generatedAt: number
}

export interface OfficeConverterStatus {
  available: boolean
  engines: OfficeEngine[]
  preferred?: OfficeEngine
}

export type OfficeRuntimePhase =
  | 'idle'
  | 'downloading'
  | 'verifying'
  | 'extracting'
  | 'ready'
  | 'error'
  | 'cancelled'

export interface OfficeRuntimeProgress {
  phase: OfficeRuntimePhase
  version: string
  approxSizeMB: number
  supported: boolean
  downloadedBytes?: number
  totalBytes?: number
  percent?: number
  speedBytesPerSec?: number
  sourceLabel?: string
  message?: string
}

export interface OfficeConvertResult {
  ok: boolean
  code?: 'NO_CONVERTER'
  pdfPath?: string
  pdfHash?: string
  engine?: OfficeEngine
  cached?: boolean
  message?: string
}

export type CourseFileSort = 'name' | 'opened' | 'manual'
export type CourseItemSort = 'recent' | 'manual'
export type LibrarySort = 'name' | 'opened' | 'manual'

/** A course is the top-level container; null on a file means 未归类. */
export interface Course {
  id: string
  name: string
  term?: string
  coverId?: string
  color: string
  createdAt: number
  archivedAt?: number
  fileSort?: CourseFileSort
  fileOrder?: string[]
  sessionSort?: CourseItemSort
  sessionOrder?: string[]
  noteSort?: CourseItemSort
  noteOrder?: string[]
}

/** One chat thread inside a course. P0 scopes it to a single document. */
export interface Session {
  id: string
  courseId: string | null
  scopeFileIds: string[]
  /** Personal notes explicitly attached to this session's context. */
  scopeNoteIds?: string[]
  /** Whether current-page reader annotations are injected into context. */
  includeAnnotations?: boolean
  /** Rolling structured summary of compacted earlier turns. */
  summary?: string
  /** Last message id covered by `summary`. */
  summaryUpToId?: string
  /** Timestamp of the latest compaction. */
  summaryUpdatedAt?: number
  /** In-session "new context" divider: messages at or before this id are excluded from prompts. */
  contextResetAfterId?: string
  /** Document to reopen when the session is selected. */
  lastFileId: string | null
  /** Only auto-archived conversations reopen when their files are restored. */
  archivedByRemoval?: boolean
  title: string
  pinned?: boolean
  createdAt: number
  updatedAt: number
  archivedAt?: number
}

export interface FileRec {
  id: string
  name: string
  path: string
  kind: FileKind
  ext: string
  size: number
  mtime: number
  hash: string
  addedAt: number
  lastOpenedAt: number
  pageCount: number
  favorite: boolean
  courseId: string | null
  changed?: boolean
  missing?: boolean
  /** Cached PDF preview generated for docx/pptx files. */
  pdfPreview?: PdfPreviewCache
  /** Last conversion error for docx/pptx when PDF preview is unavailable. */
  previewError?: string
}

/** [x, y, width, height] normalised to the page box (0..1). */
export type Rect = [number, number, number, number]

/**
 * @deprecated Legacy annotation shape kept only for the migration code and old
 * imports. New annotations use the contract type in shared/contracts/reader.ts.
 */
export interface Annotation {
  id: string
  fileId: string
  page: number
  rects: Rect[]
  text: string
  comment?: string
  createdAt: number
}

export interface NoteRef {
  id: string
  fileId: string
  page: number
  quote: string
  label: string
  createdAt: number
}

export interface Note {
  id: string
  cardProgress?: Record<string, import('./lib/learningCards').CardProgress>
  title: string
  body: string
  refs: NoteRef[]
  pinned?: boolean
  createdAt: number
  updatedAt: number
  /** Optional course; null or undefined means an independent note. */
  courseId?: string | null
  /** Source when the note was created from a session. */
  origin?: { sessionId?: string; fileId?: string; page?: number }
}

export interface Citation {
  /** Answer-local key from the model's inline marker and matching ledger row. */
  citeId?: string
  /** The quote is present more than once on its page. */
  ambiguous?: boolean
  page: number
  quote: string
  verified: boolean
  corrected: boolean
  /** Target document id when citing across multi-file sessions. */
  fileId?: string
  /** Short manifest key such as `D1`, `D2` in multi-file sessions. */
  docKey?: string
}

export interface TokenUsage {
  inputTokens?: number
  outputTokens?: number
  cachedInputTokens?: number
  reasoningTokens?: number
}

export interface ContextReceipt {
  mode: 'selection' | 'page' | 'full' | 'retrieved'
  contextWindow: number
  estimatedInputTokens: number
  sourceTokens: number
  historyTokens: number
  systemTokens: number
  fileCount: number
  noteCount: number
  annotationCount: number
  pagesIncluded: number
  pagesTotal: number
  historyMessages: number
  historyDropped: number
  hasSummary: boolean
  prefixCached: boolean
  toolsEnabled: boolean
  toolsRecommended: boolean
  webSearchEnabled?: boolean
  utilization: number
}

export interface WebSource {
  title: string
  url: string
  snippet?: string
  siteName?: string
}

export interface ToolTraceItem {
  tool: string
  label: string
  summary?: string
  status: 'running' | 'done' | 'error'
}

export interface DocManifestEntry {
  docKey: string
  fileId: string
  fileName: string
  /** Revision of this source at question time, including secondary documents. */
  hash?: string
}

export type MessageStatus = 'streaming' | 'done' | 'stopped' | 'error'

export interface ChatMessage {
  /** Set only for an explicit question from this annotation. */
  originAnnotationId?: string
  /** Explicit user turn paired with this answer, not inferred by proximity. */
  questionMessageId?: string
  id: string
  role: 'user' | 'assistant'
  content: string
  createdAt: number
  sessionId: string
  citations?: Citation[]
  status?: MessageStatus
  providerName?: string
  model?: string
  contextLabel?: string
  fileId?: string
  page?: number
  error?: string
  /** True when the request carried a rendered page image. */
  withImage?: boolean
  /** Real provider token usage reported at the end of the turn. */
  usage?: TokenUsage
  /** Context assembly receipt for transparency in the context popover. */
  contextReceipt?: ContextReceipt
  /** Snapshot of this turn. Never store image bytes in chat history. */
  evidence?: {
    hash: string
    text?: string
    truncated?: boolean
    region?: boolean
    /** The model also claimed a text excerpt, even if the quote failed verification. */
    hasTextLedger?: boolean
    regionDraft?: Extract<import('./shared/contracts/reader').SelectionDraft, { kind: 'region' }>
    rects?: Rect[]
    annotations?: string
    pages?: { fileId: string; name: string; pages: number[] }[]
    notes?: string[]
  }
  /** Multi-file manifest snapshot used to resolve `[[D2:p12]]` citations. */
  docRegistry?: DocManifestEntry[]
  /** Read-only study tool invocations performed while answering. */
  toolTrace?: ToolTraceItem[]
  /** Optional chain-of-thought text returned by reasoning models (collapsed by default). */
  reasoning?: string
  /** Wall-clock milliseconds spent in the reasoning phase before answer text began. */
  reasoningMs?: number
  /** Explicit reasoning effort applied to this turn, when not 'auto'. */
  reasoningEffort?: ReasoningEffort
  /** Web pages consulted while answering. */
  webSources?: WebSource[]
  cardProgress?: import('./lib/learningCards').LearningProgress
  smartUiDisabled?: boolean
}

// ─── provider configuration ────────────────────────────────────────────────

export type Protocol = 'openai-chat' | 'openai-responses' | 'anthropic-messages' | 'google-generate-content' | 'demo'

export type AuthMethod = 'api-key' | 'oauth' | 'external-cli' | 'none'

/** Local clients whose credential store we can import from. */
export type CredentialSource = 'codex'

export type InputModality = 'text' | 'image'

/** Capabilities the chat pipeline can actually act on today. */
export type ModelCapability = 'tools' | 'reasoning' | 'web-search'

export interface EndpointPreset {
  id: string
  label: string
  baseUrl: string
  protocol?: Protocol
  /** Matching provider key inside the remote models.dev catalog. */
  modelsDevId?: string
  /** Optional guidance shown under the API Key field for this endpoint. */
  keyHint?: string
}

export interface RemoteCatalogModel {
  id: string
  name: string
  contextWindow?: number
  input: InputModality[]
  capabilities: ModelCapability[]
  releaseDate?: string
}

export interface RemoteCatalogMeta {
  name: string
  contextWindow?: number
  input: InputModality[]
  capabilities: ModelCapability[]
  releaseDate?: string
}

export interface RemoteCatalogSnapshot {
  version: number
  source: string
  fetchedAt: number
  providers: Record<string, RemoteCatalogModel[]>
  byNormId: Record<string, RemoteCatalogMeta>
}

export interface ModelPreset {
  id: string
  name: string
  /** Wire id when it differs from the catalog id. */
  apiModelId?: string
  /** Some catalogs mix protocols inside one provider (e.g. OpenCode Go). */
  protocol?: Protocol
  contextWindow?: number
  input?: InputModality[]
  capabilities?: ModelCapability[]
}

/** OAuth endpoints for a provider that publishes an official app flow. */
export interface OAuthPreset {
  authorizationEndpoint: string
  tokenEndpoint: string
  revokeEndpoint?: string
  scopes: string[]
  /** Shipped public client id; empty means the user supplies their own. */
  clientId?: string
  /** Fixed local loopback port required by the OAuth provider (e.g. 1455 for OpenAI Codex). */
  redirectPort?: number
  /** Callback pathname on the local loopback server (default: '/callback'). */
  redirectPath?: string
  /** Some providers still require the app secret at the token endpoint. */
  clientSecretRequired?: boolean
  extraAuthParams?: Record<string, string>
}

export interface ProviderPreset {
  id: string
  name: string
  protocol: Protocol
  baseUrl: string
  /** Sidebar section: 国内直连 / 海外直连 / 订阅通道 / 聚合/套餐 / 本地. */
  group?: string
  auth: AuthMethod[]
  oauth?: OAuthPreset
  /** CLI credential stores this connection may import from. */
  sources?: CredentialSource[]
  /** Optional alternate endpoints (e.g. standard API vs Coding Plan) inside the same card. */
  endpoints?: EndpointPreset[]
  /** Matching provider key inside the remote models.dev catalog. */
  modelsDevId?: string
  /** Where the model list comes from; registry-only providers skip the network. */
  modelList?: 'api' | 'registry'
  models: ModelPreset[]
}

/** One configured provider instance. */
export interface ProviderConnection {
  id: string
  presetId: string
  name: string
  protocol: Protocol
  baseUrl: string
  /** Active endpoint id when the preset offers route switching (default: 'standard'). */
  endpointId?: string
  authMethod: AuthMethod
  oauthClientId?: string
  /** Google Cloud project used for OAuth quota (`x-goog-user-project`). */
  oauthProjectId?: string
  enabledModelIds: string[]
  defaultModelId?: string
  /** Credential state reported by the main process, never the secret itself. */
  hasKey?: boolean
  environmentKeyUrl?: string
  /** Per-endpoint key presence reported by the main process (non-persisted). */
  endpointKeys?: Record<string, boolean>
  hasOAuth?: boolean
  hasOAuthClient?: boolean
  oauthAccount?: string
  oauthExpiresAt?: number
  hasSubscription?: boolean
  subscriptionAccount?: string
  subscriptionExpiresAt?: number
  /** Models returned by the provider's list endpoint, merged with the catalog. */
  models?: ModelDescriptor[]
  modelsFetchedAt?: number
}

export interface ModelDescriptor {
  connectionId: string
  modelId: string
  apiModelId?: string
  displayName: string
  /** Per-model protocol when the provider mixes endpoints. */
  protocol?: Protocol
  contextWindow?: number
  input: InputModality[]
  capabilities: ModelCapability[]
  provenance: 'preset' | 'discovered' | 'user'
}

export interface ActiveModel {
  connectionId: string
  modelId: string
}

/** What the main process needs to run one request. */
export interface ModelRoute {
  connectionId: string
  endpointId?: string
  modelId: string
  protocol: Protocol
  baseUrl: string
  authMethod: AuthMethod
  /** Quota project for Google OAuth requests. */
  projectId?: string
}

// ─── requests ──────────────────────────────────────────────────────────────

export type MessagePart =
  | { type: 'text'; text: string }
  | { type: 'image'; mediaType: string; data: string }

export interface AIMessage {
  role: 'user' | 'assistant'
  content: string | MessagePart[]
  /** Hint for providers supporting explicit prompt-cache breakpoints (e.g. Anthropic). */
  cacheControl?: 'ephemeral'
}

export interface ToolScopeDoc {
  docKey: string
  fileId: string
  name: string
  pageCount: number
}

export interface ToolScopeNote {
  id: string
  title: string
  body: string
}

export interface ToolScope {
  docs: ToolScopeDoc[]
  notes: ToolScopeNote[]
}

export type ReasoningEffort = 'auto' | 'low' | 'medium' | 'high'

export interface AIPayload {
  route: ModelRoute
  system: string
  messages: AIMessage[]
  demoText?: string
  /** Hint to attach ephemeral cache control on the system prompt when supported. */
  cacheSystem?: boolean
  /** Enable read-only local study tools for this turn. */
  enableTools?: boolean
  /** Explicit whitelist of session materials readable by study tools in main. */
  toolScope?: ToolScope
  /** Enable web search tools for this turn. */
  enableWebSearch?: boolean
  /** Optional reasoning depth override for reasoning-capable models. */
  reasoningEffort?: ReasoningEffort
}

export interface TestPayload {
  route: ModelRoute
  apiKey?: string
}

export interface ListModelsPayload {
  connectionId: string
  endpointId?: string
  protocol: Protocol
  baseUrl: string
  authMethod: AuthMethod
  projectId?: string
  apiKey?: string
}

export interface RemoteModel {
  id: string
  name?: string
}

export interface OAuthBeginPayload {
  connectionId: string
  oauth: OAuthPreset
  clientId?: string
  clientSecret?: string
}

export interface ProviderAuthState {
  hasKey: boolean
  environmentKeyUrl?: string
  endpointKeys?: Record<string, boolean>
  hasOAuth: boolean
  hasOAuthClient: boolean
  oauthAccount?: string
  oauthExpiresAt?: number
  hasSubscription: boolean
  subscriptionAccount?: string
  subscriptionExpiresAt?: number
}

export interface SourceDetection {
  found: boolean
  account?: string
  expiresAt?: number
}

// ─── note rewrite ──────────────────────────────────────────────────────────

export interface RewriteTarget {
  noteId: string
  mode: 'wysiwyg' | 'source'
  bodySnapshot: string
  start: number
  end: number
  original: string
}

export interface RewriteState extends RewriteTarget {
  reqId: string
  text: string
  status: 'streaming' | 'done' | 'error'
  error?: string
}

export type ContextScope = 'selection' | 'page' | 'file'

export interface SessionScrollState {
  scrollTop: number
  /** First visible message id inside the viewport for reflow-resilient restoration. */
  anchorMessageId?: string
  /** Offset from container top to anchor element top (px). */
  anchorOffset?: number
  /** True when the reader was parked near the bottom of the thread. */
  atBottom: boolean
}

export interface WorkspaceState {
  tabs: string[]
  activeTab: string | null
  pages: Record<string, number>
  zoom: number
  activeNoteId: string | null
  contextScope: ContextScope
  readerPanel: 'doc' | 'ann'
  /** Send a rendered page image along with the text when the model accepts it. */
  attachPageImage: boolean
  /** Automatically compact earlier session messages in background when over history budget (default false). */
  autoCompact?: boolean
  /** Allow read-only autonomous page search/reading when full/multi-file sources exceed budget (default true). */
  enableStudyTools?: boolean
  /** Allow AI to search the web when needed. */
  enableWebSearch?: boolean
  /** Allow AI answers to render structured interactive learning cards inline. */
  enableSmartUi?: boolean
  /** Reasoning effort preference for reasoning-capable models. */
  reasoningEffort?: ReasoningEffort
  /** null while composing a new session; set once the first message is sent. */
  activeSessionId: string | null
  /** Last browsed scroll position per chat session, persisted across view switches and restarts. */
  sessionScrolls?: Record<string, SessionScrollState>
  // >>> integration:note-capture-editing
  /** Recent note tabs, least recently used first; capped at five. */
  noteTabs?: string[]
  // <<< integration:note-capture-editing
}

// >>> integration:note-capture-editing
/** Soft-deleted note; kept so deletion stays recoverable. */
export interface TrashedNote extends Note {
  deletedAt: number
}
// <<< integration:note-capture-editing

export interface PersistedState {
  files: FileRec[]
  fileTrash: Array<FileRec & { deletedAt: number }>
  notes: Note[]
  courses: Course[]
  sessions: Session[]
  // >>> integration:course-reading-annotation
  /** Anchor-backed annotations (shared/contracts/reader.ts). */
  annotations: ReaderAnnotation[]
  /** Raw pre-migration records, retained for recovery and idempotent retries. */
  legacyAnnotations?: LegacyAnnotationRecord[]
  /** Per-resource reading position and display options. */
  readingStates?: Record<string, ReadingState>
  // <<< integration:course-reading-annotation
  messages: ChatMessage[]
  // >>> integration:note-capture-editing
  /** Structural block map per note; see notes/contracts.ts NoteBlock. */
  noteBlocks: Record<string, NoteBlock[]>
  /** Last writing position per note; the target for external captures. */
  notePositions: Record<string, WritingPosition>
  /** Recoverable note trash; deleting a note never drops its content. */
  noteTrash: TrashedNote[]
  // <<< integration:note-capture-editing
  /** Unified content identity; see shared/contracts/content.ts. */
  resources: Record<string, Resource>
  /** Persisted positions referenced by annotations and links. */
  anchors: Record<string, Anchor>
  /** Explicit relations only; never inferred from similarity. */
  links: Record<string, ContentLink>
  /** Saved Study Studio quizzes and interactive mind maps. */
  quizzes?: QuizSet[]
  mindMaps?: MindMapArtifact[]
  connections: ProviderConnection[]
  activeModel: ActiveModel
  workspace: WorkspaceState
  librarySort?: LibrarySort
  libraryFileOrder?: string[]
}

export interface AIEvent {
  type: 'delta' | 'reasoning' | 'done' | 'error' | 'tool'
  reqId: string
  phase?: 'start'
  delta?: string
  text?: string
  reasoning?: string
  reasoningMs?: number
  message?: string
  stopped?: boolean
  usage?: TokenUsage
  webSources?: WebSource[]
  toolEvent?: {
    phase: 'start' | 'finish' | 'error'
    tool: string
    label: string
    summary?: string
  }
}

export type EditCommand = 'copy' | 'cut' | 'paste' | 'selectAll'
export type EditMenuRequest = { id: number; x: number; y: number; commands: EditCommand[] }
export type SaveDecision = 'retry' | 'cancel' | 'discard'

export interface NoteImportFilePayload {
  filePath: string
  fileName: string
  content: string
}

export interface NoteMarkdownExportEntry {
  baseName: string
  subdir?: string
  markdown: string
  assetPlaceholder: string
  assets: Array<{ assetId: string; fileName: string }>
}

export type NoteMarkdownExportRequest =
  | { mode: 'single'; filePath: string; entry: NoteMarkdownExportEntry }
  | { mode: 'batch'; dirPath: string; entries: NoteMarkdownExportEntry[] }

export type NotePdfSegment =
  | { kind: 'html'; html: string }
  | { kind: 'card'; spec: import('./lib/intelligentUi').IntelligentUiBlock; progress?: import('./lib/learningCards').CardProgress }

export interface NotePdfExportEntry {
  baseName: string
  subdir?: string
  title: string
  courseName: string
  dateLabel: string
  segments: NotePdfSegment[]
}

export type NotePdfExportRequest =
  | { mode: 'single'; filePath: string; entry: NotePdfExportEntry }
  | { mode: 'batch'; dirPath: string; entries: NotePdfExportEntry[] }

export interface NoteExportResult {
  ok: boolean
  canceled?: boolean
  count: number
  targetPath?: string
  files: string[]
  missingAssets: number
}

export interface NoteExportProgress {
  current: number
  total: number
  title: string
}

export interface PrintBridge {
  onRender(cb: (payload: {
    jobId: string
    title: string
    courseName: string
    dateLabel: string
    segments: NotePdfSegment[]
  }) => void): () => void
  notifyBooted(): void
  notifyReady(jobId: string): void
  notifyError(jobId: string, message: string): void
}

export interface FolderScanResult {
  folderPath: string
  folderName: string
  files: string[]
  skipped: number
  truncated: boolean
}

export interface ExpandedImportPaths {
  files: string[]
  skipped: number
  truncated: boolean
  hasFolders: boolean
}

export interface Bridge {
  getState(): Promise<{ state: PersistedState | null; auth: Record<string, ProviderAuthState>; version: string }>
  restoreBackup(): Promise<void>
  showDataFolder(): Promise<string>
  saveState(state: PersistedState, purgedFileIds?: string[]): Promise<void>
  pickFiles(): Promise<string[]>
  pickFolder(): Promise<string | null>
  scanFolder(dirPath: string): Promise<FolderScanResult>
  expandImportPaths(paths: string[]): Promise<ExpandedImportPaths>
  probe(path: string): Promise<{ path: string; name: string; ext: string; size: number; mtime: number; hash: string }>
  readBytes(path: string): Promise<Uint8Array>
  readText(path: string): Promise<string>
  missing(paths: string[]): Promise<Record<string, boolean>>
  reveal(path: string): Promise<void>
  saveText(fileId: string, pages: string[]): Promise<void>
  getText(fileId: string): Promise<string[] | null>
  officeConverters(forceRefresh?: boolean): Promise<OfficeConverterStatus>
  officeRuntimeState(): Promise<OfficeRuntimeProgress>
  installOfficeRuntime(): Promise<OfficeRuntimeProgress>
  cancelInstallOfficeRuntime(): Promise<boolean>
  onOfficeRuntimeProgress(cb: (progress: OfficeRuntimeProgress) => void): () => void
  convertToPdf(filePath: string, sourceHash: string): Promise<OfficeConvertResult>
  readDocAsset(docPath: string, relPath: string): Promise<{ bytes: Uint8Array; mime: string } | null>
  saveNoteImage(bytes: Uint8Array, mime: string): Promise<{ assetId: string; url: string }>
  readNoteImage(assetId: string): Promise<{ bytes: Uint8Array; mime: string } | null>
  pickNoteImage(): Promise<{ assetId: string; url: string } | null>
  pickImportNotes(): Promise<string[]>
  readImportNoteFile(filePath: string): Promise<NoteImportFilePayload>
  importNoteLocalImage(docPath: string, relPath: string): Promise<{ assetId: string; url: string } | null>
  pickNoteExportFile(options: { defaultName: string; format: 'markdown' | 'pdf' }): Promise<string | null>
  pickNoteExportDir(): Promise<string | null>
  exportNotesMarkdown(request: NoteMarkdownExportRequest): Promise<NoteExportResult>
  exportNotesPdf(request: NotePdfExportRequest): Promise<NoteExportResult>
  cancelExportNotesPdf(): Promise<boolean>
  onNoteExportProgress(cb: (progress: NoteExportProgress) => void): () => void
  setKey(id: string, key: string, endpointId?: string): Promise<void>
  clearKey(id: string, endpointId?: string): Promise<void>
  setOAuthClient(id: string, secret: string): Promise<void>
  authState(): Promise<Record<string, ProviderAuthState>>
  getModelCatalog(): Promise<RemoteCatalogSnapshot | null>
  refreshModelCatalog(): Promise<{ ok: boolean; catalog: RemoteCatalogSnapshot | null; message?: string }>
  onModelCatalog(cb: (catalog: RemoteCatalogSnapshot) => void): () => void
  testProvider(payload: TestPayload): Promise<{ ok: boolean; message: string }>
  listModels(payload: ListModelsPayload): Promise<{ ok: boolean; models: RemoteModel[]; message: string }>
  oauthBegin(payload: OAuthBeginPayload): Promise<{ ok: boolean; message: string }>
  oauthSignout(id: string): Promise<void>
  subscriptionDetect(sources: CredentialSource[]): Promise<Record<string, SourceDetection>>
  subscriptionImport(id: string, source: CredentialSource): Promise<{ ok: boolean; message: string }>
  subscriptionSignout(id: string): Promise<void>
  subscriptionRefresh(id: string): Promise<{ ok: boolean; message: string }>
  startAI(reqId: string, payload: AIPayload): Promise<boolean>
  cancelAI(reqId: string): Promise<void>
  onAI(cb: (event: AIEvent) => void): () => void
  onFlush(cb: () => Promise<boolean>): () => void
  onEditMenu(cb: (menu: EditMenuRequest) => void): () => void
  chooseEdit(id: number, command: EditCommand | null): void
  onInterruptPrompt(cb: (id: number | null) => void): () => void
  resolveInterruptPrompt(id: number, choice: 'cancel' | 'exit'): void
  onSaveFailure(cb: (id: number | null) => void): () => void
  resolveSaveFailure(id: number, choice: SaveDecision): void
  pathForFile(file: File): string
}

declare global {
  interface Window {
    cs: Bridge
    csPrint?: PrintBridge
  }
}
