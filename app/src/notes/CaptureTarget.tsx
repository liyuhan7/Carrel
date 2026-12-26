import { useState } from 'react'
import { ActionDialog } from '../components/ActionDialog'
import { NewNoteFields } from '../components/NewNoteDialog'
import { Select } from '../components/Select'
import { uid } from '../lib/format'
import { useStore } from '../store'

/** Keep a new target local until the capture and its links can be committed together. */
export function useCaptureTarget (id: string, select: (id: string) => void) {
  const [pending, setPending] = useState<{ id: string; title: string; courseId: string | null }>()
  const existing = useStore(s => s.notes.find(n => n.id === id))
  const newNote = pending?.id === id ? pending : undefined
  const target = newNote ?? existing
  return { target, newNote, pending, select, prepare (title: string, courseId: string | null) {
    const next = { id: uid(), title, courseId }
    setPending(next)
    select(next.id)
  } }
}

export function CaptureTarget ({ choice, courseId, busy, id }: {
  choice: ReturnType<typeof useCaptureTarget>
  courseId: string | null
  busy: boolean
  id?: string
}) {
  const notes = useStore(s => s.notes)
  const courses = useStore(s => s.courses)
  const [creating, setCreating] = useState(false)
  const [title, setTitle] = useState('')
  const [course, setCourse] = useState(courseId)
  const valid = !!title.trim() && (!course || courses.some(c => c.id === course))
  return (
    <>
      <Select id={id} value={choice.target?.id ?? ''} aria-label="目标笔记"
        disabled={busy || (!notes.length && !choice.pending)} onChange={e => choice.select(e.target.value)}>
        {!choice.target && <option value="" disabled>请选择笔记</option>}
        {choice.pending && <option value={choice.pending.id}>新建 · {choice.pending.title}</option>}
        {notes.map(note => <option key={note.id} value={note.id}>{note.title || '未命名笔记'}</option>)}
      </Select>
      <button type="button" className="btn btn-ghost btn-small" disabled={busy}
        aria-haspopup="dialog" aria-label="新建目标笔记" onClick={() => setCreating(true)}>新建</button>
      {creating && <ActionDialog title="新建笔记" action="选为目标" disabled={!valid}
        onClose={() => setCreating(false)} onConfirm={() => {
          if (!valid) return
          choice.prepare(title.trim(), course)
          setCreating(false)
        }}>
        <NewNoteFields title={title} courseId={course} onTitle={setTitle} onCourse={setCourse} />
        <p>确认插入时创建笔记，取消整理不会留下空笔记。</p>
      </ActionDialog>}
    </>
  )
}
