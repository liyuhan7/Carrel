import { useEffect, useState, type PointerEvent } from 'react'
import { documentResourceId, useStore } from '../store'
import { homeReading } from '../reader/homeReading'
import { continueCopy } from '../reader/continueCopy'
import { readingProgress } from '../reader/readingProgress'
import type { FileRec, Session } from '../types'
import { displayFileName, formatTime, plainExcerpt } from '../lib/format'
import { CourseBook } from './CourseCover'
import { FilePreview } from './FilePreview'
import { PendingDoubts } from '../reader/components/Doubts'
import { HomeCourses } from './HomeCourses'
import { courseNameOf } from './CourseSelect'
import { openNewNote } from '../notes/openNote'
import { isPagedFile } from '../lib/office'
import { useIndexUi } from '../index/uiState'
import { openNoteSource } from '../notes/openSource'
import { sourceStatus, statusLabel } from '../notes/sourceStatus'
import { IconSearch, IconPenTool } from './Icons'
import { BrandLockup } from './BrandMark'
import { Popover } from './Popover'
import { RenameSessionDialog } from './RenameSessionDialog'
import '../pages-polish.css'
import './home.css'

const RECENT_NOTE_LIMIT = 2

function ReadingCard ({ file, action }: { file: FileRec; action: string }) {
  const courseObj = useStore(s => s.courses.find(item => item.id === file.courseId))
  const course = courseObj?.name ?? '未归类'
  const page = useStore(s => s.workspace.pages[file.id])
  const saved = useStore(s => {
    const id = documentResourceId(s, file.id)
    return id ? s.readingStates?.[id] : undefined
  })
  const refresh = useStore(s => s.refreshFileAvailability)
  const open = useStore(s => s.openFromLibrary)
  const setView = useStore(s => s.setView)
  const [opening, setOpening] = useState(false)
  const [focusedSheet, setFocusedSheet] = useState<'cover' | 'thumb' | null>(null)
  const progress = file.missing ? null : readingProgress(file, page, saved)

  useEffect(() => {
    const check = () => void refresh(file.id)
    check()
    window.addEventListener('focus', check)
    return () => window.removeEventListener('focus', check)
  }, [file.id, refresh])

  const handleOpen = async () => {
    setOpening(true)
    try {
      await open(file.id)
    } finally {
      setOpening(false)
    }
  }

  const paged = isPagedFile(file) && file.pageCount > 0
  const currentPage = paged ? page ?? saved?.location.page ?? 1 : undefined
  const hasBackSheet = Boolean(currentPage && currentPage > 1)
  const name = displayFileName(file.name) || file.name

  const handleStageMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!hasBackSheet) {
      if (focusedSheet !== 'thumb') setFocusedSheet('thumb')
      return
    }
    const rect = event.currentTarget.getBoundingClientRect()
    if (rect.width <= 0) return
    const ratio = (event.clientX - rect.left) / rect.width
    // Stationary hysteresis band around the overlap seam prevents rapid-sweep flicker.
    if (ratio < 0.37) {
      if (focusedSheet !== 'cover') setFocusedSheet('cover')
    } else if (ratio > 0.45) {
      if (focusedSheet !== 'thumb') setFocusedSheet('thumb')
    } else if (focusedSheet === null) {
      setFocusedSheet(ratio < 0.41 ? 'cover' : 'thumb')
    }
  }
  const chapter = name.match(/^(第[一二三四五六七八九十百零〇0-9]+[章节讲课])[\s·.、:：_-]*(.+)$/)
  const position = paged ? `第 ${currentPage} / ${file.pageCount} 页` : progress?.text
  const known = paged && file.pageCount > 1 || saved?.location.scrollRatio != null ||
    saved?.location.scrollLeftRatio != null || saved?.location.fitsViewport
  const copy = continueCopy({
    hour: new Date().getHours(),
    paged,
    currentPage,
    pageCount: file.pageCount,
    percent: progress?.percent ?? null,
    known: Boolean(known),
    isImage: file.kind === 'image',
    isMissing: Boolean(file.missing),
    fitsViewport: Boolean(saved?.location.fitsViewport),
    fallbackLabel: progress?.label ?? file.ext.toUpperCase(),
    fallbackAction: action
  })

  return (
    <section className="continue-card">
      <div className="continue-main">
        <div className="continue-eyebrow">
          {courseObj && <i className="continue-course-dot" style={{ backgroundColor: courseObj.color }} aria-hidden="true" />}
          <span className="continue-course-name">{course}</span>
          {chapter?.[1] && (
            <>
              <span className="continue-sep" aria-hidden="true">·</span>
              <span>{chapter[1]}</span>
            </>
          )}
          <span className="continue-sep" aria-hidden="true">·</span>
          <time>{formatTime(file.lastOpenedAt)}</time>
        </div>
        <h2 title={file.name}>{chapter?.[2] ?? name}</h2>
        {copy.whisper && <p className="continue-whisper">{copy.whisper}</p>}
        {progress ? (
          <div className="continue-progress">
            {file.changed && <span className="flag">已修改</span>}
            {known && progress.percent !== null && (
              <div className="progress" role="progressbar" aria-label="阅读进度" aria-valuetext={position}
                aria-valuenow={progress.percent} aria-valuemin={0} aria-valuemax={100}>
                <span style={{ width: `${progress.percent}%` }} />
              </div>
            )}
            <span className="continue-progress-text">{copy.progressText}</span>
          </div>
        ) : (
          <div className="continue-missing" role="status">
            <p><span className="flag is-error">文件缺失</span> 请将原文件放回以下位置，然后重试。</p>
            <p className="continue-path">{file.path}</p>
          </div>
        )}
        <div className="continue-actions">
          <button type="button" className="btn btn-primary" onClick={handleOpen} disabled={opening} aria-busy={opening}>
            {opening ? '正在打开…' : copy.actionLabel}
          </button>
          {file.missing && <button type="button" className="btn" onClick={() => setView('library')} disabled={opening}>打开资料库</button>}
        </div>
      </div>
      {!file.missing && (
        <div
          className="continue-thumb-stage"
          data-focus={focusedSheet ?? undefined}
          onClick={handleOpen}
          onPointerMove={handleStageMove}
          onPointerLeave={() => setFocusedSheet(null)}
          aria-hidden="true"
        >
          {hasBackSheet && (
            <FilePreview
              file={file}
              width={195}
              fill
              className="continue-cover"
              sparseFallback={courseObj ? <CourseBook course={courseObj} /> : undefined}
            />
          )}
          <FilePreview file={file} page={currentPage} width={230} fill className="continue-thumb" />
        </div>
      )}
    </section>
  )
}

