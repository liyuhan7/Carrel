import { useState, type CSSProperties } from 'react'
import type { Course } from '../types'
import { courseCover, covers, series } from '../courses/covers'
import { displayTerm } from '../courses/terms'
import { homeCourseCards } from '../courses/homeCourses'
import { useStore } from '../store'
import { ActionDialog } from './ActionDialog'
import './courseCover.css'

type Cover = typeof covers[number]

export function coverStyle (cover: Cover, banner = false) {
  const url = new URL('covers/' + cover.id + '.svg', document.baseURI)
  if (banner && (cover.id === 'hills' || cover.id === 'mist')) url.hash = 'banner'
  return {
    '--book-art': `url("${url.href}")`,
    '--book-focus': cover.focus ?? '48%',
    '--book-paper': cover.paper
  } as CSSProperties
}

export function CourseBook ({ course }: { course: Course }) {
  return <span className="course-print" aria-hidden="true" style={coverStyle(courseCover(course))} />
}

export function CourseCoverDialog ({ course, created, onClose }: {
  course: Course
  created?: boolean
  onClose: () => void
}) {
  const original = courseCover(course)
  const [selected, select] = useState(original)
  const [group, setGroup] = useState(original.series)
  const courses = useStore(s => s.courses)
  const files = useStore(s => s.files)
  const sessions = useStore(s => s.sessions)
  const notes = useStore(s => s.notes)
  const updateCourse = useStore(s => s.updateCourse)
  const preview = { ...course, archivedAt: undefined, coverId: selected.id }
  const others = courses.filter(item => item.id !== course.id && !item.archivedAt).slice(0, 2)
  const cards = homeCourseCards([preview, ...others], files, sessions, notes)
  const current = cards[0]

  return (
    <ActionDialog title={created ? '选择课程书封' : '更换课程书封'} action={created ? '完成' : '保存'}
      cancelLabel={created ? '保留默认' : '取消'} onClose={onClose}
      onConfirm={() => {
        if (selected !== original) updateCourse(course.id, { coverId: selected.id, color: selected.color })
        onClose()
      }}
    >
      <div className="cover-picker">
        <div className="cover-series" role="group" aria-label="书封系列">
          {series.map(name => (
            <button key={name} type="button" aria-pressed={group === name}
              onClick={() => setGroup(name)}>{name}</button>
          ))}
          <span aria-live="polite">{selected.series} · {selected.name}</span>
        </div>
        <div className="cover-choices" role="group" aria-label={group}>
          {covers.filter(item => item.series === group).map(item => (
            <button key={item.id} type="button" aria-pressed={item === selected}
              data-dialog-input={item === selected ? '' : undefined} onClick={() => select(item)}>
              <span className="course-print" style={coverStyle(item)} />
              {item.name}
            </button>
          ))}
        </div>
        <div className="cover-samples">
          <h3>首页 · 我的课程</h3>
          <div className="cover-row">
            {cards.map(card => (
              <div className="cover-sample" key={card.course.id}>
                <CourseBook course={card.course} />
                <div><strong>{card.course.name}</strong>{card.files} 资料 · {card.notes} 笔记</div>
              </div>
            ))}
          </div>
          <h3>课程目录</h3>
          <div className="cover-shelf">
            <div className="cover-sample">
              <CourseBook course={preview} />
              <div><strong>{course.name}</strong>{current.files} 资料 · {current.sessions} 会话 · {current.notes} 笔记</div>
            </div>
          </div>
          <h3>课程详情页眉</h3>
          <div className="course-banner" style={coverStyle(selected, true)}>
            <div>{displayTerm(course.term) || '未指定学期'}<strong>{course.name}</strong></div>
          </div>
        </div>
      </div>
    </ActionDialog>
  )
}
