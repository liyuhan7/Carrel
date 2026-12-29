import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useStore } from '../store'
import { homeCourseCards } from '../courses/homeCourses'
import { CourseBook } from './CourseCover'
import { IconChevronLeft, IconChevronRight } from './Icons'
import { NewCourseDialog } from './NewCourseDialog'
import { CourseTermBadge } from './TermSelect'

function useCourseScroll (count: number) {
  const list = useRef<HTMLDivElement>(null)
  const target = useRef<number | null>(null)
  const [edges, setEdges] = useState({ start: true, end: true })

  function move (direction: number) {
    const row = list.current
    if (!row || row.children.length < 2) return
    const max = row.scrollWidth - row.clientWidth
    const from = target.current ?? row.scrollLeft
    const step = row.children[1].getBoundingClientRect().left - row.children[0].getBoundingClientRect().left
    if (step <= 0) return
    // Consecutive ticks should advance from the last destination, even mid-animation.
    const next = Math.round(from / step) + direction
    target.current = Math.max(0, Math.min(max, next * step))
    row.scrollTo({ left: target.current })
  }

  useLayoutEffect(() => {
    const row = list.current
    if (!row) {
      setEdges({ start: true, end: true })
      return
    }
    const measure = () => {
      const start = row.scrollLeft <= 1
      const end = row.scrollWidth - row.clientWidth - row.scrollLeft <= 1
      setEdges(last => last.start === start && last.end === end ? last : { start, end })
    }
    const reset = () => {
      target.current = null
      measure()
    }
    let pixels = 0
    let lastTick = 0
    const wheel = (event: WheelEvent) => {
      // Native trackpad panning and modified wheel gestures stay native.
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return
      // Keep the wheel in the course row even when it cannot advance.
      if (!event.cancelable) return
      event.preventDefault()
      const max = row.scrollWidth - row.clientWidth
      const from = target.current ?? row.scrollLeft
      const delta = event.deltaY
      if (delta < 0 ? from <= 1 : from >= max - 1) {
        pixels = 0
        return
      }
      // A precision touchpad produces many small pixel deltas per gesture.
      if (event.timeStamp - lastTick > 160 || delta * pixels < 0) pixels = 0
      lastTick = event.timeStamp
      pixels += delta
      if (event.deltaMode === WheelEvent.DOM_DELTA_PIXEL && Math.abs(pixels) < 32) return
      pixels = 0
      move(Math.sign(delta))
    }
    reset()
    const observer = new ResizeObserver(reset)
    observer.observe(row)
    row.addEventListener('scroll', measure)
    row.addEventListener('scrollend', reset)
    row.addEventListener('wheel', wheel, { passive: false })
    return () => {
      observer.disconnect()
      row.removeEventListener('scroll', measure)
      row.removeEventListener('scrollend', reset)
      row.removeEventListener('wheel', wheel)
    }
  }, [count])

  function navigate (event: KeyboardEvent<HTMLDivElement>) {
    if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return
    const card = event.target as HTMLElement
    const row = event.currentTarget
    const next = event.key === 'ArrowLeft' ? card.previousElementSibling
      : event.key === 'ArrowRight' ? card.nextElementSibling
      : event.key === 'Home' ? row.firstElementChild
      : event.key === 'End' ? row.lastElementChild : null
    if (next instanceof HTMLElement) {
      event.preventDefault()
      next.focus({ preventScroll: true })
    }
  }

  return { list, edges, move, navigate }
}

export function HomeCourses () {
  const courses = useStore(s => s.courses)
  const files = useStore(s => s.files)
  const notes = useStore(s => s.notes)
  const sessions = useStore(s => s.sessions)
  const openCourse = useStore(s => s.openCourse)
  const setView = useStore(s => s.setView)
  const cards = useMemo(() => homeCourseCards(courses, files, sessions, notes), [courses, files, sessions, notes])
  const [creating, setCreating] = useState(false)
  const created = useRef<string | null>(null)
  const { list, edges, move, navigate } = useCourseScroll(cards.length)

  useLayoutEffect(() => {
    if (!created.current || creating) return
    const index = cards.findIndex(({ course }) => course.id === created.current)
    created.current = null
    const card = list.current?.children[index]
    if (card instanceof HTMLElement) card.focus({ preventScroll: true })
  }, [creating, cards, list])

  return (
    <section className="section home-courses" aria-labelledby="home-courses-heading">
      <div className="section-head">
        <h3 id="home-courses-heading">我的课程</h3>
        <div className="home-section-actions">
          {(!edges.start || !edges.end) && (
            <div className="course-scroll-controls">
              <button type="button" className="icon-btn" aria-label="上一门课程" disabled={edges.start} onClick={() => move(-1)}>
                <IconChevronLeft size={16} />
              </button>
              <button type="button" className="icon-btn" aria-label="下一门课程" disabled={edges.end} onClick={() => move(1)}>
                <IconChevronRight size={16} />
              </button>
            </div>
          )}
          <button type="button" className="link" aria-haspopup="dialog" onClick={() => setCreating(true)}>
            新建课程
          </button>
          <button type="button" className="link" onClick={() => setView('courses')}>全部课程</button>
        </div>
      </div>
      {cards.length ? (
        <div
          className="course-book-grid"
          ref={list}
          onKeyDown={navigate}
          onFocus={event => event.target.scrollIntoView({ inline: 'nearest', block: 'nearest' })}
        >
          {cards.map(({ course, files, notes }) => (
            <button
              key={course.id}
              type="button"
              className="course-book-card"
              title={course.name}
              onClick={() => openCourse(course.id)}
            >
              <CourseBook course={course} />
              <span className="course-book-info">
                {cards.some(card => card.course !== course && card.course.name === course.name) &&
                  <CourseTermBadge term={course.term} />}
                <span className="course-book-name">{course.name}</span>
                <span className="course-book-meta">{files} 资料 · {notes} 笔记</span>
              </span>
            </button>
          ))}
        </div>
      ) : (
        <div className="home-slot-empty is-courses">
          <p>{courses.length ? '课程均已归档' : '还没有课程'}</p>
          <span>{courses.length ? '可在「全部课程」中查看或恢复已归档课程' : '点击右上角「新建课程」，按学期整理课件、笔记与会话'}</span>
        </div>
      )}
      {creating && <NewCourseDialog onClose={() => setCreating(false)} onCreated={id => { created.current = id }} />}
    </section>
  )
}
