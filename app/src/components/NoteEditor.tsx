import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { useStore } from '../store'
import type { Note } from '../types'
import { renderNote } from '../lib/markdown'
import { truncate } from '../lib/format'
import { CourseSelect } from './CourseSelect'
import { IconList, IconMore, IconQuote } from './Icons'
// >>> integration:note-capture-editing
import { noteSessions } from '../notes/session'
import { matchesRewriteTarget, touchesSource, type RewriteTarget } from '../notes/rewrite'
import { sourceStatus, type SourceStatusInput } from '../notes/sourceStatus'
import { SourceInsertButton } from '../notes/SourceInsertButton'
import { useNoteUi } from '../notes/ui'
// <<< integration:note-capture-editing

export function NoteEditor ({ note, variant }: { note: Note; variant: 'pane' | 'page' }) {
  const updateNote = useStore((s) => s.updateNote)
  const deleteNote = useStore((s) => s.deleteNote)
  const setNoteCourse = useStore((s) => s.setNoteCourse)
  const files = useStore((s) => s.files)
  const openDocument = useStore((s) => s.openDocument)
  const notify = useStore((s) => s.notify)
  const selection = useStore((s) => s.selection)
  const insertSelectionToNote = useStore((s) => s.insertSelectionToNote)
  const saveStatus = useStore((s) => s.saveStatus)
  const rewrite = useStore((s) => s.rewrite)
  const startRewrite = useStore((s) => s.startRewrite)
  const cancelRewrite = useStore((s) => s.cancelRewrite)
  const applyRewrite = useStore((s) => s.applyRewrite)
  // >>> integration:note-capture-editing
  const undoNoteEdit = useStore((s) => s.undoNoteEdit)
  const redoNoteEdit = useStore((s) => s.redoNoteEdit)
  const links = useStore((s) => s.links)
  const anchors = useStore((s) => s.anchors)
  const resources = useStore((s) => s.resources)
  const allNotes = useStore((s) => s.notes)
  const storedBlocks = useStore((s) => s.noteBlocks[note.id])
  const uiFocus = useNoteUi((s) => s.focus)
  const highlight = useNoteUi((s) => s.highlight)
  const caretRequest = useNoteUi((s) => s.caret)
  // <<< integration:note-capture-editing

  const [mode, setMode] = useState<'edit' | 'preview'>(() => (note.body.trim() ? 'preview' : 'edit'))
  const [menuOpen, setMenuOpen] = useState(false)
  const [instruction, setInstruction] = useState('润色，保持原意')
  const [range, setRange] = useState<RewriteTarget | null>(null)
  const result = rewrite?.noteId === note.id ? rewrite : null
  const target = result ?? (range?.noteId === note.id ? range : null)
  const changed = target !== null && !matchesRewriteTarget(note, target)
  const areaRef = useRef<HTMLTextAreaElement>(null)
  const previewRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  // >>> integration:note-capture-editing
  const bodyRef = useRef<HTMLDivElement>(null)
  const titleRef = useRef<HTMLInputElement>(null)
  const composingRef = useRef(false)
  const lastBodyRef = useRef(note.body)
  const [flash, setFlash] = useState('')
  // <<< integration:note-capture-editing

  const wrap = (before: string, after = '') => {
    const area = areaRef.current
    if (!area) return
    setMode('edit')
    const start = area.selectionStart
    const end = area.selectionEnd
    const body = note.body
    const selected = body.slice(start, end)
    const next = `${body.slice(0, start)}${before}${selected}${after}${body.slice(end)}`
    updateNote(note.id, { body: next })
    requestAnimationFrame(() => {
      area.focus()
      area.setSelectionRange(start + before.length, start + before.length + selected.length)
    })
  }

  const openRewrite = () => {
    const owner = rewrite && allNotes.find((item) => item.id === rewrite.noteId)
    if (owner) {
      notify(result ? '请先应用或取消本次整理。' : `请先处理《${owner.title || '未命名笔记'}》中的整理结果。`)
      return
    }
    const area = areaRef.current
    if (!area) {
      setMode('edit')
      requestAnimationFrame(() => areaRef.current?.focus())
      notify('已切到编辑模式。请选中要整理的文字，再点「AI 整理」。')
      return
    }
    const start = area.selectionStart
    const end = area.selectionEnd
    const text = note.body.slice(start, end)
    if (!text.trim()) {
      notify('先在笔记里选中要整理的片段', 'error')
      return
    }
    if (touchesSource(note.body, start, end)) {
      notify('选区包含来源链接，请只选择要整理的正文', 'error')
      return
    }
    setRange({ noteId: note.id, sourceBody: note.body, start, end, original: text })
  }

  const copyRewrite = async () => {
    if (!result?.text) return
    try {
      await navigator.clipboard.writeText(result.text)
      notify('已复制整理结果，可粘贴到需要的位置。')
    } catch {
      notify('无法复制，请手动选中并复制整理结果。', 'error')
    }
  }

  const openRef = async (refId: string) => {
    const ref = note.refs.find((item) => item.id === refId)
    if (!ref) {
      notify('来源无法定位，摘录已保留', 'error')
      return
    }
    try {
      await openDocument(ref.fileId, { page: ref.page, quote: ref.quote })
    } catch (error) {
      notify((error as Error).message, 'error')
    }
  }

  // >>> integration:note-capture-editing
  const statusInput: SourceStatusInput = useMemo(
    () => ({ links, anchors, resources, notes: allNotes, files, refs: note.refs }),
    [links, anchors, resources, allNotes, files, note.refs]
  )

  const previewHtml = useMemo(
    () => renderNote(note.body || '_还没有内容_', {
      csref: (linkId: string) => sourceStatus(linkId, statusInput)
    }),
    [note.body, statusInput]
  )

  const scrollToOffset = (offset: number) => {
    const area = areaRef.current
    if (!area || note.body.length === 0) return
    // The textarea scrolls internally; .note-body never overflows.
    const total = area.scrollHeight - area.clientHeight
    if (total <= 0) return
    const ratio = Math.max(0, Math.min(1, offset / note.body.length))
    area.scrollTop = ratio * total
  }

  const trackSelection = () => {
    const area = areaRef.current
    if (!area || composingRef.current) return
    noteSessions.setSelection(note.id, area.selectionStart, area.selectionEnd)
  }

  const trackScroll = () => {
    if (areaRef.current) noteSessions.setScroll(note.id, areaRef.current.scrollTop)
  }

  // Opening or switching notes restores block, caret and scroll from the session.
  useEffect(() => {
    noteSessions.ensure(note.id, note.body, storedBlocks ?? [])
    setRange(null)
    if (composingRef.current) return
    const nextMode = note.body.trim() ? 'preview' : 'edit'
    setMode(nextMode)
    const restored = noteSessions.restore(note.id, note.body)
    const area = areaRef.current
    if (area) {
      area.setSelectionRange(restored.selection.from, restored.selection.to)
      area.scrollTop = restored.scrollTop
    }
    lastBodyRef.current = note.body
    setFlash('')
    noteSessions.flush(note.id)
    return () => noteSessions.flush(note.id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note.id])

  // External writes (captures, undo) keep the session body in sync. The caret is
  // moved only through an explicit request, never from a stale stored offset.
  useEffect(() => {
    if (noteSessions.get(note.id)?.body !== note.body) noteSessions.syncBody(note.id, note.body)
    lastBodyRef.current = note.body
  }, [note.body, note.id])

  // Explicit caret request (after an insert or undo). Never steals focus.
  useEffect(() => {
    const request = caretRequest
    if (!request || request.noteId !== note.id) return
    const area = areaRef.current
    if (!area || document.activeElement !== area) return
    const offset = Math.max(0, Math.min(request.offset, note.body.length))
    area.setSelectionRange(offset, offset)
    noteSessions.setSelection(note.id, offset, offset)
    requestAnimationFrame(() => scrollToOffset(offset))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [caretRequest?.nonce])

  // "打开" / "继续写" focuses the title or the caret after an inserted block.
  useEffect(() => {
    if (!uiFocus || uiFocus.noteId !== note.id) return
    if (uiFocus.target === 'title') {
      setMode('edit')
      requestAnimationFrame(() => {
        titleRef.current?.focus()
        titleRef.current?.select()
      })
      return
    }
    const block = uiFocus.blockId ? (storedBlocks ?? []).find((item) => item.blockId === uiFocus.blockId) : undefined
    // Prefer the stored writing position: it already points at the blank line
    // after an inserted block instead of the end of the block text.
    const stored = useStore.getState().notePositions[note.id]
    const caret = stored?.selection
      ? Math.min(stored.selection.from, note.body.length)
      : block
        ? block.to
        : note.body.length
    setMode('edit')
    requestAnimationFrame(() => {
      const area = areaRef.current
      if (!area) return
      area.focus()
      area.setSelectionRange(caret, caret)
      noteSessions.setSelection(note.id, caret, caret)
      scrollToOffset(caret)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uiFocus?.nonce])

  // A visible note reveals the inserted block without touching the caret:
  // selecting the new text would make the next keystroke overwrite it.
  useEffect(() => {
    if (!highlight || highlight.noteId !== note.id) return
    requestAnimationFrame(() => scrollToOffset(highlight.to))
    setFlash('已在此处插入来源')
    const timer = setTimeout(() => setFlash(''), 2400)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [highlight?.nonce])
  // <<< integration:note-capture-editing

  useEffect(() => {
    if (!menuOpen) return
    const onDown = (event: globalThis.MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setMenuOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [menuOpen])

  const onPreviewClick = async (event: MouseEvent<HTMLDivElement>) => {
    const link = (event.target as HTMLElement).closest('a[data-ref]')
    if (link) {
      event.preventDefault()
      const linkId = link.getAttribute('data-ref') || ''
      // >>> integration:note-capture-editing
      const view = sourceStatus(linkId, statusInput)
      if (view.link) {
        try {
          await useStore.getState().navigation.navigateToLink(linkId)
        } catch (error) {
          notify((error as Error).message || '无法打开来源', 'error')
        }
        return
      }
      // <<< integration:note-capture-editing
      void openRef(linkId)
      return
    }
    if ((event.target as HTMLElement).closest('a, button')) return
    const selected = window.getSelection()?.toString() ?? ''
    if (selected.length > 0) return
    setMode('edit')
    requestAnimationFrame(() => areaRef.current?.focus())
  }

  // >>> integration:note-capture-editing
  const inlineRefIds = new Set((note.body.match(/csref:([^\s)]+)/g) ?? []).map((item) => item.slice(6)))
  const chipRefs = mode === 'edit' ? note.refs : note.refs.filter((ref) => !inlineRefIds.has(ref.id))
  // <<< integration:note-capture-editing

  return (
    <div className={`note-editor note-editor-${variant}`}>
      <div className="note-head">
        <input
          className="note-title"
          value={note.title}
          placeholder="笔记标题"
          aria-label="笔记标题"
          // >>> integration:note-capture-editing
          ref={titleRef}
          // <<< integration:note-capture-editing
          onChange={(event) => updateNote(note.id, { title: event.target.value })}
        />
        <div className="note-head-meta">
          <CourseSelect
            value={note.courseId}
            onChange={(courseId) => setNoteCourse(note.id, courseId)}
            className="note-course"
          />
          <div className="note-menu" ref={menuRef}>
            <button
              type="button"
              className="icon-btn note-more"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-label="笔记操作"
              title="笔记操作"
              onClick={() => setMenuOpen((value) => !value)}
            >
              <IconMore size={15} />
            </button>
            {menuOpen ? (
              <div className="popover popover-right note-menu-panel" role="menu">
                <button
                  type="button"
                  className="menu-item is-danger"
                  onClick={() => {
                    setMenuOpen(false)
                    if (confirm(`将「${note.title || '未命名笔记'}」移到「最近删除」？可在笔记页恢复。`)) deleteNote(note.id)
                  }}
                >
                  删除笔记
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      <div className="note-toolbar">
        <div className="seg" role="group" aria-label="编辑模式">
          <button type="button" aria-pressed={mode === 'preview'} onClick={() => setMode('preview')}>
            阅读
          </button>
          <button
            type="button"
            aria-pressed={mode === 'edit'}
            onClick={() => {
              setMode('edit')
              requestAnimationFrame(() => areaRef.current?.focus())
            }}
          >
            编辑
          </button>
        </div>
        {mode === 'edit' ? (
          <div className="note-tools" aria-label="格式">
            <button type="button" title="小标题" aria-label="小标题" onClick={() => wrap('\n## ')}>
              <span className="note-fmt-glyph" aria-hidden="true">H</span>
            </button>
            <button type="button" title="加粗" aria-label="加粗" onClick={() => wrap('**', '**')}>
              <span className="note-fmt-bold" aria-hidden="true">B</span>
            </button>
            <button type="button" title="列表" aria-label="列表" onClick={() => wrap('\n- ')}>
              <IconList size={14} />
            </button>
            <button type="button" title="引用" aria-label="引用" onClick={() => wrap('\n> ')}>
              <IconQuote size={14} />
            </button>
          </div>
        ) : null}
        {flash ? <span className="note-flash" role="status">{flash}</span> : null}
        <span className="tool-spacer" />
        <div className="note-aux">
          {/* >>> integration:note-capture-editing */}
          <SourceInsertButton label="插入来源" align="right" />
          {/* <<< integration:note-capture-editing */}
          <button type="button" className="btn btn-ghost btn-small" onClick={openRewrite}>
            AI 整理
          </button>
        </div>
      </div>

      {target ? (
        <div className="rewrite-panel">
          <div className="rewrite-head">
            <span>AI 整理</span>
            <span className="hint">已选 {target.original.length} 字</span>
          </div>
          {changed ? (
            <p role="alert" className="rewrite-conflict">
              {result
                ? result.status === 'error' || (result.status === 'done' && !result.text.trim())
                  ? '笔记已更改，请关闭结果后重新选择文字。'
                  : '笔记已更改，不能直接替换原文。可复制整理结果，核对后手动粘贴。'
                : '笔记已更改，请重新选择文字，再点「AI 整理」。'}
            </p>
          ) : null}
          {!changed ? (
            <>
              <div className="rewrite-presets">
                {['润色，保持原意', '精简，去掉重复', '整理成提纲', '补充一个例子'].map((item) => (
                  <button key={item} type="button" className="chip" onClick={() => setInstruction(item)}>
                    {item}
                  </button>
                ))}
              </div>
              <input
                className="rewrite-instruction"
                value={instruction}
                onChange={(event) => setInstruction(event.target.value)}
                placeholder="告诉 AI 怎么整理这段"
              />
            </>
          ) : null}
          {changed && result ? (
            <details>
              <summary>查看整理前的选段</summary>
              <div className="rewrite-preview">{target.original}</div>
            </details>
          ) : null}
          {result ? (
            <div className={`rewrite-preview${result.status === 'error' ? ' is-error' : ''}`}>
              {result.status === 'error' ? (result.error || '整理失败')
                : result.text.trim() ? result.text : result.status === 'streaming' ? '生成中…' : '没有生成内容，请重试。'}
            </div>
          ) : null}
          <div className="form-row">
            {!changed ? (
              <button
                type="button"
                className="btn btn-primary btn-small"
                disabled={rewrite?.status === 'streaming'}
                onClick={() => void startRewrite({ ...target, instruction })}
              >
                {result?.status === 'streaming' ? '生成中…' : result ? '重新整理' : '开始整理'}
              </button>
            ) : null}
            <button
              type="button"
              className="btn btn-small"
              disabled={changed || result?.status !== 'done' || !result.text.trim()}
              onClick={() => {
                if (applyRewrite()) setRange(null)
              }}
            >
              应用到原文
            </button>
            {changed && result?.status === 'done' && result.text.trim() ? (
              <button type="button" className="btn btn-primary btn-small" onClick={() => void copyRewrite()}>
                复制结果
              </button>
            ) : null}
            <button
              type="button"
              className="btn btn-ghost btn-small"
              onClick={() => {
                if (result) cancelRewrite()
                setRange(null)
              }}
            >
              {changed && result ? '关闭结果' : '取消'}
            </button>
          </div>
        </div>
      ) : null}

      <div className="note-body" ref={bodyRef} onScroll={trackScroll}>
        {mode === 'edit' ? (
          <textarea
            ref={areaRef}
            className="note-text"
            value={note.body}
            placeholder="记录阅读中的概念、疑问和自己的理解…"
            spellCheck={false}
            // >>> integration:note-capture-editing
            onChange={(event) => {
              const value = event.target.value
              noteSessions.syncBody(note.id, value)
              updateNote(note.id, { body: value })
            }}
            onSelect={trackSelection}
            onKeyUp={trackSelection}
            onMouseUp={trackSelection}
            onScroll={trackScroll}
            onFocus={() => noteSessions.setFocused(note.id, true)}
            onBlur={() => {
              noteSessions.setFocused(note.id, false)
              trackSelection()
              noteSessions.flush(note.id)
            }}
            onCompositionStart={() => { composingRef.current = true }}
            onCompositionEnd={() => {
              composingRef.current = false
              trackSelection()
            }}
            onKeyDown={(event) => {
              if (composingRef.current) return
              const mod = event.metaKey || event.ctrlKey
              if (!mod) return
              const key = event.key.toLowerCase()
              if (key === 'z' && !event.shiftKey) {
                event.preventDefault()
                void undoNoteEdit(note.id)
              } else if ((key === 'z' && event.shiftKey) || key === 'y') {
                event.preventDefault()
                redoNoteEdit(note.id)
              }
            }}
            // <<< integration:note-capture-editing
          />
        ) : (
          <div
            ref={previewRef}
            className="note-preview"
            onClick={onPreviewClick}
            dangerouslySetInnerHTML={{ __html: previewHtml }}
          />
        )}
      </div>

      {/* >>> integration:note-capture-editing */}
      {chipRefs.length > 0 ? (
        <div className="note-refs">
          <span className="note-refs-label">来源</span>
          {chipRefs.map((ref) => {
            const view = sourceStatus(ref.id, statusInput)
            return (
              <button
                key={ref.id}
                type="button"
                className={`ref-chip is-${view.status}`}
                onClick={() => void openRef(ref.id)}
                title={view.title}
              >
                {ref.label}
                <span className="ref-chip-quote">{truncate(ref.quote, 24)}</span>
              </button>
            )
          })}
        </div>
      ) : null}
      {/* <<< integration:note-capture-editing */}

      {selection || (variant === 'page' && saveStatus !== 'saved') ? (
        <div className="note-foot">
          {selection ? (
            <button type="button" className="link" onClick={insertSelectionToNote}>
              插入当前选中内容
            </button>
          ) : null}
          {variant === 'page' && saveStatus !== 'saved' ? (
            <span className="note-save">{saveStatus === 'saving' ? '保存中…' : '保存失败'}</span>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
