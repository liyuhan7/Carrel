import { useRef, useState } from 'react'
import { useResume } from '../navigation/useResume'
import { displayTerm } from '../courses/terms'
import { SESSION_TITLE_MAX_LENGTH, normalizeSessionTitle } from '../courses/sessionTitle'
import { useCourseListUi } from '../courses/listUi'
import { useStore } from '../store'
import { openNewNote } from '../notes/openNote'
import type { Session } from '../types'
import { compareFileNames, displayFileName, formatTime } from '../lib/format'
import { Popover } from './Popover'
import { ActionDialog } from './ActionDialog'
import { CourseCoverDialog, coverStyle } from './CourseCover'
import { courseCover } from '../courses/covers'
import { TermSelect } from './TermSelect'
import { CourseSelect } from './CourseSelect'
import { FileTrashButton } from './TrashDialog'
import { DocIcon, TypeBadge } from './TypeBadge'
import { IconArchive, IconArrowLeft, IconDisclosure, IconMore, IconPenTool, IconPin, IconRotateCcw, IconTrash } from './Icons'
import { fileRelationSummary } from '../shared/services/relations'
import { StudyStudio } from '../studio/StudyStudio'
import { useDoubts, DoubtList } from '../reader/components/Doubts'
import '../pages-polish.css'

type Tab = 'files' | 'sessions' | 'notes' | 'doubts' | 'studio'

