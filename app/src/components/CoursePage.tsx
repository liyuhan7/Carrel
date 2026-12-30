import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useResume } from '../navigation/useResume'
import { displayTerm } from '../courses/terms'
import { useCourseListUi } from '../courses/listUi'
import { SESSION_TITLE_MAX_LENGTH, normalizeSessionTitle } from '../courses/sessionTitle'
import { FilePreview } from './FilePreview'
import { CourseActions } from './CourseActions'
import { useStore } from '../store'
import { openNewNote } from '../notes/openNote'
import type { Course, FileRec, Session } from '../types'
import { compareFileNames, displayFileName, formatTime, plainExcerpt } from '../lib/format'
import { ActionDialog } from './ActionDialog'
import { coverStyle } from './CourseCover'
import { courseCover } from '../courses/covers'
import { CourseSelect } from './CourseSelect'
import { TrashDialog } from './TrashDialog'
import { FileActions, FileMoreMenu } from './FileActions'
import { DocIcon, TypeBadge } from './TypeBadge'
import { IconArchive, IconArrowLeft, IconDisclosure, IconLayoutCards, IconList, IconPenTool, IconPin, IconRotateCcw, IconStar, IconTrash } from './Icons'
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
  const setSessionCourse = useStore((s) => s.setSessionCourse)
  const setNoteCourse = useStore((s) => s.setNoteCourse)
  const selectNote = useStore((s) => s.selectNote)
  const setView = useStore((s) => s.setView)

  const [editingSession, setEditingSession] = useState<string | null>(null)
  const [showArchived, setShowArchived] = useState(false)
  const [pending, setPending] = useState<Session | null>(null)
  const [trashingFile, setTrashingFile] = useState<FileRec>()
  const [tab, setTab] = useState<Tab>(courseId ? 'overview' : 'sessions')
  const filesLayout = useCourseListUi(s => s.filesLayout)
  const setFilesLayout = useCourseListUi(s => s.setFilesLayout)
  const panel = useRef<HTMLDivElement>(null)
  const switchingStudio = useRef(false)
  useLayoutEffect(() => {
    if (!switchingStudio.current) setTab(courseId ? 'overview' : 'sessions')
    switchingStudio.current = false
    setEditingSession(null)
    setShowArchived(false)
    setTrashingFile(undefined)
    panel.current?.scrollTo(0, 0)
  }, [courseId])
  useResume(location => {
    const found = TABS.find(t => t.id === location.courseTab)
    if (found && (courseId || found.id === 'sessions' || found.id === 'studio')) setTab(found.id)
  })

  const term = displayTerm(course?.term)
  const courseFiles = useMemo(() => files
    .filter((file) => (file.courseId ?? null) === courseId)
    .sort((a, b) => compareFileNames(a.name, b.name)), [files, courseId])
  const fileRelations = useMemo(() => {
    const graph = { files, sessions, messages, notes, annotations, resources, anchors, links }
    return new Map(courseFiles.map((file) => [file.id, fileRelationSummary(file.id, graph)]))
  }, [courseFiles, files, sessions, messages, notes, annotations, resources, anchors, links])
  const overviewFiles = [...courseFiles]
    .sort((a, b) => (b.lastOpenedAt || 0) - (a.lastOpenedAt || 0) || (b.addedAt || 0) - (a.addedAt || 0) || compareFileNames(a.name, b.name))
    .slice(0, 3)
  const courseSessions = sessions.filter((session) => (session.courseId ?? null) === courseId)
  const doubts = useDoubts(courseFiles)
  const activeSessions = courseSessions
    .filter((session) => !session.archivedAt)
    .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || b.updatedAt - a.updatedAt)
  const archivedSessions = courseSessions
    .filter((session) => session.archivedAt)
    .sort((a, b) => (b.archivedAt ?? 0) - (a.archivedAt ?? 0))
  const courseNotes = notes
    .filter((note) => (note.courseId ?? null) === courseId)
    .sort((a, b) => b.updatedAt - a.updatedAt)

  const today = new Date().setHours(0, 0, 0, 0)
  const groups = [
    { label: '置顶', items: activeSessions.filter((session) => session.pinned) },
    { label: '今天', items: activeSessions.filter((session) => !session.pinned && session.updatedAt >= today) },
    { label: '更早', items: activeSessions.filter((session) => !session.pinned && session.updatedAt < today) }
  ].filter((group) => group.items.length > 0)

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

  const scopeLabel = (session: Session): string => {
    if (!session.scopeFileIds.length) return '无资料'
    const file = files.find((item) => item.id === session.scopeFileIds[0])
    if (!file) return '资料已删除'
    const name = displayFileName(file.name) || file.name
    return session.scopeFileIds.length > 1
      ? `${name} 等 ${session.scopeFileIds.length} 份`
      : name
  }

  const commitRename = (session: Session, value?: string) => {
    setEditingSession(null)
    if (value === undefined) return
    const next = normalizeSessionTitle(value)
    if (next && next !== session.title) renameSession(session.id, next)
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
        {course && <CourseActions key={course.id} course={course} />}
      </div>

      {tab === 'overview' && (
        <section className="course-overview" aria-label="课程概览">
          {courseFiles.length > 0 && (
            <section className="course-materials">
              <div className="section-head">
                <h3>课程资料</h3>
                <button type="button" className="link" onClick={() => setTab('files')}>全部 {courseFiles.length} 份</button>
              </div>
              <div className="course-material-grid">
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
              <div>
                <button type="button" className="btn btn-primary" onClick={() => void importDialog(courseId)}>导入资料</button>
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
          <div className="section-head">
            <h3>资料</h3>
            <div className="course-files-actions">
              {courseFiles.length > 0 && (
                <div className="course-file-views" role="group" aria-label="资料视图">
                  <button
                    type="button"
                    className="icon-btn"
                    aria-pressed={filesLayout === 'grid'}
                    onClick={() => setFilesLayout('grid')}
                    title="网格视图"
                    aria-label="网格视图"
                  >
                    <IconLayoutCards />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-pressed={filesLayout === 'list'}
                    onClick={() => setFilesLayout('list')}
                    title="列表视图"
                    aria-label="列表视图"
                  >
                    <IconList />
                  </button>
                </div>
              )}
              <button type="button" className="btn btn-small btn-primary" onClick={() => void importDialog(courseId)}>
                导入资料
              </button>
            </div>
          </div>
          {courseFiles.length === 0 ? (
            <div className="empty-block">
              <h2>这门课还没有资料</h2>
              <p>导入课件或文章，开始阅读和标注。原始文件会保留在原位置。</p>
            </div>
          ) : filesLayout === 'grid' ? (
            <div className="course-files-grid">
              {courseFiles.map((file) => {
                const rel = fileRelations.get(file.id) ?? { sessionCount: 0, noteCount: 0 }
                return (
                  <article key={file.id} className="course-file-card">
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
                {courseFiles.map((file) => {
                  const rel = fileRelations.get(file.id) ?? { sessionCount: 0, noteCount: 0 }
                  return (
                  <tr
                    key={file.id}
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
          )}
        </section>
      ) : null}

      {tab === 'sessions' ? (
        <section className="section">
          <div className="section-head">
            <h3>会话</h3>
            <button type="button" className="btn btn-small btn-primary" disabled={!courseFiles.length} onClick={startSession}>
              新建会话
            </button>
          </div>
          {activeSessions.length === 0 && archivedSessions.length === 0 ? (
            <div className="empty-block">
              <h2>还没有会话</h2>
              <p>{courseFiles.length ? '围绕最近打开的资料发起一次提问。' : '先导入一份资料，再围绕原文提问。'}</p>
              {!courseFiles.length && (
                <button type="button" className="btn btn-primary" onClick={() => void importDialog(courseId)}>导入资料</button>
              )}
            </div>
          ) : (
            <div className="session-list">
              {groups.map((group) => (
                <div key={group.label} className="session-group">
                  <p className="session-group-head">{group.label}</p>
                  {group.items.map((session) => (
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
                  ))}
                </div>
              ))}

              {archivedSessions.length ? (
                <div className="session-group">
                  <button type="button" className="link icon-label session-archived-toggle" aria-expanded={showArchived} onClick={() => setShowArchived((value) => !value)}>
                    已归档（{archivedSessions.length}）<IconDisclosure expanded={showArchived} size={14} />
                  </button>
                  {showArchived
                    ? archivedSessions.map((session) => (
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
          <div className="section-head">
            <h3>笔记</h3>
            <button
              type="button"
              className="btn btn-small btn-primary"
              aria-haspopup="dialog"
              onClick={() => openNewNote({ courseId })}
            >
              新建笔记
            </button>
          </div>
          {courseNotes.length === 0 ? (
            <div className="empty-block">
              <h2>还没有笔记</h2>
              <p>使用上方的「新建笔记」，记录这门课的重点。</p>
            </div>
          ) : (
            <table className="table course-table notes-table">
              <thead>
                <tr>
                  <th scope="col">标题</th>
                  <th scope="col">课程</th>
                  <th scope="col">来源</th>
                  <th scope="col">更新时间</th>
                </tr>
              </thead>
              <tbody>
                {courseNotes.map((note) => (
                  <tr
                    key={note.id}
                    tabIndex={0}
                    onClick={(event) => {
                      if ((event.target as HTMLElement).closest('.popover-wrap')) return
                      openNote(note.id)
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && event.target === event.currentTarget) {
                        event.preventDefault()
                        openNote(note.id)
                      }
                    }}
                  >
                    <td>{note.title || '未命名笔记'}</td>
                    <td onClick={(event) => event.stopPropagation()}>
                      <CourseSelect
                        value={note.courseId}
                        onChange={(id) => setNoteCourse(note.id, id)}
                      />
                    </td>
                    <td className="muted">
                      {note.origin?.sessionId ? '来自会话' : note.origin?.fileId ? '来自资料' : '独立撰写'}
                    </td>
                    <td className="muted">{formatTime(note.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      ) : null}
    </div>
  )
}
