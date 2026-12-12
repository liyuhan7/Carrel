import { useState } from 'react'
import { useStore } from '../store'
import { formatTime } from '../lib/format'
import { useModalA11y } from '../lib/useModalA11y'
import { recentActivity } from './CourseSelect'
import { IconChevronRight, IconClose } from './Icons'
import '../pages-polish.css'

function defaultTerm (): string {
  const now = new Date()
  const year = now.getFullYear()
  return now.getMonth() + 1 >= 8 ? `${year} 秋` : `${year} 春`
}

export function CoursesPage () {
  const courses = useStore((s) => s.courses)
  const files = useStore((s) => s.files)
  const sessions = useStore((s) => s.sessions)
  const notes = useStore((s) => s.notes)
  const openCourse = useStore((s) => s.openCourse)
  const createCourse = useStore((s) => s.createCourse)
  const [creating, setCreating] = useState(false)
  const [showArchived, setShowArchived] = useState(false)

  const active = courses.filter((course) => !course.archivedAt)
  const archived = courses.filter((course) => course.archivedAt)
  const unfiled = files.filter((file) => !file.courseId)

  const stats = (id: string) => {
    const owned = files.filter((file) => file.courseId === id)
    const threads = sessions.filter((session) => session.courseId === id)
    const pages = notes.filter((note) => (note.courseId ?? null) === id)
    return {
      files: owned.length,
      sessions: threads.length,
      notes: pages.length,
      recent: recentActivity(owned, threads, pages)
    }
  }

  const shelf = (list: typeof courses, isArchived = false) => (
    <div className="course-shelf-grid">
      {list.map((course) => {
        const row = stats(course.id)
        return (
          <button
            key={course.id}
            type="button"
            className={`course-shelf-card${isArchived ? ' is-archived' : ''}`}
            style={{ ['--spine-color' as string]: course.color }}
            onClick={() => openCourse(course.id)}
          >
            <div className="course-shelf-top">
              <img src="icons/feature-courses.png" className="course-shelf-icon" alt="" aria-hidden="true" />
              {course.term ? <span className="course-book-term">{course.term}</span> : null}
            </div>
            <h4 className="course-shelf-name">{course.name}</h4>
            <div className="course-shelf-stats">
              <div>
                <strong>{row.files}</strong>
                <span>资料</span>
              </div>
              <div>
                <strong>{row.sessions}</strong>
                <span>会话</span>
              </div>
              <div>
                <strong>{row.notes}</strong>
                <span>笔记</span>
              </div>
            </div>
            <div className="course-shelf-foot">
              <span className="muted">{row.recent ? `最近活动 ${formatTime(row.recent)}` : '尚未开始'}</span>
              <span className="course-shelf-enter">
                进入
                <IconChevronRight size={13} />
              </span>
            </div>
          </button>
        )
      })}
    </div>
  )

  return (
    <div className="page courses-page">
      <header className="page-head">
        <div>
          <h1>课程</h1>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
          新建课程
        </button>
      </header>

      {courses.length === 0 ? (
        <section className="empty-hero">
          <img src="icons/empty-courses.png" className="empty-spot-icon" alt="" />
          <h2>还没有课程</h2>
          <p>建一门课，把资料、会话和笔记放进去。</p>
          <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
            新建课程
          </button>
        </section>
      ) : (
        <>
          <section className="section">
            <div className="section-head">
              <h3>本学期</h3>
            </div>
            {active.length ? shelf(active) : <p className="muted">本学期还没有课程。</p>}
          </section>

          <section className="section">
            <div className="section-head">
              <h3>未归类</h3>
            </div>
            <button type="button" className="course-unfiled" onClick={() => openCourse(null)}>
              <span className="course-unfiled-left">
                <img src="icons/empty-library.png" className="course-unfiled-icon" alt="" aria-hidden="true" />
                <span className="course-unfiled-main">
                  <span className="course-unfiled-count">{unfiled.length} 份资料</span>
                  <span className="course-unfiled-hint">还没归入任何课程</span>
                </span>
              </span>
              <span className="muted course-unfiled-action">
                <span>打开</span>
                <IconChevronRight size={13} />
              </span>
            </button>
          </section>

          {archived.length ? (
            <section className="section">
              <div className="section-head">
                <button type="button" className="link" onClick={() => setShowArchived((value) => !value)}>
                  已归档（{archived.length}）{showArchived ? ' ⌃' : ' ⌄'}
                </button>
              </div>
              {showArchived ? shelf(archived, true) : null}
            </section>
          ) : null}
        </>
      )}

      {creating ? (
        <NewCourseDialog
          onClose={() => setCreating(false)}
          onCreate={(name, term) => {
            const id = createCourse(name, term)
            openCourse(id)
          }}
        />
      ) : null}
    </div>
  )
}

function NewCourseDialog ({ onClose, onCreate }: {
  onClose: () => void
  onCreate: (name: string, term: string) => void
}) {
  const [name, setName] = useState('')
  const [term, setTerm] = useState(defaultTerm())
  const dialogRef = useModalA11y<HTMLFormElement>(true, onClose)

  return (
    <div className="modal-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose()
    }}>
      <form
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-course-title"
        className="modal modal-sm"
        onSubmit={(event) => {
          event.preventDefault()
          if (!name.trim()) return
          onCreate(name, term)
          onClose()
        }}
      >
        <div className="modal-head">
          <h2 id="create-course-title">新建课程</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭">
            <IconClose size={14} />
          </button>
        </div>
        <div className="modal-body">
          <label className="field">
            <span>名称</span>
            <input data-initial-focus value={name} onChange={(event) => setName(event.target.value)} placeholder="如 高等数学" />
          </label>
          <label className="field">
            <span>学期</span>
            <input value={term} onChange={(event) => setTerm(event.target.value)} placeholder="如 2026 秋" />
          </label>
        </div>
        <div className="modal-foot">
          <span />
          <div className="modal-actions">
            <button type="button" className="btn" onClick={onClose}>取消</button>
            <button type="submit" className="btn btn-primary" disabled={!name.trim()}>创建</button>
          </div>
        </div>
      </form>
    </div>
  )
}
