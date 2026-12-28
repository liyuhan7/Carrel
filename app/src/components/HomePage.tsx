import { useEffect, useState } from 'react'
import { documentResourceId, useStore } from '../store'
import { homeReading } from '../reader/homeReading'
import { readingProgress } from '../reader/readingProgress'
import type { FileRec, Session } from '../types'
import { displayFileName, formatTime, greeting, plainExcerpt } from '../lib/format'
import { DocIcon, TypeBadge } from './TypeBadge'
import { FilePreview } from './FilePreview'
import { PendingDoubts } from '../reader/components/Doubts'
import { HomeCourses } from './HomeCourses'
import { courseNameOf } from './CourseSelect'
import { openNewNote } from '../notes/openNote'
import { IconChevronRight, IconDisclosure, IconPlus, IconSearch } from './Icons'
import { Popover } from './Popover'
import { useIndexUi } from '../index/uiState'
import '../pages-polish.css'

const RECENT_NOTE_LIMIT = 3

function ReadingCard ({ file, action }: { file: FileRec; action: string }) {
  const course = useStore(s => courseNameOf(file.courseId, s.courses))
  const page = useStore(s => s.workspace.pages[file.id])
  const saved = useStore(s => {
    const id = documentResourceId(s, file.id)
    return id ? s.readingStates?.[id] : undefined
  })
  const refresh = useStore(s => s.refreshFileAvailability)
  const open = useStore(s => s.openFromLibrary)
  const setView = useStore(s => s.setView)
  const [opening, setOpening] = useState(false)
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

  const extMatch = file.name.match(/(\.[^.\s]+)$/)
  const baseName = extMatch ? file.name.slice(0, -extMatch[1].length) : file.name
  const extPart = extMatch ? extMatch[1] : ''
  const progressText = progress?.percent === 0 ? '' : progress?.text

  return (
    <section className="continue-card">
      <div className="continue-thumb-stage">
        {file.missing ? (
          <div className="file-preview continue-thumb" style={{ width: 112 }}>
            <div className="file-preview-fallback"><DocIcon kind={file.kind} size={48} /></div>
          </div>
        ) : <FilePreview file={file} width={112} className="continue-thumb" />}
      </div>
      <div className="continue-main">
        <div className="continue-kicker">
          <span className="continue-eyebrow">继续学习</span>
          <TypeBadge kind={file.kind} ext={file.ext} />
        </div>
        <h2 title={file.name}>{baseName}{extPart ? <span className="file-ext-muted">{extPart}</span> : null}</h2>
        {progress ? (
          <>
            <p className="continue-meta">
              {course} · {progress.label} · 上次打开 {formatTime(file.lastOpenedAt)}
            </p>
            {progress.percent !== null && (
              <div className="progress" role="progressbar" aria-label="阅读进度" aria-valuetext={progress.text}
                aria-valuenow={progress.percent} aria-valuemin={0} aria-valuemax={100}>
                <span style={{ width: `${Math.max(progress.percent, 2)}%` }} />
              </div>
            )}
          </>
        ) : (
          <div className="continue-missing" role="status">
            <p><span className="flag is-error">文件缺失</span>请将原文件放回以下位置，然后重试。</p>
            <p className="continue-path">{file.path}</p>
          </div>
        )}
        <div className="continue-actions">
          <button type="button" className="btn btn-primary" onClick={handleOpen} disabled={opening} aria-busy={opening}>
            {opening ? '正在打开…' : action}
          </button>
          {file.missing && <button type="button" className="btn" onClick={() => setView('library')} disabled={opening}>打开资料库</button>}
          {progressText && <span className="continue-progress">{progressText}</span>}
        </div>
      </div>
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
  const openFile = useStore((s) => s.openFile)
  const importDialog = useStore((s) => s.importDialog)
  const setView = useStore((s) => s.setView)
  const selectNote = useStore((s) => s.selectNote)
  const selectSession = useStore((s) => s.selectSession)

  const { file, action, recentFiles } = homeReading(files, workspace)
  const recentNotes = [...notes].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, RECENT_NOTE_LIMIT)
  const activeSessions = sessions
    .filter((session) => !session.archivedAt)
    .sort((a, b) => b.updatedAt - a.updatedAt)

  const activeCoursesCount = courses.filter((c) => !c.archivedAt).length

  return (
    <div className="page home home-split-page">
      <div className="home-grid">
        <div className="home-col">
          <header className="page-head home-head">
            <div className="home-greeting-line">
              <h1>{greeting()}</h1>
              <p className="page-sub">
                {new Date().toLocaleDateString('zh-CN', { month: 'long', day: 'numeric' })} · {new Date().toLocaleDateString('zh-CN', { weekday: 'long' })}
              </p>
            </div>
            <div className="row">
              <button type="button" className="btn btn-ghost" aria-haspopup="dialog" onClick={onTour}>新手引导</button>
              <PendingDoubts />
              <button type="button" className="btn btn-primary" onClick={() => void importDialog()}>
                导入资料
              </button>
            </div>
          </header>

          {file ? (
            <ReadingCard key={file.id} file={file} action={action} />
          ) : (
            <section className="empty-hero home-empty">
              <img src="icons/empty-library.png" className="empty-spot-icon" alt="" />
              <h2>{hasTrash ? '资料库暂时为空' : '还没有打开的资料'}</h2>
              <p>{hasTrash ? '可以从「资料」页的回收站恢复资料。' : '导入课件或文章，读到哪里都会自动记住。'}</p>
              <button type="button" className="btn btn-primary" onClick={() => hasTrash ? setView('library') : void importDialog()}>
                {hasTrash ? '打开资料库' : '导入第一份资料'}
              </button>
            </section>
          )}

          <HomeCourses />

          <section className="section">
            <div className="section-head">
              <h3>最近资料</h3>
              <button type="button" className="link" onClick={() => setView('library')}>
                全部资料
              </button>
            </div>
            {recentFiles.length === 0 ? (
              <p className="muted">还没有打开过资料。</p>
            ) : (
              <ul className="file-list">
                {recentFiles.map((file) => (
                  <li key={file.id}>
                    <button type="button" className="file-row" title={file.name} onClick={() => void openFile(file.id)}>
                      <DocIcon kind={file.kind} size={20} />
                      <span className="file-name">{displayFileName(file.name)}</span>
                      <TypeBadge kind={file.kind} ext={file.ext} />
                      <span className="file-meta">{formatTime(file.lastOpenedAt)}</span>
                      <IconChevronRight size={13} className="file-row-arrow" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="section">
            <div className="section-head">
              <h3>最近会话</h3>
              <Popover
                align="right"
                width={360}
                className="home-session-menu"
                dismissOnClick
                trigger={open => (
                  <span className="link icon-label">全部会话<IconDisclosure size={12} expanded={open} /></span>
                )}
              >
                <SessionMenuList sessions={activeSessions} />
              </Popover>
            </div>
            {activeSessions.length === 0 ? (
              <p className="muted">还没有会话。</p>
            ) : (
              <ul className="note-list-compact">
                {activeSessions.slice(0, 3).map((session) => (
                  <li key={session.id}>
                    <button type="button" className="note-row" onClick={() => void selectSession(session.id)}>
                      <span className="note-row-title">{session.title}</span>
                      <span className="note-row-meta">
                        {courseNameOf(session.courseId, courses)} · {formatTime(session.updatedAt)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <div className="home-rail-col">
          <div className="home-rail-top">
            <button
              type="button"
              className="home-quick-search"
              onClick={() => useIndexUi.getState().openSearch()}
            >
              <IconSearch size={14} />
              <span>搜索资料、会话与笔记…</span>
              <kbd>Ctrl+F</kbd>
            </button>
            <div className="home-desk-stats">
              <button type="button" onClick={() => setView('courses')}>
                <strong>{activeCoursesCount}</strong>
                <span>门课程</span>
              </button>
              <button type="button" onClick={() => setView('library')}>
                <strong>{files.length}</strong>
                <span>份资料</span>
              </button>
              <button type="button" onClick={() => setView('notes')}>
                <strong>{notes.length}</strong>
                <span>篇笔记</span>
              </button>
            </div>
          </div>

          <aside className={recentNotes.length === RECENT_NOTE_LIMIT ? 'section home-notes-full' : 'section'}>
            <div className="section-head">
              <h3>最近笔记</h3>
              <div className="home-section-actions">
                <button type="button" className="link icon-label" aria-haspopup="dialog" onClick={() => openNewNote()}>
                  <IconPlus size={14} />新建笔记
                </button>
                <button type="button" className="link" onClick={() => setView('notes')}>全部笔记</button>
              </div>
            </div>
            {recentNotes.length === 0 ? (
              <p className="muted">还没有笔记。</p>
            ) : (
              <ul className="note-previews">
                {recentNotes.map((note) => (
                  <li key={note.id}>
                    <button
                      type="button"
                      className={`note-preview${note.refs.length > 0 ? ' has-refs' : ''}`}
                      onClick={() => {
                        selectNote(note.id)
                        setView('notes')
                      }}
                    >
                      <span className="note-preview-title">{note.title || '未命名笔记'}</span>
                      <span className="note-preview-body">
                        {plainExcerpt(note.body) || '尚未开始记录'}
                      </span>
                      <span className="note-preview-meta">
                        {courseNameOf(note.courseId, courses)} · {formatTime(note.updatedAt)}
                        {note.refs.length > 0 ? ` · ${note.refs.length} 个来源` : ''}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </aside>
        </div>
      </div>
    </div>
  )
}
