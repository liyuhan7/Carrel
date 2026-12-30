import { useState } from 'react'
import type { Course } from '../types'
import { useCourseListUi } from '../courses/listUi'
import { displayTerm } from '../courses/terms'
import { useStore } from '../store'
import { ActionDialog } from './ActionDialog'
import { CourseCoverDialog } from './CourseCover'
import { IconMore } from './Icons'
import { Popover } from './Popover'
import { TermSelect } from './TermSelect'

export function CourseActions ({ course }: { course: Course }) {
  const [dialog, setDialog] = useState<'name' | 'term' | 'cover' | 'delete' | null>(null)
  const [draft, setDraft] = useState('')
  const term = displayTerm(course.term)
  const canDelete = useStore(s => course.archivedAt || ![s.files, s.sessions, s.notes, s.quizzes, s.mindMaps]
    .some(items => items.some(item => item.courseId === course.id)))
  const close = () => setDialog(null)
  return (
    <div className="course-actions">
      <Popover triggerLabel="更多课程操作" align="right" width={180} dismissOnClick
        trigger={() => <span className="icon-btn" title="更多课程操作"><IconMore size={20} /></span>}>
        <button type="button" className="menu-item" aria-haspopup="dialog"
          onClick={() => { setDraft(course.name); setDialog('name') }}>重命名</button>
        <button type="button" className="menu-item" aria-haspopup="dialog" onClick={() => setDialog('cover')}>更换书封</button>
        <button type="button" className="menu-item" aria-haspopup="dialog"
          onClick={() => { setDraft(term); setDialog('term') }}>修改学期</button>
        <button type="button" className="menu-item" onClick={() => {
          const { restoreCourse, archiveCourse } = useStore.getState()
          if (course.archivedAt) restoreCourse(course.id)
          else archiveCourse(course.id)
        }}>{course.archivedAt ? '恢复' : '归档'}</button>
        {canDelete && <button type="button" className="menu-item is-danger" aria-haspopup="dialog"
          onClick={() => setDialog('delete')}>删除课程</button>}
      </Popover>
      {dialog === 'cover' && <CourseCoverDialog course={course} onClose={close} />}
      {dialog === 'delete' && (
        <ActionDialog danger title="删除课程？" action="删除课程" onClose={close}
          onConfirm={() => { close(); useStore.getState().deleteCourse(course.id) }}>
          <p className="action-subject">{course.name}</p>
          <p>课程删除后无法恢复。关联的资料、会话、笔记、题库和导图会保留并移至「未归类」。</p>
        </ActionDialog>
      )}
      {(dialog === 'term' || dialog === 'name') && (
        <ActionDialog title={dialog === 'term' ? '修改学期' : '重命名课程'} action="保存"
          disabled={dialog === 'term' ? draft === term : !draft.trim() || draft.trim() === course.name}
          onClose={close} onConfirm={() => {
            const patch = dialog === 'term' ? { term: draft || undefined } : { name: draft }
            useStore.getState().updateCourse(course.id, patch)
            if (dialog === 'term') useCourseListUi.getState().reveal({ ...course, ...patch })
            close()
          }}>
          {dialog === 'term' ? <>
            <p className="action-subject">{course.name}</p>
            <TermSelect value={draft} original={term} onChange={setDraft} />
          </> : (
            <label className="field"><span>课程名称</span>
              <input data-dialog-input value={draft} onChange={event => setDraft(event.target.value)} />
            </label>
          )}
        </ActionDialog>
      )}
    </div>
  )
}
