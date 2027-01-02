import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { useStore } from '../store'
import { useResume } from '../navigation/useResume'
import type { Note, RewriteTarget } from '../types'
import { matchesRewriteTarget, touchesSourceLink } from '../notes/rewrite'
import { truncate } from '../lib/format'
import { animateScrollTop } from '../lib/smoothScroll'
import { CourseSelect } from './CourseSelect'
import { IconCode, IconFormula, IconImage, IconMore, IconSlash, IconSource, IconTable } from './Icons'
import { NoteExportDialog } from './NoteExportDialog'
import { TrashDialog } from './TrashDialog'
// >>> integration:note-capture-editing
import { noteSessions } from '../notes/session'
import { openNoteSource } from '../notes/openSource'
import { NoteSources } from '../notes/NoteSources'
import { sourceStatus, type SourceStatusInput } from '../notes/sourceStatus'
import { SourceInsertButton } from '../notes/SourceInsertButton'
import { useNoteUi } from '../notes/ui'
import { WysiwygEditor, type WysiwygHandle, type WysiwygSelection } from '../notes/WysiwygEditor'
import { indentPlainTextLines } from '../notes/tabIndent'
import { AnnotationSource, AnnotationSources, useAnnotationSources } from '../notes/AnnotationSource'
// <<< integration:note-capture-editing

const NOTE_SOURCES_OPEN_KEY = 'carrel.noteSourcesOpen'

function loadNoteSourcesOpen (): boolean {
  try {
    return window.localStorage.getItem(NOTE_SOURCES_OPEN_KEY) === '1'
  } catch {
    return false
  }
}

function saveNoteSourcesOpen (open: boolean): void {
  try {
    window.localStorage.setItem(NOTE_SOURCES_OPEN_KEY, open ? '1' : '0')
  } catch {
    // Ignore storage errors.
  }
}

