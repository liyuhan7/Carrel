import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '../store'
import { useResume } from '../navigation/useResume'
import type { Note, RewriteTarget } from '../types'
import { matchesRewriteTarget, touchesSourceLink } from '../notes/rewrite'
import { truncate } from '../lib/format'
import { CourseSelect } from './CourseSelect'
import { IconMore, IconSource } from './Icons'
import { TrashDialog } from './TrashDialog'
// >>> integration:note-capture-editing
import { noteSessions } from '../notes/session'
import { sourceStatus, type SourceStatusInput } from '../notes/sourceStatus'
import { SourceInsertButton } from '../notes/SourceInsertButton'
import { useNoteUi } from '../notes/ui'
import { WysiwygEditor, type WysiwygHandle, type WysiwygSelection } from '../notes/WysiwygEditor'
import { NoteReader, type NoteReaderHandle } from '../notes/NoteReader'
import { AnnotationSource, AnnotationSources, useAnnotationSources } from '../notes/AnnotationSource'
// <<< integration:note-capture-editing

export function NoteEditor ({ note, variant }: { note: Note; variant: 'pane' | 'page' }) {
  const updateNote = useStore((s) => s.updateNote)
  const setNoteCourse = useStore((s) => s.setNoteCourse)
  const files = useStore((s) => s.files)
  const openFile = useStore((s) => s.openFile)
  const setPage = useStore((s) => s.setPage)
  const focusOn = useStore((s) => s.focusOn)
  const notify = useStore((s) => s.notify)
  const selection = useStore((s) => s.selection)
  const insertSelectionToNote = useStore((s) => s.insertSelectionToNote)
  const saveStatus = useStore((s) => s.saveStatus)
  const rewrite = useStore((s) => s.rewrite)
  const startRewrite = useStore((s) => s.startRewrite)
  const cancelRewrite = useStore((s) => s.cancelRewrite)
  // >>> integration:note-capture-editing
  const undoNoteEdit = useStore((s) => s.undoNoteEdit)
  const redoNoteEdit = useStore((s) => s.redoNoteEdit)
  const links = useStore((s) => s.links)
  const anchors = useStore((s) => s.anchors)
  const resources = useStore((s) => s.resources)
  const allNotes = useStore((s) => s.notes)
  const storedBlocks = useStore((s) => s.noteBlocks[note.id])
  const createNoteLink = useStore((s) => s.createNoteLink)
  const uiFocus = useNoteUi((s) => s.focus)
  const highlight = useNoteUi((s) => s.highlight)
  const caretRequest = useNoteUi((s) => s.caret)
  // <<< integration:note-capture-editing

  const [mode, setMode] = useState<'source' | 'wysiwyg' | 'reading'>('wysiwyg')
  useResume(({noteMode})=>{
    if (noteMode==='reading' || noteMode==='source' || noteMode==='wysiwyg') setMode(noteMode)
  })
  const sourceMode = mode === 'source'
  const annotationSources = useAnnotationSources(note)
  const reading = mode === 'reading'
  const readerRef = useRef<NoteReaderHandle>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [trashNoteId, setTrashNoteId] = useState<string | null>(null)
  const [instruction, setInstruction] = useState('润色，保持原意')
  const [range, setRange] = useState<RewriteTarget | null>(null)
  const [sourceTriggerTick, setSourceTriggerTick] = useState(0)

  const wysiwygRef = useRef<WysiwygHandle>(null)
  const areaRef = useRef<HTMLTextAreaElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const menuTriggerRef = useRef<HTMLButtonElement>(null)
  const composingRef = useRef(false)
  const lastBodyRef = useRef(note.body)
  const [flash, setFlash] = useState('')

  const statusInput: SourceStatusInput = useMemo(
    () => ({ links, anchors, resources, notes: allNotes, files, refs: note.refs }),
    [links, anchors, resources, allNotes, files, note.refs]
  )

  const openRef = useCallback(async (refId: string) => {
    const view = sourceStatus(refId, statusInput)
    if (view.link) {
      try {
        await useStore.getState().navigation.navigateToLink(refId)
      } catch (error) {
        notify((error as Error).message || '无法打开来源', 'error')
      }
      return
    }
    const ref = note.refs.find((item) => item.id === refId)
    if (!ref) {
      notify('来源无法定位，摘录已保留', 'error')
      return
    }
    const file = files.find((item) => item.id === ref.fileId)
    if (!file) {
      notify('来源已删除，摘录仍保留在正文中', 'error')
      return
    }
    await openFile(file.id)
    setPage(file.id, ref.page)
    focusOn(file.id, ref.page, ref.quote)
  }, [files, focusOn, note.refs, notify, openFile, setPage, statusInput])

  const openRewriteFromSelection = useCallback((sel: WysiwygSelection) => {
    if (sel.hasProtectedContent) {
      notify('选区包含来源、图片或公式，请只选择要整理的文字', 'error')
      return
    }
    cancelRewrite()
    setRange({ mode: 'wysiwyg', noteId: note.id, bodySnapshot: note.body, start: sel.from, end: sel.to, original: sel.text })
  }, [cancelRewrite, note.id, note.body, notify])

  const openRewrite = () => {
    if (!sourceMode) {
      const sel = wysiwygRef.current?.getSelection()
      if (!sel) {
        notify('先在笔记里选中要整理的片段', 'error')
        return
      }
      openRewriteFromSelection(sel)
      return
    }
    const area = areaRef.current
    if (!area) return
    const start = area.selectionStart
    const end = area.selectionEnd
    const text = note.body.slice(start, end)
    if (!text.trim()) {
      notify('先在笔记里选中要整理的片段', 'error')
      return
    }
    if (touchesSourceLink(note.body, start, end)) {
      notify('选区包含来源锚点，请缩小范围', 'error')
      return
    }
    cancelRewrite()
    setRange({ mode: 'source', noteId: note.id, bodySnapshot: note.body, start, end, original: text })
  }

  const pickImage = useCallback(async () => {
    try {
      const picked = await window.cs?.pickNoteImage?.()
      if (!picked?.url) return
      if (sourceMode) {
        const next = note.body ? `${note.body}\n\n![笔记图片](${picked.url})` : `![笔记图片](${picked.url})`
        noteSessions.syncBody(note.id, next)
        updateNote(note.id, { body: next })
      } else {
        wysiwygRef.current?.insertImageUrl(picked.url, '笔记图片')
      }
    } catch (err) {
      notify((err as Error).message || '插入图片失败', 'error')
    }
  }, [note.body, note.id, notify, sourceMode, updateNote])

  const scrollToOffset = (offset: number) => {
    const area = areaRef.current
    if (!area || note.body.length === 0) return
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

  useEffect(() => {
    noteSessions.ensure(note.id, note.body, storedBlocks ?? [])
    if (composingRef.current) return
    const restored = noteSessions.restore(note.id, note.body)
    const area = areaRef.current
    if (area) {
      area.setSelectionRange(restored.selection.from, restored.selection.to)
      area.scrollTop = restored.scrollTop
    }
    lastBodyRef.current = note.body
    setFlash('')
    setRange(null)
    noteSessions.flush(note.id)
    return () => noteSessions.flush(note.id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note.id])

  useEffect(() => {
    if (noteSessions.get(note.id)?.body !== note.body) noteSessions.syncBody(note.id, note.body)
    lastBodyRef.current = note.body
  }, [note.body, note.id])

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

  useEffect(() => {
    if (!uiFocus || uiFocus.noteId !== note.id) return
    const block = uiFocus.blockId ? (storedBlocks ?? []).find((item) => item.blockId === uiFocus.blockId) : undefined
    if (reading) {
      requestAnimationFrame(() => readerRef.current?.reveal(block?.from ?? note.body.length))
      return
    }
    if (!sourceMode) {
      if (block?.text) {
        requestAnimationFrame(() => wysiwygRef.current?.scrollToText(block.text, block.from))
      } else {
        requestAnimationFrame(() => wysiwygRef.current?.focus())
      }
      return
    }
    const stored = useStore.getState().notePositions[note.id]
    const caret = block?.from ?? Math.min(stored?.selection?.from ?? note.body.length, note.body.length)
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

  useEffect(() => {
    if (!highlight || highlight.noteId !== note.id) return
    if (reading) {
      requestAnimationFrame(() => readerRef.current?.reveal(highlight.from))
    } else if (sourceMode) {
      requestAnimationFrame(() => scrollToOffset(highlight.to))
    } else {
      const snippet = note.body.slice(highlight.from, highlight.to).trim()
      if (snippet) requestAnimationFrame(() => wysiwygRef.current?.scrollToText(snippet, highlight.from))
    }
    setFlash('已在此处插入来源')
    const timer = setTimeout(() => setFlash(''), 2400)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [highlight?.nonce])

  useEffect(() => {
    if (!menuOpen) return
    const onDown = (event: globalThis.MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setMenuOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault()
        setMenuOpen(false)
        menuTriggerRef.current?.focus({ preventScroll: true })
      }
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [menuOpen])

  const inlineRefIds = new Set((note.body.match(/csref:([^\s)]+)/g) ?? []).map((item) => item.slice(6)))
  const chipRefs = note.refs.filter((ref) => !inlineRefIds.has(ref.id))

  const target = rewrite?.noteId === note.id ? rewrite : range?.noteId === note.id ? range : null
  const stale = target && (reading || !matchesRewriteTarget(target, note, mode))
  const staleMessage = '原文或编辑模式已变化，请重新选中文字后点击「AI 整理」。'

  const validateTarget = (candidate: RewriteTarget) => {
    const state = useStore.getState()
    const active = state.notes.find((n) => n.id === state.workspace.activeNoteId) ?? state.notes[0]
    const valid = !reading && active && matchesRewriteTarget(candidate, active, mode) &&
      (sourceMode ? areaRef.current?.value === active.body : wysiwygRef.current?.matchesTarget(candidate))
    if (!valid) notify(staleMessage, 'error')
    return valid
  }

  const handleApplyRewrite = () => {
    if (!rewrite || rewrite.status !== 'done' || !rewrite.text.trim() ||
        useStore.getState().rewrite !== rewrite || !validateTarget(rewrite)) return
    if (rewrite.mode === 'wysiwyg') {
      if (!wysiwygRef.current?.replaceRange(rewrite, rewrite.text)) {
        notify('未能应用整理结果，请重新选择原文', 'error')
        return
      }
    } else {
      const body = rewrite.bodySnapshot.slice(0, rewrite.start) + rewrite.text + rewrite.bodySnapshot.slice(rewrite.end)
      noteSessions.syncBody(rewrite.noteId, body)
      updateNote(rewrite.noteId, { body })
    }
    cancelRewrite()
    setRange(null)
    notify('已应用整理结果')
  }

  return (
    <div className={`note-editor note-editor-${variant}`} data-note-id={note.id} data-note-mode={mode}>
      <div className="note-head">
        <input
          className="note-title"
          value={note.title}
          placeholder="笔记标题"
          aria-label="笔记标题"
          onChange={(event) => updateNote(note.id, { title: event.target.value })}
        />
        <div className="note-head-meta">
          <CourseSelect
            value={note.courseId}
            onChange={(courseId) => setNoteCourse(note.id, courseId)}
            className="note-course"
          />
          <div role="group" aria-label="笔记视图" className="note-view-mode">
            {([['wysiwyg', '编辑', '排版编辑'], ['reading', '阅读', 'Markdown 阅读'], ['source', '源码', 'Markdown 源码']] as const)
              .map(([value, label, title]) => (
                <button key={value} type="button" aria-pressed={mode === value} title={title}
                  onClick={() => setMode(value)}>{label}</button>
              ))}
          </div>
          <div className="note-menu" ref={menuRef}>
            <button
              type="button"
              className="icon-btn note-more"
              ref={menuTriggerRef}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-label="笔记操作"
              title="笔记操作"
              onClick={() => setMenuOpen((value) => !value)}
            >
              <IconMore />
            </button>
            {menuOpen ? (
              <div className="popover popover-right note-menu-panel" role="menu">
                <button
                  type="button"
                  className="menu-item"
                  onClick={() => {
                    setMenuOpen(false)
                    setMode(sourceMode ? 'wysiwyg' : 'source')
                  }}
                >
                  {sourceMode ? '返回排版编辑' : '查看 Markdown 源码'}
                </button>
                <div className="menu-sep" />
                <button
                  type="button"
                  className="menu-item is-danger"
                  onClick={() => {
                    setMenuOpen(false)
                    menuTriggerRef.current?.focus({ preventScroll: true })
                    setTrashNoteId(note.id)
                  }}
                >
                  移入回收站
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {trashNoteId === note.id && (
        <TrashDialog kind="note" item={note} onClose={() => setTrashNoteId(null)} />
      )}
      {!reading && <div className="note-toolbar">
        {sourceMode ? <span className="hint">Markdown</span> : (
          <div className="note-tools" aria-label="插入块">
            <button type="button" title="插入内容块（或输入 /）" onClick={() => wysiwygRef.current?.triggerSlash()}>
              / 插入
            </button>
            <button type="button" title="插入表格" onClick={() => wysiwygRef.current?.insertTable()}>
              表格
            </button>
            <button type="button" title="插入数学公式" onClick={() => wysiwygRef.current?.insertMathBlock()}>
              公式
            </button>
            <button type="button" title="插入本地图片（也支持直接粘贴截图）" onClick={() => void pickImage()}>
              图片
            </button>
          </div>
        )}
        {flash ? <span className="note-flash" role="status">{flash}</span> : null}
        <span className="tool-spacer" />
        {variant === 'page' && saveStatus !== 'saved' ? (
          <span className={`note-save${saveStatus === 'error' ? ' is-error' : ''}`} role="status">
            {saveStatus === 'saving' ? '保存中…' : '保存失败'}
          </span>
        ) : null}
        <div className="note-aux">
          <SourceInsertButton
            label="插入来源"
            align="right"
            openSignal={sourceTriggerTick}
            noteId={note.id}
            onInsertRef={(linkId, label) => {
              if (sourceMode) {
                const next = note.body ? `${note.body}\n\n[${label}](csref:${linkId})` : `[${label}](csref:${linkId})`
                noteSessions.syncBody(note.id, next)
                updateNote(note.id, { body: next })
              } else {
                wysiwygRef.current?.insertCsRef(linkId, label)
              }
            }}
          />
          <button type="button" className="btn btn-ghost btn-small" onClick={openRewrite}>
            AI 整理
          </button>
        </div>
      </div>}

      {target ? (
        <div className="rewrite-panel">
          <div className="rewrite-head">
            <span>AI 整理</span>
          </div>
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
          {rewrite?.noteId === note.id ? (
            <div className={`rewrite-preview${rewrite.status === 'error' ? ' is-error' : ''}`}>
              {rewrite.status === 'error' ? (rewrite.error || '整理失败') : (rewrite.text || '生成中…')}
            </div>
          ) : null}
          {stale ? <p className="hint rewrite-hint" role="alert">{staleMessage}</p> : null}
          <div className="form-row">
            <button
              type="button"
              className="btn btn-primary btn-small"
              aria-busy={rewrite?.status === 'streaming'}
              disabled={!!stale || rewrite?.status === 'streaming'}
              onClick={() => {
                if (validateTarget(target)) void startRewrite(target, instruction)
              }}
            >
              {rewrite?.status === 'streaming' ? '生成中…' : '开始整理'}
            </button>
            <button
              type="button"
              className="btn btn-small"
              disabled={!!stale || rewrite?.status !== 'done' || rewrite.noteId !== note.id || !rewrite.text.trim()}
              onClick={handleApplyRewrite}
            >
              应用到原文
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-small"
              onClick={() => {
                cancelRewrite()
                setRange(null)
              }}
            >
              取消
            </button>
          </div>
        </div>
      ) : null}

      <AnnotationSources.Provider value={annotationSources}>
        <div className="note-body">
          {reading ? (
            <NoteReader key={note.id} ref={readerRef} noteId={note.id} body={note.body} statusInput={statusInput}
              onOpenRef={openRef} onEdit={() => setMode('wysiwyg')} />
          ) : sourceMode ? (
            <textarea
              ref={areaRef}
              className="note-text"
              aria-label="Markdown 源码"
              value={note.body}
              placeholder="Markdown 源码…"
              spellCheck={false}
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
            />
          ) : (
            <WysiwygEditor
              ref={wysiwygRef}
              noteId={note.id}
              markdown={note.body}
              statusInput={statusInput}
              noteCandidates={allNotes.map((n) => ({ id: n.id, title: n.title || '未命名笔记' }))}
              onChangeMarkdown={(nextBody) => {
                noteSessions.syncBody(note.id, nextBody)
                updateNote(note.id, { body: nextBody })
              }}
              onOpenRef={(id) => void openRef(id)}
              onLinkNote={(targetId) => createNoteLink(note.id, targetId)}
              onRequestRewrite={openRewriteFromSelection}
              onRequestInsertSource={() => setSourceTriggerTick((t) => t + 1)}
              onRequestPickImage={() => void pickImage()}
              onNotify={notify}
              onFocusChange={(focused) => noteSessions.setFocused(note.id, focused)}
              onScroll={(top) => noteSessions.setScroll(note.id, top)}
              onUndo={() => void undoNoteEdit(note.id)}
              onRedo={() => redoNoteEdit(note.id)}
            />
          )}
        </div>
      </AnnotationSources.Provider>
      {sourceMode && annotationSources.size > 0 && (
        <div className="note-refs note-annotation-list">
          {[...new Set(annotationSources.values())].map(item => (
            <AnnotationSource key={item.id} item={item} detail />
          ))}
        </div>
      )}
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
                data-ref={ref.id}
                onClick={() => void openRef(ref.id)}
                title={view.title}
              >
                <IconSource size={12} />
                <span className="ref-chip-label">{ref.label}</span>
                <span className="ref-chip-quote">{truncate(ref.quote, 24)}</span>
              </button>
            )
          })}
        </div>
      ) : null}

      {selection ? (
        <div className="note-foot">
          <button type="button" className="link" onClick={insertSelectionToNote}>
            插入当前选中内容
          </button>
        </div>
      ) : null}
    </div>
  )
}
