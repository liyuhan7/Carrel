import { showRelationEntries } from './relationVisibility'
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { textCache, useStore } from '../store'
import { PALETTE } from '../reader/palette'
import { pdfOffsets, pdfSearchText } from '../lib/textLayer'
import { clampZoom, resumeReading } from '../reader/readingState'
import { sameScrollPosition, type ScrollPosition } from '../reader/readingProgress'
import type { Rect } from '../types'
import { PdfViewer, type PdfPointPayload, type PdfRegionPayload, type PdfSelectPayload, type PdfViewState } from './PdfViewer'
import { DocViewer } from './DocViewer'
import { DocIcon } from './TypeBadge'
import { Popover } from './Popover'
import { WorkspaceTabs } from './WorkspaceTabs'
import {
  IconArrowDown,
  IconArrowUp,
  IconChevronLeft,
  IconChevronRight,
  IconClose,
  IconLibrary,
  IconMinus,
  IconPaneCollapse,
  IconPlus,
  IconSearch
} from './Icons'
import { compareFileNames, displayFileName, stripFileTermSuffix, uid } from '../lib/format'
import { cropBounds } from '../region/bounds'
import { captureTargetNoteId } from '../notes/capture'
import { useCaptureInsert } from '../notes/useCaptureInsert'
import { useNoteUi } from '../notes/ui'
import { relationsForDocument } from '../shared/services/relations'
import { readerBacklinks, forAnnotation, annotationTurns, annotationNoteLinks, type AnnotationTurn } from '../reader/backlinks'
import { DocumentBacklinks, AnnotationNotes, AnnotationAnswers } from '../reader/components/Backlinks'
import { ReaderDoubts } from '../reader/components/Doubts'
import { markDoubt, openAnnotation } from '../reader/doubtActions'
import { isRenderableStatus } from '../reader/annotationResolve'
import { planTextMark } from '../reader/textMarks'
import { annotationCapture } from '../notes/readerCapture'
import { effectivePdfPath, effectivePdfRevision, isPagedFile, isPdfMode } from '../lib/office'
import type { DomSelectPayload } from '../lib/domPreview'
import type { AnnotationStyle, ResolvedAnnotation, SelectionDraft } from '../shared/contracts/reader'
// >>> integration:course-reading-annotation
// The reader shell now uses the annotation module for tools, overlay, sidebar,
// selection menu, resolution and per-resource reading state.
import {
  ALL_FILTERS,
  AnnotationOverlay,
  AnnotationPopover,
  AnnotationSidebar,
  ReaderToolbar,
  SelectionMenu,
  clamp01,
  createPdfAdapter,
  filterResolved,
  hitTestAnnotations,
  resolveAnnotations,
  type AnnotationFilters,
  type PdfAdapter,
  type ReaderTool,
  type Rotation
} from '../reader'
// <<< integration:course-reading-annotation

type AnnotationDraft = SelectionDraft

interface SelectionPopup {
  draft: AnnotationDraft | null
  text: string
  page: number
  x: number
  y: number
  note: boolean
  allowAnnotate: boolean
}

function styleFor (color: string): AnnotationStyle {
  return {
    color,
    opacity: 1,
    strokeWidth: 2
  }
}