function SessionMenuList ({ sessions }: { sessions: Session[] }) {
  const courses = useStore(s => s.courses)
  const selectSession = useStore(s => s.selectSession)

  if (!sessions.length) return <p className="menu-group">暂无未归档会话</p>
  return sessions.map(session => (
    <button key={session.id} type="button" role="menuitem" className="menu-item"
      onClick={() => void selectSession(session.id)}>
      <span className="menu-name">{session.title}</span>
      <span className="menu-meta">
        <span className="menu-name">{courseNameOf(session.courseId, courses)}</span>
        <span>· {formatTime(session.updatedAt)}</span>
      </span>
    </button>
  ))
}

export function HomePage ({ onTour }: { onTour: () => void }) {
  const files = useStore((s) => s.files)
  const hasTrash = useStore((s) => s.fileTrash.length > 0)
  const notes = useStore((s) => s.notes)
  const courses = useStore((s) => s.courses)
  const sessions = useStore((s) => s.sessions)
  const workspace = useStore((s) => s.workspace)
  const openFile = useStore((s) => s.openFromLibrary)
  const importDialog = useStore((s) => s.importDialog)
  const setView = useStore((s) => s.setView)
  const selectNote = useStore((s) => s.selectNote)
  const selectSession = useStore((s) => s.selectSession)
  const [renamingSession, setRenamingSession] = useState<string | null>(null)
  const renameTarget = sessions.find((session) => session.id === renamingSession)

  const { file, action, recentFiles } = homeReading(files, workspace)
  const recentNotes = [...notes].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, RECENT_NOTE_LIMIT)
  const activeSessions = sessions
    .filter((session) => !session.archivedAt)
    .sort((a, b) => b.updatedAt - a.updatedAt)

  const now = new Date()
  const messages = useStore(s => s.messages)
  const latestAnswer = (id: string) => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const item = messages[i]
      if (item.sessionId === id && item.role === 'assistant' && item.status !== 'error') return item
    }
  }
  const links = useStore(s => s.links)
  const anchors = useStore(s => s.anchors)
  const resources = useStore(s => s.resources)

  return (
    <div className="page home">
      {renameTarget && <RenameSessionDialog session={renameTarget} onClose={() => setRenamingSession(null)} />}
      <div className="home-grid">
        <div className="home-main">
          <header className="home-head">
            <h1><BrandLockup height={44} /></h1>
            <button type="button" className="link" aria-haspopup="dialog" onClick={onTour}>新手引导</button>
            <PendingDoubts />
          </header>

          {file ? (
            <ReadingCard key={file.id} file={file} action={action} />
          ) : (
            <section className="home-empty">
              <div className="home-empty-copy">
                <h2>{hasTrash ? '资料库暂时为空' : '开始第一门课'}</h2>
                <p>{hasTrash ? '可以从「资料」页的回收站恢复资料。' : '导入课件或文章，下次可从上次读到的地方继续。'}</p>
                <button type="button" className="btn btn-primary home-import"
                  onClick={() => hasTrash ? setView('library') : void importDialog()}>
                  {hasTrash ? '打开资料库' : '导入第一份资料'}
                </button>
              </div>
              <div className="home-empty-art" aria-hidden="true">
                <span className="home-empty-sheet is-back" />
                <span className="home-empty-sheet is-front">
                  <i /><i /><i />
                </span>
              </div>
            </section>
          )}

          <HomeCourses />

          <section className="section home-notes-section">
            <div className="section-head">
              <h3>最近笔记</h3>
              <div className="home-section-actions">
                <button type="button" className="link" aria-haspopup="dialog" onClick={() => openNewNote()}>新建笔记</button>
                <button type="button" className="link" onClick={() => setView('notes')}>全部笔记</button>
              </div>
            </div>
            {recentNotes.length === 0 ? (
              <div className="home-slot-empty is-notes">
                <p>还没有笔记</p>
                <span>阅读课件或与 AI 对话时，可随时将要点整理到这里</span>
              </div>
            ) : (
              <ul className="note-previews">
                {recentNotes.map(note => {
                  const course = courses.find(item => item.id === note.courseId)
                  const id = note.body.match(/csref:([\w.-]+)/)?.[1] ?? note.refs[0]?.id
                  const source = id && sourceStatus(id, { links, anchors, resources, notes, files, refs: note.refs })
                  const target = source && source.anchor?.accepted.selector
                  const page = target && 'page' in target ? target.page : note.refs.find(ref => ref.id === id)?.page
                  const available = source && ['ok', 'legacy', 'relocated'].includes(source.status)
                  return (
                    <li key={note.id}>
                      <button
                        type="button"
                        className="note-preview"
                        onClick={() => {
                          selectNote(note.id)
                          setView('notes')
                        }}
                      >
                        <span className="note-preview-meta">
                          <span className="note-preview-course">
                            {course && <i style={{ backgroundColor: course.color }} />}
                            <span>{course?.name ?? '独立笔记'}</span>
                          </span>
                          {!source && <time className="note-preview-time">{formatTime(note.updatedAt).replace(/^今天 /, '')}</time>}
                        </span>
                        <span className="note-preview-title" title={note.title}>{note.title || '未命名笔记'}</span>
                        <span className="note-preview-rule" aria-hidden="true" />
                        <span className="note-preview-body">{plainExcerpt(note.body) || '尚未开始记录'}</span>
                      </button>
                      {source && (
                        <button type="button" className="home-source link" title={source.title} disabled={!available}
                          data-nav-jump onClick={() => void openNoteSource(note, source.linkId)}>
                          {available ? (page ? `来源 · 第 ${page} 页` : '查看来源') : statusLabel(source.status)}
                        </button>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        </div>

        <aside className="home-side">
          <button type="button" className="search" onClick={() => useIndexUi.getState().openSearch()}>
            <IconSearch />搜索资料、会话与笔记<kbd>Ctrl Shift F</kbd>
          </button>
          <div className="home-date">
            <span>{now.getDate()}</span>
            <div><strong>{'一 二 三 四 五 六 七 八 九 十 十一 十二'.split(' ')[now.getMonth()]}月</strong>
              {now.getFullYear()}　{now.toLocaleDateString('zh-CN', { weekday: 'long' })}
            </div>
            {file && <button type="button" className="btn btn-primary home-import" onClick={() => void importDialog()}>导入资料</button>}
          </div>

          <section className="section">
            <div className="section-head">
              <h3>最近阅读</h3>
              <button type="button" className="link" onClick={() => setView('library')}>资料库</button>
            </div>
            {recentFiles.length === 0 ? (
              <div className="home-slot-empty is-recent">
                <p>还没有打开过资料</p>
                <span>导入课件或文章后，这里会保留最近阅读记录</span>
              </div>
            ) : (
              <ul className="file-list">
                {recentFiles.slice(0, 3).map(item => (
                  <li key={item.id}>
                    <button type="button" className="file-row" title={item.name} onClick={() => void openFile(item.id)}>
                      <span className="home-recent-thumb" aria-hidden="true">
                        <FilePreview file={item} width={96} fill />
                      </span>
                      <span className="home-file-info">
                        <strong>{displayFileName(item.name)}</strong>
                        <span>{item.missing ? '文件缺失' : item.changed ? '已修改' : courseNameOf(item.courseId, courses)}
                          {!item.missing && isPagedFile(item) && workspace.pages[item.id] && `　·　第 ${workspace.pages[item.id]} 页`}
                        </span>
                      </span>
                      <time>{formatTime(item.lastOpenedAt).replace(/^今天 /, '')}</time>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="section">
            <div className="section-head">
              <h3>最近会话</h3>
              <Popover align="right" width={360} className="home-session-menu" dismissOnClick
                trigger={() => <span className="link">全部会话</span>}>
                <SessionMenuList sessions={activeSessions} />
              </Popover>
            </div>
            {activeSessions.length === 0 ? (
              <div className="home-slot-empty is-sessions">
                <p>还没有会话</p>
                <span>在学习空间向 AI 提问后，最近讨论会显示在这里</span>
              </div>
            ) : (
              <ul className="note-list-compact">
                {activeSessions.slice(0, 2).map(session => {
                  const answer = latestAnswer(session.id)
                  return (
                    <li key={session.id} className="home-session-item">
                      <button type="button" className="note-row" onClick={() => void selectSession(session.id)}>
                        <strong className="note-row-title" title={session.title}>{session.title}</strong>
                        <time>{formatTime(session.updatedAt).replace(/^今天 /, '')}</time>
                        <span className="home-excerpt">{plainExcerpt(answer?.content ?? '') || courseNameOf(session.courseId, courses)}</span>
                      </button>
                      <button type="button" className="home-session-rename" title="重命名会话"
                        aria-label={`重命名会话 ${session.title}`} aria-haspopup="dialog"
                        onClick={() => setRenamingSession(session.id)}>
                        <IconPenTool size={13} />
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        </aside>
      </div>
    </div>
  )
}
