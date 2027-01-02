import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useResume } from '../navigation/useResume'
import { displayTerm } from '../courses/terms'
import { useCourseListUi } from '../courses/listUi'
import { SESSION_TITLE_MAX_LENGTH, normalizeSessionTitle } from '../courses/sessionTitle'
import { FilePreview } from './FilePreview'
import { CourseActions } from './CourseActions'
import { useStore } from '../store'
import { openNewNote } from '../notes/openNote'
import { NoteUndoBanner } from '../notes/NoteModuleHost'
import { pickAndImportNotes } from '../notes/transferActions'
import type { Course, CourseFileSort, CourseItemSort, FileRec, Note, Session } from '../types'
import { displayFileName, formatTime, plainExcerpt } from '../lib/format'
import { ActionDialog } from './ActionDialog'
import { NoteExportDialog } from './NoteExportDialog'
import { coverStyle } from './CourseCover'
import { courseCover } from '../courses/covers'
import { reorderIds, sortFiles, sortNotes, sortSessions } from '../courses/order'
import { CourseSelect } from './CourseSelect'
import { Popover } from './Popover'
import { Select } from './Select'
import { TrashDialog } from './TrashDialog'
import { FileActions, FileMoreMenu } from './FileActions'
import { DocIcon, TypeBadge } from './TypeBadge'
import { IconArchive, IconArrowLeft, IconClose, IconDisclosure, IconLayoutCards, IconLibrary, IconList, IconPenTool, IconPin, IconPlus, IconRotateCcw, IconSearch, IconStar, IconTrash } from './Icons'
import { useDragReorder } from './useDragReorder'
import { useIndexUi } from '../index/uiState'
import { fileRelationSummary } from '../shared/services/relations'
import { StudyStudio } from '../studio/StudyStudio'
import { useDoubts, DoubtList } from '../reader/components/Doubts'
import '../pages-polish.css'

type Tab = 'overview' | 'files' | 'sessions' | 'notes' | 'doubts' | 'studio'

const TABS: { id: Tab; label: string }[] = [
  { id: 'overview', label: '概览' },
  { id: 'files', label: '资料' },
  { id: 'sessions', label: '会话' },
  { id: 'notes', label: '笔记' },
  { id: 'doubts', label: '疑问' },
  { id: 'studio', label: '学习工坊' }
]

function SessionTitleInput ({ session, onDone }: { session: Session; onDone: (next?: string) => void }) {
  const doneRef = useRef(false)
  const finish = (next?: string) => {
    if (doneRef.current) return
    doneRef.current = true
    onDone(next)
  }
  return (
    <input
      className="session-title-input"
      autoFocus
      maxLength={SESSION_TITLE_MAX_LENGTH}
      defaultValue={session.title}
      aria-label="会话名称"
      onClick={(event) => event.stopPropagation()}
      onFocus={(event) => event.currentTarget.select()}
      onBlur={(event) => finish(event.currentTarget.value)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
          event.preventDefault()
          finish(event.currentTarget.value)
        } else if (event.key === 'Escape') {
          event.preventDefault()
          finish()
        }
      }}
    />
  )
}

function NoteTitleInput ({ note, onDone }: { note: Note; onDone: (next?: string) => void }) {
  const doneRef = useRef(false)
  const finish = (next?: string) => {
    if (doneRef.current) return
    doneRef.current = true
    onDone(next)
  }
  return (
    <input
      className="session-title-input"
      autoFocus
      defaultValue={note.title}
      placeholder="未命名笔记"
      aria-label="笔记名称"
      onClick={(event) => event.stopPropagation()}
      onFocus={(event) => event.currentTarget.select()}
      onBlur={(event) => finish(event.currentTarget.value)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
          event.preventDefault()
          finish(event.currentTarget.value)
        } else if (event.key === 'Escape') {
          event.preventDefault()
          finish()
        }
      }}
    />
  )
}

