import { useStore } from '../store'
import { NoteEditor } from './NoteEditor'
import { IconChevronRight, IconSearch } from './Icons'
// >>> integration:note-capture-editing
import { NoteModuleHost, NoteTabs } from '../notes/NoteModuleHost'
import { useNoteUi } from '../notes/ui'
// <<< integration:note-capture-editing

export function NotePane ({ collapsed, onExpand, onCollapse }: {
  collapsed: boolean
  onExpand: () => void
  onCollapse: () => void
}) {
  const notes = useStore((s) => s.notes)
  const files = useStore((s) => s.files)
  const courses = useStore((s) => s.courses)
  const activeTab = useStore((s) => s.workspace.activeTab)
  const activeNoteId = useStore((s) => s.workspace.activeNoteId)
  const selectNote = useStore((s) => s.selectNote)
  const createNote = useStore((s) => s.createNote)

  const note = notes.find((item) => item.id === activeNoteId) ?? notes[0]
  const activeFile = activeTab ? files.find((item) => item.id === activeTab) : null
  const fileCourse = activeFile?.courseId ? courses.find((item) => item.id === activeFile.courseId) : null
  const noteCourse = note?.courseId ? courses.find((item) => item.id === note.courseId) : null
  const courseMismatch = Boolean(fileCourse && noteCourse && fileCourse.id !== noteCourse.id)
  const matchingCourseNote = courseMismatch
    ? notes
        .filter((item) => item.courseId === fileCourse!.id)
        .sort((a, b) => b.updatedAt - a.updatedAt)[0] ?? null
    : null

  if (collapsed) {
    return (
      <>
        {/* >>> integration:note-capture-editing */}
        <NoteModuleHost />
        {/* <<< integration:note-capture-editing */}
        <button type="button" className="pane-rail" onClick={onExpand} title="展开笔记">
          <span>个人笔记</span>
        </button>
      </>
    )
  }

  return (
    <section className="pane note-pane">
      {/* >>> integration:note-capture-editing */}
      <NoteModuleHost />
      <NoteTabs
        trailing={
          <>
            <button
              type="button"
              className="icon-btn"
              title="切换笔记（Ctrl+J）"
              aria-label="切换笔记"
              onClick={() => useNoteUi.getState().openSwitcher()}
            >
              <IconSearch size={14} />
            </button>
            <button type="button" className="icon-btn" title="收起笔记区" aria-label="收起笔记区" onClick={onCollapse}>
              <IconChevronRight size={15} />
            </button>
          </>
        }
      />
      {/* <<< integration:note-capture-editing */}

      {courseMismatch && fileCourse ? (
        <div className="note-course-hint" role="status">
          <span>当前课件属于「{fileCourse.name}」</span>
          <button
            type="button"
            className="link"
            onClick={() => {
              if (matchingCourseNote) {
                selectNote(matchingCourseNote.id)
              } else {
                createNote(`${fileCourse.name} · 笔记`, fileCourse.id)
              }
            }}
          >
            {matchingCourseNote ? '切到该课笔记' : '新建该课笔记'}
          </button>
        </div>
      ) : null}

      {note ? (
        <NoteEditor note={note} variant="pane" />
      ) : (
        <div className="doc-empty">
          <img src="icons/empty-notes.png" className="empty-spot-icon is-compact" alt="" />
          <p>还没有笔记。</p>
          <button type="button" className="btn btn-small" onClick={() => createNote()}>
            新建笔记
          </button>
        </div>
      )}
    </section>
  )
}
