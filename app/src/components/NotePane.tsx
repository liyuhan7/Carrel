import { showRelationEntries } from './relationVisibility'
import { useMemo, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { useStore } from '../store'
import { NoteEditor } from './NoteEditor'
import { IconNotes, IconPaneCollapse, IconSearch } from './Icons'
// >>> integration:note-capture-editing
import { NoteModuleHost, NoteTabs } from '../notes/NoteModuleHost'
import { useNoteUi } from '../notes/ui'
import { openNewNote } from '../notes/openNote'
import { pickAndImportNotes } from '../notes/transferActions'
import { relationsForDocument } from '../shared/services/relations'
// <<< integration:note-capture-editing

export function NotePane ({
  collapsed,
  canCollapse = true,
  dragHandle,
  onHeaderPointerDown,
  onRailPointerDown,
  onExpand,
  onCollapse
}: {
  collapsed: boolean
  canCollapse?: boolean
  dragHandle?: ReactNode
  onHeaderPointerDown?: (event: ReactPointerEvent<HTMLElement>) => void
  onRailPointerDown?: (event: ReactPointerEvent<HTMLButtonElement>) => void
  onExpand: () => void
  onCollapse: () => void
}) {
  const notes = useStore((s) => s.notes)
  const files = useStore((s) => s.files)
  const courses = useStore((s) => s.courses)
  const sessions = useStore((s) => s.sessions)
  const messages = useStore((s) => s.messages)
  const annotations = useStore((s) => s.annotations)
  const resources = useStore((s) => s.resources)
  const anchors = useStore((s) => s.anchors)
  const links = useStore((s) => s.links)
  const activeTab = useStore((s) => s.workspace.activeTab)
  const activeNoteId = useStore((s) => s.workspace.activeNoteId)
  const selectNote = useStore((s) => s.selectNote)

  const note = notes.find((item) => item.id === activeNoteId)
  const activeFile = activeTab ? files.find((item) => item.id === activeTab) : null
  const fileCourse = activeFile?.courseId ? courses.find((item) => item.id === activeFile.courseId) : null
  const noteCourse = note?.courseId ? courses.find((item) => item.id === note.courseId) : null
  const courseMismatch = Boolean(fileCourse && noteCourse && fileCourse.id !== noteCourse.id)
  const linkedFileNote = useMemo(() => {
    if (!showRelationEntries || !activeFile || !note) return null
    const rel = relationsForDocument(activeFile.id, { files, sessions, messages, notes, annotations, resources, anchors, links })
    const hit = rel.notes.find((entry) => entry.note.id !== note?.id)
    return hit?.note ?? null
  }, [activeFile, files, sessions, messages, notes, annotations, resources, anchors, links, note?.id])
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
        <button type="button" className="pane-rail" onPointerDown={onRailPointerDown} onClick={onExpand} title="展开笔记">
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
        leading={dragHandle}
        onHeaderPointerDown={onHeaderPointerDown}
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
            <button
              type="button"
              className="icon-btn"
              disabled={!canCollapse}
              title={canCollapse ? '收起笔记区' : '至少保留一栏'}
              aria-label="收起笔记区"
              onClick={onCollapse}
            >
              <IconPaneCollapse size={15} />
            </button>
          </>
        }
      />
      {/* <<< integration:note-capture-editing */}

      {linkedFileNote ? (
        <div className="note-course-hint" role="status">
          <span>关联笔记：《{linkedFileNote.title || '未命名笔记'}》</span>
          <button
            type="button"
            className="link"
            onClick={() => selectNote(linkedFileNote.id)}
          >
            切换
          </button>
        </div>
      ) : courseMismatch && fileCourse ? (
        <div className="note-course-hint" role="status">
          <span>当前课件属于「{fileCourse.name}」</span>
          <button
            type="button"
            className="link"
            aria-haspopup={matchingCourseNote ? undefined : 'dialog'}
            onClick={() => {
              if (matchingCourseNote) {
                selectNote(matchingCourseNote.id)
              } else {
                openNewNote({ title: `${fileCourse.name} · 笔记`, courseId: fileCourse.id })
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
          <span className="empty-spot-mark" aria-hidden="true">
            <IconNotes size={20} />
          </span>
          <p>{notes.length ? '当前没有打开的笔记' : '还没有笔记。'}</p>
          <div className="row">
            {notes.length > 0 && (
              <button type="button" className="btn btn-primary btn-small" aria-haspopup="dialog"
                onClick={() => useNoteUi.getState().openSwitcher()}>
                打开笔记
              </button>
            )}
            <button type="button" className="btn btn-small" aria-haspopup="dialog" onClick={() => openNewNote()}>
              新建笔记
            </button>
            <button
              type="button"
              className="btn btn-small"
              onClick={() => void pickAndImportNotes({ courseId: fileCourse?.id ?? null })}
            >
              导入笔记
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
