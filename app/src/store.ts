import { create } from 'zustand'
import { createStateSaver, type SaveStatus } from './lib/stateSaver'
import { matchesRewriteTarget } from './notes/rewrite'
import type {
  ActiveModel, AIEvent, AIMessage, ChatMessage, Course, CourseFileSort, CourseItemSort, CredentialSource, FileKind, FileRec,
  LibrarySort, Note, NoteRef, OfficeConverterStatus, OfficeRuntimeProgress, PersistedState, ProviderAuthState, ProviderConnection, ReasoningEffort, Rect, RewriteState, Session,
  RewriteTarget, SessionScrollState, SourceDetection, ToolScope, WorkspaceState
} from './types'
// >>> integration:course-reading-annotation
import type {
  Annotation as ReaderAnnotation,
  AnnotationStyle,
  ReadingState,
  SelectionDraft
} from './shared/contracts/reader'
import { createAnnotationService, type AnnotationPort, type ReaderAnnotationService } from './reader/annotationService'
import { createAsksAboutLink } from './reader/links'
import { migrateStoredAnnotations } from './reader/migrate'
import type { LegacyAnnotationRecord, LegacyFileMeta } from './reader/migrate'
import { createReadingState, patchReadingState } from './reader/readingState'
import type { ReadingStatePatch } from './reader/readingState'
// <<< integration:course-reading-annotation
import {
  DEFAULT_ACTIVE_MODEL, DEFAULT_CONNECTIONS,
  activeRoute, adoptSaved, authReady, mergeDiscovered, presetOf,
  reconcileEnabled, routeOf, setRemoteCatalog, supportsImage, supportsReasoning, supportsTools
} from './lib/providers'
import { endpointOf, hotPresetModels } from './lib/catalog'
import { extractPageTexts, dropPdf, loadPdf, renderPageImage, type PageImage } from './lib/pdf'
import { checkRegionFile } from './region/source'
import { readerCapture } from './notes/readerCapture'
import { regionInput, saveRegionImage } from './region/region'
import { cropBounds } from './region/bounds'
import { isOfficeDocument, isPdfMode } from './lib/office'
import { hasAnswerBody, locateQuote, parseAnswerMulti, stripCiteLines } from './lib/verify'
import { demoAnswer } from './lib/demoAnswer'
import { assembleContext, buildCompactionPrompt, completedHistory, questionTarget, type PageAnnotationInput } from './lib/contextEngine'
import { flattenMessageUiToMarkdown, prepareMessageUiForNote } from './lib/intelligentUi'
import { recoverInterruptedAnswers } from './lib/interruptedAnswers'
import type { CardPolicy } from './lib/cardPolicy'
import { withSortingDemo } from './lib/algorithmRequest'
import type { CardProgress } from './lib/learningCards'
import { uid } from './lib/format'
import type {
  AnchorService, LinkService, NavigationService, Resource, ResourceRef, ResourceRegistry,
  StateTransactionService
} from './shared/contracts/content'
import {
  createAnchorService, createLinkService, createNavigationService, createResourceRegistry,
  createTransactionService, draftOf, type SharedDataPort
} from './shared/services'
// >>> integration:note-capture-editing
import { noteSessions } from './notes/session'
import { createNoteInsertService, type NoteDocumentCommit } from './notes/insertService'
import { ensureNoteState } from './notes/migrate'
import { migrateCourseState } from './courses/migrate'
import { suggestCover } from './courses/covers'
import { withExistingCourse } from './courses/classification'
import { restoreTrashedFile, trashFile } from './courses/fileTrash'
import { planTrashPurge, type TrashEntry, type TrashKind } from './courses/purgeTrash'
import { closeDocumentTab, questionBlockReason, sessionForFile } from './courses/documentTabs'
import { normalizeSessionTitle } from './courses/sessionTitle'
import { clearSentDraft, currentDraft, editDraft, type QuestionDraft, type QuestionDrafts } from './courses/questionDrafts'
import { reconcileBlocks, revisionOf } from './notes/blocks'
import {
  buildAnswerCaptureMarkdown, capturePlacement, captureTargetNoteId
} from './notes/capture'
import { useNoteUi } from './notes/ui'
import { answerSources } from './notes/answerSources'
import { cardAnswerRevision } from './index/units'
import { closeNoteTab, openNoteTab, restoreNoteTabs } from './notes/tabs'
import type {
  InsertCaptureCommand, InsertCaptureResult, NoteBlock, NoteSourceCandidate, WritingPosition
} from './notes/contracts'
import type { MindMapArtifact, QuizQuestion, QuizSet } from './studio/types'
import { handleStudioEvent, type StudioRequest } from './studio/stream'
// <<< integration:note-capture-editing

export type View = 'home' | 'courses' | 'course' | 'workspace' | 'library' | 'notes'

interface ListFilter {
  query: string
  course: string
}

interface LibraryView extends ListFilter {
  layout: 'grid' | 'list'
  type: 'all' | FileKind
  favoritesOnly: boolean
  sort: LibrarySort
  selectedId: string | null
}

function initialLibrary (course = 'all', sort: LibrarySort = 'name'): LibraryView {
  return { layout: 'grid', query: '', type: 'all', course, favoritesOnly: false, sort, selectedId: null }
}

/** Extracted page text lives outside React state: it can be megabytes. */
export const textCache = new Map<string, string[]>()

interface ToastAction { label: string; onClick: () => void }
interface Toast { id: string; text: string; tone: 'info' | 'error'; action?: ToastAction }

interface Store extends PersistedState {
  hydrated: boolean
  firstLaunch: boolean
  view: View
  library: LibraryView
  updateLibrary: (patch: Partial<LibraryView>) => void
  noteFilter: ListFilter
  updateNoteFilter: (patch: Partial<ListFilter>) => void
  officeConverters: OfficeConverterStatus | null
  officeRuntime: OfficeRuntimeProgress | null
  officeNeedsRuntime: Record<string, boolean>
  convertingFiles: Record<string, boolean>
  /** Course shown by the course detail view; null is 未归类. */
  courseId: string | null
  unfiledOrigin: 'home' | 'workspace' | 'courses'
  saveStatus: SaveStatus
  flushState: () => Promise<boolean>
  selection: {
    fileId: string
    page: number
    text: string
    // >>> integration:course-reading-annotation
    /** In-memory selector for the pending selection; cleared on send/cancel. */
    draft?: SelectionDraft
    pageContext?: 'point' | 'whole'
    sessionId?: string | null
    // <<< integration:course-reading-annotation
  } | null
  focusQuote: { fileId: string; page: number; quote: string; nonce: number; rects?: Rect[] } | null
  toasts: Toast[]
  streaming: { reqId: string; messageId: string; sessionId: string; cards?: CardPolicy } | null
  composerFocus: number
  /** Unsent text lives for this app run only and is excluded from snapshot(). */
  questionDrafts: QuestionDrafts
  setQuestionDraft: (text: string) => void
  settingsOpen: boolean
  settingsConnection: string | null
  rewrite: RewriteState | null
  /** Shared content services; see shared/services/. */
  resourceRegistry: ResourceRegistry
  anchorService: AnchorService
  linkService: LinkService
  navigation: NavigationService
  transactions: StateTransactionService
  // >>> integration:course-reading-annotation
  annotationService: ReaderAnnotationService
  // <<< integration:course-reading-annotation

  hydrate: () => Promise<void>
  openSettings: (connectionId?: string) => void
  closeSettings: () => void
  importDialog: (courseId?: string | null) => Promise<void>
  importFolderDialog: (courseId?: string | null) => Promise<void>
  importFolderPath: (dirPath: string, courseId?: string | null) => Promise<void>
  setView: (view: View, initialLibraryFilter?: 'all' | 'unfiled') => void
  restoreNavigation: (target: Pick<Store, 'view' | 'courseId' | 'workspace' | 'library' | 'noteFilter'>, page?: number) => void
  notify: (text: string, tone?: 'info' | 'error', action?: ToastAction) => void
  dismissToast: (id: string) => void

  openCourse: (id: string | null) => void
  createCourse: (name: string, term?: string) => string
  updateCourse: (id: string, patch: Partial<Pick<Course, 'name' | 'term' | 'coverId' | 'color'>>) => void
  setCourseFileSort: (id: string, sort: CourseFileSort) => void
  reorderCourseFiles: (id: string, order: string[]) => void
  setCourseSessionSort: (id: string, sort: CourseItemSort) => void
  reorderCourseSessions: (id: string, order: string[]) => void
  setCourseNoteSort: (id: string, sort: CourseItemSort) => void
  reorderCourseNotes: (id: string, order: string[]) => void
  reorderLibraryFiles: (order: string[]) => void
  archiveCourse: (id: string) => void
  restoreCourse: (id: string) => void
  deleteCourse: (id: string) => void
  setFileCourse: (fileId: string, courseId: string | null) => void
  setSessionCourse: (sessionId: string, courseId: string | null) => void
  setNoteCourse: (noteId: string, courseId: string | null) => void
  newSession: () => void
  selectSession: (id: string, keepReading?: boolean) => Promise<void>
  renameSession: (id: string, title: string) => void
  toggleSessionPin: (id: string) => void
  archiveSession: (id: string) => void
  restoreSession: (id: string) => void
  deleteSession: (id: string) => void
  setSessionScroll: (sessionId: string, scroll: SessionScrollState, immediate?: boolean) => void
  getSessionScroll: (sessionId: string) => SessionScrollState | undefined

  importPaths: (paths: string[], courseId?: string | null, options?: { openFirst?: boolean; skipped?: number; truncated?: boolean }) => Promise<void>
  refreshFileAvailability: (id: string) => Promise<void>
  prepareFile: (id: string) => Promise<{ resourceId: string | null } | null>
  openFile: (id: string, beforeActivate?: () => boolean) => Promise<void>
  openFromLibrary: (id: string) => Promise<void>
  closeTab: (id: string) => void
  setPage: (fileId: string, page: number) => void
  setZoom: (zoom: number) => void
  setReaderPanel: (panel: 'doc' | 'ann') => void
  detectOfficeConverters: (forceRefresh?: boolean) => Promise<OfficeConverterStatus>
  refreshOfficeRuntimeState: () => Promise<OfficeRuntimeProgress | null>
  installOfficeRuntime: (autoConvertFileId?: string) => Promise<OfficeRuntimeProgress | null>
  cancelInstallOfficeRuntime: () => Promise<void>
  convertFileToPdf: (fileId: string) => Promise<boolean>
  setContextScope: (scope: WorkspaceState['contextScope']) => void
  toggleFavorite: (id: string) => void
  removeFile: (id: string) => void
  restoreFile: (id: string) => Promise<boolean>
  purgeTrash: (kind: TrashKind, entries: TrashEntry[]) => Promise<void>
  revealFile: (id: string) => void

  setSelection: (selection: Store['selection']) => void
  focusOn: (fileId: string, page: number, quote: string, rects?: Rect[]) => void
  addAnnotation: (fileId: string, page: number, rects: Rect[], text: string) => void
  removeAnnotation: (id: string) => Promise<void>
  // >>> integration:course-reading-annotation
  createAnnotation: (
    selection: SelectionDraft,
    kind: ReaderAnnotation['kind'],
    style: AnnotationStyle,
    body?: string
  ) => Promise<ReaderAnnotation | null>
  updateAnnotation: (
    annotationId: string,
    changes: { style?: AnnotationStyle; body?: string }
  ) => Promise<void>
  undoAnnotation: (resourceId: string) => Promise<boolean>
  /** Ensure (kind:'document', sourceId:fileId) exists; returns its Resource.id. */
  ensureFileResource: (fileId: string) => Promise<string | null>
  setReadingState: (resourceId: string, patch: ReadingStatePatch) => void
  // <<< integration:course-reading-annotation

  createNote: (title: string, courseId: string | null, origin?: Note['origin']) => string
  importNotes: (items: Array<{ title: string; body: string; courseId: string | null }>) => string[]
  selectNote: (id: string) => void
  updateNote: (id: string, patch: Partial<Pick<Note, 'title' | 'body'>>) => void
  renameNote: (id: string, title: string) => void
  toggleNotePin: (id: string) => void
  deleteNote: (id: string) => void
  insertToNote: (noteId: string, markdown: string, refs?: Omit<NoteRef, 'id' | 'createdAt'>[]) => string
  insertSelectionToNote: () => void
  insertAnswerToNote: (messageId: string, targetId: string) => void
  // >>> integration:note-capture-editing
  /** Single insert command for reader captures, AI drafts and in-note sources. */
  insertCapture: (command: InsertCaptureCommand) => Promise<InsertCaptureResult>
  undoInsert: (operationId: string) => Promise<boolean>
  undoNoteEdit: (noteId: string) => Promise<void>
  redoNoteEdit: (noteId: string) => void
  saveNotePosition: (noteId: string, position: WritingPosition, blocks: NoteBlock[]) => void
  ensureResource: (ref: ResourceRef & { title?: string }) => Promise<Resource>
  closeNoteTab: (id: string) => void
  restoreNote: (id: string) => void
  restoreLastDeleted: () => void
  createNoteLink: (fromNoteId: string, toNoteId: string) => Promise<{ linkId: string; label: string }>
  createMessageLink: (fromNoteId: string, sessionId: string, messageId: string, quote: string) => Promise<{ linkId: string; label: string }>
  setSessionScope: (sessionId: string, fileIds: string[]) => void
  setSessionNoteScope: (sessionId: string, noteIds: string[]) => void
  setSessionIncludeAnnotations: (sessionId: string, value: boolean) => void
  compactingSessionId: string | null
  compactSession: (sessionId: string, opts?: { silent?: boolean }) => Promise<boolean>
  clearSessionSummary: (sessionId: string) => void
  resetSessionContext: (sessionId: string, afterMessageId?: string | null) => void
  setAutoCompact: (value: boolean) => void
  setEnableStudyTools: (value: boolean) => void
  setEnableWebSearch: (value: boolean) => void
  saveCardProgress: (id: string, ordinal: number, progress: CardProgress) => void
  saveNoteCardProgress: (noteId: string, key: string, progress: CardProgress) => void
  setEnableSmartUi: (value: boolean) => void
  setReasoningEffort: (value: ReasoningEffort) => void
  // Study Studio
  quizzes: QuizSet[]
  mindMaps: MindMapArtifact[]
  runStudioAI: (system: string, prompt: string) => Promise<string>
  runStudioChat: (
    system: string,
    messages: Array<{ role: 'user' | 'assistant'; content: string }>,
    onDelta?: (delta: string) => void
  ) => { reqId: string; promise: Promise<string> }
  cancelStudioAI: (reqId: string) => void
  saveQuiz: (quiz: QuizSet) => void
  setStudioCourse: (kind: 'quiz' | 'mindmap', id: string, courseId: string | null) => void
  updateQuizQuestion: (quizId: string, questionId: string, patch: Partial<QuizQuestion>) => void
  deleteQuiz: (quizId: string) => void
  saveMindMap: (map: MindMapArtifact) => void
  deleteMindMap: (mapId: string) => void
  // <<< integration:note-capture-editing

  catalogVersion: number
  remoteCatalogFetchedAt: number | null
  refreshingModels: boolean
  setActiveModel: (connectionId: string, modelId: string) => void
  updateConnection: (id: string, patch: Partial<ProviderConnection>) => void
  setConnectionEndpoint: (id: string, endpointId: string) => void
  toggleModel: (connectionId: string, modelId: string, enabled: boolean) => void
  addModel: (connectionId: string, modelId: string) => void
  setDefaultModel: (connectionId: string, modelId: string) => void
  saveKey: (id: string, key: string) => Promise<void>
  clearKey: (id: string) => Promise<void>
  setAuthMethod: (id: string, method: ProviderConnection['authMethod']) => void
  refreshAuth: () => Promise<void>
  setOAuthClientSecret: (id: string, secret: string) => Promise<void>
  beginOAuth: (id: string) => Promise<void>
  signOut: (id: string) => Promise<void>
  detectSources: (sources: CredentialSource[]) => Promise<Record<string, SourceDetection>>
  importSource: (id: string, source: CredentialSource) => Promise<{ ok: boolean; message: string }>
  refreshSubscription: (id: string) => Promise<void>
  refreshRemoteCatalog: (quiet?: boolean) => Promise<void>
  refreshModels: (id: string, quiet?: boolean) => Promise<void>
  refreshStaleModels: (targetId?: string) => Promise<void>
  refreshAllReadyModels: () => Promise<void>
  setAttachPageImage: (value: boolean) => void

  startRewrite: (target: RewriteTarget, instruction: string) => Promise<void>
  cancelRewrite: () => void

