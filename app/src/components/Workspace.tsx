import { showRelationEntries } from './relationVisibility'
import { useEffect, useEffectEvent, useMemo, useRef, useState, type SyntheticEvent } from 'react'
import { Panel, PanelGroup, PanelResizeHandle, type ImperativePanelGroupHandle, type ImperativePanelHandle } from 'react-resizable-panels'
import { useResume } from '../navigation/useResume'
import { useStore } from '../store'
import {
  PANE_COLLAPSED_SIZE,
  PANE_DEFAULT_SIZES,
  PANE_MIN_SIZE,
  collapsePaneLayout,
  expandPaneLayout,
  type PaneKey,
  type PaneTuple
} from '../lib/workspaceLayout'
import { ReaderPane } from './ReaderPane'
import { AiPane } from './AiPane'
import { NotePane } from './NotePane'
import { RelationsDrawer } from './RelationsDrawer'
import { relationsForDocument } from '../shared/services/relations'
import { StudyStudio } from '../studio/StudyStudio'
import { useNoteUi } from '../notes/ui'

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

export function Workspace () {
  const workspace = useStore((s) => s.workspace)
  const files = useStore((s) => s.files)
  const courses = useStore((s) => s.courses)
  const sessions = useStore((s) => s.sessions)
  const messages = useStore((s) => s.messages)
  const notes = useStore((s) => s.notes)
  const annotations = useStore((s) => s.annotations)
  const resources = useStore((s) => s.resources)
  const anchors = useStore((s) => s.anchors)
  const links = useStore((s) => s.links)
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

  const relationCount = useMemo(() => {
    if (!showRelationEntries || !file) return 0
    const rel = relationsForDocument(file.id, { files, sessions, messages, notes, annotations, resources, anchors, links })
    return rel.sessions.length + rel.notes.length
  }, [file, files, sessions, messages, notes, annotations, resources, anchors, links])

  const groupRef = useRef<ImperativePanelGroupHandle>(null)
  const readerRef = useRef<ImperativePanelHandle>(null)
  const aiRef = useRef<ImperativePanelHandle>(null)
  const notesRef = useRef<ImperativePanelHandle>(null)
  const rememberedSizesRef = useRef<Record<PaneKey, number>>({ ...PANE_DEFAULT_SIZES })
  const [collapsed, setCollapsed] = useState({ reader: false, ai: false, notes: false })

  useResume(location => {
    const id = location.studioCourse ?? course?.id
    setStudioCourse(location.studio ? courses.find(item => item.id === id)?.id ?? null : undefined)
    setRelationsOpen(false)
  })

  const currentLayout = (): PaneTuple => {
    const raw = groupRef.current?.getLayout()
    if (raw && raw.length === 3) return [raw[0], raw[1], raw[2]]
    return [
      readerRef.current?.getSize() ?? PANE_DEFAULT_SIZES.reader,
      aiRef.current?.getSize() ?? PANE_DEFAULT_SIZES.ai,
      notesRef.current?.getSize() ?? PANE_DEFAULT_SIZES.notes
    ]
  }

  const rememberSize = (key: PaneKey, size: number) => {
    if (size >= PANE_MIN_SIZE) rememberedSizesRef.current[key] = size
  }

  const collapsePane = (key: PaneKey) => {
    const layout = currentLayout()
    const idx = key === 'reader' ? 0 : key === 'ai' ? 1 : 2
    rememberSize(key, layout[idx])
    const next = collapsePaneLayout(layout, collapsed, key)
    if (!next) return
    groupRef.current?.setLayout(next)
  }

  const expandPane = (key: PaneKey) => {
    const next = expandPaneLayout(currentLayout(), collapsed, rememberedSizesRef.current, key)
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
    rememberedSizesRef.current = { ...PANE_DEFAULT_SIZES }
    groupRef.current?.setLayout([
      PANE_DEFAULT_SIZES.reader,
      PANE_DEFAULT_SIZES.ai,
      PANE_DEFAULT_SIZES.notes
    ])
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
              <PathName name={file.name} />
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
            {relationCount > 0 ? <span className="ws-rel-count">{relationCount}</span> : null}
          </button>}
          <button type="button" className="btn btn-ghost btn-small" onClick={resetLayout}>
            重置布局
          </button>
          <button type="button" className="btn btn-small" onClick={() => void importDialog()}>
            导入资料
          </button>
        </div>
      </div>

      <PanelGroup ref={groupRef} direction="horizontal" autoSaveId="carrel-workspace" className="panes">
        <Panel
          ref={readerRef}
          defaultSize={PANE_DEFAULT_SIZES.reader}
          minSize={PANE_MIN_SIZE}
          collapsible
          collapsedSize={PANE_COLLAPSED_SIZE}
          onResize={(size) => rememberSize('reader', size)}
          onCollapse={() => setCollapsed((value) => ({ ...value, reader: true }))}
          onExpand={() => setCollapsed((value) => ({ ...value, reader: false }))}
        >
          <ReaderPane
            collapsed={collapsed.reader}
            canCollapse={canCollapse}
            onExpand={() => expandPane('reader')}
            onCollapse={() => collapsePane('reader')}
          />
        </Panel>
        <PanelResizeHandle className="resize-handle" />
        <Panel
          ref={aiRef}
          defaultSize={PANE_DEFAULT_SIZES.ai}
          minSize={PANE_MIN_SIZE}
          collapsible
          collapsedSize={PANE_COLLAPSED_SIZE}
          onResize={(size) => rememberSize('ai', size)}
          onCollapse={() => setCollapsed((value) => ({ ...value, ai: true }))}
          onExpand={() => setCollapsed((value) => ({ ...value, ai: false }))}
        >
          <AiPane
            collapsed={collapsed.ai}
            canCollapse={canCollapse}
            onExpand={() => expandPane('ai')}
            onCollapse={() => collapsePane('ai')}
          />
        </Panel>
        <PanelResizeHandle className="resize-handle" />
        <Panel
          ref={notesRef}
          defaultSize={PANE_DEFAULT_SIZES.notes}
          minSize={PANE_MIN_SIZE}
          collapsible
          collapsedSize={PANE_COLLAPSED_SIZE}
          onResize={(size) => rememberSize('notes', size)}
          onCollapse={() => setCollapsed((value) => ({ ...value, notes: true }))}
          onExpand={() => setCollapsed((value) => ({ ...value, notes: false }))}
        >
          <NotePane
            collapsed={collapsed.notes}
            canCollapse={canCollapse}
            onExpand={() => expandPane('notes')}
            onCollapse={() => collapsePane('notes')}
          />
        </Panel>
      </PanelGroup>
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
