import { showRelationEntries } from './relationVisibility'
import {
  Fragment,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type SyntheticEvent
} from 'react'
import { createPortal } from 'react-dom'
import { Panel, PanelGroup, PanelResizeHandle, type ImperativePanelGroupHandle, type ImperativePanelHandle } from 'react-resizable-panels'
import { useResume } from '../navigation/useResume'
import { useStore } from '../store'
import {
  PANE_COLLAPSED_SIZE,
  PANE_DEFAULT_SIZES,
  PANE_LABELS,
  PANE_MIN_SIZE,
  PANE_ORDER_DEFAULT,
  clearWorkspaceLayout,
  collapsePaneLayout,
  expandPaneLayout,
  loadWorkspaceLayout,
  movePaneOrder,
  saveWorkspaceLayout,
  type PaneKey,
  type PaneOrder,
  type PaneTuple
} from '../lib/workspaceLayout'
import { IconGripVertical } from './Icons'
import { ReaderPane } from './ReaderPane'
import { AiPane } from './AiPane'
import { NotePane } from './NotePane'
import { RelationsDrawer } from './RelationsDrawer'
import { StudyStudio } from '../studio/StudyStudio'
import { useNoteUi } from '../notes/ui'
import { displayFileName } from '../lib/format'

interface PaneDragState {
  fromKey: PaneKey
  fromIndex: number
  targetIndex: number
  x: number
  y: number
}

const SLOT_HINTS = ['移至左侧', '移至中间', '移至右侧'] as const

function PathName ({ name, onClick }: { name: string; onClick?: () => void }) {
  const [showName, setShowName] = useState(false)
  const showIfClipped = (event: SyntheticEvent<HTMLElement>) => {
    const label = event.currentTarget
    setShowName(label.scrollWidth > label.clientWidth)
  }
  const events = {
    onMouseEnter: showIfClipped,
    onMouseLeave: () => setShowName(false),
    onFocus: showIfClipped,
    onBlur: () => setShowName(false)
  }
  return (
    <span className="ws-name" onKeyDown={(event) => {
      if (event.key === 'Escape') setShowName(false)
    }}>
      {onClick
        ? <button type="button" className="ws-crumb" onClick={onClick} {...events}>{name}</button>
        : <span className="ws-file" tabIndex={0} {...events}>{name}</span>}
      {showName && <span className="ws-name-tip" aria-hidden="true">{name}</span>}
    </span>
  )
}

