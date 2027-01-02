import { useState } from 'react'
import type { Course } from '../types'
import { courseCover, covers, series } from '../courses/covers'
import { useCourseListUi } from '../courses/listUi'
import { displayTerm } from '../courses/terms'
import { useStore } from '../store'
import { ActionDialog } from './ActionDialog'
import { coverStyle } from './CourseCover'
import { TermSelect } from './TermSelect'

export function EditCourseDialog ({ course, onClose }: {
  course: Course
  onClose: () => void
}) {
  const originalTerm = displayTerm(course.term)
  const originalCover = courseCover(course)
  const [name, setName] = useState(course.name)
  const [term, setTerm] = useState(originalTerm)
  const [cover, setCover] = useState(originalCover)
  const [group, setGroup] = useState(originalCover.series)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const canDelete = useStore((s) =>
    Boolean(course.archivedAt) ||
    ![s.files, s.sessions, s.notes, s.quizzes, s.mindMaps].some((items) =>
      items.some((item) => item.courseId === course.id)
    )
  )

  const trimmedName = name.trim()
  const dirty = trimmedName !== course.name || term !== originalTerm || cover.id !== originalCover.id

  if (confirmDelete) {
    return (
      <ActionDialog
        danger
        title="删除课程？"
        action="删除课程"
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => {
          useStore.getState().deleteCourse(course.id)
          onClose()
        }}
      >
        <p className="action-subject">{course.name}</p>
        <p>课程删除后无法恢复。关联的资料、会话、笔记、题库和导图会保留并移至「未归类」。</p>
      </ActionDialog>
    )
  }

  return (
    <ActionDialog
      title="编辑课程"
      action="保存"
      disabled={!trimmedName || !dirty}
      onClose={onClose}
      onConfirm={() => {
        const patch = {
          name: trimmedName,
          term: term || undefined,
          coverId: cover.id,
          color: cover.color
        }
        useStore.getState().updateCourse(course.id, patch)
        if (term !== originalTerm) {
          useCourseListUi.getState().reveal({ ...course, ...patch })
        }
        onClose()
      }}
      extraAction={
        <div className="edit-course-secondary">
          <button
            type="button"
            className="btn"
            onClick={() => {
              const { restoreCourse, archiveCourse } = useStore.getState()
              if (course.archivedAt) restoreCourse(course.id)
              else archiveCourse(course.id)
              onClose()
            }}
          >
            {course.archivedAt ? '恢复课程' : '归档'}
          </button>
          {canDelete && (
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => setConfirmDelete(true)}
            >
              删除
            </button>
          )}
        </div>
      }
    >
      <div className="edit-course-form">
        <label className="field">
          <span>课程名称</span>
          <input data-dialog-input value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <TermSelect value={term} original={originalTerm} onChange={setTerm} />
        <div className="field">
          <div className="edit-cover-head">
            <span>书封</span>
            <div className="edit-cover-series" role="group" aria-label="书封系列">
              {series.map((item) => (
                <button
                  key={item}
                  type="button"
                  aria-pressed={group === item}
                  onClick={() => setGroup(item)}
                >
                  {item}
                </button>
              ))}
            </div>
          </div>
          <div className="edit-cover-grid" role="group" aria-label={group}>
            {covers.filter((item) => item.series === group).map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={item.id === cover.id}
                onClick={() => setCover(item)}
              >
                <span className="course-print" style={coverStyle(item)} />
                <span>{item.name}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </ActionDialog>
  )
}