  sendQuestion: (question: string, draft?: QuestionDraft) => Promise<true | void>
  retryQuestion: (messageId: string) => void
  stopAnswer: (reqId: string) => void
  handleAIEvent: (event: AIEvent) => void
  focusComposer: () => void
  // >>> integration:unified-content-index
  /** Search hit target: the AI pane scrolls this message into view. */
  messageFocus: { messageId: string; nonce: number } | null
  focusMessage: (messageId: string) => void
  // <<< integration:unified-content-index
}

function kindOf (ext: string): FileKind {
  if (ext === 'pdf') return 'pdf'
  if (ext === 'docx') return 'docx'
  if (ext === 'pptx') return 'pptx'
  if (ext === 'md' || ext === 'markdown' || ext === 'txt') return 'md'
  if (['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext)) return 'image'
  return 'other'
}

// >>> integration:note-capture-editing
/** Note document staged by an insert command and committed by the shared port write. */
let pendingNoteDocument: NoteDocumentCommit | null = null

function stageNoteDocument (doc: NoteDocumentCommit | null): void {
  pendingNoteDocument = doc
}
// <<< integration:note-capture-editing

function starterNote (): Note {
  const now = Date.now()
  return {
    id: uid(),
    title: '开始记录',
    body: '## 怎么用\n\n- 在资料库导入 PDF，选中正文可以直接向 AI 提问。\n- 回答里的「第 8 页」可以点开，回到原文。\n- 选中内容点「加入笔记」，会在这里生成一条能回溯的引用。\n',
    refs: [],
    createdAt: now,
    updatedAt: now
  }
}

function snapshot (state: Store): PersistedState {
  return {
    files: state.files,
    fileTrash: state.fileTrash,
    notes: state.notes,
    courses: state.courses,
    sessions: state.sessions,
    annotations: state.annotations,
    // >>> integration:course-reading-annotation
    legacyAnnotations: state.legacyAnnotations,
    readingStates: state.readingStates,
    // <<< integration:course-reading-annotation
    messages: state.messages,
    // >>> integration:note-capture-editing
    noteBlocks: state.noteBlocks,
    notePositions: state.notePositions,
    noteTrash: state.noteTrash,
    // <<< integration:note-capture-editing
    resources: state.resources,
    anchors: state.anchors,
    links: state.links,
    quizzes: state.quizzes,
    mindMaps: state.mindMaps,
    connections: state.connections.map(({ hasKey, endpointKeys, environmentKeyUrl, ...rest }) => rest),
    activeModel: state.activeModel,
    workspace: state.workspace,
    librarySort: state.library.sort,
    libraryFileOrder: state.libraryFileOrder
  }
}

// >>> integration:course-reading-annotation
/** Document Resource.id for an existing file; never a raw fileId. */
export function documentResourceId (state: { resources: Store['resources'] }, fileId: string): string | undefined {
  return Object.values(state.resources).find(
    (resource) => resource.kind === 'document' && resource.sourceId === fileId
  )?.id
}
// <<< integration:course-reading-annotation

const MODEL_REFRESH_TTL_MS = 24 * 60 * 60 * 1000
const inflightModelRefresh = new Set<string>()
let unsubModelCatalog: (() => void) | null = null

function withAuth (connection: ProviderConnection, auth?: ProviderAuthState): ProviderConnection {
  const endpointKeys = auth?.endpointKeys
  const activeEp = connection.endpointId || 'standard'
  const hasKey = endpointKeys && activeEp in endpointKeys
    ? Boolean(endpointKeys[activeEp])
    : Boolean(auth?.hasKey)
  return {
    ...connection,
    hasKey,
    environmentKeyUrl: auth?.environmentKeyUrl,
    endpointKeys,
    hasOAuth: Boolean(auth?.hasOAuth),
    hasOAuthClient: Boolean(auth?.hasOAuthClient),
    oauthAccount: auth?.oauthAccount,
    oauthExpiresAt: auth?.oauthExpiresAt,
    hasSubscription: Boolean(auth?.hasSubscription),
    subscriptionAccount: auth?.subscriptionAccount,
    subscriptionExpiresAt: auth?.subscriptionExpiresAt
  }
}

const REWRITE_PROMPT = '你是笔记编辑器。只改写用户给出的片段：保持原意与事实，保留 Markdown 结构，只输出改写后的片段本身，不要解释、不要加标题、不要代码块围栏。'

/** Muted accents that belong to the existing paper palette. */

export const useStore = create<Store>((set, get) => {
  const pendingTextCleanup = new Set<string>()
  const pendingSessionScrolls = new Map<string, SessionScrollState>()
  let sessionScrollTimer: ReturnType<typeof setTimeout> | null = null

  const flushSessionScrolls = () => {
    if (sessionScrollTimer) {
      clearTimeout(sessionScrollTimer)
      sessionScrollTimer = null
    }
    if (pendingSessionScrolls.size === 0) return
    const updates = Object.fromEntries(pendingSessionScrolls.entries())
    pendingSessionScrolls.clear()
    set((s) => ({
      workspace: {
        ...s.workspace,
        sessionScrolls: { ...(s.workspace.sessionScrolls ?? {}), ...updates }
      }
    }))
    persist(true)
  }

  const saver = createStateSaver({
    write: async () => {
      const ids = [...pendingTextCleanup]
      await window.cs.saveState(snapshot(get()), ids)
      for (const id of ids) pendingTextCleanup.delete(id)
    },
    collectPending: () => {
      noteSessions.flushPending()
      flushSessionScrolls()
    },
    status: (saveStatus) => {
      if (get().saveStatus === saveStatus) return
      set({ saveStatus })
      if (saveStatus === 'error') {
        get().notify('本地保存失败，请检查磁盘空间和写入权限，按 Ctrl+S 重试。', 'error')
      }
    }
  })

  // Migration transactions can request a save before the remaining records load.
  let pendingMigration = false
  const persist = (quiet = false) => {
    if (!get().hydrated) pendingMigration = true
    else saver.persist(quiet)
  }

  const sharedPort: SharedDataPort = {
    read: () => ({ resources: get().resources, anchors: get().anchors, links: get().links }),
    write: (next) => {
      // >>> integration:note-capture-editing
      const staged = pendingNoteDocument
      pendingNoteDocument = null
      if (staged) {
        set((state) => ({
          resources: next.resources,
          anchors: next.anchors,
          links: next.links,
          notes: staged.newNote
            ? [{ ...staged.newNote, id: staged.noteId, body: staged.body, refs: [],
                createdAt: staged.position.updatedAt, updatedAt: staged.position.updatedAt }, ...state.notes]
            : state.notes.map(note => note.id === staged.noteId ? { ...note, body: staged.body, updatedAt: Date.now() } : note),
          workspace: staged.newNote
            ? { ...state.workspace, ...openNoteTab(state.workspace, staged.noteId) }
            : state.workspace,
          noteBlocks: { ...state.noteBlocks, [staged.noteId]: staged.blocks },
          notePositions: { ...state.notePositions, [staged.noteId]: staged.position }
        }))
      } else {
        set({ resources: next.resources, anchors: next.anchors, links: next.links })
      }
      // <<< integration:note-capture-editing
      persist()
    },
    // Annotations are migrated to anchorId by the reading module; tolerate both shapes.
    isAnchorUsed: (anchorId) =>
      get().annotations.some((item) => (item as { anchorId?: string }).anchorId === anchorId),
    now: () => Date.now(),
    nextId: () => uid()
  }
  const resourceRegistry = createResourceRegistry(sharedPort)
  const anchorService = createAnchorService(sharedPort)
  const linkService = createLinkService(sharedPort)
  const transactions = createTransactionService(sharedPort)
  const navigation = createNavigationService(sharedPort, {
    async openDocument (sourceId, location) {
      const file = get().files.find(item => item.id === sourceId)
      if (!file || file.missing) throw new Error('来源文件不可访问，已保留笔记摘录')
      if (location?.regionRevision) {
        await checkRegionFile(file, location.regionRevision, location.page)
      }
      await get().openFile(sourceId)
      if (get().workspace.activeTab !== sourceId) return
      get().setReaderPanel('doc')
      if (location?.page) get().setPage(sourceId, location.page)
      if (location?.quote && location.page && !location.rects?.length) {
        const text = textCache.get(sourceId)?.[location.page - 1]
        if (text && locateQuote(location.quote, [text])?.ambiguous) {
          get().notify('同页有多处相同原文，仅定位到页面。')
          get().focusOn(sourceId, location.page, '')
          return
        }
      }
      if (location?.quote || location?.rects?.length) get().focusOn(sourceId, location.page ?? 1, location.quote ?? '', location.rects)
    },
    openNote (sourceId, location) {
      if (!get().notes.some((item) => item.id === sourceId)) throw new Error('目标笔记不存在')
      get().selectNote(sourceId)
      if (get().view !== 'workspace') get().setView('notes')
      useNoteUi.getState().requestFocus(sourceId, location?.blockId ? 'block' : 'end', location?.blockId)
    },
    openConversation (sourceId, messageId) {
      const session = get().sessions.find((item) => item.id === sourceId)
      if (session) {
        void get().selectSession(session.id)
      } else {
        set({ view: 'workspace' })
      }
      if (messageId) get().focusMessage(messageId)
    }
  })

  // >>> integration:course-reading-annotation
  const annotationPort: AnnotationPort = {
    read: () => get().annotations,
    write: (next) => {
      set({ annotations: next })
      persist()
    },
    now: () => Date.now(),
    nextId: () => uid()
  }
  const annotationService = createAnnotationService({ port: annotationPort, anchorService, transactions })
  // <<< integration:course-reading-annotation

  // >>> integration:note-capture-editing
  noteSessions.configure({
    readPosition: (noteId) => get().notePositions[noteId],
    persist: (noteId, position, blocks) => {
      set((state) => ({
        notePositions: { ...state.notePositions, [noteId]: position },
        noteBlocks: { ...state.noteBlocks, [noteId]: blocks }
      }))
      // Cursor and scroll position are progress metadata, not document edits.
      persist(true)
    },
    now: () => Date.now(),
    nextId: () => uid()
  })

  const noteInsert = createNoteInsertService({
    readNote: (noteId) => {
      const note = get().notes.find((item) => item.id === noteId)
      return note ? { body: note.body, title: note.title } : undefined
    },
    readBlocks: (noteId) => noteSessions.get(noteId)?.blocks ?? get().noteBlocks[noteId] ?? [],
    readPosition: (noteId) => noteSessions.positionOf(noteId) ?? get().notePositions[noteId],
    readResource: (resourceId) => get().resources[resourceId],
    readNoteResourceId: (noteId, tx) =>
      Object.values(draftOf(tx, sharedPort).resources).find(
        (resource) => resource.kind === 'note' && resource.sourceId === noteId
      )?.id,
    stageNoteDocument,
    anchorService,
    linkService,
    now: () => Date.now(),
    nextId: () => uid()
  })

  /** ResourceRegistry only takes a ResourceRef; keep the human title for source labels. */
  const ensureResource = async (ref: ResourceRef & { title?: string }): Promise<Resource> => {
    const resource = await resourceRegistry.ensureResource(ref)
    if (!ref.title || resource.title === ref.title) return resource
    const next: Resource = { ...resource, title: ref.title, updatedAt: Date.now() }
    sharedPort.write({ ...sharedPort.read(), resources: { ...get().resources, [next.id]: next } })
    return next
  }
  // <<< integration:note-capture-editing

  const studioPending = new Map<string, StudioRequest>()
  const pendingAutoCompact = new Map<string, { sessionId: string; shouldAutoCompact: boolean }>()
  const reasoningStartedAt = new Map<string, number>()
  const inflightOpen = new Map<string, Promise<void>>()
  const inflightLibraryOpen = new Map<string, Promise<void>>()
  // Keep original selectors only in memory. After reload use the persisted evidence.
  const retrySelections = new WeakMap<ChatMessage, NonNullable<Store['selection']>>()
  let officeRuntimeSubscribed = false

  return {
    files: [],
    fileTrash: [],
    notes: [],
    courses: [],
    sessions: [],
    annotations: [],
    // >>> integration:course-reading-annotation
    legacyAnnotations: [],
    readingStates: {},
    // <<< integration:course-reading-annotation
    messages: [],
    // >>> integration:note-capture-editing
    noteBlocks: {},
    notePositions: {},
    noteTrash: [],
    // <<< integration:note-capture-editing
    resources: {},
    anchors: {},
    links: {},
    quizzes: [],
    mindMaps: [],
    connections: DEFAULT_CONNECTIONS,
    activeModel: DEFAULT_ACTIVE_MODEL,
    workspace: {
      tabs: [],
      activeTab: null,
      pages: {},
      zoom: 1,
      activeNoteId: null,
      contextScope: 'selection',
      readerPanel: 'doc',
      attachPageImage: false,
      autoCompact: false,
      enableStudyTools: true,
      enableWebSearch: true,
      enableSmartUi: true,
      reasoningEffort: 'auto',
      activeSessionId: null
    },
    resourceRegistry,
    anchorService,
    linkService,
    navigation,
    transactions,
    // >>> integration:course-reading-annotation
    annotationService,
    // <<< integration:course-reading-annotation
    hydrated: false,
    firstLaunch: false,
    view: 'home',
    library: initialLibrary(),
    libraryFileOrder: [],
    updateLibrary: (patch) => {
      let sortChanged = false
      set((s) => {
        const changed = (Object.keys(patch) as (keyof LibraryView)[]).some((key) => s.library[key] !== patch[key])
        if (!changed) return s
        sortChanged = patch.sort !== undefined && patch.sort !== s.library.sort
        return { library: { ...s.library, ...patch } }
      })
      if (sortChanged) persist()
    },
    noteFilter: { query: '', course: 'all' },
    updateNoteFilter: (patch) => set(s => ({ noteFilter: { ...s.noteFilter, ...patch } })),
    unfiledOrigin: 'home',
    officeConverters: null,
    officeRuntime: null,
    officeNeedsRuntime: {},
    convertingFiles: {},
    courseId: null,
    saveStatus: 'saved',
    flushState: async () => get().hydrated && saver.flush(),
    selection: null,
    focusQuote: null,
    toasts: [],
    streaming: null,
    composerFocus: 0,
    questionDrafts: {},
    setQuestionDraft: (text) => set((s) => ({ questionDrafts: editDraft(s.questionDrafts, s.workspace, text) })),
    settingsOpen: false,
    settingsConnection: null,
    catalogVersion: 0,
    remoteCatalogFetchedAt: null,
    refreshingModels: false,
    rewrite: null,
    compactingSessionId: null,
    // >>> integration:unified-content-index
    messageFocus: null,
    // <<< integration:unified-content-index

    openSettings: (connectionId) => set({ settingsOpen: true, settingsConnection: connectionId ?? get().activeModel.connectionId }),
    closeSettings: () => set({ settingsOpen: false, settingsConnection: null }),
    importDialog: async (courseId) => {
      const paths = await window.cs.pickFiles()
      await get().importPaths(paths, courseId)
    },
    importFolderDialog: async (courseId) => {
      if (!window.cs?.pickFolder) {
        get().notify('当前环境不支持文件夹导入', 'error')
        return
      }
      const folderPath = await window.cs.pickFolder()
      if (!folderPath) return
      await get().importFolderPath(folderPath, courseId)
    },
    importFolderPath: async (dirPath, courseId = null) => {
      if (!window.cs?.scanFolder) {
        get().notify('当前环境不支持文件夹导入', 'error')
        return
      }
      try {
        const scan = await window.cs.scanFolder(dirPath)
        if (!scan.files.length) {
          get().notify('该文件夹中没有可导入的资料', 'error')
          return
        }
        await get().importPaths(scan.files, courseId, {
          openFirst: false,
          skipped: scan.skipped,
          truncated: scan.truncated
        })
      } catch (err) {
        get().notify(`读取文件夹失败：${(err as Error).message}`, 'error')
      }
    },

    hydrate: async () => {
      pendingSessionScrolls.clear()
      if (sessionScrollTimer) {
        clearTimeout(sessionScrollTimer)
        sessionScrollTimer = null
      }
      const { state, auth } = await window.cs.getState()
      if (state !== null) {
        if (!state?.workspace || !Array.isArray(state.files) || !Array.isArray(state.notes)) throw new Error('存档格式异常')
        const { connections, activeModel } = adoptSaved(state)
        const defaults: WorkspaceState = {
          tabs: [],
          activeTab: null,
          pages: {},
          zoom: 1,
          activeNoteId: null,
          contextScope: 'selection',
          readerPanel: 'doc',
          attachPageImage: false,
          autoCompact: false,
          enableStudyTools: true,
          enableWebSearch: true,
          reasoningEffort: 'auto',
          activeSessionId: null
        }
        const saved = state as unknown as { courses?: Course[]; sessions?: Session[] }
        const normalizedFiles = (state.files ?? []).map((f) => {
          const nextKind = f.kind === 'other' ? kindOf(f.ext) : f.kind
          return nextKind !== f.kind ? { ...f, kind: nextKind } : f
        })
        const migrated = migrateCourseState({
          files: normalizedFiles,
          notes: state.notes ?? [],
          messages: state.messages ?? [],
          workspace: { ...defaults, ...state.workspace },
          courses: saved.courses,
          sessions: saved.sessions
        })
        const messages = recoverInterruptedAnswers(migrated.messages)
        const quizzes = (state.quizzes ?? []).map(q => withExistingCourse(q, migrated.courses))
        const mindMaps = (state.mindMaps ?? []).map(m => withExistingCourse(m, migrated.courses))
        set({
          files: migrated.files,
          fileTrash: state.fileTrash ?? [],
          notes: migrated.notes,
          courses: migrated.courses,
          sessions: migrated.sessions,
          // >>> integration:course-reading-annotation
          // Raw records are staged here and migrated below; nothing is dropped.
          annotations: [],
          legacyAnnotations: (state as unknown as { legacyAnnotations?: LegacyAnnotationRecord[] }).legacyAnnotations ?? [],
          readingStates: (state as unknown as { readingStates?: Record<string, ReadingState> }).readingStates ?? {},
          // <<< integration:course-reading-annotation
          messages,
          // >>> integration:note-capture-editing
          noteBlocks: state.noteBlocks ?? {},
          notePositions: state.notePositions ?? {},
          noteTrash: state.noteTrash ?? [],
          // <<< integration:note-capture-editing
          resources: state.resources ?? {},
          anchors: state.anchors ?? {},
          links: state.links ?? {},
          quizzes,
          mindMaps,
          workspace: migrated.workspace,
          library: initialLibrary('all', state.librarySort ?? 'name'),
          libraryFileOrder: Array.isArray(state.libraryFileOrder) ? state.libraryFileOrder : [],
          connections: connections.map((item) => withAuth(item, auth[item.id])),
          activeModel
        })
        // Persist repairs only once, after all migration steps have succeeded.
        if (messages !== migrated.messages || !Array.isArray(saved.courses) || migrated.sessions.length !== (saved.sessions?.length ?? 0) ||
          quizzes.some((q, i) => q !== state.quizzes?.[i]) || mindMaps.some((m, i) => m !== state.mindMaps?.[i])) persist(true)
        if (state.files.length) {
          const missing = await window.cs.missing(state.files.map((f) => f.path))
          set((s) => ({ files: s.files.map((f) => ({ ...f, missing: Boolean(missing[f.path]) })) }))
        }
        // Restored tabs need their extracted text before AI context or citation checks can work.
        for (const id of state.workspace?.tabs ?? []) {
          if (textCache.has(id)) continue
          const pages = await window.cs.getText(id)
          if (pages) textCache.set(id, pages)
        }
        // >>> integration:course-reading-annotation
        try {
          const raw = state as unknown as { annotations?: unknown[]; legacyAnnotations?: unknown[] }
          const migration = await migrateStoredAnnotations({
            annotations: raw.annotations ?? [],
            legacyAnnotations: raw.legacyAnnotations ?? [],
            files: (state.files ?? []).map((file) => ({
              id: file.id,
              name: file.name,
              hash: file.hash,
              mtime: file.mtime
            })),
            ensureResource: async (file: LegacyFileMeta) => {
              const resource = await resourceRegistry.ensureResource({
                kind: 'document',
                sourceId: file.id
              })
              return resource.id
            },
            anchorService,
            transactions
          })
          set({ annotations: migration.annotations, legacyAnnotations: migration.legacyAnnotations })
          if (migration.migrated > 0) get().notify(`已迁移 ${migration.migrated} 条旧标注`)
          if (migration.failures.length > 0) {
            get().notify(`${migration.failures.length} 条旧标注迁移失败，原始数据已保留`, 'error')
          }
        } catch {
          throw new Error('旧标注迁移失败，已停止载入')
        }
        // <<< integration:course-reading-annotation
      } else {
        const note = starterNote()
        set({
          connections: DEFAULT_CONNECTIONS.map((item) => withAuth(item, auth[item.id])),
          activeModel: DEFAULT_ACTIVE_MODEL,
          notes: [note],
          courses: [],
          sessions: [],
          workspace: {
            tabs: [],
            activeTab: null,
            pages: {},
            zoom: 1,
            activeNoteId: note.id,
            contextScope: 'selection',
            readerPanel: 'doc',
            attachPageImage: false,
            autoCompact: false,
            enableStudyTools: true,
            enableWebSearch: true,
            reasoningEffort: 'auto',
            activeSessionId: null
          }
        })
      }
      // >>> integration:note-capture-editing
      // Idempotent: fills block maps and writing positions for notes that predate them.
      const migrated = ensureNoteState(get().notes, get().noteBlocks, get().notePositions, {
        now: () => Date.now(),
        nextId: () => uid()
      })
      set({
        hydrated: true,
        firstLaunch: state === null,
        noteBlocks: migrated.blocks,
        notePositions: migrated.positions,
        workspace: { ...get().workspace, ...restoreNoteTabs(get().workspace, get().notes) }
      })
      if (pendingMigration) {
        pendingMigration = false
        persist(true)
      }
      // <<< integration:note-capture-editing
      // Load cached remote models.dev metadata and subscribe to background 24h updates.
      try {
        const cachedCatalog = await window.cs.getModelCatalog?.()
        if (cachedCatalog) {
          setRemoteCatalog(cachedCatalog)
          set((s) => ({ catalogVersion: s.catalogVersion + 1, remoteCatalogFetchedAt: cachedCatalog.fetchedAt }))
        }
        unsubModelCatalog?.()
        unsubModelCatalog = window.cs.onModelCatalog?.((catalog) => {
          setRemoteCatalog(catalog)
          set((s) => ({ catalogVersion: s.catalogVersion + 1, remoteCatalogFetchedAt: catalog.fetchedAt }))
        }) ?? null
      } catch {
        // Offline or stub preload: bundled registry handles metadata seamlessly.
      }
      // Silently refresh ready providers whose model list is missing or older than 24h.
      void get().refreshStaleModels()
    },

    setView: (view, course) => set((s) => ({
      view,
      noteFilter: view === 'notes' && s.view !== 'notes' ? { query: '', course: 'all' } : s.noteFilter,
      library: view === 'library' && (s.view !== 'library' || course)
        ? { ...initialLibrary(course, s.library.sort), layout: s.library.layout }
        : s.library
    })),
    restoreNavigation: ({ view, courseId, workspace, library, noteFilter }, page) => {
      const file = workspace.activeTab
      set((s) => ({
        view, courseId, workspace, library, noteFilter, focusQuote: null, messageFocus: null,
        selection: file === s.workspace.activeTab ? s.selection : null
      }))
      // setPage clears page offsets. Only a real page jump in the reader needs that.
      if (view === 'workspace' && file && page !== undefined && (workspace.pages[file] ?? 1) !== page) {
        get().setPage(file, page)
      } else {
        persist(true)
      }
    },
    notify: (text, tone = 'info', action) => {
      const id = uid()
      set((s) => ({ toasts: [...s.toasts.filter((t) => t.text !== text || t.tone !== tone), { id, text, tone, action }] }))
    },
    dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

    openCourse: (id) => set(s => ({
      courseId: id, view: 'course',
      unfiledOrigin: s.view === 'workspace' || s.view === 'home' ? s.view : 'courses'
    })),

    createCourse: (name, term) => {
      const id = uid()
      const cover = suggestCover(get().courses, term)
      const course: Course = {
        id,
        name: name.trim(),
        term: term?.trim() || undefined,
        color: cover.color,
        coverId: cover.id,
        createdAt: Date.now()
      }
      set((s) => ({ courses: [...s.courses, course] }))
      persist()
      return id
    },

    updateCourse: (id, patch) => {
      set((s) => ({
        courses: s.courses.map((course) =>
          course.id === id
            ? { ...course, ...patch, name: patch.name?.trim() || course.name }
            : course
        )
      }))
      persist()
    },

    setCourseFileSort: (id, sort) => {
      set((s) => ({
        courses: s.courses.map((course) => (course.id === id ? { ...course, fileSort: sort } : course))
      }))
      persist()
    },

    reorderCourseFiles: (id, order) => {
      set((s) => ({
        courses: s.courses.map((course) => (course.id === id ? { ...course, fileSort: 'manual', fileOrder: order } : course))
      }))
      persist()
    },

    setCourseSessionSort: (id, sort) => {
      set((s) => ({
        courses: s.courses.map((course) => (course.id === id ? { ...course, sessionSort: sort } : course))
      }))
      persist()
    },

    reorderCourseSessions: (id, order) => {
      set((s) => ({
        courses: s.courses.map((course) => (course.id === id ? { ...course, sessionSort: 'manual', sessionOrder: order } : course))
      }))
      persist()
    },

    setCourseNoteSort: (id, sort) => {
      set((s) => ({
        courses: s.courses.map((course) => (course.id === id ? { ...course, noteSort: sort } : course))
      }))
      persist()
    },

    reorderCourseNotes: (id, order) => {
      set((s) => ({
        courses: s.courses.map((course) => (course.id === id ? { ...course, noteSort: 'manual', noteOrder: order } : course))
      }))
      persist()
    },

    reorderLibraryFiles: (order) => {
      set((s) => ({
        libraryFileOrder: order,
        library: s.library.sort === 'manual' ? s.library : { ...s.library, sort: 'manual' }
      }))
      persist()
    },

    archiveCourse: (id) => {
      set((s) => ({
        courses: s.courses.map((course) => (course.id === id ? { ...course, archivedAt: Date.now() } : course))
      }))
      persist()
    },

    restoreCourse: (id) => {
      set((s) => ({
        courses: s.courses.map((course) => (course.id === id ? { ...course, archivedAt: undefined } : course))
      }))
      persist()
    },

    deleteCourse: (id) => {
      const state = get()
      const course = state.courses.find((item) => item.id === id)
      if (!course) return
      const used =
        state.files.some((file) => file.courseId === id) ||
        state.sessions.some((session) => session.courseId === id) ||
        state.notes.some((note) => note.courseId === id) ||
        state.quizzes.some((quiz) => quiz.courseId === id) ||
        state.mindMaps.some((map) => map.courseId === id)
      // A course with content is only removable after it has been archived;
      // all associated content is released to 未归类, never deleted.
      if (used && !course.archivedAt) {
        state.notify('先归档课程，再删除', 'error')
        return
      }
      set((s) => ({
        courses: s.courses.filter((item) => item.id !== id),
        files: s.files.map((file) => (file.courseId === id ? { ...file, courseId: null } : file)),
        fileTrash: s.fileTrash.map((file) => (file.courseId === id ? { ...file, courseId: null } : file)),
        noteTrash: s.noteTrash.map((note) => (note.courseId === id ? { ...note, courseId: null } : note)),
        sessions: s.sessions.map((session) => (session.courseId === id ? { ...session, courseId: null } : session)),
        notes: s.notes.map((note) => (note.courseId === id ? { ...note, courseId: null } : note)),
        quizzes: s.quizzes.map((quiz) => (quiz.courseId === id ? { ...quiz, courseId: null } : quiz)),
        mindMaps: s.mindMaps.map((map) => (map.courseId === id ? { ...map, courseId: null } : map)),
        courseId: s.courseId === id ? null : s.courseId,
        view: s.view === 'course' && s.courseId === id ? 'courses' : s.view
      }))
      persist()
    },

    setFileCourse: (fileId, courseId) => {
      set((s) => ({ files: s.files.map((file) => (file.id === fileId ? { ...file, courseId } : file)) }))
      persist()
    },

    setSessionCourse: (id, courseId) => {
      set((s) => ({
        sessions: s.sessions.map((session) => (session.id === id ? { ...session, courseId } : session))
      }))
      persist()
    },

    setNoteCourse: (id, courseId) => {
      set((s) => ({ notes: s.notes.map((note) => (note.id === id ? { ...note, courseId } : note)) }))
      persist()
    },

    newSession: () => {
      if (get().streaming) {
        get().notify('正在生成回答，结束后再新建会话', 'error')
        return
      }
      set((s) => ({ workspace: { ...s.workspace, activeSessionId: null } }))
      persist()
    },

    selectSession: async (id, keepReading = false) => {
      const session = get().sessions.find((item) => item.id === id)
      if (!session) return
      const fileId = session.lastFileId && session.scopeFileIds.includes(session.lastFileId)
        ? session.lastFileId
        : session.scopeFileIds[0]
      const current = get().workspace.activeTab
      let prepared: { resourceId: string | null } | null = null
      const shouldOpenFile = Boolean(fileId && !(keepReading && current && session.scopeFileIds.includes(current)))
      if (shouldOpenFile && fileId) {
        try {
          prepared = await get().prepareFile(fileId)
        } catch {
          get().notify('无法打开会话关联的资料', 'error')
        }
      }
      set((s) => {
        if (shouldOpenFile && fileId && prepared) {
          const tabs = s.workspace.tabs.includes(fileId) ? s.workspace.tabs : [...s.workspace.tabs, fileId]
          const savedPage = prepared.resourceId ? s.readingStates?.[prepared.resourceId]?.location.page : undefined
          return {
            view: 'workspace',
            workspace: {
              ...s.workspace,
              tabs,
              activeTab: fileId,
              activeSessionId: id,
              pages: { ...s.workspace.pages, [fileId]: s.workspace.pages[fileId] ?? savedPage ?? 1 }
            },
            files: s.files.map((f) => (f.id === fileId ? { ...f, lastOpenedAt: Date.now() } : f))
          }
        }
        return { view: 'workspace', workspace: { ...s.workspace, activeSessionId: id } }
      })
      persist()
    },

    renameSession: (id, title) => {
      const next = normalizeSessionTitle(title)
      if (!next) return
      const current = get().sessions.find((session) => session.id === id)
      if (!current || current.title === next) return
      set((s) => ({ sessions: s.sessions.map((session) => (session.id === id ? { ...session, title: next } : session)) }))
      persist()
    },

    toggleSessionPin: (id) => {
      set((s) => ({
        sessions: s.sessions.map((session) =>
          session.id === id ? { ...session, pinned: !session.pinned } : session
        )
      }))
      persist()
    },

    archiveSession: (id) => {
      const streaming = get().streaming
      if (streaming?.sessionId === id) {
        pendingAutoCompact.delete(streaming.reqId)
        get().handleAIEvent({ type: 'done', reqId: streaming.reqId, stopped: true })
        void window.cs?.cancelAI?.(streaming.reqId)?.catch?.(() => {})
      }
      set((s) => ({
        sessions: s.sessions.map((session) =>
          session.id === id ? { ...session, archivedAt: Date.now(), archivedByRemoval: undefined } : session
        ),
        workspace: s.workspace.activeSessionId === id ? { ...s.workspace, activeSessionId: null } : s.workspace
      }))
      persist()
    },

    restoreSession: (id) => {
      const session = get().sessions.find((item) => item.id === id)
      if (session && get().fileTrash.some((f) => session.scopeFileIds.includes(f.id))) {
        get().notify('请先在资料回收站恢复关联资料。')
        return
      }
      set((s) => ({
        sessions: s.sessions.map((session) =>
          session.id === id ? { ...session, archivedAt: undefined, archivedByRemoval: undefined } : session
        )
      }))
      persist()
    },

    deleteSession: (id) => {
      const streaming = get().streaming
      if (streaming?.sessionId === id) {
        pendingAutoCompact.delete(streaming.reqId)
        void window.cs?.cancelAI?.(streaming.reqId)?.catch?.(() => {})
      }
      pendingSessionScrolls.delete(id)
      set((s) => {
        const nextScrolls = s.workspace.sessionScrolls ? { ...s.workspace.sessionScrolls } : undefined
        if (nextScrolls) delete nextScrolls[id]
        return {
          streaming: s.streaming?.sessionId === id ? null : s.streaming,
          questionDrafts: Object.fromEntries(Object.entries(s.questionDrafts).filter(([, draft]) => draft.sessionId !== id)),
          sessions: s.sessions.filter((session) => session.id !== id),
          messages: s.messages.filter((message) => message.sessionId !== id),
          workspace: {
            ...s.workspace,
            activeSessionId: s.workspace.activeSessionId === id ? null : s.workspace.activeSessionId,
            ...(nextScrolls ? { sessionScrolls: nextScrolls } : {})
          }
        }
      })
      persist()
    },

    setSessionScroll: (sessionId, scroll, immediate = false) => {
      if (!sessionId) return
      const normalized: SessionScrollState = {
        scrollTop: Math.max(0, Math.round(scroll.scrollTop)),
        ...(scroll.anchorMessageId ? { anchorMessageId: scroll.anchorMessageId } : {}),
        ...(typeof scroll.anchorOffset === 'number' && Number.isFinite(scroll.anchorOffset)
          ? { anchorOffset: Math.round(scroll.anchorOffset) }
          : {}),
        atBottom: Boolean(scroll.atBottom)
      }
      const current = pendingSessionScrolls.get(sessionId) ?? get().workspace.sessionScrolls?.[sessionId]
      if (
        current &&
        current.atBottom === normalized.atBottom &&
        Math.abs(current.scrollTop - normalized.scrollTop) < 2 &&
        current.anchorMessageId === normalized.anchorMessageId
      ) {
        if (immediate && pendingSessionScrolls.has(sessionId)) flushSessionScrolls()
        return
      }
      pendingSessionScrolls.set(sessionId, normalized)
      if (immediate) {
        flushSessionScrolls()
        return
      }
      if (!sessionScrollTimer) {
        sessionScrollTimer = setTimeout(flushSessionScrolls, 300)
      }
    },

    getSessionScroll: (sessionId) => {
      if (!sessionId) return undefined
      return pendingSessionScrolls.get(sessionId) ?? get().workspace.sessionScrolls?.[sessionId]
    },

    importPaths: async (paths, courseId = null, options = {}) => {
      if (!paths.length) return
      let targetPaths = paths
      let skipped = options.skipped ?? 0
      let truncated = options.truncated ?? false
      let hasFolders = false
      if (window.cs?.expandImportPaths) {
        try {
          const expanded = await window.cs.expandImportPaths(paths)
          targetPaths = expanded.files
          skipped += expanded.skipped
          truncated = truncated || expanded.truncated
          hasFolders = expanded.hasFolders
        } catch {
          targetPaths = paths
        }
      }
      if (!targetPaths.length) {
        get().notify(hasFolders ? '所选文件夹中没有可导入的资料' : '没有可导入的资料', 'error')
        return
      }
      const opened: string[] = []
      let newlyImported = 0
      let existingCount = 0
      for (const filePath of targetPaths) {
        const existing = get().files.find((f) => f.path === filePath)
        if (existing) {
          if (courseId && !existing.courseId) get().setFileCourse(existing.id, courseId)
          opened.push(existing.id)
          existingCount += 1
          continue
        }
        try {
          const info = await window.cs.probe(filePath)
          const trashed = get().fileTrash.find((f) => f.path === filePath && f.hash === info.hash)
          if (trashed) {
            const restored = restoreTrashedFile(get(), trashed.id)
            if (restored) {
              set(restored)
              if (courseId && !trashed.courseId) get().setFileCourse(trashed.id, courseId)
              opened.push(trashed.id)
              newlyImported += 1
            }
            continue
          }
          const kind = kindOf(info.ext)
          const rec: FileRec = {
            id: uid(),
            name: info.name,
            path: filePath,
            kind,
            ext: info.ext,
            size: info.size,
            mtime: info.mtime,
            hash: info.hash,
            addedAt: Date.now(),
            lastOpenedAt: Date.now(),
            pageCount: 0,
            favorite: false,
            courseId
          }
          if (kind === 'pdf') {
            get().notify(`正在解析 ${info.name}`)
            const bytes = await window.cs.readBytes(filePath)
            const doc = await loadPdf(rec.id, bytes)
            rec.pageCount = doc.numPages
            const pages = await extractPageTexts(doc)
            textCache.set(rec.id, pages)
            await window.cs.saveText(rec.id, pages)
          } else if (kind === 'docx' || kind === 'pptx') {
            get().notify(`正在转换为 PDF：${info.name}`)
            const result = await window.cs.convertToPdf(filePath, rec.hash)
            if (result.ok && result.pdfPath && result.pdfHash && result.engine) {
              const pdfBytes = await window.cs.readBytes(result.pdfPath)
              const doc = await loadPdf(rec.id, pdfBytes)
              rec.pageCount = doc.numPages
              rec.pdfPreview = {
                path: result.pdfPath,
                sourceHash: rec.hash,
                pdfHash: result.pdfHash,
                engine: result.engine,
                pageCount: doc.numPages,
                generatedAt: Date.now()
              }
              const pages = await extractPageTexts(doc)
              textCache.set(rec.id, pages)
              await window.cs.saveText(rec.id, pages)
            } else {
              rec.previewError = result.message || '无法转换为 PDF 预览'
              if (result.code === 'NO_CONVERTER') {
                set((s) => ({
                  officeNeedsRuntime: { ...s.officeNeedsRuntime, [rec.id]: true }
                }))
                void get().detectOfficeConverters(false)
                void get().refreshOfficeRuntimeState()
              } else {
                get().notify(`${info.name}：${rec.previewError}`, 'error')
              }
            }
          } else if (kind === 'md') {
            const text = await window.cs.readText(filePath)
            rec.pageCount = 1
            textCache.set(rec.id, [text])
            await window.cs.saveText(rec.id, [text])
          } else if (kind === 'other') {
            get().notify(`${info.name}：暂不支持该格式的版面渲染`, 'error')
          }
          set((s) => ({ files: [rec, ...s.files] }))
          opened.push(rec.id)
          newlyImported += 1
        } catch (err) {
          get().notify(`${filePath.split(/[\\/]/).pop()} 导入失败：${(err as Error).message}`, 'error')
        }
      }
      if (opened.length) {
        const shouldOpen = options.openFirst ?? !hasFolders
        if (shouldOpen) await get().openFile(opened[0])
        const parts: string[] = []
        if (newlyImported > 0) {
          parts.push(newlyImported > 1 ? `已导入 ${newlyImported} 份资料` : '已导入资料')
        } else if (existingCount > 0) {
          parts.push(`${existingCount} 份资料已在库中`)
        }
        if (newlyImported > 0 && existingCount > 0) parts.push(`${existingCount} 份已存在`)
        if (skipped > 0) parts.push(`跳过 ${skipped} 个不支持文件`)
        if (truncated) parts.push('已达单次 500 份上限')
        get().notify(parts.join('，'))
      }
      persist()
    },

    // Both normal opens and history restores need text and Office previews.
    // Preparing must not change the current view, session or recent-file order.
    prepareFile: async (id) => {
      const file = get().files.find((f) => f.id === id)
      if (!file) return null
      if (file.missing) {
        get().notify('原始文件已不在原位置，无法打开', 'error')
        return null
      }
      // >>> integration:course-reading-annotation
      // A file replaced outside Carrel keeps its Resource but must be re-parsed,
      // otherwise old text would silently anchor the new content.
      if (file.changed && !textCache.has(id)) {
        try {
          if (file.kind === 'pdf') {
            const bytes = await window.cs.readBytes(file.path)
            const doc = await loadPdf(id, bytes)
            const pages = await extractPageTexts(doc)
            textCache.set(id, pages)
            await window.cs.saveText(id, pages)
            if (doc.numPages !== file.pageCount) {
              set((s) => ({
                files: s.files.map((f) => (f.id === id ? { ...f, pageCount: doc.numPages } : f))
              }))
            }
          } else if (file.kind === 'md') {
            const text = await window.cs.readText(file.path)
            textCache.set(id, [text])
            await window.cs.saveText(id, [text])
          }
        } catch {
          get().notify('文件已变化，但无法重新解析内容', 'error')
        }
      }
      // <<< integration:course-reading-annotation
      if (!textCache.has(id)) {
        const pages = await window.cs.getText(id)
        if (pages) {
          textCache.set(id, pages)
        } else if (file.kind === 'md') {
          try {
            const text = await window.cs.readText(file.path)
            textCache.set(id, [text])
            await window.cs.saveText(id, [text])
          } catch {
            // Viewer handles read errors cleanly.
          }
        }
      }

      // Check whether an Office file needs PDF conversion (missing cache, stale hash, or changed file).
      let needsPdfConvert = false
      if (isOfficeDocument(file)) {
        const cache = file.pdfPreview
        if (!cache || cache.sourceHash !== file.hash) {
          needsPdfConvert = true
        } else {
          const missingMap = await window.cs.missing([cache.path])
          if (missingMap[cache.path]) {
            dropPdf(id)
            set((s) => ({
              files: s.files.map((f) => (f.id === id ? { ...f, pdfPreview: undefined } : f))
            }))
            needsPdfConvert = true
          }
        }
      }
      // >>> integration:course-reading-annotation
      const resourceId = await get().ensureFileResource(id)
      // <<< integration:course-reading-annotation
      if (!get().files.some(f => f.id === id && !f.missing && f.hash === file.hash)) return null
      if (needsPdfConvert) void get().convertFileToPdf(id)
      return { resourceId }
    },

    openFile: async (id, beforeActivate) => {
      if (!beforeActivate) {
        const existing = inflightOpen.get(id)
        if (existing) return existing
      }
      const run = (async () => {
        const prepared = await get().prepareFile(id)
        // An asynchronous navigation may have been superseded while loading.
        if (!prepared || (beforeActivate && !beforeActivate())) return
        const { resourceId } = prepared
        set((s) => {
          const tabs = s.workspace.tabs.includes(id) ? s.workspace.tabs : [...s.workspace.tabs, id]
          const savedPage = resourceId ? s.readingStates?.[resourceId]?.location.page : undefined
          return {
            view: 'workspace',
            workspace: {
              ...s.workspace,
              tabs,
              activeTab: id,
              activeSessionId: sessionForFile(s.sessions, s.workspace.activeSessionId, id, s.questionDrafts),
              pages: { ...s.workspace.pages, [id]: s.workspace.pages[id] ?? savedPage ?? 1 }
            },
            files: s.files.map((f) => (f.id === id ? { ...f, lastOpenedAt: Date.now() } : f))
          }
        })
        persist()
      })()
      if (!beforeActivate) {
        inflightOpen.set(id, run)
        run.finally(() => {
          if (inflightOpen.get(id) === run) inflightOpen.delete(id)
        })
      }
      return run
    },

    refreshFileAvailability: async (id) => {
      const file = get().files.find((f) => f.id === id)
      if (!file) return
      try {
        const paths = await window.cs.missing([file.path])
        const missing = paths[file.path]
        if (typeof missing !== 'boolean' || missing === Boolean(file.missing)) return
        // A later open or removal may have replaced the record while we checked.
        if (!get().files.includes(file)) return
        set((s) => ({ files: s.files.map((f) => f === file ? { ...f, missing } : f) }))
      } catch {
        // Keep the last known status. Opening the file will verify it again.
      }
    },

    openFromLibrary: async (id) => {
      const pending = inflightLibraryOpen.get(id)
      if (pending) return pending
      const run = (async () => {
        const file = get().files.find((f) => f.id === id)
        if (!file) return
        try {
          const info = await window.cs.probe(file.path)
          if (info.hash !== file.hash) {
            // >>> integration:course-reading-annotation
            // Adopt the new hash as the effective revision so old anchors relocate
            // instead of silently drawing at stale coordinates.
            dropPdf(id)
            textCache.delete(id)
            set((s) => ({
              files: s.files.map((f) =>
                f.id === id ? { ...f, missing: false, changed: true, hash: info.hash, pdfPreview: undefined, previewError: undefined } : f
              )
            }))
            // <<< integration:course-reading-annotation
            get().notify('文件已在外部修改，已有标注可能错位', 'error')
          } else if (file.missing) {
            set((s) => ({ files: s.files.map((f) => f.id === id ? { ...f, missing: false } : f) }))
          }
        } catch {
          set((s) => ({ files: s.files.map((f) => (f.id === id ? { ...f, missing: true } : f)) }))
          get().notify('原始文件已不在原位置', 'error')
          return
        }
        await get().openFile(id)
      })()
      inflightLibraryOpen.set(id, run)
      run.finally(() => {
        if (inflightLibraryOpen.get(id) === run) inflightLibraryOpen.delete(id)
      })
      return run
    },

    closeTab: (id) => {
      set((s) => ({
        workspace: closeDocumentTab(s.workspace, s.sessions, id, s.questionDrafts),
        selection: s.selection?.fileId === id ? null : s.selection
      }))
      persist()
    },

    setPage: (fileId, page) => {
      const file = get().files.find((f) => f.id === fileId)
      const total = file?.pageCount || 1
      const next = Math.min(Math.max(1, Math.round(page)), total)
      set((s) => {
        // >>> integration:course-reading-annotation
        // A reference can target the synthetic page 1 of a non-paged document.
        const resourceId = file?.kind === 'md' || file?.kind === 'image' ? undefined : documentResourceId(s, fileId)
        const states = s.readingStates ?? {}
        const readingStates = resourceId
          ? {
              ...states,
              [resourceId]: patchReadingState(
                states[resourceId] ?? createReadingState({ resourceId, zoom: s.workspace.zoom }),
                // A previous page's scroll offset must not undo a navigation.
                { location: { kind: 'page', page: next, scrollRatio: undefined, scrollLeftRatio: undefined, fitsViewport: undefined } }
              )
            }
          : states
        // <<< integration:course-reading-annotation
        return {
          workspace: { ...s.workspace, pages: { ...s.workspace.pages, [fileId]: next } },
          ...(resourceId ? { readingStates } : {})
        }
      })
      // Reading progress is not content: save it without the indicator.
      persist(true)
    },

    setZoom: (zoom) => {
      set((s) => {
        // >>> integration:course-reading-annotation
        const resourceId = s.workspace.activeTab ? documentResourceId(s, s.workspace.activeTab) : undefined
        const states = s.readingStates ?? {}
        const readingStates = resourceId
          ? {
              ...states,
              [resourceId]: patchReadingState(
                states[resourceId] ?? createReadingState({ resourceId }),
                { zoom }
              )
            }
          : states
        // <<< integration:course-reading-annotation
        return {
          workspace: { ...s.workspace, zoom: Math.min(3, Math.max(0.6, zoom)) },
          ...(resourceId ? { readingStates } : {})
        }
      })
      persist(true)
    },

    setReaderPanel: (panel) => set((s) => ({ workspace: { ...s.workspace, readerPanel: panel } })),

    detectOfficeConverters: async (forceRefresh = false) => {
      const existing = get().officeConverters
      if (existing && !forceRefresh) return existing
      try {
        const status = await window.cs.officeConverters(forceRefresh)
        set({ officeConverters: status })
        return status
      } catch {
        const fallback: OfficeConverterStatus = { available: false, engines: [] }
        set({ officeConverters: fallback })
        return fallback
      }
    },

    refreshOfficeRuntimeState: async () => {
      if (!officeRuntimeSubscribed && typeof window.cs?.onOfficeRuntimeProgress === 'function') {
        officeRuntimeSubscribed = true
        window.cs.onOfficeRuntimeProgress((progress) => {
          set({ officeRuntime: progress })
        })
      }
      if (typeof window.cs?.officeRuntimeState !== 'function') return get().officeRuntime
      try {
        const progress = await window.cs.officeRuntimeState()
        set({ officeRuntime: progress })
        return progress
      } catch {
        return get().officeRuntime
      }
    },

    installOfficeRuntime: async (autoConvertFileId) => {
      await get().refreshOfficeRuntimeState()
      if (typeof window.cs?.installOfficeRuntime !== 'function') return null
      const finalState = await window.cs.installOfficeRuntime()
      set({ officeRuntime: finalState })
      if (finalState.phase === 'ready') {
        await get().detectOfficeConverters(true)
        set({ officeNeedsRuntime: {} })
        const targetId = autoConvertFileId ?? get().workspace.activeTab
        if (targetId) {
          const target = get().files.find((f) => f.id === targetId)
          if (target && isOfficeDocument(target)) {
            void get().convertFileToPdf(target.id)
          }
        }
      }
      return finalState
    },

    cancelInstallOfficeRuntime: async () => {
      if (typeof window.cs?.cancelInstallOfficeRuntime !== 'function') return
      await window.cs.cancelInstallOfficeRuntime()
    },

    convertFileToPdf: async (fileId) => {
      const file = get().files.find((f) => f.id === fileId)
      if (!file || !isOfficeDocument(file)) return false
      if (file.missing) {
        get().notify('原始文件已不在原位置，无法转换', 'error')
        return false
      }
      if (get().convertingFiles[fileId]) return false
      set((s) => {
        const nextNeeds = { ...s.officeNeedsRuntime }
        delete nextNeeds[fileId]
        return {
          convertingFiles: { ...s.convertingFiles, [fileId]: true },
          officeNeedsRuntime: nextNeeds,
          files: s.files.map((f) => (f.id === fileId ? { ...f, previewError: undefined } : f))
        }
      })
      try {
        const result = await window.cs.convertToPdf(file.path, file.hash)
        if (!result.ok || !result.pdfPath || !result.pdfHash || !result.engine) {
          const message = result.message || '无法转换为 PDF 预览'
          set((s) => ({
            officeNeedsRuntime: result.code === 'NO_CONVERTER'
              ? { ...s.officeNeedsRuntime, [fileId]: true }
              : s.officeNeedsRuntime,
            files: s.files.map((f) => (f.id === fileId ? { ...f, previewError: message } : f))
          }))
          if (result.code === 'NO_CONVERTER') {
            void get().detectOfficeConverters(false)
            void get().refreshOfficeRuntimeState()
          } else {
            get().notify(message, 'error')
          }
          return false
        }
        const pdfBytes = await window.cs.readBytes(result.pdfPath)
        dropPdf(fileId)
        const doc = await loadPdf(fileId, pdfBytes)
        const pages = await extractPageTexts(doc)
        textCache.set(fileId, pages)
        await window.cs.saveText(fileId, pages)
        const pdfPreview = {
          path: result.pdfPath,
          sourceHash: file.hash,
          pdfHash: result.pdfHash,
          engine: result.engine,
          pageCount: doc.numPages,
          generatedAt: Date.now()
        }
        set((s) => {
          const curPage = s.workspace.pages[fileId] ?? 1
          return {
            files: s.files.map((f) =>
              f.id === fileId ? { ...f, pageCount: doc.numPages, pdfPreview, previewError: undefined } : f
            ),
            workspace: {
              ...s.workspace,
              pages: { ...s.workspace.pages, [fileId]: Math.min(curPage, Math.max(1, doc.numPages)) }
            }
          }
        })
        persist()
        return true
      } catch (err) {
        const message = (err as Error).message || 'PDF 转换失败'
        set((s) => ({
          files: s.files.map((f) => (f.id === fileId ? { ...f, previewError: message } : f))
        }))
        get().notify(`PDF 转换失败：${message}`, 'error')
        return false
      } finally {
        set((s) => {
          const next = { ...s.convertingFiles }
          delete next[fileId]
          return { convertingFiles: next }
        })
      }
    },
    setContextScope: (scope) => {
      set((s) => ({
        workspace: { ...s.workspace, contextScope: scope },
        selection: scope === 'page' ? null : s.selection
      }))
      persist()
    },

    toggleFavorite: (id) => {
      set((s) => ({ files: s.files.map((f) => (f.id === id ? { ...f, favorite: !f.favorite } : f)) }))
      persist()
    },

    removeFile: (id) => {
      const state = get()
      const file = state.files.find((item) => item.id === id)
      if (!file) return
      const streaming = state.streaming
      if (streaming) {
        const streamed = state.sessions.find((session) => session.id === streaming.sessionId)
        if (streamed && !streamed.archivedAt && streamed.scopeFileIds.includes(id)) {
          pendingAutoCompact.delete(streaming.reqId)
          get().handleAIEvent({ type: 'done', reqId: streaming.reqId, stopped: true })
          void window.cs?.cancelAI?.(streaming.reqId)?.catch?.(() => {})
        }
      }
      set((s) => ({
        ...trashFile(s, file, s.questionDrafts, Date.now()),
        selection: s.selection?.fileId === id ? null : s.selection
      }))
      persist()
      get().notify('已移入回收站，可在「资料」中恢复。')
    },

    restoreFile: async (id) => {
      const file = get().fileTrash.find((item) => item.id === id)
      if (!file) return false
      try {
        const info = await window.cs.probe(file.path)
        if (info.hash !== file.hash) {
          get().notify('同名文件的内容已变化，请将原文件放回原路径后恢复。', 'error')
          return false
        }
      } catch {
        get().notify('找不到原文件，请放回原路径后重试。', 'error')
        return false
      }
      const restored = restoreTrashedFile(get(), id)
      if (!restored) {
        get().notify('资料库中已有相同路径的文件，请先核对文件。', 'error')
        return false
      }
      set(restored)
      persist()
      get().notify('已恢复资料和标注。')
      return true
    },

    purgeTrash: async (kind, entries) => {
      const state = get()
      if (!state.hydrated) return
      const ids = new Set(entries.map((entry) => entry.id))
      if (kind === 'file' && entries.some(({ id }) => state.convertingFiles[id])) {
        state.notify('资料正在转换，请在转换结束后重试。')
        return
      }
      const changes = planTrashPurge(state, kind, entries)
      if (!changes) {
        state.notify('回收站内容已变化，请重新确认要删除的项目。')
        return
      }
      if (kind === 'file') {
        for (const resource of Object.values(state.resources)) {
          if (resource.kind === 'document' && ids.has(resource.sourceId)) annotationService.clearUndo(resource.id)
        }
        for (const id of ids) {
          pendingTextCleanup.add(id)
          textCache.delete(id)
          dropPdf(id)
        }
        set({
          ...changes,
          focusQuote: state.focusQuote && ids.has(state.focusQuote.fileId) ? null : state.focusQuote,
          questionDrafts: Object.fromEntries(Object.entries(state.questionDrafts)
            .filter(([, draft]) => !ids.has(draft.fileId)))
        })
      } else {
        for (const id of ids) noteSessions.drop(id)
        noteInsert.forgetNotes(ids)
        if (state.rewrite && ids.has(state.rewrite.noteId)) state.cancelRewrite()
        const ui = useNoteUi.getState()
        if (ui.undoBanner && ids.has(ui.undoBanner.noteId)) ui.showUndo(null)
        if (ui.feedback && ids.has(ui.feedback.noteId)) ui.setFeedback(null)
        set(changes)
      }
      persist()
      if (await state.flushState()) {
        state.notify(`已永久删除 ${ids.size} ${kind === 'file' ? '份资料' : '篇笔记'}。`)
      }
    },

    revealFile: (id) => {
      const file = get().files.find((f) => f.id === id)
      if (file) window.cs.reveal(file.path)
    },

    setSelection: (selection) => set({ selection }),
    focusOn: (fileId, page, quote, rects) => {
      set({ focusQuote: { fileId, page, quote, rects, nonce: Date.now() } })
    },

    addAnnotation: (fileId, page, rects, text) => {
      // >>> integration:course-reading-annotation
      // Deprecated compatibility wrapper; new code goes through createAnnotation.
      void (async () => {
        const file = get().files.find((f) => f.id === fileId)
        if (!file) return
        const resourceId = await get().ensureFileResource(fileId)
        if (!resourceId) return
        const selection: SelectionDraft = {
          kind: 'text',
          resourceId,
          revision: file.hash,
          selector: {
            type: 'document-text',
            page,
            quote: { exact: text },
            rects,
            rotation: 0
          },
          text
        }
        await get().createAnnotation(selection, 'highlight', { color: '#d9c48f', opacity: 0.45, strokeWidth: 2 })
      })()
      // <<< integration:course-reading-annotation
    },

    removeAnnotation: async (id) => {
      // >>> integration:course-reading-annotation
      try {
        await annotationService.remove(id)
        get().notify('已删除标注，可按 Ctrl/Cmd+Z 撤销')
      } catch (error) {
        get().notify((error as Error).message || '无法删除标注', 'error')
      }
      // <<< integration:course-reading-annotation
    },

    // >>> integration:course-reading-annotation
    createAnnotation: async (selection, kind, style, body) => {
      try {
        return await annotationService.create({ selection, kind, style, body })
      } catch (error) {
        get().notify((error as Error).message || '无法保存标注', 'error')
        return null
      }
    },

    updateAnnotation: async (annotationId, changes) => {
      try {
        await annotationService.update(annotationId, changes)
      } catch (error) {
        get().notify((error as Error).message || '无法修改标注', 'error')
        throw error
      }
    },

    undoAnnotation: async (resourceId) => {
      try {
        return await annotationService.undo(resourceId)
      } catch (error) {
        get().notify((error as Error).message || '撤销失败', 'error')
        return false
      }
    },

    ensureFileResource: async (fileId) => {
      const state = get()
      const file = state.files.find((f) => f.id === fileId)
      if (!file) return null
      const existing = documentResourceId(state, fileId)
      if (existing && state.resources[existing]?.availability !== 'deleted') return existing
      try {
        const resource = await resourceRegistry.ensureResource({ kind: 'document', sourceId: file.id })
        return resource.id
      } catch {
        return null
      }
    },

    setReadingState: (resourceId, patch) => {
      set((s) => {
        const now = Date.now()
        const states = s.readingStates ?? {}
        const previous = states[resourceId] ?? createReadingState({ resourceId, now })
        return {
          readingStates: {
            ...states,
            [resourceId]: patchReadingState(previous, patch, now)
          }
        }
      })
      // Zoom, scroll ratio and annotation visibility are view state.
      persist(true)
    },
    // <<< integration:course-reading-annotation

    // >>> integration:note-capture-editing
    createNote: (title, courseId, origin) => {
      const now = Date.now()
      const note: Note = { id: uid(), title, body: '', refs: [], createdAt: now, updatedAt: now, courseId, origin }
      set((s) => ({
        notes: [note, ...s.notes],
        workspace: { ...s.workspace, ...openNoteTab(s.workspace, note.id) },
        noteBlocks: { ...s.noteBlocks, [note.id]: [] },
        notePositions: {
          ...s.notePositions,
          [note.id]: {
            noteId: note.id,
            docRevision: revisionOf(''),
            selection: { from: 0, to: 0 },
            scrollTop: 0,
            updatedAt: now
          }
        }
      }))
      persist()
      return note.id
    },

    importNotes: (items) => {
      if (!items.length) return []
      const now = Date.now()
      const created: Note[] = []
      const nextBlocks: Record<string, NoteBlock[]> = {}
      const nextPositions: Record<string, WritingPosition> = {}
      let blockSeq = 0

      for (let i = 0; i < items.length; i++) {
        const item = items[i]
        const id = uid()
        const body = item.body ?? ''
        const docRevision = revisionOf(body)
        const stamp = now - i
        const blocks = reconcileBlocks({
          noteId: id,
          prev: [],
          body,
          docRevision,
          now: stamp,
          nextId: () => `blk-${id.slice(0, 6)}-${++blockSeq}`
        })
        created.push({
          id,
          title: item.title.trim() || '未命名笔记',
          body,
          refs: [],
          createdAt: stamp,
          updatedAt: stamp,
          courseId: item.courseId
        })
        nextBlocks[id] = blocks
        nextPositions[id] = {
          noteId: id,
          blockId: blocks[0]?.blockId,
          docRevision,
          selection: { from: 0, to: 0 },
          scrollTop: 0,
          updatedAt: stamp
        }
      }

      const firstId = created[0].id
      set((s) => ({
        notes: [...created, ...s.notes],
        workspace: { ...s.workspace, ...openNoteTab(s.workspace, firstId) },
        noteBlocks: { ...s.noteBlocks, ...nextBlocks },
        notePositions: { ...s.notePositions, ...nextPositions }
      }))
      persist()
      return created.map((note) => note.id)
    },

    selectNote: (id) => {
      if (!get().notes.some(note => note.id === id)) return
      set((s) => ({
        workspace: { ...s.workspace, ...openNoteTab(s.workspace, id) }
      }))
      persist()
    },
    // <<< integration:note-capture-editing

    updateNote: (id, patch) => {
      set((s) => ({
        notes: s.notes.map((n) => (n.id === id ? { ...n, ...patch, updatedAt: Date.now() } : n))
      }))
      persist()
    },

    renameNote: (id, title) => {
      const next = title.trim()
      if (!next) return
      const current = get().notes.find((n) => n.id === id)
      if (!current || current.title === next) return
      set((s) => ({
        notes: s.notes.map((n) => (n.id === id ? { ...n, title: next } : n))
      }))
      persist()
    },

    toggleNotePin: (id) => {
      set((s) => ({
        notes: s.notes.map((n) => (n.id === id ? { ...n, pinned: !n.pinned } : n))
      }))
      persist()
    },

    // >>> integration:note-capture-editing
    deleteNote: (id) => {
      const note = get().notes.find((item) => item.id === id)
      if (!note) return
      const deletedAt = Date.now()
      set((s) => ({
        notes: s.notes.filter((n) => n.id !== id),
        noteTrash: [{ ...note, deletedAt }, ...s.noteTrash],
        workspace: { ...s.workspace, ...closeNoteTab(s.workspace, id) }
      }))
      persist()
      useNoteUi.getState().showUndo({ noteId: id, title: note.title || '未命名笔记', at: deletedAt })
    },

    restoreNote: (id) => {
      const trashed = get().noteTrash.find((item) => item.id === id)
      if (!trashed) return
      const { deletedAt: _deletedAt, ...note } = trashed
      set((s) => ({
        notes: [note, ...s.notes],
        noteTrash: s.noteTrash.filter((item) => item.id !== id),
        workspace: { ...s.workspace, ...openNoteTab(s.workspace, id) }
      }))
      if (useNoteUi.getState().undoBanner?.noteId === id) useNoteUi.getState().showUndo(null)
      persist()
      get().notify('已恢复笔记')
    },

    restoreLastDeleted: () => {
      const banner = useNoteUi.getState().undoBanner
      if (!banner) return
      get().restoreNote(banner.noteId)
      useNoteUi.getState().showUndo(null)
    },

    insertCapture: async (command) => {
      const operationId = command.operationId ?? uid()
      const { targetNoteId: id, newNote } = command
      const previous = noteInsert.appliedResult(operationId)
      if (previous) return previous
      const note = get().notes.find(item => item.id === id)
      if (!newNote && !note) throw new Error('目标笔记不存在')
      if (!newNote && note) await ensureResource({ kind: 'note', sourceId: id, title: note.title })
      const before = note?.body ?? ''
      const result = await get().transactions.run(operationId, async (tx) => {
        if (newNote) {
          if (newNote.courseId && !get().courses.some(c => c.id === newNote.courseId)) throw new Error('请选择有效的课程。')
          await resourceRegistry.ensureResource({ kind: 'note', sourceId: id, title: newNote.title }, tx)
        }
        return noteInsert.insertCapture({ ...command, operationId }, tx)
      })
      const after = get().notes.find(item => item.id === id)
      if (after) {
        noteSessions.acceptExternalChange(
          id,
          before,
          after.body,
          get().noteBlocks[id],
          get().notePositions[id],
          operationId
        )
      }
      const committedPosition = get().notePositions[id]
      if (committedPosition?.selection) {
        useNoteUi.getState().requestCaret(id, committedPosition.selection.from)
      }
      return result
    },

    undoInsert: async (operationId) => {
      const committed = await get().transactions.run(`${operationId}:undo`, (tx) =>
        noteInsert.undo(operationId, tx)
      )
      if (!committed) return false
      noteSessions.forceBody(committed.noteId, committed.body, committed.blocks, committed.position)
      noteSessions.forgetOperation(committed.noteId, operationId, committed.insertion)
      if (committed.position?.selection) {
        useNoteUi.getState().requestCaret(committed.noteId, committed.position.selection.from)
      }
      return true
    },

    undoNoteEdit: async (noteId) => {
      const entry = noteSessions.peekUndo(noteId)
      if (!entry) return
      if (entry.operationId) {
        const ok = await get().undoInsert(entry.operationId)
        if (!ok) {
          get().notify('无法确认原摘录的位置，已保留笔记和来源链接', 'error')
          return
        }
        return
      }
      const popped = noteSessions.commitUndo(noteId)
      if (!popped) return
      get().updateNote(noteId, { body: popped.body })
      noteSessions.setSelection(noteId, popped.selection.from, popped.selection.to)
      useNoteUi.getState().requestCaret(noteId, popped.selection.from)
    },

    redoNoteEdit: (noteId) => {
      const entry = noteSessions.redo(noteId)
      if (!entry) return
      get().updateNote(noteId, { body: entry.body })
      noteSessions.setSelection(noteId, entry.selection.from, entry.selection.to)
      useNoteUi.getState().requestCaret(noteId, entry.selection.from)
    },

    saveNotePosition: (noteId, position, blocks) => {
      set((state) => ({
        notePositions: { ...state.notePositions, [noteId]: position },
        noteBlocks: { ...state.noteBlocks, [noteId]: blocks }
      }))
      persist()
    },

    ensureResource: (ref) => ensureResource(ref),

    closeNoteTab: (id) => {
      set((s) => ({
        workspace: { ...s.workspace, ...closeNoteTab(s.workspace, id) }
      }))
      persist()
    },

    /** Legacy API: routes through the single insert command. */
    insertToNote: (id, markdown, refs = []) => {
      if (!get().notes.some((n) => n.id === id)) return id
      const placement = capturePlacement(get().notePositions[id], get().noteBlocks[id] ?? [])
      void (async () => {
        try {
          const candidates: NoteSourceCandidate[] = []
          for (const ref of refs) {
            const file = get().files.find((item) => item.id === ref.fileId)
            if (!file) continue
            const resource = await ensureResource({ kind: 'document', sourceId: file.id, title: file.name })
            candidates.push({
              resourceId: resource.id,
              selector: { type: 'document-text', page: ref.page, quote: { exact: ref.quote } },
              relation: 'quotes',
              selected: true
            })
          }
          await get().insertCapture({
            targetNoteId: id,
            placement,
            contentMarkdown: markdown,
            sourceCandidates: candidates,
            operationId: uid()
          })
        } catch (error) {
          get().notify((error as Error).message || '插入失败', 'error')
        }
      })()
      return id
    },

    /** Legacy API: reader selection capture through the single insert command. */
    insertSelectionToNote: () => {
      const { selection, files, notes, workspace } = get()
      if (!selection) return
      const file = files.find((f) => f.id === selection.fileId)
      if (!file) return
      const targetId = captureTargetNoteId(notes, workspace.activeNoteId)
      if (!targetId) {
        useNoteUi.getState().openCapture({
          fileId: file.id, fileName: file.name, page: selection.page, text: selection.text,
          region: selection.draft?.kind === 'region' ? selection.draft : undefined,
          textAnchor: selection.draft?.kind === 'text' ? selection.draft : undefined
        })
        set({ selection: null })
        return
      }
      const selector = selection.draft?.selector ??
        { type: 'document-text' as const, page: selection.page, quote: { exact: selection.text } }
      noteSessions.flushPending()
      const placement = capturePlacement(
        noteSessions.positionOf(targetId) ?? get().notePositions[targetId],
        get().noteBlocks[targetId] ?? []
      )
      const operationId = uid()
      void (async () => {
        try {
          const resource = await ensureResource({ kind: 'document', sourceId: file.id, title: file.name })
          const markdown = await readerCapture(file, resource.id, selector, selection.draft?.revision,
            selection.page, selection.text, true, get().annotations)
          const result = await get().insertCapture({
            targetNoteId: targetId,
            placement,
            contentMarkdown: markdown,
            sourceCandidates: [{
              resourceId: resource.id,
              revision: selection.draft?.revision,
              selector,
              relation: 'quotes',
              selected: true
            }],
            operationId
          })
          if (get().selection === selection) set({ selection: null })
          const title = get().notes.find((item) => item.id === targetId)?.title ?? '笔记'
          useNoteUi.getState().setFeedback({
            noteId: targetId,
            blockId: result.insertedBlockId,
            operationId,
            label: `已加入《${title}》`,
            at: Date.now()
          })
          useNoteUi.getState().flashInsert(targetId, result.insertedBlockId, result.insertedRange.from, result.insertedRange.to)
        } catch (error) {
          get().notify((error as Error).message || '插入失败', 'error')
        }
      })()
    },

    /** Save to the confirmed note, independent of the last capture target or session course. */
    insertAnswerToNote: (messageId, targetId) => {
      const message = get().messages.find((m) => m.id === messageId)
      if (!message) return
      if (!get().notes.some(note => note.id === targetId)) return
      const session = get().sessions.find((item) => item.id === message.sessionId)
      const rawBody = prepareMessageUiForNote(stripCiteLines(message.content)).trim()
      if (!hasAnswerBody(rawBody)) return
      noteSessions.flushPending()
      const placement = capturePlacement(
        noteSessions.positionOf(targetId) ?? get().notePositions[targetId],
        get().noteBlocks[targetId] ?? []
      )
      void (async () => {
        try {
          const { candidates, resourceTitles, docKeyToResourceId } = await answerSources(
            message, rawBody, false, get().files, ensureResource, session?.title
          )
          const contentMarkdown = buildAnswerCaptureMarkdown({
            content: rawBody, candidates, resourceTitles, docKeyToResourceId
          })
          await get().insertCapture({
            targetNoteId: targetId,
            placement,
            contentMarkdown,
            sourceCandidates: candidates,
            operationId: uid()
          })
          get().notify('回答已加入笔记')
        } catch (error) {
          get().notify((error as Error).message || '插入失败', 'error')
        }
      })()
    },
    // <<< integration:note-capture-editing

    setActiveModel: (connectionId, modelId) => {
      set({ activeModel: { connectionId, modelId } })
      persist()
    },

    updateConnection: (id, patch) => {
      set((s) => ({ connections: s.connections.map((c) => (c.id === id ? { ...c, ...patch } : c)) }))
      persist()
    },

    setConnectionEndpoint: (id, endpointId) => {
      const connection = get().connections.find((c) => c.id === id)
      const preset = connection ? presetOf(connection) : undefined
      const endpoint = endpointOf(preset, endpointId)
      if (!connection || !preset || !endpoint) return
      const nextModels = hotPresetModels(preset, endpoint.id)
      const nextIds = nextModels.slice(0, 6).map((m) => m.id)
      const nextDefault = nextIds[0]
      const nextHasKey = Boolean(connection.endpointKeys?.[endpoint.id])
      set((s) => {
        const connections = s.connections.map((c) => (c.id === id
          ? {
              ...c,
              endpointId: endpoint.id,
              baseUrl: endpoint.baseUrl,
              protocol: endpoint.protocol ?? preset.protocol,
              hasKey: nextHasKey,
              models: undefined,
              modelsFetchedAt: undefined,
              enabledModelIds: nextIds.length ? nextIds : c.enabledModelIds,
              defaultModelId: nextDefault ?? c.defaultModelId
            }
          : c))
        const activeModel = s.activeModel.connectionId === id && nextDefault
          ? { connectionId: id, modelId: nextDefault }
          : s.activeModel
        return { connections, activeModel }
      })
      persist()
      if (nextHasKey && preset.modelList === 'api') {
        void get().refreshModels(id, true)
      }
    },

    toggleModel: (connectionId, modelId, enabled) => {
      set((s) => ({
        connections: s.connections.map((c) => {
          if (c.id !== connectionId) return c
          const ids = enabled
            ? (c.enabledModelIds.includes(modelId) ? c.enabledModelIds : [...c.enabledModelIds, modelId])
            : c.enabledModelIds.filter((item) => item !== modelId)
          return { ...c, enabledModelIds: ids, defaultModelId: ids.includes(c.defaultModelId ?? '') ? c.defaultModelId : ids[0] }
        })
      }))
      const state = get()
      const connection = state.connections.find((c) => c.id === connectionId)
      if (connection && state.activeModel.connectionId === connectionId && !enabled) {
        const next = connection.defaultModelId
        if (next) set({ activeModel: { connectionId, modelId: next } })
      }
      persist()
    },

    addModel: (connectionId, modelId) => {
      const trimmed = modelId.trim()
      if (!trimmed) return
      set((s) => ({
        connections: s.connections.map((c) => (c.id === connectionId
          ? {
              ...c,
              enabledModelIds: c.enabledModelIds.includes(trimmed) ? c.enabledModelIds : [...c.enabledModelIds, trimmed],
              defaultModelId: c.defaultModelId ?? trimmed
            }
          : c))
      }))
      persist()
    },

    setDefaultModel: (connectionId, modelId) => {
      set((s) => ({ connections: s.connections.map((c) => (c.id === connectionId ? { ...c, defaultModelId: modelId } : c)) }))
      persist()
    },

    saveKey: async (id, key) => {
      const current = get().connections.find((c) => c.id === id)
      const endpointId = current?.endpointId
      const epKey = endpointId || 'standard'
      await window.cs.setKey(id, key, endpointId)
      set((s) => ({
        connections: s.connections.map((c) => (c.id === id
          ? { ...c, hasKey: true, endpointKeys: { ...(c.endpointKeys ?? {}), [epKey]: true } }
          : c))
      }))
      const connection = get().connections.find((c) => c.id === id)
      if (connection && presetOf(connection)?.modelList === 'api') await get().refreshModels(id, true)
    },

    clearKey: async (id) => {
      const current = get().connections.find((c) => c.id === id)
      const endpointId = current?.endpointId
      const epKey = endpointId || 'standard'
      await window.cs.clearKey(id, endpointId)
      set((s) => ({
        connections: s.connections.map((c) => (c.id === id
          ? { ...c, hasKey: false, endpointKeys: { ...(c.endpointKeys ?? {}), [epKey]: false } }
          : c))
      }))
    },

    setAuthMethod: (id, method) => {
      set((s) => ({ connections: s.connections.map((c) => (c.id === id ? { ...c, authMethod: method } : c)) }))
      persist()
    },

    refreshAuth: async () => {
      const auth = await window.cs.authState()
      set((s) => ({ connections: s.connections.map((c) => withAuth(c, auth[c.id])) }))
    },

    setOAuthClientSecret: async (id, secret) => {
      await window.cs.setOAuthClient(id, secret)
      await get().refreshAuth()
    },

    beginOAuth: async (id) => {
      const connection = get().connections.find((c) => c.id === id)
      const preset = connection ? presetOf(connection) : undefined
      if (!connection || !preset?.oauth) {
        get().notify('该服务没有配置 OAuth', 'error')
        return
      }
      const clientId = (connection.oauthClientId || preset.oauth.clientId || '').trim()
      if (!clientId) {
        get().notify('请先填写 OAuth 客户端 ID', 'error')
        return
      }
      get().notify('已打开浏览器，请完成授权')
      const result = await window.cs.oauthBegin({ connectionId: id, oauth: preset.oauth, clientId })
      await get().refreshAuth()
      get().notify(result.message, result.ok ? 'info' : 'error')
      if (result.ok && preset.modelList === 'api') {
        void get().refreshModels(id, true)
      }
    },

    signOut: async (id) => {
      const connection = get().connections.find((c) => c.id === id)
      if (!connection) return
      if (connection.authMethod === 'oauth') await window.cs.oauthSignout(id)
      else await window.cs.subscriptionSignout(id)
      await get().refreshAuth()
      get().notify('已退出授权')
    },

    detectSources: (sources) => window.cs.subscriptionDetect(sources),

    importSource: async (id, source) => {
      const result = await window.cs.subscriptionImport(id, source)
      await get().refreshAuth()
      get().notify(result.message, result.ok ? 'info' : 'error')
      const connection = get().connections.find((c) => c.id === id)
      if (result.ok && connection && presetOf(connection)?.modelList === 'api') {
        void get().refreshModels(id, true)
      }
      return result
    },

    refreshSubscription: async (id) => {
      const result = await window.cs.subscriptionRefresh(id)
      await get().refreshAuth()
      get().notify(result.message, result.ok ? 'info' : 'error')
    },

    refreshRemoteCatalog: async (quiet = false) => {
      try {
        const res = await window.cs.refreshModelCatalog?.()
        if (res?.catalog) {
          setRemoteCatalog(res.catalog)
          set((s) => ({ catalogVersion: s.catalogVersion + 1, remoteCatalogFetchedAt: res.catalog!.fetchedAt }))
        }
        if (!quiet) {
          get().notify(res?.ok ? '远程模型目录已更新' : (res?.message || '远程目录更新失败'), res?.ok ? 'info' : 'error')
        }
      } catch (err) {
        if (!quiet) get().notify((err as Error).message || '远程目录更新失败', 'error')
      }
    },

    refreshModels: async (id, quiet = false) => {
      const connection = get().connections.find((c) => c.id === id)
      if (!connection) return
      const preset = presetOf(connection)
      if (preset?.modelList === 'registry') {
        await get().refreshRemoteCatalog(quiet)
        return
      }
      const lockKey = `${connection.id}::${connection.endpointId || 'standard'}`
      if (inflightModelRefresh.has(lockKey)) return
      inflightModelRefresh.add(lockKey)
      try {
        const result = await window.cs.listModels({
          connectionId: connection.id,
          endpointId: connection.endpointId,
          protocol: connection.protocol,
          baseUrl: connection.baseUrl,
          authMethod: connection.authMethod,
          projectId: connection.oauthProjectId
        })
        if (!result.ok) {
          if (!quiet) get().notify(result.message, 'error')
          return
        }
        const latest = get().connections.find((c) => c.id === id)
        if (!latest || (latest.endpointId || 'standard') !== (connection.endpointId || 'standard')) return
        const models = mergeDiscovered(latest, result.models)
        const picked = reconcileEnabled(latest, models)
        set((s) => {
          const connections = s.connections.map((c) => (c.id === id
            ? { ...c, models, modelsFetchedAt: Date.now(), ...picked }
            : c))
          const retired = s.activeModel.connectionId === id &&
            !picked.enabledModelIds.includes(s.activeModel.modelId)
          return {
            connections,
            activeModel: retired && picked.defaultModelId
              ? { connectionId: id, modelId: picked.defaultModelId }
              : s.activeModel
          }
        })
        persist(quiet)
        if (!quiet) get().notify(result.message)
      } finally {
        inflightModelRefresh.delete(lockKey)
      }
    },

    refreshStaleModels: async (targetId) => {
      const now = Date.now()
      const candidates = get().connections.filter((c) => {
        if (targetId && c.id !== targetId) return false
        const preset = presetOf(c)
        if (!preset || preset.modelList !== 'api') return false
        if (!authReady(c)) return false
        return !c.models?.length || !c.modelsFetchedAt || now - c.modelsFetchedAt > MODEL_REFRESH_TTL_MS
      })
      if (!candidates.length) return
      await Promise.allSettled(candidates.map((c) => get().refreshModels(c.id, true)))
    },

    refreshAllReadyModels: async () => {
      if (get().refreshingModels) return
      set({ refreshingModels: true })
      try {
        const readyApi = get().connections.filter((c) => presetOf(c)?.modelList === 'api' && authReady(c))
        await Promise.allSettled([
          get().refreshRemoteCatalog(true),
          ...readyApi.map((c) => get().refreshModels(c.id, true))
        ])
        get().notify('模型列表已刷新')
      } finally {
        set({ refreshingModels: false })
      }
    },

    setAttachPageImage: (value) => {
      set((s) => ({ workspace: { ...s.workspace, attachPageImage: value } }))
      persist()
    },

    startRewrite: async (target, instruction) => {
      const state = get()
      if (state.rewrite?.status === 'streaming') return
      const note = state.notes.find((n) => n.id === state.workspace.activeNoteId) ?? state.notes[0]
      if (!note || !matchesRewriteTarget(target, note, target.mode)) {
        state.notify('笔记已变化，请重新选择要整理的片段', 'error')
        return
      }
      const active = activeRoute(state.connections, state.activeModel)
      if (!active) {
        state.notify('先选择一个模型', 'error')
        return
      }
      const reqId = uid()
      set({ rewrite: { ...target, reqId, text: '', status: 'streaming', error: undefined } })
      try {
        const started = await window.cs.startAI(reqId, {
          route: routeOf(active.connection, active.model),
          system: REWRITE_PROMPT,
          messages: [{ role: 'user', content: instruction + '\n\n---\n' + target.original }],
          demoText: active.connection.protocol === 'demo' ? '（演示模式）\n' + target.original : undefined
        })
        if (!started) throw new Error('整理未启动')
      } catch (error) {
        get().handleAIEvent({ type: 'error', reqId, message: (error as Error).message })
      }
    },

    cancelRewrite: () => {
      const rewrite = get().rewrite
      if (rewrite?.status === 'streaming') window.cs.cancelAI(rewrite.reqId)
      set({ rewrite: null })
    },

    sendQuestion: async (question, draft): Promise<true | void> => {
      const state = get()
      const file = state.files.find((f) => f.id === state.workspace.activeTab)
      if (!file) {
        state.notify('请先打开一份资料', 'error')
        return
      }
      if (state.streaming) return
      const trimmed = question.trim()
      if (!trimmed) return
      const active = activeRoute(state.connections, state.activeModel)
      if (!active) {
        state.notify('请先在模型服务里启用一个模型', 'error')
        return
      }
      const { connection, model } = active
      if (connection.protocol !== 'demo' && !authReady(connection)) {
        state.notify(
          connection.authMethod === 'api-key'
            ? '请先在模型服务中填写该服务的 API Key'
            : '请先在模型服务中完成该服务的授权',
          'error'
        )
        return
      }
      const { selection, page } = questionTarget(state.workspace, state.selection)
      if (file.pageCount && page > file.pageCount) {
        state.notify('引用页已失效，请重新选择原文。', 'error')
        return
      }
      const pages = textCache.get(file.id) ?? []
      const scope = state.workspace.contextScope
      // >>> integration:course-reading-annotation
      const anchorDraft = selection?.draft
      // Keep the original anchor for backlinks without pretending a point is a crop.
      const selectionDraft = selection?.pageContext ? null : anchorDraft ?? null
      const selectedAnnotationId = anchorDraft && 'annotationId' in anchorDraft.selector
        ? anchorDraft.selector.annotationId : undefined
      // Suggestions can run while the composer contains an unrelated draft.
      const originAnnotationId = draft ? selectedAnnotationId : undefined
      // <<< integration:course-reading-annotation
      const now = Date.now()
      const current = state.sessions.find((item) => item.id === state.workspace.activeSessionId)
      const reason = questionBlockReason(state.workspace.activeSessionId, current, file.id)
      if (reason) {
        state.notify(reason, 'error')
        return
      }
      const session: Session = current ?? {
        id: uid(),
        courseId: file.courseId,
        scopeFileIds: [file.id],
        lastFileId: file.id,
        title: sessionTitle(trimmed),
        createdAt: now,
        updatedAt: now
      }
      const scopedFilesRec = (scope === 'file' ? session.scopeFileIds : [file.id])
        .map((fid) => state.files.find((f) => f.id === fid))
        .filter((f): f is FileRec => Boolean(f))

      // Ensure extracted text is loaded for all scoped files before assembling context.
      for (const scopedFile of scopedFilesRec) {
        if (!textCache.has(scopedFile.id)) {
          const loaded = await window.cs.getText(scopedFile.id).catch(() => null)
          if (loaded) textCache.set(scopedFile.id, loaded)
        }
      }
      const activePages = textCache.get(file.id) ?? pages
      const scopedNotes = (scope === 'file' ? session.scopeNoteIds ?? [] : [])
        .map((nid) => state.notes.find((n) => n.id === nid))
        .filter((n): n is Note => Boolean(n))
        .map((n) => ({ id: n.id, title: n.title || '未命名笔记', body: n.body }))

      const includeAnnotations = session.includeAnnotations ?? true
      const pageAnnotations: PageAnnotationInput[] = includeAnnotations
        ? collectPageAnnotations(file.id, page, state)
        : []

      const wantsImage = supportsImage(model) && state.workspace.attachPageImage && isPdfMode(file)
      let image: PageImage | null = null
      let focusSelection = selection?.pageContext ? null : selection
      let previewImageId: string | undefined
      if (selection && selectionDraft?.kind === 'region') {
        if (connection.protocol === 'demo') {
          state.notify('区域提问需要选择在线模型。', 'error')
          return
        }
        try {
          const region = await regionInput(file, selectionDraft, supportsImage(model))
          image = region.image
          // Text-only models get the intersecting lines. The crop remains local for later notes.
          previewImageId = await saveRegionImage(await region.screenshot())
          focusSelection = { ...selection, text: region.text }
        } catch (error) {
          state.notify((error as Error).message || '无法读取标注区域，请重试。', 'error')
          return
        }
      } else if (wantsImage) {
        try { image = await renderPageImage(file.id, page) } catch { image = null }
        if (!image) {
          state.notify('本页截图未生成，请等待页面加载或移除截图。', 'error')
          return
        }
      }

      const sessionHistory = state.messages.filter((m) => m.sessionId === session.id)

      const webSearchCapable = connection.protocol !== 'demo'

      const assembled = assembleContext({
        activeFile: { id: file.id, name: file.name, pages: activePages },
        page,
        scope,
        selection: focusSelection,
        region: selectionDraft?.kind === 'region',
        scopedFiles: scopedFilesRec.map((f) => ({ id: f.id, name: f.name, pages: textCache.get(f.id) ?? [] })),
        scopedNotes,
        pageAnnotations,
        history: sessionHistory,
        question: trimmed,
        contextWindow: model.contextWindow,
        summary: session.summary,
        summaryUpToId: session.summaryUpToId,
        contextResetAfterId: session.contextResetAfterId,
        toolsCapable: supportsTools(model),
        enableStudyTools: state.workspace.enableStudyTools ?? true,
        webSearchCapable,
        enableWebSearch: state.workspace.enableWebSearch ?? true,
        enableSmartUi: state.workspace.enableSmartUi ?? true,
        isDemo: connection.protocol === 'demo',
        hasImage: Boolean(image)
      })

      const finalMessages: AIMessage[] = assembled.messages.map((msg, idx) => {
        if (idx === assembled.messages.length - 1 && image && typeof msg.content === 'string') {
          return {
            ...msg,
            content: [
              { type: 'text', text: msg.content },
              { type: 'image', mediaType: image.mediaType, data: image.data }
            ]
          }
        }
        return msg
      })

      const toolScope: ToolScope | undefined = assembled.toolsEnabled
        ? {
            docs: assembled.docRegistry.map((entry) => ({
              docKey: entry.docKey,
              fileId: entry.fileId,
              name: entry.fileName,
              pageCount: (textCache.get(entry.fileId) ?? []).length
            })),
            notes: scopedNotes
          }
        : undefined

      const userMessage: ChatMessage = {
        id: uid(),
        role: 'user',
        originAnnotationId,
        content: trimmed,
        createdAt: Date.now(),
        sessionId: session.id,
        contextLabel: assembled.label,
        fileId: file.id,
        page
      }
      const assistant: ChatMessage = {
        id: uid(),
        role: 'assistant',
        questionMessageId: userMessage.id,
        smartUiDisabled: assembled.cards.limit === 0 || undefined,
        originAnnotationId,
        content: '',
        createdAt: Date.now(),
        sessionId: session.id,
        status: 'streaming',
        providerName: connection.name,
        model: model.modelId,
        fileId: file.id,
        page,
        withImage: Boolean(image),
        contextReceipt: assembled.receipt,
        evidence: {
          ...assembled.evidence,
          hash: file.hash,
          region: selectionDraft?.kind === 'region',
          regionDraft: selectionDraft?.kind === 'region' ? { ...selectionDraft, previewImageId } : undefined,
          rects: selectionDraft?.kind === 'region'
            ? [cropBounds(selectionDraft.selector.geometry)!]
            : selectionDraft?.selector.type === 'document-text' ? selectionDraft.selector.rects : undefined
        },
        docRegistry: assembled.docRegistry.map(entry => ({
          ...entry, hash: state.files.find(f => f.id === entry.fileId)?.hash
        })),
        toolTrace: []
      }
      // Text extraction and page rendering can outlive a tab change or another edit.
      const latest = get()
      if (latest.streaming || latest.workspace.activeTab !== file.id ||
          latest.workspace.activeSessionId !== state.workspace.activeSessionId) return
      if (latest.activeModel !== state.activeModel || latest.workspace.contextScope !== scope || latest.selection !== state.selection ||
          questionTarget(latest.workspace, latest.selection).page !== page ||
          latest.workspace.attachPageImage !== state.workspace.attachPageImage ||
          latest.workspace.enableWebSearch !== state.workspace.enableWebSearch ||
          latest.workspace.enableSmartUi !== state.workspace.enableSmartUi ||
          latest.workspace.enableStudyTools !== state.workspace.enableStudyTools ||
          latest.sessions.find((item) => item.id === session.id) !== current ||
          scopedNotes.some((note) => !latest.notes.some((n) => n.id === note.id && n.body === note.body))) {
        latest.notify('提问范围或内容已变化，请确认后重新发送。')
        return
      }
      const pending = currentDraft(latest.questionDrafts, latest.workspace)
      if (draft && (pending !== draft || draft.text !== question)) return
      const reqId = uid()
      if (selection) retrySelections.set(userMessage, selection)
      pendingAutoCompact.set(reqId, { sessionId: session.id, shouldAutoCompact: assembled.shouldAutoCompact })
      // On the first question the provisional composer becomes a real session.
      // A suggested prompt may start it while the user has an unrelated draft.
      const workspace = { ...latest.workspace, activeSessionId: session.id }
      let questionDrafts = latest.questionDrafts
      if (pending && pending.sessionId !== session.id) {
        questionDrafts = editDraft(clearSentDraft(questionDrafts, pending), workspace, pending.text)
      }
      const submitted = draft && currentDraft(questionDrafts, workspace)
      const reasoningEffort = connection.protocol !== 'demo' &&
        supportsReasoning(model) &&
        latest.workspace.reasoningEffort &&
        latest.workspace.reasoningEffort !== 'auto'
        ? latest.workspace.reasoningEffort
        : undefined
      const assistantMessage: ChatMessage = reasoningEffort
        ? { ...assistant, reasoningEffort }
        : assistant
      set((s) => ({
        sessions: s.sessions.some((item) => item.id === session.id)
          ? s.sessions.map((item) => (item.id === session.id ? { ...item, updatedAt: now, lastFileId: file.id } : item))
          : [...s.sessions, session],
        workspace,
        questionDrafts,
        messages: [...s.messages, userMessage, assistantMessage],
        streaming: { reqId, messageId: assistant.id, sessionId: session.id, cards: assembled.cards },
        selection: selectedAnnotationId && !draft && selection ? { ...selection, sessionId: session.id } : null
      }))
      persist()

      const demoText = connection.protocol === 'demo' ? demoAnswer({
        fileName: file.name, page, pageText: activePages[page - 1] ?? '', selectedText: focusSelection?.text,
        question: trimmed, docKey: assembled.docRegistry.find(d => d.fileId === file.id)?.docKey
      }) : undefined
      try {
        const started = await window.cs.startAI(reqId, {
          route: routeOf(connection, model),
          system: assembled.system,
          cacheSystem: assembled.cacheSystem,
          messages: finalMessages,
          demoText,
          enableTools: assembled.toolsEnabled,
          toolScope,
          enableWebSearch: assembled.webSearchEnabled,
          reasoningEffort
        })
        if (!started) throw new Error('问题未能发送，请重试')
        if (submitted) set((s) => ({ questionDrafts: clearSentDraft(s.questionDrafts, submitted) }))
      } catch (error) {
        if (originAnnotationId && !get().selection && get().workspace.activeSessionId === session.id && selection) {
          set({ selection: { ...selection, sessionId: session.id } })
        }
        get().handleAIEvent({ type: 'error', reqId, message: (error as Error).message || '问题未能发送，请重试' })
        return
      }
      // >>> integration:course-reading-annotation
      // Only a message that actually started creates the asks_about relation.
      if (anchorDraft && (!selectedAnnotationId || originAnnotationId)) {
        try {
          await createAsksAboutLink(
            { selection: anchorDraft, messageId: userMessage.id, conversationId: session.id },
            {
              transactions,
              anchorService,
              linkService,
              resourceRegistry,
              now: () => Date.now(),
              nextId: () => uid()
            }
          )
        } catch {
          get().notify('问题已发送，但来源关系建立失败', 'error')
        }
      }
      // <<< integration:course-reading-annotation
      return true
    },

    retryQuestion: (messageId) => {
      const state = get()
      const { workspace, messages } = state
      const answer = messages.find(m => m.id === messageId && m.sessionId === workspace.activeSessionId)
      if (!answer || answer.role !== 'assistant' || state.streaming) return
      const question = messages.find(m => m.id === answer.questionMessageId && m.role === 'user' && m.sessionId === answer.sessionId)
      const file = state.files.find(f => f.id === answer.fileId)
      const evidence = answer.evidence
      const page = answer.page ?? 1
      if (!question || !file || file.missing || (file.pageCount && page > file.pageCount) ||
          (evidence?.hash && evidence.hash !== file.hash)) {
        state.notify('原问题或资料已变化，请重新选择来源后提问。', 'error')
        return
      }
      if (workspace.activeTab !== file.id) {
        state.notify('请先切回《' + file.name + '》再重试。')
        return
      }
      const pending = currentDraft(state.questionDrafts, workspace)
      const original = retrySelections.get(question)
      const selection = original ?? (evidence?.regionDraft || evidence?.text
        ? { fileId: file.id, page, text: evidence.text ?? '区域标注', draft: evidence.regionDraft }
        : null)
      const sameSelection = Boolean(state.selection && selection &&
        state.selection.fileId === selection.fileId &&
        state.selection.page === selection.page &&
        state.selection.text === selection.text &&
        state.selection.draft === selection.draft)
      if ((pending && pending.text.trim() !== question.content) ||
          (state.selection && !sameSelection)) {
        state.notify('已保留当前草稿和选区，请先发送或清空后再重试。')
        return
      }
      const mode = answer.contextReceipt?.mode
      const scope = mode === 'full' || mode === 'retrieved' ? 'file' : mode ?? 'selection'
      if (workspace.pages[file.id] !== page) state.setPage(file.id, page)
      set(s => ({
        workspace: { ...s.workspace, contextScope: scope, attachPageImage: Boolean(answer.withImage && !evidence?.region) },
        selection: selection ? { ...selection, sessionId: answer.sessionId } : null,
        questionDrafts: editDraft(s.questionDrafts, s.workspace, pending?.text ?? question.content),
        composerFocus: s.composerFocus + 1
      }))
      state.notify(!original && evidence?.truncated
        ? '仅恢复了上次发送的选区片段，请核对后发送。'
        : '已恢复原问题，请核对来源后发送。')
    },

    stopAnswer: (reqId) => {
      const { streaming, workspace } = get()
      if (streaming?.reqId !== reqId || streaming.sessionId !== workspace.activeSessionId) return
      window.cs.cancelAI(reqId)
    },

    handleAIEvent: (event) => {
      if (handleStudioEvent(studioPending, event)) return
      const state = get()
      const rewrite = state.rewrite
      if (rewrite && rewrite.reqId === event.reqId) {
        if (event.type === 'delta') {
          set((s) => ({ rewrite: s.rewrite ? { ...s.rewrite, text: s.rewrite.text + (event.delta || '') } : null }))
          return
        }
        if (event.type === 'done') {
          const text = event.text || rewrite.text
          set({ rewrite: text.trim()
            ? { ...rewrite, text, status: 'done' }
            : { ...rewrite, status: 'error', error: '整理结果为空，请重试' } })
          return
        }
        if (event.type === 'error') {
          set((s) => ({ rewrite: s.rewrite ? { ...s.rewrite, status: 'error', error: event.message || '整理失败' } : null }))
          return
        }
      }
      const streaming = state.streaming
      if (!streaming || streaming.reqId !== event.reqId) return

      if (event.type === 'tool' && event.toolEvent) {
        const te = event.toolEvent
        set((s) => ({
          messages: s.messages.map((m) => {
            if (m.id !== streaming.messageId) return m
            const prev = m.toolTrace ?? []
            if (te.phase === 'start') {
              return { ...m, toolTrace: [...prev, { tool: te.tool, label: te.label, status: 'running' as const }] }
            }
            const nextStatus: 'done' | 'error' = te.phase === 'error' ? 'error' : 'done'
            let updated = false
            const nextTrace = prev.map((item, idx) => {
              if (!updated && idx === prev.length - 1 && item.tool === te.tool && item.status === 'running') {
                updated = true
                return { ...item, label: te.label || item.label, summary: te.summary, status: nextStatus }
              }
              return item
            })
            if (!updated) nextTrace.push({ tool: te.tool, label: te.label, summary: te.summary, status: nextStatus })
            return { ...m, toolTrace: nextTrace }
          })
        }))
        return
      }

      if (event.type === 'reasoning') {
        if (!reasoningStartedAt.has(event.reqId)) {
          reasoningStartedAt.set(event.reqId, Date.now())
        }
        const delta = event.delta ?? event.reasoning ?? ''
        if (!delta) return
        set((s) => ({
          messages: s.messages.map((m) =>
            m.id === streaming.messageId ? { ...m, reasoning: (m.reasoning ?? '') + delta } : m
          )
        }))
        return
      }

      if (event.type === 'delta') {
        const delta = event.delta || ''
        const startAt = reasoningStartedAt.get(event.reqId)
        const elapsed = startAt ? Math.max(100, Date.now() - startAt) : undefined
        if (startAt) reasoningStartedAt.delete(event.reqId)
        set((s) => ({
          messages: s.messages.map((m) =>
            m.id === streaming.messageId
              ? {
                  ...m,
                  content: m.content + delta,
                  ...(elapsed != null && m.reasoningMs == null ? { reasoningMs: elapsed } : {})
                }
              : m
          )
        }))
        return
      }

      if (event.type === 'done') {
        const autoMeta = pendingAutoCompact.get(event.reqId)
        pendingAutoCompact.delete(event.reqId)
        const startAt = reasoningStartedAt.get(event.reqId)
        reasoningStartedAt.delete(event.reqId)
        const message = get().messages.find((m) => m.id === streaming.messageId)
        const fallbackFileId = message?.fileId ?? get().workspace.activeTab ?? undefined
        const registry = message?.docRegistry?.length
          ? message.docRegistry
          : (fallbackFileId
              ? [{ docKey: 'D1', fileId: fallbackFileId, fileName: get().files.find((f) => f.id === fallbackFileId)?.name ?? '' }]
              : [])
        const multiDocs = registry.map((entry) => ({
          docKey: entry.docKey,
          fileId: entry.fileId,
          pages: textCache.get(entry.fileId) ?? []
        }))
        const raw = event.text ?? message?.content ?? ''
        const parsed = parseAnswerMulti(streaming.cards ? flattenMessageUiToMarkdown(raw, undefined, streaming.cards) : raw, multiDocs, fallbackFileId)
        const empty = !hasAnswerBody(parsed.content)
        if (!event.stopped && !empty && message?.questionMessageId) {
          const question = state.messages.find(m => m.id === message.questionMessageId)
          if (question) {
            retrySelections.delete(question)
            if (streaming.cards && !message.smartUiDisabled && state.workspace.enableSmartUi !== false) {
              parsed.content = withSortingDemo(parsed.content, question.content, streaming.cards, () => {
                const session = state.sessions.find(s => s.id === streaming.sessionId)
                const history = state.messages.filter(m => m.sessionId === streaming.sessionId)
                return completedHistory(history, session?.contextResetAfterId).slice(-2)
              })
            }
          }
        }
        const finalReasoning = (event.reasoning ?? message?.reasoning ?? '').trim() || undefined
        const finalReasoningMs = event.reasoningMs ?? message?.reasoningMs ??
          (finalReasoning && startAt ? Math.max(100, Date.now() - startAt) : undefined)
        set((s) => ({
          streaming: null,
          messages: s.messages.map((m) =>
            m.id === streaming.messageId
              ? {
                  ...m,
                  content: empty ? '' : parsed.content,
                  citations: parsed.citations,
                  evidence: m.evidence?.region && m.withImage && parsed.hasTextLedger
                    ? { ...m.evidence, hasTextLedger: true } : m.evidence,
                  reasoning: finalReasoning,
                  reasoningMs: finalReasoningMs,
                  usage: event.usage ?? m.usage,
                  webSources: event.webSources?.length ? event.webSources : m.webSources,
                  status: event.stopped ? 'stopped' : empty ? 'error' : 'done',
                  error: !event.stopped && empty ? '模型未返回回答正文，请重新尝试。' : undefined
                }
              : m
          )
        }))
        persist()
        if (!event.stopped && !empty && autoMeta?.shouldAutoCompact && get().workspace.autoCompact) {
          void get().compactSession(autoMeta.sessionId, { silent: true })
        }
        return
      }

      if (event.type === 'error') {
        pendingAutoCompact.delete(event.reqId)
        reasoningStartedAt.delete(event.reqId)
        set((s) => ({
          streaming: null,
          messages: s.messages.map((m) =>
            m.id === streaming.messageId
              ? { ...m, status: 'error', error: event.message || '请求失败', content: streaming.cards ? flattenMessageUiToMarkdown(m.content, undefined, streaming.cards) : m.content }
              : m
          )
        }))
        get().notify(event.message || 'AI 请求失败', 'error')
        persist()
      }
    },

    focusComposer: () => set((s) => ({ composerFocus: s.composerFocus + 1 })),
    // >>> integration:unified-content-index
    focusMessage: (messageId) => set({ messageFocus: { messageId, nonce: Date.now() }, view: 'workspace' }),
    // <<< integration:unified-content-index

    createNoteLink: async (fromNoteId, toNoteId) => {
      const fromNote = get().notes.find((n) => n.id === fromNoteId)
      const toNote = get().notes.find((n) => n.id === toNoteId)
      if (!fromNote || !toNote) throw new Error('目标笔记不存在')
      const fromRes = await ensureResource({ kind: 'note', sourceId: fromNote.id, title: fromNote.title || '未命名笔记' })
      const toRes = await ensureResource({ kind: 'note', sourceId: toNote.id, title: toNote.title || '未命名笔记' })
      const linkId = uid()
      const now = Date.now()
      const fromBlocks = get().noteBlocks[fromNote.id] ?? []
      const fromBlockId = get().notePositions[fromNote.id]?.blockId ?? fromBlocks[0]?.blockId
      await transactions.run(uid(), (tx) => {
        const fromAnchor = anchorService.createOrReuse({
          id: uid(),
          resourceId: fromRes.id,
          revision: fromRes.revision,
          selector: fromBlockId ? { type: 'note-block', blockId: fromBlockId } : { type: 'resource' }
        }, tx)
        const toAnchor = anchorService.createOrReuse({
          id: uid(),
          resourceId: toRes.id,
          revision: toRes.revision,
          selector: { type: 'resource' },
          snapshot: { text: toNote.title || '未命名笔记', label: toNote.title || '未命名笔记' }
        }, tx)
        linkService.createLink({
          id: linkId,
          fromAnchorId: fromAnchor.id,
          toAnchorId: toAnchor.id,
          relation: 'references',
          createdBy: 'user',
          verification: 'user_confirmed',
          createdAt: now
        }, tx)
      })
      return { linkId, label: toNote.title || '未命名笔记' }
    },

    createMessageLink: async (fromNoteId, sessionId, messageId, quote) => {
      const message = get().messages.find(m => m.id === messageId && m.sessionId === sessionId)
      const cardRevision = message && cardAnswerRevision(message.content)
      const fromNote = get().notes.find((n) => n.id === fromNoteId)
      const session = get().sessions.find((s) => s.id === sessionId)
      if (!fromNote || !session) throw new Error('目标会话或笔记不存在')
      const fromRes = await ensureResource({ kind: 'note', sourceId: fromNote.id, title: fromNote.title || '未命名笔记' })
      const convRes = await ensureResource({ kind: 'conversation', sourceId: session.id, title: session.title || 'AI 会话' })
      const linkId = uid()
      const now = Date.now()
      const fromBlocks = get().noteBlocks[fromNote.id] ?? []
      const fromBlockId = get().notePositions[fromNote.id]?.blockId ?? fromBlocks[0]?.blockId
      await transactions.run(uid(), (tx) => {
        const fromAnchor = anchorService.createOrReuse({
          id: uid(),
          resourceId: fromRes.id,
          revision: fromRes.revision,
          selector: fromBlockId ? { type: 'note-block', blockId: fromBlockId } : { type: 'resource' }
        }, tx)
        const toAnchor = anchorService.createOrReuse({
          id: uid(),
          resourceId: convRes.id,
          revision: convRes.revision,
          selector: { type: 'message', messageId, cardRevision, quote: { exact: quote.slice(0, 140) } },
          snapshot: { text: quote.slice(0, 140), label: `${session.title} · 回答` }
        }, tx)
        linkService.createLink({
          id: linkId,
          fromAnchorId: fromAnchor.id,
          toAnchorId: toAnchor.id,
          relation: 'derived_from',
          createdBy: 'user',
          verification: 'user_confirmed',
          createdAt: now
        }, tx)
      })
      return { linkId, label: `${session.title} · 回答` }
    },

    setSessionScope: (sessionId, fileIds) => {
      const unique = Array.from(new Set(fileIds.filter(Boolean)))
      if (unique.length === 0) return
      const { activeTab, activeSessionId } = get().workspace
      if (sessionId === activeSessionId && activeTab && !unique.includes(activeTab)) {
        get().notify('请先切换到要保留的资料，再取消当前资料的关联。')
        return
      }
      set((s) => ({
        sessions: s.sessions.map((item) =>
          item.id === sessionId ? { ...item, scopeFileIds: unique, updatedAt: Date.now() } : item
        )
      }))
      persist()
    },

    setSessionNoteScope: (sessionId, noteIds) => {
      const unique = Array.from(new Set(noteIds.filter(Boolean)))
      set((s) => ({
        sessions: s.sessions.map((item) =>
          item.id === sessionId ? { ...item, scopeNoteIds: unique, updatedAt: Date.now() } : item
        )
      }))
      persist()
    },

    setSessionIncludeAnnotations: (sessionId, value) => {
      set((s) => ({
        sessions: s.sessions.map((item) =>
          item.id === sessionId ? { ...item, includeAnnotations: value, updatedAt: Date.now() } : item
        )
      }))
      persist()
    },

    setAutoCompact: (value) => {
      set((s) => ({ workspace: { ...s.workspace, autoCompact: value } }))
      persist()
    },

    setEnableStudyTools: (value) => {
      set((s) => ({ workspace: { ...s.workspace, enableStudyTools: value } }))
      persist()
    },

    setEnableWebSearch: (value) => {
      set((s) => ({ workspace: { ...s.workspace, enableWebSearch: value } }))
      persist()
    },

    saveNoteCardProgress: (noteId, key, progress) => {
      set(s => ({
        notes: s.notes.map(note => note.id === noteId
          ? { ...note, cardProgress: { ...note.cardProgress, [key]: progress } }
          : note)
      }))
      // Progress belongs to the note, without editing its Markdown or undo stack.
      persist(true)
    },

    saveCardProgress: (id, ordinal, progress) => {
      set(s => ({
        messages: s.messages.map(m => m.id === id
          ? { ...m, cardProgress: { ...m.cardProgress, [ordinal]: progress } }
          : m)
      }))
      persist()
    },

    setEnableSmartUi: (value) => {
      set((s) => ({ workspace: { ...s.workspace, enableSmartUi: value } }))
      persist()
    },

    setReasoningEffort: (value) => {
      set((s) => ({ workspace: { ...s.workspace, reasoningEffort: value } }))
      persist()
    },

    clearSessionSummary: (sessionId) => {
      set((s) => ({
        sessions: s.sessions.map((item) =>
          item.id === sessionId
            ? { ...item, summary: undefined, summaryUpToId: undefined, summaryUpdatedAt: undefined, updatedAt: Date.now() }
            : item
        )
      }))
      persist()
      get().notify('已清除早期对话摘要')
    },

    resetSessionContext: (sessionId, afterMessageId) => {
      const state = get()
      const thread = state.messages.filter((m) => m.sessionId === sessionId)
      const targetId = afterMessageId === undefined ? thread[thread.length - 1]?.id : (afterMessageId || undefined)
      set((s) => ({
        sessions: s.sessions.map((item) =>
          item.id === sessionId
            ? {
                ...item,
                contextResetAfterId: targetId,
                // Clearing or moving reset past an old summary invalidates stale summary bounds cleanly.
                ...(targetId ? { summary: undefined, summaryUpToId: undefined, summaryUpdatedAt: undefined } : {}),
                updatedAt: Date.now()
              }
            : item
        )
      }))
      persist()
      get().notify(targetId ? '已从此处开启新上下文，之前对话仍保留供回看' : '已撤销新上下文分隔线')
    },

    compactSession: async (sessionId, opts) => {
      const state = get()
      if (state.compactingSessionId) return false
      const session = state.sessions.find((item) => item.id === sessionId)
      if (!session) return false
      const afterReset = completedHistory(state.messages.filter(m => m.sessionId === sessionId), session.contextResetAfterId)
      let uncompacted = afterReset
      let previousSummary: string | undefined
      if (session.summary?.trim() && session.summaryUpToId) {
        const upToIdx = afterReset.findIndex((m) => m.id === session.summaryUpToId)
        if (upToIdx >= 0) {
          previousSummary = session.summary
          uncompacted = afterReset.slice(upToIdx + 1)
        }
      }
      const preserveTail = 4
      if (uncompacted.length <= preserveTail) {
        if (!opts?.silent) get().notify('当前近期对话较短，无需压缩')
        return false
      }
      const toCompact = uncompacted.slice(0, uncompacted.length - preserveTail)
      const lastCompacted = toCompact[toCompact.length - 1]
      const docNames = session.scopeFileIds
        .map((fid) => state.files.find((f) => f.id === fid)?.name)
        .filter((n): n is string => Boolean(n))

      set({ compactingSessionId: sessionId })
      try {
        const active = activeRoute(state.connections, state.activeModel)
        let summaryText = ''
        if (!active || active.connection.protocol === 'demo' || !authReady(active.connection)) {
          // Local deterministic summary fallback for Demo mode.
          const userQs = toCompact.filter((m) => m.role === 'user').map((m) => m.content.trim().slice(0, 60))
          summaryText = [
            `1. 当前学习主题与目标：围绕${docNames.map((n) => `《${n}》`).join('、') || '当前课程资料'}展开了 ${toCompact.length} 条对话。`,
            `2. 已探讨的主要问题：${userQs.join('；') || '基础概念梳理'}。`,
            previousSummary ? `3. 承接早期摘要：${previousSummary.slice(0, 180)}` : '3. 其余细节请结合下方最近对话继续追问。'
          ].join('\n')
        } else {
          const { system, prompt } = buildCompactionPrompt({
            previousSummary,
            turns: toCompact,
            docNames
          })
          summaryText = (await get().runStudioAI(system, prompt)).trim()
        }
        if (!summaryText) throw new Error('未生成有效摘要')
        set((s) => ({
          compactingSessionId: null,
          sessions: s.sessions.map((item) =>
            item.id === sessionId
              ? {
                  ...item,
                  summary: summaryText,
                  summaryUpToId: lastCompacted.id,
                  summaryUpdatedAt: Date.now(),
                  updatedAt: Date.now()
                }
              : item
          )
        }))
        persist()
        if (!opts?.silent) get().notify(`已压缩 ${toCompact.length} 条早期对话，保留最近 ${preserveTail} 条原话`)
        return true
      } catch (err) {
        set({ compactingSessionId: null })
        if (!opts?.silent) get().notify((err as Error).message || '压缩对话失败', 'error')
        return false
      }
    },

    runStudioAI: async (system, prompt) => {
      return get().runStudioChat(system, [{ role: 'user', content: prompt }]).promise
    },

    runStudioChat: (system, messages, onDelta) => {
      const state = get()
      const active = activeRoute(state.connections, state.activeModel)
      if (!active || active.connection.protocol === 'demo' || !authReady(active.connection)) {
        return {
          reqId: '',
          promise: Promise.reject(new Error('当前未配置可用模型服务，请先在「模型服务」配置'))
        }
      }
      const reqId = uid()
      const promise = new Promise<string>((resolve, reject) => {
        studioPending.set(reqId, { text: '', onDelta, resolve, reject })
        void window.cs.startAI(reqId, {
          route: routeOf(active.connection, active.model),
          system,
          messages
        }).catch((err) => {
          studioPending.delete(reqId)
          reject(err instanceof Error ? err : new Error(String(err)))
        })
      })
      return { reqId, promise }
    },

    cancelStudioAI: (reqId) => {
      // Release the local turn even when the provider never acknowledges cancellation.
      if (!reqId || !handleStudioEvent(studioPending, { type: 'done', stopped: true, reqId })) return
      void window.cs.cancelAI(reqId).catch(() => get().notify('已停止接收回答，模型服务未确认取消。', 'error'))
    },

    setStudioCourse: (kind, id, courseId) => {
      if (courseId !== null && !get().courses.some(course => course.id === courseId)) return
      set(s => kind === 'quiz'
        ? { quizzes: s.quizzes.map(q => q.id === id ? { ...q, courseId } : q) }
        : { mindMaps: s.mindMaps.map(m => m.id === id ? { ...m, courseId } : m) })
      persist()
    },

    saveQuiz: (quiz) => {
      set((s) => ({
        quizzes: [withExistingCourse(quiz, s.courses), ...s.quizzes.filter((q) => q.id !== quiz.id)]
      }))
      persist()
    },

    updateQuizQuestion: (quizId, questionId, patch) => {
      set((s) => ({
        quizzes: s.quizzes.map((q) =>
          q.id === quizId
            ? {
                ...q,
                updatedAt: Date.now(),
                questions: q.questions.map((item) => (item.id === questionId ? { ...item, ...patch } : item))
              }
            : q
        )
      }))
      persist()
    },

    deleteQuiz: (quizId) => {
      set((s) => ({ quizzes: s.quizzes.filter((q) => q.id !== quizId) }))
      persist()
    },

    saveMindMap: (map) => {
      set((s) => ({
        mindMaps: [withExistingCourse(map, s.courses), ...s.mindMaps.filter((m) => m.id !== map.id)]
      }))
      persist()
    },

    deleteMindMap: (mapId) => {
      set((s) => ({ mindMaps: s.mindMaps.filter((m) => m.id !== mapId) }))
      persist()
    }
  }
})

function sessionTitle (question: string): string {
  const text = question.replace(/\s+/g, ' ').trim()
  if (!text) return '新会话'
  return text.length > 24 ? `${text.slice(0, 24)}…` : text
}

function collectPageAnnotations (
  fileId: string,
  page: number,
  state: Pick<PersistedState, 'annotations' | 'anchors' | 'resources'>
): PageAnnotationInput[] {
  const docRes = Object.values(state.resources).find(
    (res) => res.kind === 'document' && res.sourceId === fileId
  )
  if (!docRes) return []
  const items: PageAnnotationInput[] = []
  for (const ann of state.annotations) {
    if (ann.resourceId !== docRes.id) continue
    const anchor = state.anchors[ann.anchorId]
    if (!anchor) continue
    const sel = anchor.accepted?.selector ?? anchor.origin?.selector
    if (!sel || (sel.type !== 'document-text' && sel.type !== 'document-region')) continue
    if (sel.page !== page) continue
    const quote = (sel.type === 'document-text' ? sel.quote?.exact : undefined) ?? anchor.snapshot?.text
    if (!quote && !ann.body?.trim()) continue
    items.push({ kind: ann.kind, quote, body: ann.body })
  }
  return items
}