export function Workspace ({ touring = false }: { touring?: boolean }) {
  const workspace = useStore((s) => s.workspace)
  const files = useStore((s) => s.files)
  const courses = useStore((s) => s.courses)
  const openCourse = useStore((s) => s.openCourse)
  const setView = useStore((s) => s.setView)
  const saveStatus = useStore((s) => s.saveStatus)
  const importDialog = useStore((s) => s.importDialog)

  const file = files.find((f) => f.id === workspace.activeTab)
  const course = courses.find((item) => item.id === file?.courseId)
  const page = file ? workspace.pages[file.id] ?? 1 : 0
  const [relationsOpen, setRelationsOpen] = useState(false)
  // Undefined closes the modal, null browses unfiled work.
  const [studioCourse, setStudioCourse] = useState<string | null>()
  const studioOpen = studioCourse !== undefined

  const initialLayout = useMemo(() => (
    touring
      ? { order: [...PANE_ORDER_DEFAULT] as PaneOrder, sizes: { ...PANE_DEFAULT_SIZES } }
      : loadWorkspaceLayout()
  ), [touring])

  const [paneOrder, setPaneOrder] = useState<PaneOrder>(() => initialLayout.order)
  const [panelDefaultSizes, setPanelDefaultSizes] = useState<Record<PaneKey, number>>(() => initialLayout.sizes)
  const activeOrder = touring ? PANE_ORDER_DEFAULT : paneOrder
  const orderRef = useRef<PaneOrder>(activeOrder)
  orderRef.current = activeOrder

  const panesWrapRef = useRef<HTMLDivElement>(null)
  const groupRef = useRef<ImperativePanelGroupHandle>(null)
  const readerRef = useRef<ImperativePanelHandle>(null)
  const aiRef = useRef<ImperativePanelHandle>(null)
  const notesRef = useRef<ImperativePanelHandle>(null)
  const panelRefs = useMemo(() => ({ reader: readerRef, ai: aiRef, notes: notesRef }), [])
  const rememberedSizesRef = useRef<Record<PaneKey, number>>({
    reader: initialLayout.sizes.reader >= PANE_MIN_SIZE ? initialLayout.sizes.reader : PANE_DEFAULT_SIZES.reader,
    ai: initialLayout.sizes.ai >= PANE_MIN_SIZE ? initialLayout.sizes.ai : PANE_DEFAULT_SIZES.ai,
    notes: initialLayout.sizes.notes >= PANE_MIN_SIZE ? initialLayout.sizes.notes : PANE_DEFAULT_SIZES.notes
  })
  const pendingLayoutRef = useRef<PaneTuple | null>(null)
  const reorderingRef = useRef(false)
  const suppressClickUntilRef = useRef(0)
  const dragCleanupRef = useRef<(() => void) | null>(null)

  const [drag, setDrag] = useState<PaneDragState | null>(null)
  const [collapsed, setCollapsed] = useState<Record<PaneKey, boolean>>(() => ({
    reader: initialLayout.sizes.reader <= PANE_COLLAPSED_SIZE + 0.5,
    ai: initialLayout.sizes.ai <= PANE_COLLAPSED_SIZE + 0.5,
    notes: initialLayout.sizes.notes <= PANE_COLLAPSED_SIZE + 0.5
  }))

  useEffect(() => () => { dragCleanupRef.current?.() }, [])

  useResume(location => {
    const id = location.studioCourse ?? course?.id
    setStudioCourse(location.studio ? courses.find(item => item.id === id)?.id ?? null : undefined)
    setRelationsOpen(false)
  })

  const currentLayout = useCallback((): PaneTuple => {
    const raw = groupRef.current?.getLayout()
    if (raw && raw.length === 3) return [raw[0], raw[1], raw[2]]
    const ord = orderRef.current
    return [
      panelRefs[ord[0]].current?.getSize() ?? PANE_DEFAULT_SIZES[ord[0]],
      panelRefs[ord[1]].current?.getSize() ?? PANE_DEFAULT_SIZES[ord[1]],
      panelRefs[ord[2]].current?.getSize() ?? PANE_DEFAULT_SIZES[ord[2]]
    ]
  }, [panelRefs])

  const currentSizesByKey = useCallback((): Record<PaneKey, number> => {
    const ord = orderRef.current
    const tuple = currentLayout()
    return {
      [ord[0]]: tuple[0],
      [ord[1]]: tuple[1],
      [ord[2]]: tuple[2]
    } as Record<PaneKey, number>
  }, [currentLayout])

  const rememberSize = (key: PaneKey, size: number) => {
    if (size >= PANE_MIN_SIZE) rememberedSizesRef.current[key] = size
  }

  const handleGroupLayout = useCallback((sizes: number[]) => {
    if (touring || reorderingRef.current || sizes.length !== 3) return
    const ord = orderRef.current
    const map = {
      [ord[0]]: sizes[0],
      [ord[1]]: sizes[1],
      [ord[2]]: sizes[2]
    } as Record<PaneKey, number>
    saveWorkspaceLayout({ order: ord, sizes: map })
  }, [touring])

  useLayoutEffect(() => {
    const target = pendingLayoutRef.current
    if (!target) return
    pendingLayoutRef.current = null
    groupRef.current?.setLayout(target)
    reorderingRef.current = false
  }, [paneOrder])

  const commitReorder = useCallback((fromKey: PaneKey, targetIndex: number) => {
    if (touring) return
    const currentOrd = orderRef.current
    const nextOrder = movePaneOrder(currentOrd, fromKey, targetIndex)
    if (nextOrder.every((k, i) => k === currentOrd[i])) return
    const sizesByKey = currentSizesByKey()
    const nextTuple: PaneTuple = [sizesByKey[nextOrder[0]], sizesByKey[nextOrder[1]], sizesByKey[nextOrder[2]]]
    pendingLayoutRef.current = nextTuple
    reorderingRef.current = true
    setPanelDefaultSizes(sizesByKey)
    setPaneOrder(nextOrder)
    saveWorkspaceLayout({ order: nextOrder, sizes: sizesByKey })
  }, [currentSizesByKey, touring])

  const collapsePane = (key: PaneKey) => {
    const ord = orderRef.current
    const layout = currentLayout()
    const idx = ord.indexOf(key)
    rememberSize(key, layout[idx])
    const next = collapsePaneLayout(layout, collapsed, key, ord)
    if (!next) return
    groupRef.current?.setLayout(next)
  }

  const expandPane = (key: PaneKey) => {
    const next = expandPaneLayout(currentLayout(), collapsed, rememberedSizesRef.current, key, orderRef.current)
    if (!next) return
    groupRef.current?.setLayout(next)
  }

  const expandedCount = Number(!collapsed.reader) + Number(!collapsed.ai) + Number(!collapsed.notes)
  const canCollapse = expandedCount > 1

  // Navigation and shortcuts reveal only their target, preserving the other rails.
  const revealPane = useEffectEvent((key: PaneKey) => expandPane(key))
  useEffect(() => useStore.subscribe((next, prev) => {
    if (next.composerFocus !== prev.composerFocus || (next.messageFocus && next.messageFocus !== prev.messageFocus)) {
      revealPane('ai')
    }
    if ((next.focusQuote && next.focusQuote !== prev.focusQuote) || next.workspace.activeTab !== prev.workspace.activeTab) {
      revealPane('reader')
    }
  }), [])
  useEffect(() => useNoteUi.subscribe((next, prev) => {
    if (next.focus && next.focus !== prev.focus) revealPane('notes')
  }), [])

  const resetLayout = () => {
    clearWorkspaceLayout()
    rememberedSizesRef.current = { ...PANE_DEFAULT_SIZES }
    const defaultTuple: PaneTuple = [PANE_DEFAULT_SIZES.reader, PANE_DEFAULT_SIZES.ai, PANE_DEFAULT_SIZES.notes]
    if (activeOrder.some((k, i) => k !== PANE_ORDER_DEFAULT[i])) {
      pendingLayoutRef.current = defaultTuple
      reorderingRef.current = true
      setPanelDefaultSizes({ ...PANE_DEFAULT_SIZES })
      setPaneOrder([...PANE_ORDER_DEFAULT] as PaneOrder)
    } else {
      groupRef.current?.setLayout(defaultTuple)
    }
  }

  const startPaneDrag = useCallback((
    fromKey: PaneKey,
    event: ReactPointerEvent,
    allowInteractive = false
  ) => {
    if (touring || event.button !== 0) return
    if (!allowInteractive) {
      const target = event.target instanceof Element ? event.target : null
      if (target?.closest('button, a, input, select, textarea, [role="tab"], .popover-trigger, .popover') &&
        !target.closest('.pane-drag-handle')) {
        return
      }
    }

    dragCleanupRef.current?.()
    const startX = event.clientX
    const startY = event.clientY
    const fromIndex = orderRef.current.indexOf(fromKey)
    if (fromIndex < 0) return
    let active = false
    let latestTarget = fromIndex

    const targetIndexForX = (clientX: number): number => {
      const wrap = panesWrapRef.current
      if (!wrap) return fromIndex
      const ord = orderRef.current
      const rects = ord.map((k) => wrap.querySelector<HTMLElement>(`[data-pane-key="${k}"]`)?.getBoundingClientRect())
      if (rects.some((r) => !r)) return fromIndex
      if (clientX <= rects[0]!.right) return 0
      if (clientX >= rects[2]!.left) return 2
      for (let i = 0; i < rects.length; i++) {
        if (clientX >= rects[i]!.left && clientX <= rects[i]!.right) return i
      }
      let best = 1
      let bestDist = Infinity
      for (let i = 0; i < rects.length; i++) {
        const dist = Math.abs(clientX - (rects[i]!.left + rects[i]!.width / 2))
        if (dist < bestDist) {
          bestDist = dist
          best = i
        }
      }
      return best
    }

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      window.removeEventListener('keydown', onKey)
      if (dragCleanupRef.current === cleanup) dragCleanupRef.current = null
    }

    const onMove = (e: PointerEvent) => {
      if (!active) {
        if (Math.hypot(e.clientX - startX, e.clientY - startY) < 6) return
        active = true
        window.getSelection()?.removeAllRanges()
      }
      latestTarget = targetIndexForX(e.clientX)
      setDrag({ fromKey, fromIndex, targetIndex: latestTarget, x: e.clientX, y: e.clientY })
    }

    const onUp = () => {
      cleanup()
      if (!active) return
      suppressClickUntilRef.current = performance.now() + 260
      setDrag(null)
      if (latestTarget !== fromIndex) commitReorder(fromKey, latestTarget)
    }

    const onCancel = () => {
      cleanup()
      if (active) setDrag(null)
    }

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onCancel()
      }
    }

    dragCleanupRef.current = cleanup
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    window.addEventListener('keydown', onKey)
  }, [commitReorder, touring])

  const dragHandleFor = (key: PaneKey, index: number) => (
    <button
      type="button"
      className="pane-drag-handle"
      aria-label={`拖动调整「${PANE_LABELS[key]}」栏位置`}
      title={`拖动调整「${PANE_LABELS[key]}」栏顺序（左右方向键可移动）`}
      onPointerDown={(event) => {
        event.stopPropagation()
        startPaneDrag(key, event, true)
      }}
      onKeyDown={(event) => {
        if (event.key === 'ArrowLeft' && index > 0) {
          event.preventDefault()
          commitReorder(key, index - 1)
        } else if (event.key === 'ArrowRight' && index < activeOrder.length - 1) {
          event.preventDefault()
          commitReorder(key, index + 1)
        }
      }}
    >
      <IconGripVertical size={14} />
    </button>
  )

  const handleRailExpand = (key: PaneKey) => {
    if (performance.now() < suppressClickUntilRef.current) return
    expandPane(key)
  }

  const renderPane = (key: PaneKey, index: number) => {
    const dragHandle = dragHandleFor(key, index)
    const onHeaderPointerDown = (event: ReactPointerEvent<HTMLElement>) => startPaneDrag(key, event, false)
    const onRailPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => startPaneDrag(key, event, true)

    if (key === 'reader') {
      return (
        <ReaderPane
          collapsed={collapsed.reader}
          canCollapse={canCollapse}
          dragHandle={dragHandle}
          onHeaderPointerDown={onHeaderPointerDown}
          onRailPointerDown={onRailPointerDown}
          onExpand={() => handleRailExpand('reader')}
          onCollapse={() => collapsePane('reader')}
        />
      )
    }
    if (key === 'ai') {
      return (
        <AiPane
          collapsed={collapsed.ai}
          canCollapse={canCollapse}
          dragHandle={dragHandle}
          onHeaderPointerDown={onHeaderPointerDown}
          onRailPointerDown={onRailPointerDown}
          onExpand={() => handleRailExpand('ai')}
          onCollapse={() => collapsePane('ai')}
        />
      )
    }
    return (
      <NotePane
        collapsed={collapsed.notes}
        canCollapse={canCollapse}
        dragHandle={dragHandle}
        onHeaderPointerDown={onHeaderPointerDown}
        onRailPointerDown={onRailPointerDown}
        onExpand={() => handleRailExpand('notes')}
        onCollapse={() => collapsePane('notes')}
      />
    )
  }

  const panelSlotClass = (key: PaneKey, index: number) => {
    const classes = ['pane-slot']
    if (drag) {
      if (drag.fromKey === key) classes.push('is-dragging')
      else if (drag.targetIndex === index) {
        classes.push(index < drag.fromIndex ? 'is-drop-before' : 'is-drop-after')
      }
    }
    return classes.join(' ')
  }

  return (
    <div className="workspace">
      <div className="ws-head">
        <div className="ws-path">
          <button type="button" className="ws-crumb" onClick={() => setView(course ? 'courses' : 'library')}>
            {course ? '课程' : '资料'}
          </button>
          {file ? (
            <>
              <span className="ws-sep">/</span>
              <PathName name={course?.name ?? '未归类'} onClick={() => course ? openCourse(course.id) : setView('library', 'unfiled')} />
              <span className="ws-sep">/</span>
              <PathName name={displayFileName(file.name)} />
              <span className="ws-page">
                第 {page} 页，共 {file.pageCount || 1} 页
              </span>
            </>
          ) : (
            <span className="ws-page">没有打开的资料</span>
          )}
        </div>
        <div className="ws-actions">
          {saveStatus !== 'saved' ? (
            <span className={`save-state is-${saveStatus}`}>
              {saveStatus === 'saving' ? '保存中…' : '保存失败'}
            </span>
          ) : null}
          <button
            type="button"
            className={`btn btn-ghost btn-small ws-rel-btn${studioOpen ? ' is-active' : ''}`}
            aria-haspopup="dialog"
            aria-expanded={studioOpen}
            onClick={() => setStudioCourse(course?.id ?? null)}
          >
            学习工坊
          </button>
          {showRelationEntries && <button
            type="button"
            className={`btn btn-ghost btn-small ws-rel-btn${relationsOpen ? ' is-active' : ''}`}
            onClick={() => setRelationsOpen((v) => !v)}
          >
            关联脉络
          </button>}
          <button type="button" className="btn btn-ghost btn-small" onClick={resetLayout}>
            重置布局
          </button>
          <button type="button" className="btn btn-small" onClick={() => void importDialog()}>
            导入资料
          </button>
        </div>
      </div>

      <div ref={panesWrapRef} className={`panes-wrap${drag ? ' is-reordering-panes' : ''}`}>
        <PanelGroup
          ref={groupRef}
          direction="horizontal"
          className="panes"
          onLayout={handleGroupLayout}
        >
          {activeOrder.map((key, index) => (
            <Fragment key={key}>
              <Panel
                ref={panelRefs[key]}
                id={key}
                order={index + 1}
                defaultSize={panelDefaultSizes[key]}
                minSize={PANE_MIN_SIZE}
                collapsible
                collapsedSize={PANE_COLLAPSED_SIZE}
                className={panelSlotClass(key, index)}
                data-pane-key={key}
                onResize={(size) => rememberSize(key, size)}
                onCollapse={() => setCollapsed((value) => ({ ...value, [key]: true }))}
                onExpand={() => setCollapsed((value) => ({ ...value, [key]: false }))}
              >
                {renderPane(key, index)}
              </Panel>
              {index < activeOrder.length - 1 ? <PanelResizeHandle className="resize-handle" /> : null}
            </Fragment>
          ))}
        </PanelGroup>
      </div>

      {drag && createPortal(
        <div
          className="pane-drag-ghost"
          aria-hidden="true"
          style={{ transform: `translate3d(${Math.round(drag.x + 14)}px, ${Math.round(drag.y + 14)}px, 0)` }}
        >
          <IconGripVertical size={13} />
          <strong>{PANE_LABELS[drag.fromKey]}</strong>
          {drag.targetIndex !== drag.fromIndex ? <span>{SLOT_HINTS[drag.targetIndex]}</span> : null}
        </div>,
        document.body
      )}

      {showRelationEntries && <RelationsDrawer open={relationsOpen} onClose={() => setRelationsOpen(false)} />}
      {studioOpen ? (
        <div className="studio-modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setStudioCourse(undefined) }}>
          <StudyStudio
            courseId={studioCourse}
            onCourseChange={setStudioCourse}
            initialFileId={studioCourse === file?.courseId ? file?.id : null}
            variant="modal"
            onClose={() => setStudioCourse(undefined)}
          />
        </div>
      ) : null}
    </div>
  )
}