export function ReaderPane ({
  collapsed,
  canCollapse = true,
  dragHandle,
  onHeaderPointerDown,
  onRailPointerDown,
  onExpand,
  onCollapse
}: {
  collapsed: boolean
  canCollapse?: boolean
  dragHandle?: ReactNode
  onHeaderPointerDown?: (event: ReactPointerEvent<HTMLElement>) => void
  onRailPointerDown?: (event: ReactPointerEvent<HTMLButtonElement>) => void
  onExpand: () => void
  onCollapse: () => void
}) {
  const files = useStore((s) => s.files)
  const courses = useStore((s) => s.courses)
  const workspace = useStore((s) => s.workspace)
  const annotations = useStore((s) => s.annotations)
  const anchors = useStore((s) => s.anchors)
  const resources = useStore((s) => s.resources)
  const links = useStore((s) => s.links)
  const notes = useStore((s) => s.notes)
  const noteBlocks = useStore((s) => s.noteBlocks)
  const capture = useCaptureInsert()
  const linkService = useStore((s) => s.linkService)
  const navigation = useStore((s) => s.navigation)
  const setPage = useStore((s) => s.setPage)
  const closeTab = useStore((s) => s.closeTab)
  const openFile = useStore((s) => s.openFile)
  const importDialog = useStore((s) => s.importDialog)
  const importFolderDialog = useStore((s) => s.importFolderDialog)
  const setReaderPanel = useStore((s) => s.setReaderPanel)
  const setZoom = useStore((s) => s.setZoom)
  const convertingFiles = useStore((s) => s.convertingFiles)
  const convertFileToPdf = useStore((s) => s.convertFileToPdf)
  const removeAnnotation = useStore((s) => s.removeAnnotation)
  const updateAnnotation = useStore((s) => s.updateAnnotation)
  const createAnnotation = useStore((s) => s.createAnnotation)
  const undoAnnotation = useStore((s) => s.undoAnnotation)
  const ensureFileResource = useStore((s) => s.ensureFileResource)
  const setReadingState = useStore((s) => s.setReadingState)
  const focusOn = useStore((s) => s.focusOn)
  const focusQuote = useStore((s) => s.focusQuote)
  const setSelection = useStore((s) => s.setSelection)
  const setContextScope = useStore((s) => s.setContextScope)
  const insertSelectionToNote = useStore((s) => s.insertSelectionToNote)
  const focusComposer = useStore((s) => s.focusComposer)
  const notify = useStore((s) => s.notify)
  const setView = useStore((s) => s.setView)

  const [popup, setPopup] = useState<SelectionPopup | null>(null)
  const [selected, setSelected] = useState<{ items: ResolvedAnnotation[]; index: number; x: number; y: number } | null>(null)
  const [searchOpen, setSearchOpen] = useState(false)
  const searchInput = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [matchAt, setMatchAt] = useState(0)
  const [domMatchCount, setDomMatchCount] = useState(0)
  const [mdShowToc, setMdShowToc] = useState(false)
  const [mdShowSource, setMdShowSource] = useState(false)
  const [annoToolsOpen, setAnnoToolsOpen] = useState(false)
  const [draft, setDraft] = useState('1')
  // >>> integration:course-reading-annotation
  const [opened, setOpened] = useState<{ fileId: string; resourceId: string | null } | null>(null)
  const [rotation, setRotation] = useState<Rotation>(0)
  const [pageBox, setPageBox] = useState({ width: 0, height: 0 })
  const [tool, setTool] = useState<ReaderTool>('select')
  const [panMode, setPanMode] = useState(false)
  const [color, setColor] = useState(PALETTE[0])
  const [showAnnotations, setShowAnnotations] = useState(true)
  const [filters, setFilters] = useState<AnnotationFilters>(ALL_FILTERS)
  const [projected, setProjected] = useState<Record<string, Rect[]>>({})
  const [viewReadyTick, setViewReadyTick] = useState(0)
  // <<< integration:course-reading-annotation

  const adapterRef = useRef<PdfAdapter | null>(null)
  const paneRef = useRef<HTMLElement>(null)
  const annotationJump = useNoteUi(s => s.annotationJump)
  const viewStateRef = useRef<PdfViewState | null>(null)

  const file = files.find((item) => item.id === workspace.activeTab)
  const backlinks = useMemo(() => {
    if (!showRelationEntries || !file) return []
    const graph = { files, notes, annotations, anchors, resources, links, sessions: [], messages: [] }
    return readerBacklinks(relationsForDocument(file.id, graph).notes, links, anchors, noteBlocks)
  }, [file, files, notes, annotations, anchors, resources, links, noteBlocks])
  const messages = useStore(s => s.messages)
  const sessions = useStore(s => s.sessions)
  const showRelated = Boolean(selected) || workspace.readerPanel === 'ann'
  const turns = useMemo(() => showRelated ? annotationTurns(messages, sessions) : new Map<string, AnnotationTurn[]>(),
    [showRelated, messages, sessions])
  const relatedNotes = useMemo(() => showRelationEntries && showRelated ? annotationNoteLinks(
    { notes, links, anchors, resources }, turns, noteBlocks
  ) : [], [showRelated, notes, links, anchors, resources, turns, noteBlocks])
  const relatedContent = (item: ResolvedAnnotation) => (
    <>
      <AnnotationAnswers rows={turns.get(item.annotation.id) ?? []} onOpen={() => setSelected(null)} />
      {showRelationEntries && <AnnotationNotes rows={forAnnotation(relatedNotes, item.annotation)}
        onOpen={() => setSelected(null)} />}
    </>
  )
  const ready = opened && opened.fileId === file?.id
  const resourceId = ready ? opened.resourceId : null
  const pdfMode = isPdfMode(file)
  const pagedMode = isPagedFile(file)
  const converting = Boolean(file && convertingFiles[file.id])
  const page = file ? workspace.pages[file.id] ?? 1 : 1
  const pageCount = file?.pageCount || 1
  const zoom = workspace.zoom
  const searchable = pdfMode || file?.kind === 'md'
  const showingAnnotations = pdfMode && workspace.readerPanel === 'ann'
  const canZoom = !showingAnnotations && (searchable || file?.kind === 'image')
  const readerBody = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const body = readerBody.current
    if (!body || !canZoom) return
    // React's passive wheel listener cannot stop scrolling during a zoom gesture.
    const wheel = (event: WheelEvent) => {
      if (!(event.ctrlKey || event.metaKey) || !event.deltaY || event.defaultPrevented) return
      event.preventDefault()
      const current = useStore.getState().workspace.zoom
      const delta = event.deltaMode === WheelEvent.DOM_DELTA_PIXEL
        ? Math.min(1, Math.abs(event.deltaY) / 100) : 1
      const next = clampZoom(current - Math.sign(event.deltaY) * delta * 0.15)
      if (current !== next) setZoom(next)
    }
    body.addEventListener('wheel', wheel, { passive: false })
    return () => body.removeEventListener('wheel', wheel)
  }, [canZoom, collapsed, setZoom])

  useEffect(() => {
    if (!searchable) {
      setSearchOpen(false)
      return
    }
    // Claim plain Find before the global search fallback, including when collapsed.
    const find = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey ||
          event.key.toLowerCase() !== 'f' || event.defaultPrevented || event.isComposing ||
          document.querySelector('dialog[open], [aria-modal="true"]')) return
      event.preventDefault()
      if (collapsed) onExpand()
      if (showingAnnotations) setReaderPanel('doc')
      setSearchOpen(true)
      searchInput.current?.focus()
      searchInput.current?.select()
    }
    window.addEventListener('keydown', find, true)
    return () => window.removeEventListener('keydown', find, true)
  }, [searchable, collapsed, onExpand, showingAnnotations, setReaderPanel])
  const showAnnoToolbar = pdfMode && (annoToolsOpen || tool !== 'select' || panMode)

  useEffect(() => {
    if (tool !== 'box') return
    const cancel = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setTool('select')
    }
    window.addEventListener('keydown', cancel)
    return () => window.removeEventListener('keydown', cancel)
  }, [tool])

  useEffect(() => {
    setDomMatchCount(0)
    setMatchAt(0)
  }, [file?.id, file?.pdfPreview?.pdfHash])

  // >>> integration:course-reading-annotation
  const adapter = useMemo<PdfAdapter | null>(() => {
    if (!file || !pdfMode || !resourceId) return null
    const revision = effectivePdfRevision(file)
    return createPdfAdapter({
      resourceId,
      fileId: file.id,
      revision: () => revision,
      pageText: (target) => textCache.get(file.id)?.[target - 1],
      pageCount: () => file.pageCount || 1,
      goToPage: (target) => setPage(file.id, target),
      flashQuote: (target, quote) => focusOn(file.id, target, quote)
    })
  }, [file?.id, file?.hash, file?.pdfPreview?.pdfHash, file?.pageCount, pdfMode, resourceId, setPage, focusOn])

  useEffect(() => {
    adapterRef.current = adapter
    const view = viewStateRef.current
    if (adapter && view?.ready && view.element) {
      adapter.attach({ page: view.page, rotation: view.rotation, element: view.element })
    }
  }, [adapter])

  useEffect(() => {
    setDraft(String(page))
  }, [page])

  useEffect(() => {
    if (!selected) return
    const close = (event: PointerEvent) => {
      const target = event.target as HTMLElement
      if (target.closest('.anno-popover') || target.closest('.anno-note-marker')) return
      setSelected(null)
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [selected])

  // Restore this document's reading state once its resource identity exists.
  useEffect(() => {
    setPopup(null)
    setSelected(null)
    setProjected({})
    setOpened(null)
    if (!file) return
    let cancelled = false
    ;(async () => {
      const id = await ensureFileResource(file.id)
      const state = useStore.getState()
      if (cancelled || state.workspace.activeTab !== file.id) return
      setOpened({ fileId: file.id, resourceId: id })
      if (!id) return
      const current = state.workspace.pages[file.id]
      const saved = resumeReading(state.readingStates?.[id], {
        resourceId: id, page: current, pageCount: file.pageCount || 1, zoom: state.workspace.zoom
      })
      setShowAnnotations(saved.showAnnotations)
      if (saved.location.page && saved.location.page !== current) setPage(file.id, saved.location.page)
      if (saved.zoom !== state.workspace.zoom) setZoom(saved.zoom)
      // Further changes are persisted at their source (setPage, setZoom, etc.).
      setReadingState(id, {
        location: { ...saved.location, scrollRatio: saved.location.scrollRatio },
        zoom: saved.zoom,
        showAnnotations: saved.showAnnotations,
        layout: saved.layout
      })
    })()
    return () => {
      cancelled = true
    }
  }, [file?.id, file?.pageCount, ensureFileResource, setPage, setZoom, setReadingState])

  const resolved = useMemo<ResolvedAnnotation[]>(() => {
    if (!file || !resourceId) return []
    const resource = resources[resourceId]
    return resolveAnnotations(
      annotations.filter((annotation) => annotation.resourceId === resourceId),
      {
        revision: pdfMode ? effectivePdfRevision(file) : file.hash,
        pageCount: file.pageCount || 1,
        pageText: (target) => textCache.get(file.id)?.[target - 1],
        rotationFor: (target) => (target === page ? rotation : undefined),
        anchorFor: (anchorId) => anchors[anchorId],
        resourceAvailable: !file.missing && resource?.availability !== 'missing' && resource?.availability !== 'deleted'
      }
    )
  }, [annotations, anchors, resources, resourceId, file?.hash, file?.pdfPreview?.pdfHash, file?.missing, file?.pageCount, pdfMode, page, rotation])

  const displayResolved = useMemo(
    () => resolved.map((item) => {
      const rects = projected[item.annotation.id]
      return rects ? { ...item, rects } : item
    }),
    [resolved, projected]
  )
  const filteredResolved = useMemo(() => filterResolved(displayResolved, filters), [displayResolved, filters])

  // Relocated text positions are projected to rectangles only for the visible page.
  useEffect(() => {
    const current = adapterRef.current
    if (!current) return
    let cancelled = false
    const targets = resolved.filter((item) => item.status === 'relocated' && item.page === page && !item.rects)
    if (!targets.length) return
    void (async () => {
      const next: Record<string, Rect[]> = {}
      for (const item of targets) {
        const anchor = anchors[item.annotation.anchorId]
        if (!anchor) continue
        const rects = await current.projectToViewport(anchor.accepted.selector)
        if (rects?.length) next[item.annotation.id] = rects
      }
      if (!cancelled && Object.keys(next).length) setProjected((previous) => ({ ...previous, ...next }))
    })()
    return () => {
      cancelled = true
    }
  }, [resolved, anchors, page, rotation, adapter, pageBox.width, pageBox.height, viewReadyTick])

  const linksForResource = useMemo(() => {
    if (!resourceId) return []
    try {
      return linkService.getLinks({ resourceId })
    } catch {
      return []
    }
  }, [linkService, resourceId, links, anchors])

  const canUndo = resourceId ? useStore.getState().annotationService.canUndo(resourceId) : false
  const undoLabel = resourceId ? useStore.getState().annotationService.undoLabel(resourceId) : null

  const usesDomFind = Boolean(file && file.kind === 'md')

  const matches = useMemo(() => {
    if (!file || !searchOpen || !query.trim() || !pdfMode) return []
    const pages = textCache.get(file.id) || []
    const keyword = pdfSearchText(query)
    const hits: { page: number; occurrence: number }[] = []
    pages.forEach((text, index) => {
      let occurrence = 0
      for (const _ of pdfOffsets(pdfSearchText(text), keyword)) hits.push({ page: index + 1, occurrence: occurrence++ })
    })
    return hits
  }, [file?.id, file?.hash, file?.pdfPreview?.pdfHash, query, searchOpen, pdfMode])

  const matchTotal = usesDomFind ? domMatchCount : matches.length

  // The counter starts at 1, so show that page before Enter advances to the next.
  const hit = matches[matchAt]
  useEffect(() => {
    if (file && hit && useStore.getState().workspace.pages[file.id] !== hit.page) setPage(file.id, hit.page)
  }, [file?.id, hit, setPage])

  const commitPage = () => {
    if (!file) return
    const next = Number(draft)
    if (Number.isFinite(next)) setPage(file.id, next)
    else setDraft(String(page))
  }

  const goMatch = (direction: number) => {
    if (!file || matchTotal === 0) return
    const next = (matchAt + direction + matchTotal) % matchTotal
    setMatchAt(next)
    if (next === matchAt && hit) setPage(file.id, hit.page)
  }

  const handleViewState = useCallback((state: PdfViewState) => {
    viewStateRef.current = state
    setRotation(state.rotation)
    setPageBox((previous) =>
      previous.width === state.width && previous.height === state.height
        ? previous
        : { width: state.width, height: state.height }
    )
    const current = adapterRef.current
    if (current) {
      current.attach(state.ready && state.element ? { page: state.page, rotation: state.rotation, element: state.element } : null)
    }
    // Signal that the page box, text layer and adapter handle are all ready.
    if (state.ready) setViewReadyTick((tick) => tick + 1)
  }, [])

  // PdfViewer measures once per frame. Keep the latest offset available to
  // the home card and exit handler; the state saver debounces disk writes.
  const handleScrollRatio = useCallback((position: ScrollPosition, measuredPage: number) => {
    if (!resourceId || !file) return
    const state = useStore.getState()
    if (state.workspace.pages[file.id] !== measuredPage) return
    const last = state.readingStates?.[resourceId]?.location
    if (sameScrollPosition(last, position)) return
    setReadingState(resourceId, { location: position })
  }, [file, resourceId, setReadingState])

  const fallbackDraft = (payload: PdfSelectPayload): SelectionDraft | null => {
    if (!file || !resourceId) return null
    return {
      kind: 'text',
      resourceId,
      revision: effectivePdfRevision(file),
      selector: {
        type: 'document-text',
        page: payload.page,
        quote: { exact: payload.text },
        rects: payload.rects,
        rotation
      },
      text: payload.text
    }
  }

  const commitCreate = async (draftInput: SelectionDraft, kind: ReaderTool, body?: string) => {
    if (kind === 'select' || kind === 'box') return
    const style = styleFor(color)
    if (kind === 'highlight' || kind === 'underline' || kind === 'strikethrough') {
      try {
        const plan = planTextMark(draftInput, kind, style, displayResolved)
        if (plan) {
          await useStore.getState().annotationService.replaceMarks(draftInput.resourceId, kind, plan.remove, plan.add)
          setPopup(null)
          setSelected(null)
          window.getSelection()?.removeAllRanges()
          return
        }
      } catch (error) {
        notify((error as Error).message || '无法修改标记', 'error')
        return
      }
    }
    const annotation = await createAnnotation(draftInput, kind, style, body)
    if (annotation) {
      if (draftInput.kind === 'text') window.getSelection()?.removeAllRanges()
      setPopup(null)
      setSelected(null)
    }
    return annotation
  }

  const handleSelect = (payload: PdfSelectPayload) => {
    const draftInput = adapterRef.current?.captureSelection() ?? fallbackDraft(payload)
    if (!draftInput) return
    if (tool === 'highlight' || tool === 'underline' || tool === 'strikethrough') {
      void commitCreate(draftInput, tool)
      return
    }
    const targetPage = draftInput.selector.type === 'document-text' ? draftInput.selector.page : payload.page
    setPopup({ draft: draftInput, text: payload.text, page: targetPage, x: payload.x, y: payload.y, note: tool === 'note', allowAnnotate: true })
  }

  const handleDomSelect = useCallback((payload: DomSelectPayload) => {
    setPopup({
      draft: null,
      text: payload.text,
      page: payload.page,
      x: payload.x,
      y: payload.y,
      note: false,
      allowAnnotate: false
    })
  }, [])

  const handleAnnotationClick = (payload: PdfPointPayload) => {
    if (!file || !resourceId) return
    const hits = hitTestAnnotations(
      payload.point,
      showAnnotations ? filteredResolved.filter(({ page, annotation, geometry }) =>
        page === payload.page && (annotation.kind === 'note' || geometry)
      ) : []
    )
    if (hits.length) {
      setPopup(null)
      setSelected({ items: hits, index: 0, x: payload.x, y: payload.y })
      return
    }
    setSelected(null)
    if (tool === 'note') {
      const rect: Rect = [
        clamp01(payload.point[0] - 0.012),
        clamp01(payload.point[1] - 0.012),
        0.024,
        0.024
      ]
      const draftInput = adapterRef.current?.captureRegion(payload.page, rect)
      if (draftInput?.kind === 'region') draftInput.selector.point = true
      if (draftInput) setPopup({ draft: draftInput, text: '页面位置批注 · 向 AI 提问时会参考本页', page: payload.page, x: payload.x, y: payload.y, note: true, allowAnnotate: true })
    }
  }

  const handleRegion = (payload: PdfRegionPayload) => {
    if (!adapterRef.current || !resourceId || !file) return
    const selection: SelectionDraft = {
      kind: 'region',
      resourceId,
      revision: effectivePdfRevision(file),
      selector: {
        type: 'document-region',
        page: payload.page,
        geometry: payload.geometry,
        rotation: payload.rotation
      }
    }
    if (tool === 'box') {
      setTool('select')
      setSelected(null)
      setPopup({
        draft: selection, page: payload.page, x: payload.x, y: payload.y,
        text: '第 ' + payload.page + ' 页框选区域', note: false, allowAnnotate: true
      })
      return
    }
    const kind = payload.geometry.type
    void commitCreate(selection, kind)
  }

  const undo = useCallback(async () => {
    if (!resourceId) return
    try {
      const done = await undoAnnotation(resourceId)
      if (done) notify('已撤销上一步标注操作')
    } catch (error) {
      notify((error as Error).message || '撤销失败', 'error')
    }
  }, [resourceId, undoAnnotation, notify])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const mod = event.metaKey || event.ctrlKey
      if (!mod || event.shiftKey || event.key.toLowerCase() !== 'z' || !resourceId) return
      const target = event.target
      if (target instanceof HTMLElement && target.closest('input, textarea, [contenteditable="true"]')) return
      event.preventDefault()
      void undo()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [resourceId, undo])

  const jumpTo = useCallback((item: ResolvedAnnotation) => {
    if (!file) return
    const target = item.page ?? 1
    setPage(file.id, target)
    setReaderPanel('doc')
    setSelected(null)
    const anchor = anchors[item.annotation.anchorId]
    if (anchor?.accepted.selector.type === 'document-text') {
      focusOn(file.id, target, anchor.accepted.selector.quote.exact, item.rects)
    } else if (item.geometry && !item.annotation.wholePage) {
      const bounds = cropBounds(item.geometry)
      if (bounds) focusOn(file.id, target, '', [bounds])
    }
  }, [file, anchors, setPage, setReaderPanel, focusOn])

  // Consume the request only after the destination resource has been restored.
  // Select by identity, including when several annotations share a position.
  useEffect(() => {
    if (!annotationJump || useNoteUi.getState().annotationJump !== annotationJump) return
    if (file?.id !== annotationJump.fileId) {
      useNoteUi.setState({ annotationJump: null })
      return
    }
    if (collapsed) { onExpand(); return }
    if (!ready || converting) return
    useNoteUi.setState({ annotationJump: null })
    const item = displayResolved.find(entry => entry.annotation.id === annotationJump.annotationId)
    if (!item) return notify('找不到原标注，笔记内容仍保留', 'error')
    setPopup(null)
    if (isRenderableStatus(item.status)) jumpTo(item)
    const pane = paneRef.current?.getBoundingClientRect()
    setSelected({
      items: [item], index: 0,
      // Keep the highlighted passage visible beside the card when space permits.
      x: (pane?.right ?? 0) + 8,
      y: (pane?.top ?? 0) + 74
    })
  }, [annotationJump, file?.id, collapsed, onExpand, ready, converting, displayResolved, jumpTo, notify])

  const askAbout = (item: ResolvedAnnotation) => {
    if (!file) return
    setPopup(null)
    setSelected(null)
    void openAnnotation({ annotation: item.annotation, file, page: item.page ?? page }, true)
  }

  const addToNote = (item: ResolvedAnnotation) => {
    if (!file) return
    const anchor = anchors[item.annotation.anchorId]
    const selector = anchor?.accepted.selector
    if (selector?.type !== 'document-text' && selector?.type !== 'document-region') return
    const ui = useNoteUi.getState()
    const targetNoteId = captureTargetNoteId(notes, workspace.activeNoteId)
    const page = item.page ?? selector.page
    const draft = annotationCapture(selector, item.annotation, anchor.accepted.revision, page, true)
    const source = { fileId: file.id, fileName: file.name, page, ...draft }
    if (!targetNoteId) ui.openCapture(source)
    else void capture(source, { targetNoteId, withSource: true, operationId: uid() })
      .catch(error => notify(error.message || '插入失败', 'error'))
    setPopup(null)
    setSelected(null)
  }

  const removeItem = async (annotationId: string) => {
    await removeAnnotation(annotationId)
    setSelected(null)
  }

  // <<< integration:course-reading-annotation

  if (collapsed) {
    return (
      <button type="button" className="pane-rail" onPointerDown={onRailPointerDown} onClick={onExpand} title="展开课件阅读">
        <span>课件阅读</span>
      </button>
    )
  }

  // >>> integration:course-reading-annotation
  const box = popup?.draft?.kind === 'region' && !popup.note && popup.draft.selector.geometry.type === 'rect'
    ? popup.draft.selector.geometry.rect : null
  const overlay = (view: { page: number; rotation: Rotation; width: number; height: number }) => (
    <>
      <AnnotationOverlay
        resolved={filteredResolved}
        page={view.page}
        pageWidth={view.width}
        pageHeight={view.height}
        visible={showAnnotations}
        filters={ALL_FILTERS}
        selectedId={selected?.items[selected.index]?.annotation.id ?? null}
        onSelect={(annotationId) => {
          const item = displayResolved.find((candidate) => candidate.annotation.id === annotationId)
          if (item) setSelected({ items: [item], index: 0, x: window.innerWidth / 2, y: window.innerHeight / 2 })
        }}
      />
      {box && popup?.page === view.page && (
        <span className="selection-wash region" style={{
          left: box[0] * view.width, top: box[1] * view.height,
          width: box[2] * view.width, height: box[3] * view.height
        }} />
      )}
    </>
  )

  // <<< integration:course-reading-annotation

  const activeCourse = file?.courseId
    ? courses.find((course) => course.id === file.courseId) ?? null
    : null
  const quickFiles = [...(activeCourse
    ? files.filter((item) => item.courseId === activeCourse.id)
    : files)].sort((a, b) => compareFileNames(a.name, b.name))

  return (
    <section className="pane reader-pane" ref={paneRef}>
      <div className="pane-head reader-head" onPointerDown={onHeaderPointerDown}>
        {dragHandle}
        <WorkspaceTabs
          kind="file"
          tabs={workspace.tabs.flatMap((id) => {
            const item = files.find((f) => f.id === id)
            return item ? [{ id, name: item.name, label: displayFileName(item.name), icon: <DocIcon kind={item.kind} size={15} /> }] : []
          })}
          activeId={workspace.activeTab}
          onSelect={openFile}
          onClose={closeTab}
        />
        <Popover
          triggerLabel="打开课程资料或导入"
          align="left"
          width={280}
          dismissOnClick
          className="reader-add-menu"
          trigger={() => (
            <span className="tab-add" title="打开课程资料或导入（Ctrl+O）">
              <IconPlus size={14} />
            </span>
          )}
        >
          <p className="menu-group">{activeCourse ? `${activeCourse.name} · 资料` : '最近资料'}</p>
          {quickFiles.length === 0 ? (
            <p className="menu-group reader-add-empty">暂无可打开的资料</p>
          ) : (
            <div className="reader-add-list">
              {quickFiles.map((item) => {
                const isActive = item.id === workspace.activeTab
                const isOpen = workspace.tabs.includes(item.id)
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`menu-item reader-add-item${isActive ? ' is-active' : ''}`}
                    disabled={item.missing}
                    onClick={() => void openFile(item.id)}
                  >
                    <DocIcon kind={item.kind} size={15} />
                    <span className="menu-name" title={item.name}>{stripFileTermSuffix(displayFileName(item.name))}</span>
                    {isActive ? (
                      <span className="menu-meta">当前</span>
                    ) : isOpen ? (
                      <span className="menu-meta">已打开</span>
                    ) : item.missing ? (
                      <span className="menu-meta">缺失</span>
                    ) : null}
                  </button>
                )
              })}
            </div>
          )}
          <div className="menu-sep" />
          <button
            type="button"
            className="menu-item reader-add-import"
            onClick={() => void importDialog(activeCourse?.id ?? null)}
          >
            <IconPlus size={14} />
            <span className="menu-name">导入本地资料</span>
            <span className="menu-meta">Ctrl+O</span>
          </button>
          <button
            type="button"
            className="menu-item reader-add-import"
            onClick={() => void importFolderDialog(activeCourse?.id ?? null)}
          >
            <IconLibrary size={14} />
            <span className="menu-name">导入本地文件夹</span>
          </button>
        </Popover>
        <button
          type="button"
          className="icon-btn"
          disabled={!canCollapse}
          title={canCollapse ? '收起课件区' : '至少保留一栏'}
          aria-label="收起课件区"
          onClick={onCollapse}
        >
          <IconPaneCollapse size={15} />
        </button>
      </div>

      {!file ? (
        <div className="doc-empty">
          <h2>打开一份资料</h2>
          <div className="row">
            <button type="button" className="btn btn-primary" onClick={() => void importDialog()}>
              导入资料
            </button>
            <button type="button" className="btn" onClick={() => setView('library')}>
              打开资料库
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="reader-tools">
            {pagedMode ? (
              <>
                <div className="tool-group">
                  <button type="button" className="tool" title="上一页" aria-label="上一页" disabled={page <= 1} onClick={() => setPage(file.id, page - 1)}>
                    <IconChevronLeft />
                  </button>
                  <label className="page-input">
                    <input
                      value={draft}
                      aria-label="页码"
                      onChange={(event) => setDraft(event.target.value)}
                      onBlur={commitPage}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          commitPage()
                          event.currentTarget.blur()
                        }
                      }}
                    />
                    <span>/ {pageCount}</span>
                  </label>
                  <button type="button" className="tool" title="下一页" aria-label="下一页" disabled={page >= pageCount} onClick={() => setPage(file.id, page + 1)}>
                    <IconChevronRight />
                  </button>
                </div>

                <span className="tool-sep" />
              </>
            ) : null}

            <div className="tool-group">
              <button type="button" className="tool" title="缩小" aria-label="缩小" onClick={() => setZoom(zoom - 0.15)}>
                <IconMinus size={14} />
              </button>
              <button type="button" className="tool zoom-value" title="适应宽度" onClick={() => setZoom(1)}>
                {Math.round(zoom * 100)}%
              </button>
              <button type="button" className="tool" title="放大" aria-label="放大" onClick={() => setZoom(zoom + 0.15)}>
                <IconPlus size={14} />
              </button>
            </div>

            {pdfMode ? (
              <>
                <span className="tool-sep" />
                <div className="seg seg-small" role="group" aria-label="阅读区视图">
                  <button type="button" aria-pressed={workspace.readerPanel === 'doc'} onClick={() => setReaderPanel('doc')}>
                    阅读
                  </button>
                  <button type="button" aria-pressed={workspace.readerPanel === 'ann'} onClick={() => setReaderPanel('ann')}>
                    标注
                  </button>
                </div>
              </>
            ) : null}

            {file.kind === 'md' ? (
              <>
                <span className="tool-sep" />
                <button
                  type="button"
                  className={`tool${mdShowToc ? ' is-active' : ''}`}
                  title="文档目录"
                  aria-pressed={mdShowToc}
                  disabled={mdShowSource}
                  onClick={() => setMdShowToc((v) => !v)}
                >
                  目录
                </button>
                <div className="seg seg-small" role="group" aria-label="Markdown 视图">
                  <button type="button" aria-pressed={!mdShowSource} onClick={() => setMdShowSource(false)}>
                    预览
                  </button>
                  <button type="button" aria-pressed={mdShowSource} onClick={() => setMdShowSource(true)}>
                    源码
                  </button>
                </div>
              </>
            ) : null}

            <div className="reader-actions">
              {pdfMode && (
                <button
                  type="button"
                  className={`tool reader-anno-toggle${showAnnoToolbar ? ' is-active' : ''}`}
                  aria-pressed={showAnnoToolbar}
                  title="展开或收起工具栏"
                  onClick={() => {
                    if (showAnnoToolbar) {
                      setAnnoToolsOpen(false)
                      setTool('select')
                      setPanMode(false)
                    } else {
                      setAnnoToolsOpen(true)
                    }
                  }}
                >
                  工具栏
                </button>
              )}

              {searchable ? (
                <button type="button" className={`icon-btn${searchOpen ? ' is-active' : ''}`} title="在资料中查找（Ctrl+F）" aria-label="在资料中查找" onClick={() => {
                  if (!searchOpen && showingAnnotations) setReaderPanel('doc')
                  setSearchOpen(!searchOpen)
                  setMatchAt(0)
                }}>
                  <IconSearch size={14} />
                </button>
              ) : null}
            </div>
          </div>

          {/* >>> integration:course-reading-annotation */}
          {showAnnoToolbar ? (
            <ReaderToolbar
              tool={tool}
              onTool={next => {
                if (next === 'box') {
                  setReaderPanel('doc')
                  window.getSelection()?.removeAllRanges()
                }
                setTool(next)
              }}
              color={color}
              onColor={setColor}
              showAnnotations={showAnnotations}
              onToggleAnnotations={(visible) => {
                setShowAnnotations(visible)
                if (resourceId) setReadingState(resourceId, { showAnnotations: visible })
              }}
              pan={panMode}
              onPan={setPanMode}
              canUndo={canUndo}
              undoLabel={undoLabel}
              onUndo={() => void undo()}
              filters={filters}
              onFilters={setFilters}
            />
          ) : null}
          {/* <<< integration:course-reading-annotation */}

          {searchable && searchOpen ? (
            <div className="reader-search">
              <input
                ref={searchInput}
                autoFocus
                value={query}
                placeholder="在当前资料中查找"
                aria-label="查找文字"
                onChange={(event) => {
                  setQuery(event.target.value)
                  setMatchAt(0)
                }}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing) return
                  if (event.key === 'Enter') goMatch(event.shiftKey ? -1 : 1)
                  if (event.key === 'Escape') {
                    setSearchOpen(false)
                    setMatchAt(0)
                  }
                }}
              />
              <span className="muted">
                {query ? (matchTotal ? `${(matchAt % matchTotal) + 1} / ${matchTotal}` : '没有匹配') : ''}
              </span>
              <button type="button" className="icon-btn" title="上一处" aria-label="上一处" disabled={!matchTotal} onClick={() => goMatch(-1)}>
                <IconArrowUp size={14} />
              </button>
              <button type="button" className="icon-btn" title="下一处" aria-label="下一处" disabled={!matchTotal} onClick={() => goMatch(1)}>
                <IconArrowDown size={14} />
              </button>
              <button
                type="button"
                className="icon-btn"
                title="关闭查找"
                aria-label="关闭查找"
                onClick={() => {
                  setSearchOpen(false)
                  setQuery('')
                }}
              >
                <IconClose size={14} />
              </button>
            </div>
          ) : null}

          <div className="reader-body" ref={readerBody}>
            {/* >>> integration:course-reading-annotation */}
            {pdfMode && workspace.readerPanel === 'ann' ? (
              <AnnotationSidebar
                resourceId={resourceId ?? ''}
                resolved={filteredResolved}
                links={linksForResource}
                anchors={anchors}
                resources={resources}
                onJump={jumpTo}
                onUpdate={updateAnnotation}
                onRemove={removeItem}
                onAsk={askAbout}
                onAddToNote={addToNote}
                relatedContent={relatedContent}
                onNavigateLink={(linkId) => {
                  const link = links[linkId]
                  if (!link) return notify('关联已失效', 'error')
                  const target = anchors[link.fromAnchorId]?.resourceId === resourceId ? link.toAnchorId : link.fromAnchorId
                  void navigation.navigateToAnchor(target).catch((error: Error) => notify(error.message || '无法打开关联来源', 'error'))
                }}
              />
            ) : (pdfMode || file.kind === 'md' || file.kind === 'image') && !ready ? null : pdfMode ? (
              <PdfViewer
                key={file.id}
                file={file}
                pdfPath={effectivePdfPath(file)}
                page={page}
                zoom={zoom}
                tool={tool}
                panMode={panMode}
                focusQuote={focusQuote && focusQuote.fileId === file.id ? focusQuote : null}
                searchTerm={searchOpen ? query.trim() : ''}
                searchHit={hit}
                initialPosition={resourceId ? useStore.getState().readingStates?.[resourceId]?.location : undefined}
                overlay={overlay}
                onSelect={handleSelect}
                onAnnotationClick={handleAnnotationClick}
                onRegion={handleRegion}
                onViewState={handleViewState}
                onScrollRatio={handleScrollRatio}
                onVisiblePage={(target) => setPage(file.id, target)}
              />
            ) : (
              <DocViewer
                file={file}
                resourceId={resourceId}
                zoom={zoom}
                searchTerm={searchOpen ? query.trim() : ''}
                matchIndex={matchAt}
                mdShowToc={mdShowToc}
                mdShowSource={mdShowSource}
                converting={converting}
                onMatchCount={setDomMatchCount}
                onSelect={handleDomSelect}
                onRetryConvert={() => void convertFileToPdf(file.id)}
              />
            )}
          </div>

          <div className="reader-foot">
            {file.changed ? <span className="flag">文件已在外部修改</span> : null}
            <span className="tool-spacer" />
            {resourceId && <ReaderDoubts page={page} file={file} resourceId={resourceId} />}
            {showRelationEntries && <DocumentBacklinks rows={backlinks} page={page} />}
          </div>

          {popup ? (
            <SelectionMenu
              x={popup.x}
              y={popup.y}
              text={popup.text}
              initialNote={popup.note}
              allowAnnotate={popup.allowAnnotate}
              onClose={() => setPopup(null)}
              capture={{ fileId: file.id, fileName: file.name, page: popup.page,
                textAnchor: popup.draft?.kind === 'text' ? popup.draft : undefined,
                region: popup.draft?.kind === 'region' ? popup.draft : undefined }}
              onHighlight={(kind) => {
                if (popup.draft) void commitCreate(popup.draft, kind)
              }}
              onNote={async (body, ask) => {
                if (!popup.draft) return
                const draft = popup.draft
                if (draft.kind === 'region') draft.selector.point ??= false
                const annotation = await commitCreate(draft, 'note', body)
                if (ask && annotation) await openAnnotation({ annotation, file, page: popup.page }, true)
              }}
              onDoubt={() => {
                if (!resourceId) return notify('正在准备资料，请稍后再试')
                void markDoubt(popup.draft ?? {
                  kind: 'text', resourceId, revision: file.hash, text: popup.text,
                  selector: { type: 'document-text', page: popup.page, quote: { exact: popup.text } }
                })
                setPopup(null)
              }}
              onCopy={() => {
                void navigator.clipboard.writeText(popup.text)
                notify('已复制选中内容')
                setPopup(null)
              }}
              onAsk={() => {
                if (page !== popup.page) setPage(file.id, popup.page)
                if (popup.draft?.kind === 'region' || workspace.contextScope === 'page') setContextScope('selection')
                setSelection({ fileId: file.id, page: popup.page, text: popup.text, draft: popup.draft ?? undefined })
                setPopup(null)
                focusComposer()
              }}
              onAddToNote={() => {
                setSelection({ fileId: file.id, page: popup.page, text: popup.text, draft: popup.draft ?? undefined })
                insertSelectionToNote()
                setPopup(null)
              }}
            />
          ) : null}

          {selected ? (
            <AnnotationPopover
              x={selected.x}
              y={selected.y}
              items={selected.items.map(item => displayResolved.find(entry => entry.annotation.id === item.annotation.id) ?? item)}
              index={selected.index}
              onSelect={index => setSelected({ ...selected, index })}
              relatedContent={relatedContent}
              onClose={() => setSelected(null)}
              onUpdate={updateAnnotation}
              onRemove={removeItem}
              onAsk={askAbout}
              onAddToNote={addToNote}
            />
          ) : null}
          {/* <<< integration:course-reading-annotation */}
        </>
      )}
    </section>
  )
}
