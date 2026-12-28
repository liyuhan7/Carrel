import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { currentTerm, groupCourses, type CourseGroup } from '../courses/terms'
import { useCourseListUi } from '../courses/listUi'
import { useStore } from '../store'
import { courseInitials, formatTime } from '../lib/format'
import { recentActivity } from './CourseSelect'
import { IconChevronRight } from './Icons'
import { NewCourseDialog } from './NewCourseDialog'
import { CourseTermBadge } from './TermSelect'
import '../pages-polish.css'

export function CoursesPage () {
  const courses = useStore((s) => s.courses)
  const files = useStore((s) => s.files)
  const sessions = useStore((s) => s.sessions)
  const notes = useStore((s) => s.notes)
  const openCourse = useStore((s) => s.openCourse)
  const [creating, setCreating] = useState(false)
  const [term, setTerm] = useState(currentTerm)
  const { expanded, setExpanded, pendingId, reveal, clearPending } = useCourseListUi()
  const pendingCard = useRef<HTMLButtonElement>(null)
  const { semesters, archived } = groupCourses(courses, term)

  useEffect(() => {
    const refresh = () => setTerm(currentTerm())
    const timer = window.setInterval(refresh, 60_000)
    window.addEventListener('focus', refresh)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', refresh)
    }
  }, [])

  useLayoutEffect(() => {
    if (!pendingId || creating) return
    const card = pendingCard.current
    card?.focus({ preventScroll: true })
    card?.scrollIntoView({ block: 'nearest' })
    clearPending()
  }, [pendingId, creating, clearPending])

  const showNewCourse = (id: string) => {
    const course = useStore.getState().courses.find(item => item.id === id)
    if (course) reveal(course)
  }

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
            ref={pendingId === course.id ? pendingCard : undefined}
            type="button"
            className={`course-shelf-card${isArchived ? ' is-archived' : ''}`}
            style={{ ['--spine-color' as string]: course.color }}
            onClick={() => openCourse(course.id)}
          >
            <div className="course-shelf-top">
              <span className="course-monogram course-monogram-lg" aria-hidden="true">
                {courseInitials(course.name)}
              </span>
              {isArchived ? <CourseTermBadge term={course.term} /> : null}
            </div>
            <h4 className="course-shelf-name">{course.name}</h4>
            <div className="course-shelf-metrics">
              <span><strong>{row.files}</strong> 资料</span>
              <span aria-hidden="true">·</span>
              <span><strong>{row.sessions}</strong> 会话</span>
              <span aria-hidden="true">·</span>
              <span><strong>{row.notes}</strong> 笔记</span>
            </div>
            <div className="course-shelf-foot">
              <span className="muted">{row.recent ? `最近活动 ${formatTime(row.recent)}` : '尚未开始'}</span>
              <IconChevronRight size={14} className="course-shelf-arrow" />
            </div>
          </button>
        )
      })}
    </div>
  )

  const section = (group: CourseGroup) => {
    const { key, label, courses: items } = group
    const open = expanded[key] ?? group.defaultOpen
    return (
      <section className="section course-group" key={key}>
        <h3>
          <button type="button" className="course-group-toggle" aria-expanded={open}
            onClick={() => setExpanded(key, !open)}>
            <IconChevronRight size={16} />
            <span>{label}</span>
            <span className="course-group-count">{items.length} 门</span>
          </button>
        </h3>
        {open && (items.length ? shelf(items, key === 'archived') : <p className="muted">这个学期还没有课程。</p>)}
      </section>
    )
  }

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
          {semesters.map(section)}

          {archived.courses.length > 0 && section(archived)}
        </>
      )}

      {creating && <NewCourseDialog onClose={() => setCreating(false)} onCreated={showNewCourse} />}
    </div>
  )
}
