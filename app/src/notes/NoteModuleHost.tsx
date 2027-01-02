// Note module host: tabs, quick switcher, keyboard shortcuts and capture feedback.
// Mounted from the note pane and the notes page; owns no persisted state.

import { IconClose, IconImport, IconNotes, IconPlus } from '../components/Icons'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Popover } from '../components/Popover'
import { WorkspaceTabs } from '../components/WorkspaceTabs'
import { useStore } from '../store'
import { truncate } from '../lib/format'
import { CaptureMenu } from './CaptureMenu'
import { openNewNote, openNoteAt } from './openNote'
import { pickAndImportNotes } from './transferActions'
import { useNoteUi } from './ui'
import './notes.css'
import { useModalA11y } from '../lib/useModalA11y'

import { flattenMessageUiToMarkdown } from '../lib/intelligentUi'

const plain = (body: string) => flattenMessageUiToMarkdown(body).replace(/[#>*`\n\-[\]()]/g, ' ').replace(/\s+/g, ' ').trim()

export function NoteModuleHost ({ onNewNote = openNewNote }: { onNewNote?: () => void }) {
  const captureSource = useNoteUi((s) => s.captureSource)
  const closeCapture = useNoteUi((s) => s.closeCapture)
  const switcherOpen = useNoteUi((s) => s.switcherOpen)

  return (
    <>
      <NoteShortcuts onNewNote={onNewNote} />
      {switcherOpen ? <NoteSwitcher /> : null}
      <NoteCaptureFeedback />
      <NoteUndoBanner />
      {captureSource ? (
        <CaptureMenu
          source={captureSource}
          x={window.innerWidth - 340}
          y={96}
          onClose={closeCapture}
        />
      ) : null}
    </>
  )
}

function NoteShortcuts ({ onNewNote }: { onNewNote: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const mod = event.metaKey || event.ctrlKey
      if (!mod || event.altKey || event.isComposing || document.querySelector('dialog:modal, [aria-modal="true"]')) return
      const key = event.key.toLowerCase()
      if (key === 'j' && !event.shiftKey) {
        event.preventDefault()
        event.stopPropagation()
        useNoteUi.getState().openSwitcher()
      } else if (key === 'n' && !event.shiftKey) {
        event.preventDefault()
        event.stopPropagation()
        onNewNote()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onNewNote])
  return null
}

export function NoteTabs ({
  leading,
  trailing,
  onHeaderPointerDown
}: {
  leading?: ReactNode
  trailing?: ReactNode
  onHeaderPointerDown?: (event: React.PointerEvent<HTMLDivElement>) => void
}) {
  const notes = useStore((s) => s.notes)
  const files = useStore((s) => s.files)
  const courses = useStore((s) => s.courses)
  const activeTab = useStore((s) => s.workspace.activeTab)
  const activeNoteId = useStore((s) => s.workspace.activeNoteId)
  const tabIds = useStore((s) => s.workspace.noteTabs ?? [])
  const selectNote = useStore((s) => s.selectNote)
  const closeNoteTab = useStore((s) => s.closeNoteTab)

  // The store tracks recency for eviction. Keep already open tabs in visual order.
  const previous = useRef<string[]>([])
  const order = previous.current.filter((id) => tabIds.includes(id))
  order.push(...tabIds.filter((id) => !order.includes(id)))
  useLayoutEffect(() => { previous.current = order }, [order])

  const activeFile = activeTab ? files.find((item) => item.id === activeTab) : undefined
  const activeNote = activeNoteId ? notes.find((item) => item.id === activeNoteId) : undefined
  const targetCourseId = activeFile?.courseId ?? activeNote?.courseId ?? null
  const activeCourse = targetCourseId ? courses.find((item) => item.id === targetCourseId) ?? null : null
  const quickNotes = useMemo(() => {
    const scoped = activeCourse
      ? notes.filter((item) => item.courseId === activeCourse.id)
      : notes
    return [...scoped].sort((a, b) => b.updatedAt - a.updatedAt)
  }, [notes, activeCourse])

  return (
    <div className="note-tabs-bar" onPointerDown={onHeaderPointerDown}>
      {leading}
      <WorkspaceTabs
        kind="note"
        tabs={order.flatMap((id) => {
          const item = notes.find((note) => note.id === id)
          return item ? [{ id, name: item.title || '未命名笔记' }] : []
        })}
        activeId={activeNoteId}
        onSelect={selectNote}
        onClose={closeNoteTab}
      />
      <div className="note-tabs-actions">
        <Popover
          triggerLabel="打开课程笔记、导入或新建"
          align="right"
          width={280}
          dismissOnClick
          className="note-add-menu"
          trigger={() => (
            <span className="note-tab-add" title="打开课程笔记、导入或新建">
              <IconPlus size={14} />
            </span>
          )}
        >
          <p className="menu-group">{activeCourse ? `${activeCourse.name} · 笔记` : '最近笔记'}</p>
          {quickNotes.length === 0 ? (
            <p className="menu-group note-add-empty">暂无可打开的笔记</p>
          ) : (
            <div className="note-add-list">
              {quickNotes.map((item) => {
                const isActive = item.id === activeNoteId
                const isOpen = tabIds.includes(item.id)
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`menu-item note-add-item${isActive ? ' is-active' : ''}`}
                    onClick={() => selectNote(item.id)}
                  >
                    <IconNotes size={14} />
                    <span className="menu-name" title={item.title || '未命名笔记'}>{item.title || '未命名笔记'}</span>
                    {isActive ? (
                      <span className="menu-meta">当前</span>
                    ) : isOpen ? (
                      <span className="menu-meta">已打开</span>
                    ) : null}
                  </button>
                )
              })}
            </div>
          )}
          <div className="menu-sep" />
          <button
            type="button"
            className="menu-item note-add-new"
            onClick={() => openNewNote({ courseId: activeCourse?.id ?? null })}
          >
            <IconPlus size={14} />
            <span className="menu-name">新建笔记</span>
            <span className="menu-meta">Ctrl+N</span>
          </button>
          <button
            type="button"
            className="menu-item"
            onClick={() => void pickAndImportNotes({
              courseId: activeCourse?.id ?? null,
              onImported: (ids) => {
                if (ids[0]) selectNote(ids[0])
              }
            })}
          >
            <IconImport size={14} />
            <span className="menu-name">导入 Markdown 笔记</span>
          </button>
        </Popover>
        {trailing}
      </div>
    </div>
  )
}

