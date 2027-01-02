import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { courseGroupKey, currentTerm, displayTerm, groupCourses, type CourseGroup } from '../courses/terms'
import { useCourseListUi } from '../courses/listUi'
import { useStore } from '../store'
import { CourseBook } from './CourseCover'
import { CoursePage } from './CoursePage'
import { EditCourseDialog } from './EditCourseDialog'
import { IconChevronRight, IconPenTool } from './Icons'
import { NewCourseDialog } from './NewCourseDialog'
import '../pages-polish.css'
import './courses.css'

export function CoursesPage () {
  const courses = useStore(s => s.courses)
  const files = useStore(s => s.files)
  const sessions = useStore(s => s.sessions)
  const notes = useStore(s => s.notes)
  const openCourse = useStore(s => s.openCourse)
  const courseId = useStore(s => s.courseId)
  const unfiled = useStore(s => s.view === 'course' && s.courseId === null)
  const [creating, setCreating] = useState(false)
  const [editingCourseId, setEditingCourseId] = useState<string | null>(null)
  const [term, setTerm] = useState(currentTerm)
  const editingCourse = editingCourseId ? courses.find((item) => item.id === editingCourseId) ?? null : null
  const { expanded, setExpanded, pendingId, reveal, clearPending } = useCourseListUi()
  const pendingCard = useRef<HTMLButtonElement>(null)
  const { semesters, archived, selected: current } = groupCourses(courses, term, courseId)
  const selected = unfiled ? null : current
  const selectedGroup = selected && courseGroupKey(selected)
  const selectedOpen = selectedGroup && expanded[selectedGroup]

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
    if (selectedGroup) setExpanded(selectedGroup, true)
  }, [selectedGroup, selected?.id, setExpanded])

  useLayoutEffect(() => {
    if (creating) return
    const card = pendingCard.current
    if (pendingId) {
      card?.focus({ preventScroll: true })
      clearPending()
    }
    card?.scrollIntoView({ block: 'nearest' })
  }, [pendingId, selected?.id, selectedGroup, selectedOpen, creating, clearPending])

  const section = (group: CourseGroup) => {
    const { key, label, courses: items } = group
    const open = expanded[key] ?? group.defaultOpen
    return (
      <section className={`course-group${key === 'archived' ? ' course-archived' : ''}`} key={key}>
        <h3>
          <button type="button" className="course-group-toggle" aria-expanded={open}
            onClick={() => setExpanded(key, !open)}>
            {label.replace(/ ([春秋])$/, ' $1季学期')}
            <IconChevronRight size={16} />
            <span className="course-group-count">{items.length} 门课程</span>
          </button>
        </h3>
        {open && !items.length && <p className="muted">这个学期还没有课程。</p>}
        {open && items.map(course => (
          <div key={course.id} className={`course-entry${course === selected ? ' is-selected' : ''}`}>
            <button type="button" className="course-shelf-card"
              aria-current={course === selected ? 'true' : undefined}
              ref={(pendingId ?? selected?.id) === course.id ? pendingCard : undefined}
              onClick={() => openCourse(course.id)}>
              <CourseBook course={course} />
              <span className="course-label">
                <strong title={course.name}>{course.name}</strong>
                {(key === 'archived' || key === 'other') && course.term && <span>{displayTerm(course.term)}</span>}
                <span className="course-metrics">
                  <span>{files.filter(file => file.courseId === course.id).length} 资料</span>
                  <span>{sessions.filter(session => session.courseId === course.id && !session.archivedAt).length} 会话</span>
                  <span>{notes.filter(note => note.courseId === course.id).length} 笔记</span>
                </span>
              </span>
            </button>
            <button
              type="button"
              className="course-edit-btn"
              title="编辑课程"
              aria-label={`编辑课程 ${course.name}`}
              aria-haspopup="dialog"
              onClick={() => setEditingCourseId(course.id)}
            >
              <IconPenTool size={14} />
            </button>
          </div>
        ))}
      </section>
    )
  }

  return (
    <div className="courses-page">
      {!unfiled && (
        <aside className="course-directory" aria-label="课程目录">
          <header className="page-head">
            <h1>课程</h1>
            <button type="button" className="btn btn-primary" aria-haspopup="dialog" onClick={() => setCreating(true)}>新建课程</button>
          </header>
          <div className="course-directory-scroll">
            {courses.length > 0 && semesters.map(section)}
            {archived.courses.length > 0 && section(archived)}
          </div>
        </aside>
      )}
      {selected || unfiled ? <CoursePage course={selected ?? null} /> : (
        <section className="course-welcome">
          <h2>还没有课程</h2>
          <p>创建课程，集中管理资料、会话和笔记。</p>
        </section>
      )}
      {creating && <NewCourseDialog onClose={() => setCreating(false)} onCreated={id => {
        const course = useStore.getState().courses.find(item => item.id === id)
        if (course) reveal(course)
        openCourse(id)
      }} />}
      {editingCourse && <EditCourseDialog course={editingCourse} onClose={() => setEditingCourseId(null)} />}
    </div>
  )
}