const TABS: { id: Tab; label: string }[] = [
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

export function CoursePage () {
  const courseId = useStore((s) => s.courseId)
  const origin = useStore(s => s.unfiledOrigin)
  const back = courseId ? 'courses' : origin
  const courses = useStore((s) => s.courses)
  const files = useStore((s) => s.files)
  const sessions = useStore((s) => s.sessions)
  const notes = useStore((s) => s.notes)
  const messages = useStore((s) => s.messages)
  const annotations = useStore((s) => s.annotations)
  const resources = useStore((s) => s.resources)
  const anchors = useStore((s) => s.anchors)
  const links = useStore((s) => s.links)
  const quizzes = useStore((s) => s.quizzes)
  const mindMaps = useStore((s) => s.mindMaps)
  const openFile = useStore((s) => s.openFile)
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
  const updateCourse = useStore((s) => s.updateCourse)
  const archiveCourse = useStore((s) => s.archiveCourse)
  const restoreCourse = useStore((s) => s.restoreCourse)
  const deleteCourse = useStore((s) => s.deleteCourse)

  const [tab, setTab] = useState<Tab>(courseId ? 'files' : 'sessions')
  useResume(location => {
    const found = TABS.find(t=>t.id===location.courseTab)
    if (found && (courseId || found.id === 'sessions' || found.id === 'studio')) setTab(found.id)
  })
  const [renamingCourse, setRenamingCourse] = useState(false)
  const [choosingCover, setChoosingCover] = useState(false)
  const [draftName, setDraftName] = useState('')
  const [draftTerm, setDraftTerm] = useState<string | null>(null)
  const [editingSession, setEditingSession] = useState<string | null>(null)
  const [showArchived, setShowArchived] = useState(false)
  const [pending, setPending] = useState<{ kind: 'course' | 'session'; id: string; title: string } | null>(null)

  const course = courses.find((item) => item.id === courseId) ?? null
  const term = displayTerm(course?.term)
  const courseFiles = files
    .filter((file) => (file.courseId ?? null) === courseId)
    .sort((a, b) => compareFileNames(a.name, b.name))
  const courseSessions = sessions.filter((session) => (session.courseId ?? null) === courseId)
  const doubts = useDoubts(courseFiles)
  const studioCount = quizzes.filter(q => q.courseId === courseId).length + mindMaps.filter(m => m.courseId === courseId).length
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
    void openFile(recent.id).then(() => newSession())
  }

  const scopeLabel = (session: Session): string => {
    if (!session.scopeFileIds.length) return '无资料'
    const file = files.find((item) => item.id === session.scopeFileIds[0])
    if (!file) return '资料已删除'
    return session.scopeFileIds.length > 1
      ? `${file.name} 等 ${session.scopeFileIds.length} 份`
      : file.name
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

  const confirmDeleteCourse = () => {
    if (course) setPending({ kind: 'course', id: course.id, title: course.name })
  }

  return (
    <div className={`page course-page${tab === 'studio' ? ' course-studio' : ''}`} data-course-tab={tab}>
      {course && draftTerm !== null && (
        <ActionDialog
          title="修改学期" action="保存" disabled={draftTerm === term}
          onClose={() => setDraftTerm(null)}
          onConfirm={() => {
            const updated = { term: draftTerm || undefined }
            updateCourse(course.id, updated)
            useCourseListUi.getState().reveal({ ...course, ...updated })
            setDraftTerm(null)
          }}
        >
          <p className="action-subject">{course.name}</p>
          <TermSelect value={draftTerm} original={term} onChange={setDraftTerm} />
        </ActionDialog>
      )}
      {pending && (
        <ActionDialog
          danger
          title={pending.kind === 'course' ? '删除课程？' : '永久删除会话？'}
          action={pending.kind === 'course' ? '删除课程' : '永久删除'}
          onClose={() => setPending(null)}
          onConfirm={() => {
            setPending(null)
            if (pending.kind === 'course') deleteCourse(pending.id)
            else deleteSession(pending.id)
          }}
        >
          <p className="action-subject">{pending.title}</p>
          {pending.kind === 'course' ? (
            <p>课程删除后无法恢复。关联的资料、会话、笔记、题库和导图会保留并移至「未归类」。</p>
          ) : (
            <p>会话及其全部消息和提问草稿将被删除，无法从回收站恢复。</p>
          )}
        </ActionDialog>
      )}
      <div className="course-back">
        <button type="button" className="link icon-label" onClick={() => setView(back)}>
          <IconArrowLeft size={14} />{back === 'workspace' ? '学习空间' : back === 'home' ? '首页' : '课程'}
        </button>
        {course ? (
          <div className="course-actions">
            <button
              type="button"
              className="btn"
              onClick={() => (course.archivedAt ? restoreCourse(course.id) : archiveCourse(course.id))}
            >
              {course.archivedAt ? '恢复' : '归档'}
            </button>
            {course.archivedAt ? (
              <button type="button" className="btn btn-danger" aria-haspopup="dialog" onClick={confirmDeleteCourse}>
                删除
              </button>
            ) : null}
            <Popover
              triggerLabel="更多课程操作"
              align="right"
              width={180}
              dismissOnClick
              trigger={() => (
                <span className="btn btn-ghost" title="更多课程操作">
                  <IconMore />
                </span>
              )}
            >
              <button
                type="button"
                className="menu-item"
                onClick={() => {
                  setDraftName(course.name)
                  setRenamingCourse(true)
                }}
              >
                <span className="menu-name">重命名</span>
              </button>
              <button type="button" className="menu-item" aria-haspopup="dialog" onClick={() => setChoosingCover(true)}>
                <span className="menu-name">更换书封</span>
              </button>
              <button type="button" className="menu-item" aria-haspopup="dialog" onClick={() => setDraftTerm(term)}>
                <span className="menu-name">修改学期</span>
              </button>
              {course.archivedAt || (!courseFiles.length && !courseSessions.length && !courseNotes.length && !studioCount) ? (
                <button
                  type="button"
                  className="menu-item is-danger"
                  aria-haspopup="dialog"
                  onClick={confirmDeleteCourse}
                >
                  <span className="menu-name">删除课程</span>
                </button>
              ) : null}
            </Popover>
          </div>
        ) : null}
      </div>

      {course && choosingCover && <CourseCoverDialog course={course} onClose={() => setChoosingCover(false)} />}
      <header className={course ? 'page-head course-banner' : 'page-head'}
        style={course ? coverStyle(courseCover(course), true) : undefined}>
        <div>
          {renamingCourse && course ? (
            <input
              className="course-name-input"
              autoFocus
              value={draftName}
              onChange={(event) => setDraftName(event.target.value)}
              onBlur={() => {
                updateCourse(course.id, { name: draftName })
                setRenamingCourse(false)
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  updateCourse(course.id, { name: draftName })
                  setRenamingCourse(false)
                } else if (event.key === 'Escape') {
                  setRenamingCourse(false)
                }
              }}
            />
          ) : (
            <h1>{course?.name ?? '未归类'}</h1>
          )}
          <p className="page-sub">
            {course
              ? `${term || '未指定学期'} · ${courseFiles.length} 份资料 · ${courseSessions.length} 场会话 · ${courseNotes.length} 篇笔记`
              : '在这里管理尚未归入课程的会话、题库和导图。'}
          </p>
        </div>
      </header>

      <div className="page-tabs" role="tablist" aria-label={course ? '课程内容' : '未归类内容'}>
        {TABS.filter(item => course || item.id === 'sessions' || item.id === 'studio').map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            className={`page-tab${tab === item.id ? ' is-active' : ''}`}
            onClick={() => setTab(item.id)}
          >
            {item.label}
            <span className="page-tab-count">
              {item.id === 'files'
                ? courseFiles.length
                : item.id === 'sessions'
                  ? courseSessions.length
                  : item.id === 'notes'
                    ? courseNotes.length
                    : item.id === 'doubts'
                      ? doubts.filter(row => row.annotation.doubt === 'open').length
                      : studioCount}
            </span>
          </button>
        ))}
      </div>

      {tab === 'doubts' ? (
        <section className="section">
          <DoubtList rows={doubts} />
        </section>
      ) : null}

      {tab === 'studio' ? (
        <section className="section">
          <StudyStudio courseId={courseId} onCourseChange={openCourse} variant="page" />
        </section>
      ) : null}

      {tab === 'files' ? (
        <section className="section">
          <div className="section-head">
            <h3>资料</h3>
            <button type="button" className="btn btn-small btn-primary" onClick={() => void importDialog(courseId)}>
              导入资料
            </button>
          </div>
          {courseFiles.length === 0 ? (
            <div className="empty-block">
              <h2>这门课还没有资料</h2>
              <p>导入课件或文章，开始阅读和标注。原始文件会保留在原位置。</p>
              <button type="button" className="btn btn-primary" onClick={() => void importDialog(courseId)}>
                导入资料
              </button>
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
                  const rel = fileRelationSummary(file.id, { files, sessions, messages, notes, annotations, resources, anchors, links })
                  return (
                  <tr
                    key={file.id}
                    onClick={(event) => {
                      if ((event.target as HTMLElement).closest('.row-actions')) return
                      void openFile(file.id)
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
                      <FileTrashButton file={file} />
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
              {courseFiles.length ? (
                <button type="button" className="btn btn-primary" onClick={startSession}>
                  新建会话
                </button>
              ) : (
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
                        if ((event.target as HTMLElement).closest('input, select, .session-actions')) return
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
                            if ((event.target as HTMLElement).closest('input, select, .session-actions')) return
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
                              onClick={() => setPending({ kind: 'session', id: session.id, title: session.title })}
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
                      if ((event.target as HTMLElement).closest('select')) return
                      selectNote(note.id)
                      setView('notes')
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && !(event.target as HTMLElement).closest('select')) {
                        event.preventDefault()
                        selectNote(note.id)
                        setView('notes')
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