function NoteSwitcher () {
  const notes = useStore((s) => s.notes)
  const closeSwitcher = useNoteUi((s) => s.closeSwitcher)
  const [query, setQuery] = useState('')
  const [cursor, setCursor] = useState(0)

  useModalA11y(true, closeSwitcher)

  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    return [...notes]
      .filter((note) => !keyword || note.title.toLowerCase().includes(keyword) || note.body.toLowerCase().includes(keyword))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 12)
  }, [notes, query])

  const choose = (id: string) => {
    openNoteAt(id)
    closeSwitcher()
  }

  return (
    <div className="note-switcher-backdrop" onMouseDown={(event) => { if (event.currentTarget === event.target) closeSwitcher() }}>
      <div className="note-switcher" role="dialog" aria-modal="true" aria-label="切换笔记">
        <input
          autoFocus
          value={query}
          placeholder="搜索笔记标题或正文"
          aria-label="搜索笔记"
          onChange={(event) => {
            setQuery(event.target.value)
            setCursor(0)
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') {
              event.preventDefault()
              setCursor((value) => Math.min(value + 1, filtered.length - 1))
            } else if (event.key === 'ArrowUp') {
              event.preventDefault()
              setCursor((value) => Math.max(value - 1, 0))
            } else if (event.key === 'Enter' && filtered[cursor]) {
              event.preventDefault()
              choose(filtered[cursor].id)
            }
          }}
        />
        <div className="note-switcher-list">
          {filtered.map((note, index) => (
            <button
              key={note.id}
              type="button"
              className={`note-switcher-item${index === cursor ? ' is-active' : ''}`}
              onMouseEnter={() => setCursor(index)}
              onClick={() => choose(note.id)}
            >
              <span className="note-switcher-title">{note.title || '未命名笔记'}</span>
              <span className="note-switcher-excerpt">{truncate(plain(note.body), 46) || '空笔记'}</span>
            </button>
          ))}
          {filtered.length === 0 ? <p className="note-switcher-empty">没有匹配的笔记</p> : null}
        </div>
      </div>
    </div>
  )
}

function NoteCaptureFeedback () {
  const feedback = useNoteUi((s) => s.feedback)
  const setFeedback = useNoteUi((s) => s.setFeedback)
  const undoInsert = useStore((s) => s.undoInsert)

  useEffect(() => {
    if (!feedback) return
    const timer = setTimeout(() => setFeedback(null), 9000)
    return () => clearTimeout(timer)
  }, [feedback, setFeedback])

  if (!feedback) return null

  return (
    <div className="capture-feedback-bar" role="status" aria-live="polite">
      <span>{feedback.label}</span>
      <button type="button" className="link" data-nav-jump onClick={() => { openNoteAt(feedback.noteId, feedback.blockId); setFeedback(null) }}>
        打开
      </button>
      <button
        type="button"
        className="link"
        onClick={() => {
          void (async () => {
            const ok = await undoInsert(feedback.operationId)
            setFeedback(null)
            if (!ok) useStore.getState().notify('无法确认原摘录的位置，已保留笔记和来源链接', 'error')
          })()
        }}
      >
        撤销
      </button>
      <button type="button" className="link" aria-label="关闭提示" title="关闭提示" onClick={() => setFeedback(null)}>
        <IconClose size={14} />
      </button>
    </div>
  )
}

export function NoteUndoBanner () {
  const banner = useNoteUi((s) => s.undoBanner)
  const showUndo = useNoteUi((s) => s.showUndo)
  const restoreNote = useStore((s) => s.restoreNote)

  if (!banner) return null

  return (
    <div className="note-undo-banner" role="status" aria-live="polite">
      <span>已删除《{banner.title}》</span>
      <button
        type="button"
        onClick={() => {
          restoreNote(banner.noteId)
          showUndo(null)
        }}
      >
        撤销
      </button>
      <button type="button" aria-label="关闭提示" title="关闭提示" onClick={() => showUndo(null)}>
        <IconClose size={14} />
      </button>
    </div>
  )
}

/** Recently updated notes, used by pages that have no note pane. */
export function useRecentNotes (limit = 5) {
  const notes = useStore((s) => s.notes)
  return useMemo(
    () => [...notes].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, limit),
    [notes, limit]
  )
}