export function NoteEditor ({ note, variant }: { note: Note; variant: 'pane' | 'page' }) {
  const updateNote = useStore((s) => s.updateNote)
  const setNoteCourse = useStore((s) => s.setNoteCourse)
  const files = useStore((s) => s.files)
  const page = variant === 'page'
  const courseObj = useStore(s => page ? s.courses.find(item => item.id === note.courseId) : undefined)
  const courseColor = courseObj?.color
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

  const [mode, setMode] = useState<'source' | 'wysiwyg'>('wysiwyg')
  useResume(({ noteMode }) => {
    if (noteMode) setMode(noteMode === 'source' ? 'source' : 'wysiwyg')
  })
  const sourceMode = mode === 'source'
  const annotationSources = useAnnotationSources(note)
  const [menuOpen, setMenuOpen] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [trashNoteId, setTrashNoteId] = useState<string | null>(null)
  const [instruction, setInstruction] = useState('润色，保持原意')
  const [range, setRange] = useState<RewriteTarget | null>(null)
  const [sourceTriggerTick, setSourceTriggerTick] = useState(0)
  const [sourcesOpen, setSourcesOpen] = useState<boolean>(loadNoteSourcesOpen)
  const toggleSourcesOpen = () => {
    setSourcesOpen((prev) => {
      const next = !prev
      saveNoteSourcesOpen(next)
      return next
    })
  }

  const wysiwygRef = useRef<WysiwygHandle>(null)
  const areaRef = useRef<HTMLTextAreaElement>(null)
  const sourceCanvasRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const menuTriggerRef = useRef<HTMLButtonElement>(null)
  const composingRef = useRef(false)
  const lastBodyRef = useRef(note.body)
  const [flash, setFlash] = useState('')
  const [scrolled, setScrolled] = useState(false)
  const editedNoteRef = useRef(false)
  const prevNoteIdRef = useRef(note.id)
  const prevSaveStatus = useRef(saveStatus)
  const [savedFlash, setSavedFlash] = useState(false)

  useEffect(() => {
    if (prevNoteIdRef.current !== note.id) {
      prevNoteIdRef.current = note.id
      editedNoteRef.current = false
      setSavedFlash(false)
      setScrolled(false)
    }
  }, [note.id])

  useEffect(() => {
    setScrolled(false)
  }, [mode])

  const markEdited = useCallback(() => {
    editedNoteRef.current = true
  }, [])

  useEffect(() => {
    const prev = prevSaveStatus.current
    prevSaveStatus.current = saveStatus
    if (!editedNoteRef.current) {
      setSavedFlash(false)
      return
    }
    if (saveStatus === 'saving') {
      setSavedFlash(false)
      return
    }
    if (prev === 'saving' && saveStatus === 'saved') {
      setSavedFlash(true)
      const timer = window.setTimeout(() => {
        setSavedFlash(false)
        editedNoteRef.current = false
      }, 1600)
      return () => window.clearTimeout(timer)
    }
    setSavedFlash(false)
  }, [saveStatus])

  const statusInput: SourceStatusInput = useMemo(
    () => ({ links, anchors, resources, notes: allNotes, files, refs: note.refs }),
    [links, anchors, resources, allNotes, files, note.refs]
  )

  const openRef = (refId: string) => openNoteSource(note, refId)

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
        noteSessions.syncBody(note.id, next, variant)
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

  const sourceRestoringRef = useRef(false)
  const trackScroll = () => {
    const area = areaRef.current
    if (!area || sourceRestoringRef.current) return
    const max = Math.max(0, area.scrollHeight - area.clientHeight)
    noteSessions.setScroll(note.id, area.scrollTop, variant, max > 0 ? area.scrollTop / max : 0)
  }

  const handleSourceKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (composingRef.current) return
    if (event.key === 'Tab' && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault()
      const area = event.currentTarget
      const next = indentPlainTextLines(area.value, area.selectionStart, area.selectionEnd, event.shiftKey)
      if (!next) return
      markEdited()
      noteSessions.syncBody(note.id, next.value, variant)
      updateNote(note.id, { body: next.value })
      requestAnimationFrame(() => area.setSelectionRange(next.start, next.end))
      return
    }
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
  }

  useEffect(() => {
    noteSessions.ensure(note.id, note.body, storedBlocks ?? [])
    if (composingRef.current) return
    const restored = noteSessions.restore(note.id, note.body, variant)
    let cancelSourceAnim: (() => void) | null = null
    let rafId = 0
    if (sourceMode) {
      const area = areaRef.current
      if (area) area.setSelectionRange(restored.selection.from, restored.selection.to)
      const scroller = page ? sourceCanvasRef.current : area
      if (scroller) {
        const runRestore = () => {
          const max = Math.max(0, scroller.scrollHeight - scroller.clientHeight)
          const target = restored.scrollRatio && max > 0 && Math.abs(restored.scrollTop - restored.scrollRatio * max) > 120
            ? Math.round(restored.scrollRatio * max)
            : restored.scrollTop
          sourceRestoringRef.current = true
          cancelSourceAnim = animateScrollTop(scroller, target, {
            mode: 'restore',
            onDone: () => {
              sourceRestoringRef.current = false
              if (page) setScrolled(scroller.scrollTop > 56)
            },
            onCancel: () => {
              sourceRestoringRef.current = false
            }
          })
        }
        rafId = requestAnimationFrame(runRestore)
      }
    } else {
      wysiwygRef.current?.restorePosition({
        scrollTop: restored.scrollTop,
        scrollRatio: restored.scrollRatio,
        selectionOffset: restored.selection.from,
        preferSelection: restored.preferSelection
      })
      if (page) setScrolled(restored.scrollTop > 56)
    }
    lastBodyRef.current = note.body
    setFlash('')
    setRange(null)
    noteSessions.flush(note.id)
    return () => {
      cancelAnimationFrame(rafId)
      cancelSourceAnim?.()
      sourceRestoringRef.current = false
      noteSessions.flush(note.id)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note.id, mode, variant])

  useEffect(() => {
    if (noteSessions.get(note.id)?.body !== note.body) noteSessions.syncBody(note.id, note.body)
    lastBodyRef.current = note.body
  }, [note.body, note.id])

  useEffect(() => {
    const request = caretRequest
    if (!request || request.noteId !== note.id) return
    useNoteUi.getState().clearCaret(request.nonce)
    const area = areaRef.current
    if (!area || document.activeElement !== area) return
    const offset = Math.max(0, Math.min(request.offset, note.body.length))
    area.setSelectionRange(offset, offset)
    noteSessions.setSelection(note.id, offset, offset)
    requestAnimationFrame(() => scrollToOffset(offset))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [caretRequest?.nonce, note.id])

  useEffect(() => {
    if (!uiFocus || uiFocus.noteId !== note.id) return
    useNoteUi.getState().clearFocus(uiFocus.nonce)
    const block = uiFocus.blockId ? (storedBlocks ?? []).find((item) => item.blockId === uiFocus.blockId) : undefined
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
  }, [uiFocus?.nonce, note.id])

  useEffect(() => {
    if (!highlight || highlight.noteId !== note.id) return
    useNoteUi.getState().clearHighlight(highlight.nonce)
    if (sourceMode) {
      requestAnimationFrame(() => scrollToOffset(highlight.to))
    } else {
      const snippet = note.body.slice(highlight.from, highlight.to).trim()
      if (snippet) requestAnimationFrame(() => wysiwygRef.current?.scrollToText(snippet, highlight.from))
    }
    setFlash('已在此处插入来源')
    const timer = setTimeout(() => setFlash(''), 2400)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [highlight?.nonce, note.id])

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

  const inlineRefMatches = note.body.match(/csref:([^\s)]+)/g) ?? []
  const inlineRefIds = new Set(inlineRefMatches.map((item) => item.slice(6)))
  const chipRefs = note.refs.filter((ref) => !inlineRefIds.has(ref.id))
  const sourceCount = inlineRefMatches.length + chipRefs.length

  const target = rewrite?.noteId === note.id ? rewrite : range?.noteId === note.id ? range : null
  const stale = target && !matchesRewriteTarget(target, note, mode)
  const staleMessage = '原文或编辑模式已变化，请重新选中文字后点击「AI 整理」。'

  const validateTarget = (candidate: RewriteTarget) => {
    const state = useStore.getState()
    const active = state.notes.find((n) => n.id === state.workspace.activeNoteId) ?? state.notes[0]
    const valid = active && matchesRewriteTarget(candidate, active, mode) &&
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

  const menu = (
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
            {sourceMode ? '返回编辑' : '查看Markdown源码'}
          </button>
          <button
            type="button"
            className="menu-item"
            onClick={() => {
              setMenuOpen(false)
              setExportOpen(true)
            }}
          >
            导出笔记…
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
  )

  const saveBadge = page ? (
    saveStatus === 'error'
      ? <button type="button" className="link note-save is-error" onClick={() => void useStore.getState().flushState()}>保存失败，重试</button>
      : editedNoteRef.current && saveStatus === 'saving'
        ? <span className="note-save" role="status">保存中…</span>
        : savedFlash
          ? <span className="note-save" role="status">已保存</span>
          : null
  ) : null

  const dateLabel = new Date(note.updatedAt).toLocaleDateString('zh-CN', { month: 'long', day: 'numeric' })

  const header = (
    <div className="note-head">
      <input
        className="note-title"
        value={note.title}
        title={note.title}
        placeholder="笔记标题"
        aria-label="笔记标题"
        onChange={(event) => {
          markEdited()
          updateNote(note.id, { title: event.target.value })
        }}
      />
      <div className="note-head-meta">
        {page ? (
          <div className="note-flyleaf-meta">
            <span className="note-course-dot" style={{ backgroundColor: courseColor }} />
            <span>{courseObj?.name ?? '独立笔记'}</span>
            <span aria-hidden="true">·</span>
            <time>{dateLabel}</time>
          </div>
        ) : (
          <>
            <CourseSelect
              value={note.courseId}
              onChange={(courseId) => setNoteCourse(note.id, courseId)}
              className="note-course"
            />
            {menu}
          </>
        )}
      </div>
    </div>
  )

  const insertTools = (
    <div className="note-tools" aria-label="笔记格式与插入">
      <button type="button" className="icon-label" title="插入内容块（或输入 /）" aria-label="插入内容块" onMouseDown={(event) => event.preventDefault()} onClick={() => wysiwygRef.current?.triggerSlash()}>
        <IconSlash size={14} /><span>插入</span>
      </button>
      <button type="button" className="icon-label" title="插入表格" aria-label="插入表格" onMouseDown={(event) => event.preventDefault()} onClick={() => wysiwygRef.current?.insertTable()}>
        <IconTable size={14} /><span>表格</span>
      </button>
      <button type="button" className="icon-label" title="插入数学公式" aria-label="插入数学公式" onMouseDown={(event) => event.preventDefault()} onClick={() => wysiwygRef.current?.insertMathBlock()}>
        <IconFormula size={14} /><span>公式</span>
      </button>
      <button type="button" className="icon-label" title="插入代码块" aria-label="插入代码块" onMouseDown={(event) => event.preventDefault()} onClick={() => wysiwygRef.current?.insertCodeBlock()}>
        <IconCode size={14} /><span>代码</span>
      </button>
      <button type="button" className="icon-label" title="插入本地图片（也支持直接粘贴截图）" aria-label="插入图片" onClick={() => void pickImage()}>
        <IconImage size={14} /><span>图片</span>
      </button>
    </div>
  )

  const auxActions = (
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
  )

  const toolbar = page ? (
    <header className={`note-toolbar note-sticky-bar${scrolled ? ' is-scrolled' : ''}`}>
      <div className="note-sticky-lead">
        <span className="note-course-pill">
          <span className="note-course-dot" style={{ backgroundColor: courseColor }} />
          <CourseSelect
            value={note.courseId}
            onChange={(courseId) => setNoteCourse(note.id, courseId)}
            className="note-course"
          />
        </span>
        {sourceMode ? <span className="hint note-mode-badge">Markdown</span> : null}
        <span className="note-sticky-title" title={note.title || '未命名笔记'}>{note.title || '未命名笔记'}</span>
        {flash ? <span className="note-flash" role="status">{flash}</span> : null}
      </div>
      <div className="note-sticky-center">
        {!sourceMode && insertTools}
        {!sourceMode && <span className="note-bar-sep" aria-hidden="true" />}
        {auxActions}
      </div>
      <div className="note-sticky-right">
        {saveBadge}
        {!sourceMode && (
          <button
            type="button"
            className={`note-sources-toggle${sourcesOpen ? ' is-open' : ''}${sourceCount > 0 ? ' has-sources' : ''}`}
            aria-expanded={sourcesOpen}
            aria-controls="note-sources-rail"
            title={sourcesOpen ? '收起侧边旁注' : '展开侧边旁注'}
            onClick={toggleSourcesOpen}
          >
            <span>旁注</span>
            {sourceCount > 0 ? <span className="note-sources-count">({sourceCount})</span> : null}
          </button>
        )}
        {menu}
      </div>
    </header>
  ) : (
    <div className="note-toolbar">
      {sourceMode ? <span className="hint">Markdown</span> : insertTools}
      {flash ? <span className="note-flash" role="status">{flash}</span> : null}
      <span className="tool-spacer" />
      {auxActions}
    </div>
  )

  const rewritePanel = target ? (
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
  ) : null

  const pageFrontmatter = (
    <div className="note-frontmatter">
      {header}
      <div className="note-frontmatter-rule" aria-hidden="true" />
    </div>
  )

  return (
    <div className={`note-editor note-editor-${variant}`} data-note-id={note.id} data-note-mode={mode}>
      {trashNoteId === note.id && (
        <TrashDialog kind="note" item={note} onClose={() => setTrashNoteId(null)} />
      )}
      {exportOpen && (
        <NoteExportDialog target={{ kind: 'single', note }} onClose={() => setExportOpen(false)} />
      )}
      {!page && header}
      {toolbar}
      {rewritePanel}

      <AnnotationSources.Provider value={annotationSources}>
        <div className="note-body">
          {sourceMode ? (
            page ? (
              <div
                ref={sourceCanvasRef}
                className="note-source-canvas"
                onScroll={(event) => {
                  const el = event.currentTarget
                  const top = el.scrollTop
                  if (!sourceRestoringRef.current) {
                    const max = Math.max(0, el.scrollHeight - el.clientHeight)
                    noteSessions.setScroll(note.id, top, variant, max > 0 ? top / max : 0)
                  }
                  setScrolled(top > 56)
                }}
              >
                <div className="note-paper-sheet">
                  {pageFrontmatter}
                  <textarea
                    ref={areaRef}
                    className="note-text"
                    aria-label="Markdown 源码"
                    value={note.body}
                    placeholder="Markdown 源码…"
                    spellCheck={false}
                    onChange={(event) => {
                      const value = event.target.value
                      markEdited()
                      noteSessions.syncBody(note.id, value, variant)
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
                    onKeyDown={handleSourceKeyDown}
                  />
                </div>
              </div>
            ) : (
              <textarea
                ref={areaRef}
                className="note-text"
                aria-label="Markdown 源码"
                value={note.body}
                placeholder="Markdown 源码…"
                spellCheck={false}
                onChange={(event) => {
                  const value = event.target.value
                  markEdited()
                  noteSessions.syncBody(note.id, value, variant)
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
                onKeyDown={handleSourceKeyDown}
              />
            )
          ) : (
            <WysiwygEditor
              ref={wysiwygRef}
              pageHeader={page ? pageFrontmatter : null}
              pageSources={page ? (
                <NoteSources
                  key={note.id}
                  note={note}
                  input={statusInput}
                  open={sourcesOpen}
                  onRequestInsertSource={() => setSourceTriggerTick((t) => t + 1)}
                />
              ) : null}
              noteId={note.id}
              markdown={note.body}
              statusInput={statusInput}
              noteCandidates={allNotes.map((n) => ({ id: n.id, title: n.title || '未命名笔记' }))}
              onChangeMarkdown={(nextBody) => {
                markEdited()
                noteSessions.syncBody(note.id, nextBody, variant)
                updateNote(note.id, { body: nextBody })
              }}
              onOpenRef={(id) => void openRef(id)}
              onLinkNote={(targetId) => createNoteLink(note.id, targetId)}
              onRequestRewrite={openRewriteFromSelection}
              onRequestInsertSource={() => setSourceTriggerTick((t) => t + 1)}
              onRequestPickImage={() => void pickImage()}
              onNotify={notify}
              onFocusChange={(focused) => {
                noteSessions.setFocused(note.id, focused)
                if (!focused) noteSessions.flush(note.id)
              }}
              onSelectionOffset={(offset) => noteSessions.setSelection(note.id, offset, offset)}
              onScroll={(top, restoring, forNoteId, scrollRatio) => {
                if (!restoring) noteSessions.setScroll(forNoteId ?? note.id, top, variant, scrollRatio)
                if (page && (!forNoteId || forNoteId === note.id)) setScrolled(top > 56)
              }}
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
      {(!page || sourceMode) && chipRefs.length > 0 ? (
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
