import { useCallback, useLayoutEffect, useMemo, useRef } from 'react'
import { openNewNote } from '../notes/openNote'
import { useStore } from '../store'
import { NoteEditor } from './NoteEditor'
import { CourseFilter } from './CourseFilter'
import { matchesCourse } from '../courses/classification'
import { RecoveryMenu } from './RecoveryMenu'
import { IconSearch } from './Icons'
import { formatTime, truncate } from '../lib/format'
import { courseNameOf } from './CourseSelect'
// >>> integration:note-capture-editing
import { NoteModuleHost } from '../notes/NoteModuleHost'
// <<< integration:note-capture-editing

import { flattenMessageUiToMarkdown } from '../lib/intelligentUi'

const plain = (body: string) => flattenMessageUiToMarkdown(body).replace(/[#>*`\n\-[\]()]/g, ' ').replace(/\s+/g, ' ').trim()

export function NotesPage () {
  const notes = useStore((s) => s.notes)
  const courses = useStore((s) => s.courses)
  const activeNoteId = useStore((s) => s.workspace.activeNoteId)
  const selectNote = useStore((s) => s.selectNote)
  const noteTrash = useStore((s) => s.noteTrash)
  const restoreNote = useStore((s) => s.restoreNote)
  const { query, course } = useStore(s => s.noteFilter)
  const updateFilter = useStore(s => s.updateNoteFilter)

  const newNote = useCallback(() => openNewNote({
    courseId: courses.find(item => item.id === course)?.id ?? null,
    onCreated: (_, courseId) => {
      updateFilter({ query: '', course: matchesCourse(course, courseId) ? course : 'all' })
    }
  }), [courses, course, updateFilter])

  const selected = notes.find(note => note.id === activeNoteId) ?? notes[0]
  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    return [...notes]
      .filter((note) =>
        matchesCourse(course, note.courseId) &&
        (!keyword || note.title.toLowerCase().includes(keyword) || note.body.toLowerCase().includes(keyword))
      )
      .sort((a, b) => b.updatedAt - a.updatedAt)
  }, [notes, query, course])
  const clearFilter = useCallback(() => updateFilter({ course: 'all', query: '' }), [updateFilter])

  // Allow explicit navigation (Ctrl+J or a link) to leave the filtered list.
  // Keep the editor stable when typing changes a keyword match.
  const lastId = useRef(activeNoteId)
  const active = selected && matchesCourse(course, selected.courseId) ? selected : filtered[0]
  useLayoutEffect(() => {
    const navigated = activeNoteId !== lastId.current && selected?.id === activeNoteId &&
      (!lastId.current || notes.some(note => note.id === lastId.current))
    lastId.current = activeNoteId
    if (navigated && selected && !filtered.includes(selected)) clearFilter()
    else if (active && active !== selected) selectNote(active.id)
  }, [active, selected, activeNoteId, filtered, notes, selectNote, clearFilter])

  return (
    <div className="page notes-page">
      {/* >>> integration:note-capture-editing */}
      <NoteModuleHost onNewNote={newNote} />
      {/* <<< integration:note-capture-editing */}
      <header className="page-head">
        <div>
          <h1>笔记</h1>
        </div>
        {/* >>> integration:note-capture-editing */}
        <div className="row recovery-actions">
          <RecoveryMenu
            kind="note"
            items={noteTrash.map((note) => ({
              id: note.id, deletedAt: note.deletedAt, name: note.title || '未命名笔记',
              preview: truncate(plain(note.body.slice(0, 180)), 80) || '空白笔记'
            }))}
            restore={(id) => {
              clearFilter()
              restoreNote(id)
            }}
          />
          <button type="button" className="btn btn-primary" aria-haspopup="dialog" onClick={newNote}>
            新建笔记
          </button>
        </div>
        {/* <<< integration:note-capture-editing */}
      </header>

      <div className="notes-layout">
        <aside className="notes-list">
          <CourseFilter className="select notes-filter" kind="笔记" value={course} onChange={value => updateFilter({ course: value })} />
          <label className="search">
            <IconSearch className="search-icon" size={14} />
            <input value={query} onChange={event => updateFilter({ query: event.target.value })} placeholder="搜索笔记" aria-label="搜索笔记" />
          </label>
          <ul>
            {filtered.map((note) => (
              <li key={note.id}>
                <button
                  type="button"
                  className={`notes-list-item${note.id === active?.id ? ' is-active' : ''}`}
                  onClick={() => selectNote(note.id)}
                >
                  <span className="item-title">{note.title || '未命名笔记'}</span>
                  <span className="item-excerpt">{truncate(plain(note.body), 56) || '空笔记'}</span>
                  <span className="item-meta">
                    {courseNameOf(note.courseId, courses)} ·{' '}
                    {formatTime(note.updatedAt)}
                    {note.refs.length > 0 ? ` · ${note.refs.length} 个来源` : ''}
                  </span>
                </button>
              </li>
            ))}
            {filtered.length === 0 && notes.length > 0 && (
              <li className="notes-empty">
                <p role="status">没有匹配的笔记</p>
                <button type="button" className="btn btn-small" onClick={clearFilter}>清除筛选</button>
              </li>
            )}
          </ul>
        </aside>

        <section className="notes-detail">
          {active ? (
            // >>> integration:note-capture-editing
            // No key: the note session restores caret and scroll without re-mounting.
            <NoteEditor note={active} variant="page" />
            // <<< integration:note-capture-editing
          ) : notes.length ? (
            <div className="notes-empty">
              <p>当前筛选下没有可打开的笔记。</p>
            </div>
          ) : (
            <div className="empty-block">
              <img src="icons/empty-notes.png" className="empty-spot-icon" alt="" />
              <h2>还没有笔记</h2>
              <p>新建一篇笔记，或在阅读资料时选中文字加入笔记。</p>
              <button type="button" className="btn btn-primary" aria-haspopup="dialog" onClick={newNote}>
                新建笔记
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
