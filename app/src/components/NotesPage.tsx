import { useCallback, useLayoutEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import { openNewNote } from '../notes/openNote'
import { importMarkdownPaths, pickAndImportNotes } from '../notes/transferActions'
import { useStore } from '../store'
import { NoteEditor } from './NoteEditor'
import { NoteExportDialog } from './NoteExportDialog'
import { CourseFilter } from './CourseFilter'
import { matchesCourse } from '../courses/classification'
import { RecoveryMenu } from './RecoveryMenu'
import { IconExport, IconImport, IconSearch } from './Icons'
import './notesPage.css'
import { formatTime, plainExcerpt, truncate } from '../lib/format'
import { courseNameOf } from './CourseSelect'
// >>> integration:note-capture-editing
import { NoteModuleHost } from '../notes/NoteModuleHost'
// <<< integration:note-capture-editing

export function NotesPage () {
  const notes = useStore((s) => s.notes)
  const courses = useStore((s) => s.courses)
  const activeNoteId = useStore((s) => s.workspace.activeNoteId)
  const selectNote = useStore((s) => s.selectNote)
  const noteTrash = useStore((s) => s.noteTrash)
  const restoreNote = useStore((s) => s.restoreNote)
  const { query, course } = useStore(s => s.noteFilter)
  const updateFilter = useStore(s => s.updateNoteFilter)
  const [exportOpen, setExportOpen] = useState(false)
  const [dragOver, setDragOver] = useState(false)

  const defaultCourseId = courses.find(item => item.id === course)?.id ?? null

  const newNote = useCallback(() => openNewNote({
    courseId: defaultCourseId,
    onCreated: (_, courseId) => {
      updateFilter({ query: '', course: matchesCourse(course, courseId) ? course : 'all' })
    }
  }), [defaultCourseId, course, updateFilter])

  const handleImport = useCallback(() => {
    void pickAndImportNotes({
      courseId: defaultCourseId,
      onImported: (_ids, firstCourseId) => {
        updateFilter({ query: '', course: matchesCourse(course, firstCourseId) ? course : 'all' })
      }
    })
  }, [defaultCourseId, course, updateFilter])

  const handleDragOver = useCallback((event: DragEvent<HTMLElement>) => {
    if (!event.dataTransfer.types.includes('Files')) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
    if (!dragOver) setDragOver(true)
  }, [dragOver])

  const handleDragLeave = useCallback((event: DragEvent<HTMLElement>) => {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return
    setDragOver(false)
  }, [])

  const handleDrop = useCallback((event: DragEvent<HTMLElement>) => {
    event.preventDefault()
    setDragOver(false)
    const dropped = Array.from(event.dataTransfer.files)
    if (!dropped.length) return
    const paths = dropped
      .map((file) => window.cs?.pathForFile?.(file) || '')
      .filter(Boolean)
    if (!paths.length) return
    void importMarkdownPaths(paths, {
      courseId: defaultCourseId,
      onImported: (_ids, firstCourseId) => {
        updateFilter({ query: '', course: matchesCourse(course, firstCourseId) ? course : 'all' })
      }
    })
  }, [defaultCourseId, course, updateFilter])

  const selected = notes.find(note => note.id === activeNoteId) ?? notes[0]
  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    return [...notes]
      .filter((note) =>
        matchesCourse(course, note.courseId) &&
        (!keyword || note.title.toLowerCase().includes(keyword) || note.body.toLowerCase().includes(keyword))
      )
      .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || b.updatedAt - a.updatedAt)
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
      <div className="notes-layout">
        {exportOpen && (
          <NoteExportDialog
            target={{
              kind: 'batch',
              initialScope: filtered.length > 0 && filtered.length < notes.length ? 'filtered' : 'all',
              initialCourseId: defaultCourseId,
              filteredIds: filtered.map((n) => n.id)
            }}
            onClose={() => setExportOpen(false)}
          />
        )}
        <aside
          className={`notes-list${dragOver ? ' is-drop-target' : ''}`}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          <header className="page-head">
            <h1>笔记</h1>
            <button type="button" className="btn btn-primary" aria-haspopup="dialog" aria-label="新建笔记" onClick={newNote}>
              新建笔记
            </button>
          </header>
          <label className="search">
            <IconSearch className="search-icon" size={14} />
            <input value={query} onChange={event => updateFilter({ query: event.target.value })} placeholder="搜索笔记" aria-label="搜索笔记" />
          </label>
          <div className="note-filter-row">
            <CourseFilter className="select notes-filter" kind="笔记" value={course} onChange={value => updateFilter({ course: value })} />
            <span>{filtered.length} 篇</span>
          </div>
          <ul className="note-directory">
            {filtered.map((note) => {
              const courseObj = courses.find(item => item.id === note.courseId)
              const excerpt = plainExcerpt(note.body)
              const hasRef = note.refs.length > 0 || /csref:/.test(note.body)
              return (
                <li key={note.id}>
                  <button
                    type="button"
                    className={`notes-list-item${note.id === active?.id ? ' is-active' : ''}`}
                    aria-current={note.id === active?.id ? 'page' : undefined}
                    title={note.title || '未命名笔记'}
                    onClick={() => selectNote(note.id)}
                  >
                    <span className={`note-mini-sheet${!excerpt ? ' is-empty' : ''}`} aria-hidden="true">
                      <span className="note-mini-band" style={courseObj ? { backgroundColor: courseObj.color } : undefined} />
                      <span className="note-mini-lines">
                        <i className="is-title" />
                        {excerpt ? (
                          <>
                            <i className={hasRef ? 'is-quote' : undefined} />
                            <i className="is-short" />
                          </>
                        ) : null}
                      </span>
                      {hasRef ? <span className="note-mini-ref" /> : null}
                    </span>
                    <span className="note-item-body">
                      <span className="item-title">{note.title || '未命名笔记'}</span>
                      <span className="item-excerpt">{truncate(excerpt, 56) || '尚未开始记录'}</span>
                      <span className="item-meta">
                        <span className="note-course-label">
                          <span className="note-course-dot" style={{ backgroundColor: courseObj?.color }} />
                          {courseNameOf(note.courseId, courses)}
                        </span>
                        <span>·</span>
                        <span>{formatTime(note.updatedAt)}</span>
                      </span>
                    </span>
                  </button>
                </li>
              )
            })}
            {filtered.length === 0 && notes.length > 0 && (
              <li className="notes-empty">
                <p role="status">没有匹配的笔记</p>
                <button type="button" className="btn btn-small" onClick={clearFilter}>清除筛选</button>
              </li>
            )}
          </ul>
          <div className="notes-recovery">
            <RecoveryMenu
              kind="note"
              items={noteTrash.map((note) => ({
                id: note.id, deletedAt: note.deletedAt, name: note.title || '未命名笔记',
                preview: truncate(plainExcerpt(note.body.slice(0, 260)), 80) || '空白笔记'
              }))}
              restore={(id) => {
                clearFilter()
                restoreNote(id)
              }}
            />
            <div className="notes-footer-actions">
              <button
                type="button"
                className="btn notes-footer-btn icon-label"
                title="导入 Markdown 笔记"
                aria-label="导入笔记"
                onClick={handleImport}
              >
                <IconImport size={14} />
                <span>导入</span>
              </button>
              <button
                type="button"
                className="btn notes-footer-btn icon-label"
                title="批量导出笔记"
                aria-label="批量导出笔记"
                disabled={notes.length === 0}
                onClick={() => setExportOpen(true)}
              >
                <IconExport size={14} />
                <span>导出</span>
              </button>
            </div>
          </div>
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
              <h2>还没有笔记</h2>
              <p>新建或导入一篇笔记，或在阅读资料时选中文字加入笔记。</p>
              <div className="row">
                <button type="button" className="btn btn-primary" aria-haspopup="dialog" onClick={newNote}>新建笔记</button>
                <button type="button" className="btn" onClick={handleImport}>导入笔记</button>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
