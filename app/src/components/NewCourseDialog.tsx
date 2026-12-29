import { useState } from 'react'
import { currentTerm } from '../courses/terms'
import { useStore } from '../store'
import { ActionDialog } from './ActionDialog'
import { CourseCoverDialog } from './CourseCover'
import { TermSelect } from './TermSelect'

export function NewCourseDialog ({ onClose, onCreated }: {
  onClose: () => void
  onCreated?: (id: string) => void
}) {
  const createCourse = useStore((s) => s.createCourse)
  const [name, setName] = useState('')
  const [term, setTerm] = useState(currentTerm)
  const [createdId, setCreatedId] = useState<string>()
  const course = useStore(s => s.courses.find(item => item.id === createdId))

  if (course) {
    return <CourseCoverDialog course={course} created onClose={() => {
      onCreated?.(course.id)
      onClose()
    }} />
  }

  return (
    <ActionDialog
      title="新建课程" action="创建" disabled={!name.trim()} onClose={onClose}
      onConfirm={() => setCreatedId(createCourse(name, term))}
    >
      <label className="field">
        <span>名称</span>
        <input data-dialog-input value={name} onChange={(event) => setName(event.target.value)} placeholder="如 高等数学" />
      </label>
      <TermSelect value={term} onChange={setTerm} markCurrent />
    </ActionDialog>
  )
}