export function CoursePage ({ course }: { course: Course | null }) {
  const courseId = course?.id ?? null
  const origin = useStore(s => s.unfiledOrigin)
  const files = useStore((s) => s.files)
  const sessions = useStore((s) => s.sessions)
  const notes = useStore((s) => s.notes)
  const messages = useStore((s) => s.messages)
  const annotations = useStore((s) => s.annotations)
  const resources = useStore((s) => s.resources)
  const anchors = useStore((s) => s.anchors)
  const links = useStore((s) => s.links)
  const openFromLibrary = useStore(s => s.openFromLibrary)
  const openCourse = useStore(s => s.openCourse)
  const newSession = useStore((s) => s.newSession)
  const selectSession = useStore((s) => s.selectSession)
  const renameSession = useStore((s) => s.renameSession)
  const toggleSessionPin = useStore((s) => s.toggleSessionPin)
  const archiveSession = useStore((s) => s.archiveSession)
  const restoreSession = useStore((s) => s.restoreSession)
  const deleteSession = useStore((s) => s.deleteSession)
  const importDialog = useStore((s) => s.importDialog)
  const importFolderDialog = useStore((s) => s.importFolderDialog)
  const setSessionCourse = useStore((s) => s.setSessionCourse)
  const setNoteCourse = useStore((s) => s.setNoteCourse)
  const renameNote = useStore((s) => s.renameNote)
  const toggleNotePin = useStore((s) => s.toggleNotePin)
  const setCourseFileSort = useStore((s) => s.setCourseFileSort)
  const reorderCourseFiles = useStore((s) => s.reorderCourseFiles)
  const setCourseSessionSort = useStore((s) => s.setCourseSessionSort)
  const reorderCourseSessions = useStore((s) => s.reorderCourseSessions)
  const setCourseNoteSort = useStore((s) => s.setCourseNoteSort)
  const reorderCourseNotes = useStore((s) => s.reorderCourseNotes)
  const selectNote = useStore((s) => s.selectNote)
  const setView = useStore((s) => s.setView)
  const openSearch = useIndexUi((s) => s.openSearch)

  const [editingSession, setEditingSession] = useState<string | null>(null)
  const [editingNote, setEditingNote] = useState<string | null>(null)
  const [showArchived, setShowArchived] = useState(false)
  const [pending, setPending] = useState<Session | null>(null)
  const [trashingFile, setTrashingFile] = useState<FileRec>()
  const [trashingNote, setTrashingNote] = useState<Note>()
  const [tab, setTab] = useState<Tab>(courseId ? 'overview' : 'sessions')
  const [exportNotesOpen, setExportNotesOpen] = useState(false)
  const [fileQuery, setFileQuery] = useState('')
  const [sessionQuery, setSessionQuery] = useState('')
  const [noteQuery, setNoteQuery] = useState('')
  const filesLayout = useCourseListUi(s => s.filesLayout)
  const setFilesLayout = useCourseListUi(s => s.setFilesLayout)
  const panel = useRef<HTMLDivElement>(null)
  const switchingStudio = useRef(false)
  useLayoutEffect(() => {
    if (!switchingStudio.current) setTab(courseId ? 'overview' : 'sessions')
    switchingStudio.current = false
    setEditingSession(null)
    setEditingNote(null)
    setShowArchived(false)
    setTrashingFile(undefined)
    setTrashingNote(undefined)
    setFileQuery('')
    setSessionQuery('')
    setNoteQuery('')
    panel.current?.scrollTo(0, 0)
  }, [courseId])
  useResume(location => {
    const found = TABS.find(t => t.id === location.courseTab)
    if (found && (courseId || found.id === 'sessions' || found.id === 'studio')) setTab(found.id)
  })

  const term = displayTerm(course?.term)
  const fileSort: CourseFileSort = course?.fileSort ?? 'opened'
  const sessionSort: CourseItemSort = course?.sessionSort ?? 'recent'
  const noteSort: CourseItemSort = course?.noteSort ?? 'recent'

  const courseFiles = useMemo(() => sortFiles(
    files.filter((file) => (file.courseId ?? null) === courseId),
    fileSort,
    course?.fileOrder
  ), [files, courseId, fileSort, course?.fileOrder])

  const filteredCourseFiles = useMemo(() => {
    const kw = fileQuery.trim().toLowerCase()
    if (!kw) return courseFiles
    return courseFiles.filter((file) => file.name.toLowerCase().includes(kw))
  }, [courseFiles, fileQuery])

  const fileRelations = useMemo(() => {
    const graph = { files, sessions, messages, notes, annotations, resources, anchors, links }
    return new Map(courseFiles.map((file) => [file.id, fileRelationSummary(file.id, graph)]))
  }, [courseFiles, files, sessions, messages, notes, annotations, resources, anchors, links])
  const overviewFiles = courseFiles.slice(0, 3)
  const overflowFiles = courseFiles.slice(3)
  const courseSessions = useMemo(
    () => sessions.filter((session) => (session.courseId ?? null) === courseId),
    [sessions, courseId]
  )
  const doubts = useDoubts(courseFiles)
  const activeSessions = useMemo(() => sortSessions(
    courseSessions.filter((session) => !session.archivedAt),
    sessionSort,
    course?.sessionOrder
  ), [courseSessions, sessionSort, course?.sessionOrder])
  const archivedSessions = useMemo(() => courseSessions
    .filter((session) => session.archivedAt)
    .sort((a, b) => (b.archivedAt ?? 0) - (a.archivedAt ?? 0)), [courseSessions])
  const courseNotes = useMemo(() => sortNotes(
    notes.filter((note) => (note.courseId ?? null) === courseId),
    noteSort,
    course?.noteOrder
  ), [notes, courseId, noteSort, course?.noteOrder])

  const scopeLabel = (session: Session): string => {
    if (!session.scopeFileIds.length) return '无资料'
    const file = files.find((item) => item.id === session.scopeFileIds[0])
    if (!file) return '资料已删除'
    const name = displayFileName(file.name) || file.name
    return session.scopeFileIds.length > 1
      ? `${name} 等 ${session.scopeFileIds.length} 份`
      : name
  }

  const filteredActiveSessions = useMemo(() => {
    const kw = sessionQuery.trim().toLowerCase()
    if (!kw) return activeSessions
    return activeSessions.filter((session) =>
      session.title.toLowerCase().includes(kw) || scopeLabel(session).toLowerCase().includes(kw)
    )
  }, [activeSessions, sessionQuery, files])

  const filteredArchivedSessions = useMemo(() => {
    const kw = sessionQuery.trim().toLowerCase()
    if (!kw) return archivedSessions
    return archivedSessions.filter((session) =>
      session.title.toLowerCase().includes(kw) || scopeLabel(session).toLowerCase().includes(kw)
    )
  }, [archivedSessions, sessionQuery, files])

  const filteredCourseNotes = useMemo(() => {
    const kw = noteQuery.trim().toLowerCase()
    if (!kw) return courseNotes
    return courseNotes.filter((note) =>
      (note.title || '').toLowerCase().includes(kw) || note.body.toLowerCase().includes(kw)
    )
  }, [courseNotes, noteQuery])

  const today = new Date().setHours(0, 0, 0, 0)
  const groups = [
    { label: '置顶', items: filteredActiveSessions.filter((session) => session.pinned) },
    { label: '今天', items: filteredActiveSessions.filter((session) => !session.pinned && session.updatedAt >= today) },
    { label: '更早', items: filteredActiveSessions.filter((session) => !session.pinned && session.updatedAt < today) }
  ].filter((group) => group.items.length > 0)

  const fullFileIds = useMemo(() => courseFiles.map((item) => item.id), [courseFiles])
  const visibleFileIds = useMemo(() => filteredCourseFiles.map((item) => item.id), [filteredCourseFiles])
  const fileDrag = useDragReorder({
    ids: visibleFileIds,
    orientation: filesLayout,
    enabled: Boolean(courseId),
    onReorder: (fromId, toId, placement) => {
      if (!courseId) return
      const next = reorderIds(fullFileIds, visibleFileIds, fromId, toId, placement)
      if (next !== fullFileIds) reorderCourseFiles(courseId, next)
    }
  })

  const fullSessionIds = useMemo(() => activeSessions.map((item) => item.id), [activeSessions])
  const visibleSessionIds = useMemo(() => filteredActiveSessions.map((item) => item.id), [filteredActiveSessions])
  const sessionDrag = useDragReorder({
    ids: visibleSessionIds,
    orientation: 'list',
    enabled: Boolean(courseId) && editingSession === null,
    onReorder: (fromId, toId, placement) => {
      if (!courseId) return
      const next = reorderIds(fullSessionIds, visibleSessionIds, fromId, toId, placement)
      if (next !== fullSessionIds) reorderCourseSessions(courseId, next)
    }
  })

  const fullNoteIds = useMemo(() => courseNotes.map((item) => item.id), [courseNotes])
  const visibleNoteIds = useMemo(() => filteredCourseNotes.map((item) => item.id), [filteredCourseNotes])
  const noteDrag = useDragReorder({
    ids: visibleNoteIds,
    orientation: 'list',
    enabled: Boolean(courseId) && editingNote === null,
    onReorder: (fromId, toId, placement) => {
      if (!courseId) return
      const next = reorderIds(fullNoteIds, visibleNoteIds, fromId, toId, placement)
      if (next !== fullNoteIds) reorderCourseNotes(courseId, next)
    }
  })

  const orderedCourseFiles = fileDrag.orderItems(filteredCourseFiles, (item) => item.id)
  const orderedActiveSessions = sessionDrag.orderItems(filteredActiveSessions, (item) => item.id)
  const orderedCourseNotes = noteDrag.orderItems(filteredCourseNotes, (item) => item.id)

  const startSession = () => {
    const recent = courseFiles.reduce<typeof courseFiles[number] | undefined>(
      (best, item) => (!best || item.lastOpenedAt > best.lastOpenedAt ? item : best),
      undefined
    )
    if (!recent) return
    if (useStore.getState().streaming) {
      useStore.getState().notify('正在生成回答，结束后再新建会话', 'error')
      return
    }
    void openFromLibrary(recent.id).then(() => {
      const { view, workspace } = useStore.getState()
      if (view === 'workspace' && workspace.activeTab === recent.id) newSession()
    })
  }

  const commitRename = (session: Session, value?: string) => {
    setEditingSession(null)
    if (value === undefined) return
    const next = normalizeSessionTitle(value)
    if (next && next !== session.title) renameSession(session.id, next)
  }

  const commitNoteRename = (note: Note, value?: string) => {
    setEditingNote(null)
    if (value === undefined) return
    const next = value.trim()
    if (next && next !== note.title) renameNote(note.id, next)
  }

  const sessionCourse = (session: Session) => (
    <CourseSelect
      value={session.courseId}
      onChange={(id) => setSessionCourse(session.id, id)}
      className="session-course"
      label="移到课程"
    />
  )

  const openNote = (id: string) => {
    selectNote(id)
    setView('notes')
  }

  const importMaterialButton = (small = false) => (
    <Popover
      triggerLabel="导入资料"
      align="right"
      width={164}
      dismissOnClick
      className="course-import-menu"
      trigger={() => (
        <span className={`btn${small ? ' btn-small' : ''} btn-primary icon-label`}>
          <span>导入资料</span>
          <IconDisclosure size={12} />
        </span>
      )}
    >
      <button type="button" className="menu-item" onClick={() => void importDialog(courseId)}>
        <IconPlus size={14} />
        <span className="menu-name">选择文件</span>
      </button>
      <button type="button" className="menu-item" onClick={() => void importFolderDialog(courseId)}>
        <IconLibrary size={14} />
        <span className="menu-name">选择文件夹</span>
      </button>
    </Popover>
  )

  return (
    <div ref={panel} className={`page course-page${tab === 'studio' ? ' course-studio' : ''}`} data-course-tab={tab}>
      {pending && (
        <ActionDialog danger title="永久删除会话？" action="永久删除" onClose={() => setPending(null)}
          onConfirm={() => { setPending(null); deleteSession(pending.id) }}>
          <p className="action-subject">{pending.title}</p>
          <p>会话及其全部消息和提问草稿将被删除，无法从回收站恢复。</p>
        </ActionDialog>
      )}
      {trashingFile && <TrashDialog kind="file" item={trashingFile} onClose={() => setTrashingFile(undefined)} />}
      {trashingNote && <TrashDialog kind="note" item={trashingNote} onClose={() => setTrashingNote(undefined)} />}
      <NoteUndoBanner />
      {course ? (
        <header className="page-head course-banner" style={coverStyle(courseCover(course), true)}>
          <div>
            <p className="page-sub">{term.replace(/ ([春秋])$/, ' $1季学期') || '未指定学期'}{course.archivedAt ? ' · 已归档' : ''}</p>
            <h1 title={course.name}>{course.name}</h1>
          </div>
        </header>
      ) : (
        <header className="page-head">
          <div>
            <button type="button" className="link icon-label" onClick={() => setView(origin)}>
              <IconArrowLeft size={14} />{origin === 'workspace' ? '学习空间' : origin === 'home' ? '首页' : '课程'}
            </button>
            <h1>未归类</h1>
          </div>
        </header>
      )}
      <div className="course-tab-row">
        <div className="page-tabs" role="tablist" aria-label={course ? '课程内容' : '未归类内容'}
          onKeyDown={event => {
            if (event.altKey || event.ctrlKey || event.metaKey) return
            const tabs = Array.from(event.currentTarget.querySelectorAll('button'))
            const index = tabs.indexOf(event.target as HTMLButtonElement)
            const next = event.key === 'ArrowRight' ? (index + 1) % tabs.length
              : event.key === 'ArrowLeft' ? (index + tabs.length - 1) % tabs.length
              : event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : -1
            if (next < 0) return
            event.preventDefault()
            tabs[next].focus()
            tabs[next].click()
          }}>
          {TABS.filter(item => course || item.id === 'sessions' || item.id === 'studio').map(item => (
            <button key={item.id} type="button" role="tab" data-tab={item.id} aria-selected={tab === item.id}
              tabIndex={tab === item.id ? 0 : -1} className={`page-tab${tab === item.id ? ' is-active' : ''}`}
              onClick={() => setTab(item.id)}>
              {item.label}
            </button>
          ))}
        </div>
        <div className="course-tab-tools">
          {tab === 'overview' && (
            <button
              type="button"
              className="course-search-btn icon-label"
              onClick={() => openSearch({ courseId })}
              title={course ? `在「${course.name}」中检索资料、会话与笔记` : '在未归类内容中检索'}
            >
              <IconSearch size={14} />
              <span>{course ? '检索本课' : '检索未归类'}</span>
            </button>
          )}
          {course && <CourseActions key={course.id} course={course} />}
        </div>
      </div>

      {tab === 'overview' && (
        <section className="course-overview" aria-label="课程概览">
          {courseFiles.length > 0 && (
            <section className="course-materials">
              <div className="section-head">
                <h3>课程资料</h3>
                <button type="button" className="link" onClick={() => setTab('files')}>全部 {courseFiles.length} 份</button>
              </div>
              <div className={`course-material-grid${overflowFiles.length > 0 ? ' has-overflow' : ''}`}>
                {overviewFiles.map(file => (
                  <button type="button" key={file.id} className="course-material" title={file.name}
                    onClick={() => void openFromLibrary(file.id)}>
                    <div className="course-paper">
                      <FilePreview file={file} width={240} fill />
                    </div>
                    <strong>{displayFileName(file.name)}</strong>
                    <span>
                      {file.missing ? '文件缺失 · ' : file.changed ? '已修改 · ' : ''}
                      {file.kind === 'md' ? 'Markdown' : file.ext.toUpperCase()}
                      {file.kind !== 'image' && file.pageCount > 0 ? ` · ${file.pageCount} 页` : ''}
                    </span>
                  </button>
                ))}
                {overflowFiles.length > 0 && (
                  <button
                    type="button"
                    className="course-material course-material-more"
                    aria-label={`查看其余 ${overflowFiles.length} 份课程资料`}
                    onClick={() => setTab('files')}
                  >
                    <div className="course-paper course-paper-stack">
                      <div className="course-stack-deck" aria-hidden="true">
                        {overflowFiles.slice(0, 3).reverse().map((file, idx, arr) => {
                          const depth = arr.length - 1 - idx
                          return (
                            <span key={file.id} className={`course-stack-layer is-depth-${depth}`}>
                              <FilePreview file={file} width={180} fill defer />
                            </span>
                          )
                        })}
                      </div>
                      <span className="course-stack-badge">+{overflowFiles.length}</span>
                    </div>
                    <strong>其余 {overflowFiles.length} 份资料</strong>
                    <span>全部 {courseFiles.length} 份</span>
                  </button>
                )}
              </div>
            </section>
          )}
          {(activeSessions.length > 0 || courseNotes.length > 0) && (
            <div className="course-excerpts">
              {activeSessions.length > 0 && (
                <section>
                  <div className="section-head">
                    <h3>会话</h3>
                    <button type="button" className="link" onClick={() => setTab('sessions')}>全部 {activeSessions.length} 场</button>
                  </div>
                  {activeSessions.slice(0, 2).map(session => {
                    const answer = messages.filter(m => m.sessionId === session.id && m.role === 'assistant' && m.content).at(-1)
                    return (
                      <button key={session.id} type="button" className="course-excerpt" onClick={() => void selectSession(session.id)}>
                        <div className="course-excerpt-head">
                          <strong>{session.title}</strong>
                          <time>{formatTime(session.updatedAt).replace(/^今天 /, '')}</time>
                        </div>
                        <span>{plainExcerpt(answer?.content ?? '') || scopeLabel(session)}</span>
                      </button>
                    )
                  })}
                </section>
              )}
              {courseNotes.length > 0 && (
                <section>
                  <div className="section-head">
                    <h3>笔记</h3>
                    <button type="button" className="link" onClick={() => setTab('notes')}>全部 {courseNotes.length} 篇</button>
                  </div>
                  {courseNotes.slice(0, 2).map(note => (
                    <button key={note.id} type="button" className="course-excerpt" onClick={() => openNote(note.id)}>
                      <div className="course-excerpt-head">
                        <strong>{note.title || '未命名笔记'}</strong>
                        <time>{formatTime(note.updatedAt).replace(/^今天 /, '')}</time>
                      </div>
                      <span>{plainExcerpt(note.body) || '尚未开始记录'}</span>
                    </button>
                  ))}
                </section>
              )}
            </div>
          )}
          {!courseFiles.length && !activeSessions.length && !courseNotes.length && (
            <div className="course-welcome">
              <h2>从一份资料或一篇笔记开始</h2>
              <div className="course-welcome-actions">
                {importMaterialButton(false)}
                <button type="button" className="btn" aria-haspopup="dialog" onClick={() => openNewNote({ courseId })}>新建笔记</button>
              </div>
            </div>
          )}
        </section>
      )}

      {tab === 'doubts' ? (
        <section className="section">
          <DoubtList rows={doubts} />
        </section>
      ) : null}

      {tab === 'studio' ? (
        <section className="section">
          <StudyStudio courseId={courseId} onCourseChange={id => {
            switchingStudio.current = true
            openCourse(id)
          }} variant="page" />
        </section>
      ) : null}

      {tab === 'files' ? (
        <section className="section">
          <div className="section-head course-section-toolbar">
            <h3>资料</h3>
            <div className="course-files-actions">
              {courseFiles.length > 0 && (
                <div className="course-filter-group">
                  <label className="course-inline-search">
                    <IconSearch size={14} />
                    <input
                      value={fileQuery}
                      onChange={(event) => setFileQuery(event.target.value)}
                      placeholder="筛选资料"
                      aria-label="筛选本课资料"
                    />
                    {fileQuery && (
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label="清空筛选"
                        onClick={() => setFileQuery('')}
                      >
                        <IconClose size={12} />
                      </button>
                    )}
                  </label>
                  {courseId && (
                    <div className="course-sort-select">
                      <Select
                        value={fileSort}
                        aria-label="资料排序方式"
                        onChange={(event) => setCourseFileSort(courseId, event.target.value as CourseFileSort)}
                      >
                        <option value="opened">最近打开</option>
                        <option value="name">名称</option>
                        <option value="manual">手动排序</option>
                      </Select>
                    </div>
                  )}
                  <div className="course-file-views" role="group" aria-label="资料视图">
                    <button
                      type="button"
                      className="icon-btn"
                      aria-pressed={filesLayout === 'grid'}
                      onClick={() => setFilesLayout('grid')}
                      title="网格视图"
                      aria-label="网格视图"
                    >
                      <IconLayoutCards size={15} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-pressed={filesLayout === 'list'}
                      onClick={() => setFilesLayout('list')}
                      title="列表视图"
                      aria-label="列表视图"
                    >
                      <IconList size={15} />
                    </button>
                  </div>
                </div>
              )}
              {courseFiles.length > 0 && <span className="course-toolbar-sep" aria-hidden="true" />}
              {importMaterialButton(true)}
            </div>
          </div>
          {courseFiles.length === 0 ? (
            <div className="empty-block">
              <h2>这门课还没有资料</h2>
              <p>导入课件或文章，开始阅读和标注。原始文件会保留在原位置。</p>
            </div>
          ) : filteredCourseFiles.length === 0 ? (
            <div className="empty-block">
              <h2>没有匹配的资料</h2>
              <button type="button" className="btn" onClick={() => setFileQuery('')}>清除筛选</button>
            </div>
          ) : filesLayout === 'grid' ? (
            <div className="course-files-grid" ref={fileDrag.containerRef}>
              {orderedCourseFiles.map((file) => {
                const rel = fileRelations.get(file.id) ?? { sessionCount: 0, noteCount: 0 }
                const dragProps = fileDrag.getItemProps(file.id)
                return (
                  <article key={file.id} className="course-file-card" {...dragProps}>
                    <div className="course-paper">
                      <FilePreview file={file} width={240} fill />
                      {file.favorite && (
                        <span className="course-file-star" role="img" aria-label="已收藏">
                          <IconStar filled />
                        </span>
                      )}
                    </div>
                    <div className="course-file-caption">
                      <button
                        type="button"
                        className="course-file-title"
                        title={file.name}
                        aria-label={file.name}
                        onClick={() => void openFromLibrary(file.id)}
                      >
                        <span>{displayFileName(file.name)}</span>
                      </button>
                      <FileMoreMenu file={file} onTrash={setTrashingFile} />
                    </div>
                    <span className="course-file-meta">
                      {file.missing ? '文件缺失 · ' : file.changed ? '已修改 · ' : ''}
                      {file.kind === 'md' ? 'Markdown' : file.ext.toUpperCase()}
                      {file.kind !== 'image' && file.pageCount > 0 ? ` · ${file.pageCount} 页` : ''}
                    </span>
                    {(rel.sessionCount > 0 || rel.noteCount > 0) && (
                      <div className="course-rel-cell course-card-rels">
                        {rel.sessionCount > 0 ? <span className="course-rel-pill">{rel.sessionCount} 会话</span> : null}
                        {rel.noteCount > 0 ? <span className="course-rel-pill is-ochre">{rel.noteCount} 笔记</span> : null}
                      </div>
                    )}
                  </article>
                )
              })}
            </div>
          ) : (
            <div ref={fileDrag.containerRef}>
              <table className="table course-table">
                <thead>
                  <tr>
                    <th scope="col">名称</th>
                    <th scope="col">关联</th>
                    <th scope="col" className="num">页数</th>
                    <th scope="col">最近打开</th>
                    <th scope="col" aria-label="操作" />
                  </tr>
                </thead>
                <tbody>
                  {orderedCourseFiles.map((file) => {
                    const rel = fileRelations.get(file.id) ?? { sessionCount: 0, noteCount: 0 }
                    const dragProps = fileDrag.getItemProps(file.id)
                    return (
                    <tr
                      key={file.id}
                      {...dragProps}
                      onClick={(event) => {
                        if ((event.target as HTMLElement).closest('.row-actions')) return
                        void openFromLibrary(file.id)
                      }}
                    >
                      <td>
                        <button
                          type="button"
                          className="name-cell"
                        >
                          <DocIcon kind={file.kind} size={20} />
                          <span className="name" title={file.name}>{displayFileName(file.name)}</span>
                          <TypeBadge kind={file.kind} ext={file.ext} />
                          {file.missing ? <span className="flag is-error">文件缺失</span> : null}
                        </button>
                      </td>
                      <td>
                        <div className="course-rel-cell">
                          {rel.sessionCount > 0 ? <span className="course-rel-pill">{rel.sessionCount} 会话</span> : null}
                          {rel.noteCount > 0 ? <span className="course-rel-pill is-ochre">{rel.noteCount} 笔记</span> : null}
                          {rel.sessionCount === 0 && rel.noteCount === 0 ? <span className="muted">—</span> : null}
                        </div>
                      </td>
                      <td className="num muted">{file.pageCount > 0 ? file.pageCount : '—'}</td>
                      <td className="muted">{formatTime(file.lastOpenedAt)}</td>
                      <td className="row-actions" onClick={(event) => event.stopPropagation()}>
                        <FileActions file={file} />
                      </td>
                    </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      {tab === 'sessions' ? (
        <section className="section">
          <div className="section-head course-section-toolbar">
            <h3>会话</h3>
            <div className="course-files-actions">
              {(activeSessions.length > 0 || archivedSessions.length > 0) && (
                <>
                  <div className="course-filter-group">
                    <label className="course-inline-search">
                      <IconSearch size={14} />
                      <input
                        value={sessionQuery}
                        onChange={(event) => setSessionQuery(event.target.value)}
                        placeholder="筛选会话"
                        aria-label="筛选本课会话"
                      />
                      {sessionQuery && (
                        <button
                          type="button"
                          className="icon-btn"
                          aria-label="清空筛选"
                          onClick={() => setSessionQuery('')}
                        >
                          <IconClose size={12} />
                        </button>
                      )}
                    </label>
                    {courseId && activeSessions.length > 0 && (
                      <div className="course-sort-select">
                        <Select
                          value={sessionSort}
                          aria-label="会话排序方式"
                          onChange={(event) => setCourseSessionSort(courseId, event.target.value as CourseItemSort)}
                        >
                          <option value="recent">最近更新</option>
                          <option value="manual">手动排序</option>
                        </Select>
                      </div>
                    )}
                  </div>
                  <span className="course-toolbar-sep" aria-hidden="true" />
                </>
              )}
              <button type="button" className="btn btn-small btn-primary" disabled={!courseFiles.length} onClick={startSession}>
                新建会话
              </button>
            </div>
          </div>
          {activeSessions.length === 0 && archivedSessions.length === 0 ? (
            <div className="empty-block">
              <h2>还没有会话</h2>
              <p>{courseFiles.length ? '围绕最近打开的资料发起一次提问。' : '先导入一份资料，再围绕原文提问。'}</p>
              {!courseFiles.length && (
                <div className="row">
                  {importMaterialButton(false)}
                </div>
              )}
            </div>
          ) : filteredActiveSessions.length === 0 && filteredArchivedSessions.length === 0 ? (
            <div className="empty-block">
              <h2>没有匹配的会话</h2>
              <button type="button" className="btn" onClick={() => setSessionQuery('')}>清除筛选</button>
            </div>
          ) : (
            <div className="session-list" ref={sessionDrag.containerRef}>
              {(sessionSort === 'manual' || Boolean(sessionDrag.draggingId)) && courseId ? (
                <div className="session-group">
                  {orderedActiveSessions.map((session) => {
                    const dragProps = sessionDrag.getItemProps(session.id)
                    return (
                      <div
                        key={session.id}
                        className="session-row"
                        {...dragProps}
                        onClick={(event) => {
                          if (editingSession === session.id) return
                          if ((event.target as HTMLElement).closest('input, select, .popover-wrap, .session-actions')) return
                          void selectSession(session.id)
                        }}
                      >
                        {editingSession === session.id ? (
                          <div className="session-main">
                            <SessionTitleInput session={session} onDone={(value) => commitRename(session, value)} />
                            <span className="session-meta">
                              {scopeLabel(session)} · {formatTime(session.updatedAt)}
                            </span>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="session-main"
                          >
                            <span className="session-title">{session.title}</span>
                            <span className="session-meta">
                              {scopeLabel(session)}
                              {' · '}
                              {messages.filter((message) => message.sessionId === session.id).length} 条
                              {' · '}
                              {formatTime(session.updatedAt)}
                            </span>
                          </button>
                        )}
                        {sessionCourse(session)}
                        <div className="session-actions" onClick={(event) => event.stopPropagation()}>
                          <button
                            type="button"
                            title={session.pinned ? '取消置顶' : '置顶'}
                            aria-label={session.pinned ? '取消置顶' : '置顶'}
                            aria-pressed={Boolean(session.pinned)}
                            onClick={() => toggleSessionPin(session.id)}
                          >
                            <IconPin size={14} filled={Boolean(session.pinned)} />
                          </button>
                          <button type="button" title="重命名" aria-label="重命名" onClick={() => setEditingSession(session.id)}>
                            <IconPenTool size={14} />
                          </button>
                          <button type="button" title="归档" aria-label="归档" onClick={() => archiveSession(session.id)}>
                            <IconArchive size={14} />
                          </button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              ) : groups.map((group) => (
                <div key={group.label} className="session-group">
                  <p className="session-group-head">{group.label}</p>
                  {group.items.map((session) => {
                    const dragProps = sessionDrag.getItemProps(session.id)
                    return (
                    <div
                      key={session.id}
                      className="session-row"
                      {...dragProps}
                      onClick={(event) => {
                        if (editingSession === session.id) return
                        if ((event.target as HTMLElement).closest('input, select, .popover-wrap, .session-actions')) return
                        void selectSession(session.id)
                      }}
                    >
                      {editingSession === session.id ? (
                        <div className="session-main">
                          <SessionTitleInput session={session} onDone={(value) => commitRename(session, value)} />
                          <span className="session-meta">
                            {scopeLabel(session)} · {formatTime(session.updatedAt)}
                          </span>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="session-main"
                        >
                          <span className="session-title">{session.title}</span>
                          <span className="session-meta">
                            {scopeLabel(session)}
                            {' · '}
                            {messages.filter((message) => message.sessionId === session.id).length} 条
                            {' · '}
                            {formatTime(session.updatedAt)}
                          </span>
                        </button>
                      )}
                      {sessionCourse(session)}
                      <div className="session-actions" onClick={(event) => event.stopPropagation()}>
                        <button
                          type="button"
                          title={session.pinned ? '取消置顶' : '置顶'}
                          aria-label={session.pinned ? '取消置顶' : '置顶'}
                          aria-pressed={Boolean(session.pinned)}
                          onClick={() => toggleSessionPin(session.id)}
                        >
                          <IconPin size={14} filled={Boolean(session.pinned)} />
                        </button>
                        <button type="button" title="重命名" aria-label="重命名" onClick={() => setEditingSession(session.id)}>
                          <IconPenTool size={14} />
                        </button>
                        <button type="button" title="归档" aria-label="归档" onClick={() => archiveSession(session.id)}>
                          <IconArchive size={14} />
                        </button>
                      </div>
                    </div>
                    )
                  })}
                </div>
              ))}

              {filteredArchivedSessions.length ? (
                <div className="session-group">
                  <button type="button" className="link icon-label session-archived-toggle" aria-expanded={showArchived} onClick={() => setShowArchived((value) => !value)}>
                    已归档（{filteredArchivedSessions.length}）<IconDisclosure expanded={showArchived} size={14} />
                  </button>
                  {showArchived
                    ? filteredArchivedSessions.map((session) => (
                        <div
                          key={session.id}
                          className="session-row"
                          onClick={(event) => {
                            if (editingSession === session.id) return
                            if ((event.target as HTMLElement).closest('input, select, .popover-wrap, .session-actions')) return
                            void selectSession(session.id)
                          }}
                        >
                          {editingSession === session.id ? (
                            <div className="session-main">
                              <SessionTitleInput session={session} onDone={(value) => commitRename(session, value)} />
                              <span className="session-meta">
                                {scopeLabel(session)} · {messages.filter((message) => message.sessionId === session.id).length} 条
                              </span>
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="session-main"
                            >
                              <span className="session-title">{session.title}</span>
                              <span className="session-meta">
                                {scopeLabel(session)} · {messages.filter((message) => message.sessionId === session.id).length} 条
                              </span>
                            </button>
                          )}
                          {sessionCourse(session)}
                          <div className="session-actions" onClick={(event) => event.stopPropagation()}>
                            <button type="button" title="重命名" aria-label="重命名" onClick={() => setEditingSession(session.id)}>
                              <IconPenTool size={14} />
                            </button>
                            <button type="button" title="恢复" aria-label="恢复" onClick={() => restoreSession(session.id)}>
                              <IconRotateCcw size={14} />
                            </button>
                            <button
                              type="button"
                              className="icon-danger"
                              title="删除会话"
                              aria-label="删除会话"
                              aria-haspopup="dialog"
                              onClick={() => setPending(session)}
                            >
                              <IconTrash size={14} />
                            </button>
                          </div>
                        </div>
                      ))
                    : null}
                </div>
              ) : null}
            </div>
          )}
        </section>
      ) : null}

      {tab === 'notes' ? (
        <section className="section">
          {exportNotesOpen && (
            <NoteExportDialog
              target={{ kind: 'batch', initialScope: 'course', initialCourseId: courseId }}
              onClose={() => setExportNotesOpen(false)}
            />
          )}
          <div className="section-head course-section-toolbar">
            <h3>笔记</h3>
            <div className="course-files-actions">
              {courseNotes.length > 0 && (
                <>
                  <div className="course-filter-group">
                    <label className="course-inline-search">
                      <IconSearch size={14} />
                      <input
                        value={noteQuery}
                        onChange={(event) => setNoteQuery(event.target.value)}
                        placeholder="筛选笔记"
                        aria-label="筛选本课笔记"
                      />
                      {noteQuery && (
                        <button
                          type="button"
                          className="icon-btn"
                          aria-label="清空筛选"
                          onClick={() => setNoteQuery('')}
                        >
                          <IconClose size={12} />
                        </button>
                      )}
                    </label>
                    {courseId && (
                      <div className="course-sort-select">
                        <Select
                          value={noteSort}
                          aria-label="笔记排序方式"
                          onChange={(event) => setCourseNoteSort(courseId, event.target.value as CourseItemSort)}
                        >
                          <option value="recent">最近更新</option>
                          <option value="manual">手动排序</option>
                        </Select>
                      </div>
                    )}
                  </div>
                  <span className="course-toolbar-sep" aria-hidden="true" />
                </>
              )}
              <button
                type="button"
                className="btn btn-small"
                onClick={() => void pickAndImportNotes({ courseId })}
              >
                导入
              </button>
              <button
                type="button"
                className="btn btn-small"
                disabled={courseNotes.length === 0}
                onClick={() => setExportNotesOpen(true)}
              >
                导出
              </button>
              <button
                type="button"
                className="btn btn-small btn-primary"
                aria-haspopup="dialog"
                onClick={() => openNewNote({ courseId })}
              >
                新建笔记
              </button>
            </div>
          </div>
          {courseNotes.length === 0 ? (
            <div className="empty-block">
              <h2>还没有笔记</h2>
              <p>使用上方的「新建笔记」，记录这门课的重点。</p>
            </div>
          ) : filteredCourseNotes.length === 0 ? (
            <div className="empty-block">
              <h2>没有匹配的笔记</h2>
              <button type="button" className="btn" onClick={() => setNoteQuery('')}>清除筛选</button>
            </div>
          ) : (
            <div ref={noteDrag.containerRef}>
              <table className="table course-table notes-table">
                <thead>
                  <tr>
                    <th scope="col">标题</th>
                    <th scope="col">课程</th>
                    <th scope="col">更新时间</th>
                    <th scope="col" aria-label="操作" />
                  </tr>
                </thead>
                <tbody>
                  {orderedCourseNotes.map((note) => {
                    const dragProps = noteDrag.getItemProps(note.id)
                    return (
                    <tr
                      key={note.id}
                      tabIndex={0}
                      {...dragProps}
                      onClick={(event) => {
                        if (editingNote === note.id) return
                        if ((event.target as HTMLElement).closest('input, select, .popover-wrap, .row-actions')) return
                        openNote(note.id)
                      }}
                      onKeyDown={(event) => {
                        if (editingNote === note.id) return
                        if (event.key === 'Enter' && event.target === event.currentTarget) {
                          event.preventDefault()
                          openNote(note.id)
                        }
                      }}
                    >
                      <td>
                        {editingNote === note.id ? (
                          <NoteTitleInput note={note} onDone={(value) => commitNoteRename(note, value)} />
                        ) : (
                          <span className="note-title-cell">
                            {note.pinned ? <IconPin size={12} filled className="note-pin-mark" aria-hidden="true" /> : null}
                            <span>{note.title || '未命名笔记'}</span>
                          </span>
                        )}
                      </td>
                      <td onClick={(event) => event.stopPropagation()}>
                        <CourseSelect
                          value={note.courseId}
                          onChange={(id) => setNoteCourse(note.id, id)}
                        />
                      </td>
                      <td className="muted">{formatTime(note.updatedAt)}</td>
                      <td className="row-actions" onClick={(event) => event.stopPropagation()}>
                        <button
                          type="button"
                          title={note.pinned ? '取消置顶' : '置顶'}
                          aria-label={note.pinned ? '取消置顶' : '置顶'}
                          aria-pressed={Boolean(note.pinned)}
                          onClick={() => toggleNotePin(note.id)}
                        >
                          <IconPin size={14} filled={Boolean(note.pinned)} />
                        </button>
                        <button
                          type="button"
                          title="重命名"
                          aria-label="重命名"
                          onClick={() => setEditingNote(note.id)}
                        >
                          <IconPenTool size={14} />
                        </button>
                        <button
                          type="button"
                          className="icon-danger"
                          title="移入回收站"
                          aria-label="移入回收站"
                          aria-haspopup="dialog"
                          onClick={() => setTrashingNote(note)}
                        >
                          <IconTrash size={14} />
                        </button>
                      </td>
                    </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}
    </div>
  )
}
