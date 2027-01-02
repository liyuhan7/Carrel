import { showRelationEntries } from '../components/relationVisibility'
// TipTap-powered WYSIWYG block editor for Carrel notes.
// Persists 100% standard Markdown via markdownCodec while presenting formatted
// blocks, interactive `csref:` atomic chips, KaTeX math, tables, task lists,
// slash commands (`/`), floating selection bar, and local image paste/drop.

import {
  type ReactNode,
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from 'react'
import { createPortal } from 'react-dom'
import { useEditor, useEditorState, EditorContent, type Editor } from '@tiptap/react'
import { Select } from '../components/Select'
import { EditorState, TextSelection } from '@tiptap/pm/state'
import { resumeEvent } from '../navigation/History'
import { CardNoteId } from './cardProgress'
import { ActionDialog } from '../components/ActionDialog'
import { IconDisclosure } from '../components/Icons'
import {
  BLOCK_FORMATS,
  activeBlockFormat,
  applyBlockFormat,
  blockFormatOf,
  type BlockFormatId
} from './blockFormats'
import StarterKit from '@tiptap/starter-kit'
import Placeholder from '@tiptap/extension-placeholder'
import TaskList from '@tiptap/extension-task-list'
import TaskItem from '@tiptap/extension-task-item'
import Highlight from '@tiptap/extension-highlight'
import Link from '@tiptap/extension-link'
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table'
import 'katex/dist/katex.min.css'
import 'highlight.js/styles/github.css'
import { CarrelUiNode, CsRefNode, MathBlockNode, MathInlineNode, NoteCodeBlockNode, NoteImageNode } from './editorNodes'
import { NoteTabExtension } from './tabIndent'
import {
  docToMarkdown,
  editorBlockPosition,
  editorSelectionToMarkdownOffset,
  looksLikeMarkdown,
  markdownToEditorHtml,
  type ProseNode
} from './markdownCodec'
import { saveBlobToNoteAsset } from './noteImageCache'
import { animateScrollTop } from '../lib/smoothScroll'
import type { SourceStatusInput } from './sourceStatus'
import type { RewriteTarget } from '../types'
import './wysiwyg.css'

export interface WysiwygSelection {
  from: number
  to: number
  text: string
  hasProtectedContent: boolean
}

export interface WysiwygHandle {
  focus: () => void
  getSelection: () => WysiwygSelection | null
  matchesTarget: (target: RewriteTarget) => boolean
  replaceRange: (target: RewriteTarget, markdownText: string) => boolean
  insertCsRef: (linkId: string, label: string) => void
  insertImageUrl: (url: string, alt?: string) => void
  insertTable: () => void
  insertMathBlock: () => void
  insertCodeBlock: () => void
  triggerSlash: () => void
  scrollToText: (snippet: string, offset?: number) => void
  restorePosition: (position: { scrollTop: number; scrollRatio?: number; selectionOffset?: number; preferSelection?: boolean }) => void
}

export interface NoteLinkCandidate {
  id: string
  title: string
}

interface SlashItem {
  id: string
  label: string
  hint: string
  keywords: string
  run: (editor: Editor) => void
}

interface WysiwygEditorProps {
  pageHeader?: ReactNode
  pageSources?: ReactNode
  formatHost?: HTMLElement | null
  noteId: string
  markdown: string
  placeholder?: string
  statusInput: SourceStatusInput
  noteCandidates?: NoteLinkCandidate[]
  onChangeMarkdown: (nextMarkdown: string) => void
  onOpenRef: (linkId: string) => void
  onLinkNote?: (targetNoteId: string) => Promise<{ linkId: string; label: string } | null>
  onRequestRewrite: (sel: WysiwygSelection) => void
  onRequestInsertSource: () => void
  onRequestPickImage: () => void
  onNotify: (msg: string, kind?: 'info' | 'error') => void
  onFocusChange?: (focused: boolean) => void
  onSelectionOffset?: (offset: number) => void
  onScroll?: (scrollTop: number, restoring?: boolean, forNoteId?: string, scrollRatio?: number) => void
  onUndo?: () => void
  onRedo?: () => void
}

interface SlashState {
  from: number
  to: number
  query: string
  x: number
  y: number
}

interface BubbleState {
  x: number
  y: number
  menuUp: boolean
  codeOnly: boolean
}

function PageFormats ({ editor }: { editor: Editor }) {
  const marks = useEditorState({
    editor,
    selector: ({ editor }) => ({ block: activeBlockFormat(editor), bold: editor.isActive('bold'), italic: editor.isActive('italic') })
  })
  return (
    <>
      <Select className="select" aria-label="段落格式" value={marks.block}
        onChange={event => applyBlockFormat(editor, event.target.value as BlockFormatId)}>
        {BLOCK_FORMATS.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
      </Select>
      <button type="button" title="加粗" aria-label="加粗" aria-pressed={marks.bold}
        onMouseDown={event => event.preventDefault()} onClick={() => editor.chain().focus().toggleBold().run()}>
        <strong>B</strong>
      </button>
      <button type="button" title="斜体" aria-label="斜体" aria-pressed={marks.italic}
        onMouseDown={event => event.preventDefault()} onClick={() => editor.chain().focus().toggleItalic().run()}>
        <em>I</em>
      </button>
    </>
  )
}

export const WysiwygEditor = forwardRef<WysiwygHandle, WysiwygEditorProps>(function WysiwygEditor (
  {
    pageHeader,
    pageSources,
    formatHost,
    noteId,
    markdown,
    placeholder = '直接开始写作，输入 / 插入块…',
    statusInput,
    noteCandidates = [],
    onChangeMarkdown,
    onOpenRef,
    onLinkNote,
    onRequestRewrite,
    onRequestInsertSource,
    onRequestPickImage,
    onNotify,
    onFocusChange,
    onSelectionOffset,
    onScroll,
    onUndo,
    onRedo
  },
  ref
) {
  const hostRef = useRef<HTMLDivElement>(null)
  const jumpFlash = useRef<Animation | null>(null)
  const restoreCleanupRef = useRef<(() => void) | null>(null)
  const restoringScrollRef = useRef<boolean>(false)
  const cancelRestore = useCallback(() => {
    restoreCleanupRef.current?.()
    restoreCleanupRef.current = null
    restoringScrollRef.current = false
  }, [])
  useEffect(() => () => {
    jumpFlash.current?.cancel()
    jumpFlash.current = null
  }, [noteId])
  const bubbleRef = useRef<HTMLDivElement>(null)
  const bubbleFormatRef = useRef<HTMLDivElement>(null)
  const lastNoteIdRef = useRef<string>(noteId)
  const lastEmittedRef = useRef<string>(markdown)
  const syncingRef = useRef<boolean>(false)
  const statusInputRef = useRef<SourceStatusInput>(statusInput)
  const onOpenRefLatest = useRef(onOpenRef)
  const onChangeLatest = useRef(onChangeMarkdown)
  const onNotifyLatest = useRef(onNotify)
  const onUndoLatest = useRef(onUndo)
  const onRedoLatest = useRef(onRedo)
  const onSelectionOffsetLatest = useRef(onSelectionOffset)
  const onScrollLatest = useRef(onScroll)

  statusInputRef.current = statusInput
  onOpenRefLatest.current = onOpenRef
  onChangeLatest.current = onChangeMarkdown
  onNotifyLatest.current = onNotify
  onUndoLatest.current = onUndo
  onRedoLatest.current = onRedo
  onSelectionOffsetLatest.current = onSelectionOffset
  onScrollLatest.current = onScroll

  useLayoutEffect(() => {
    const currentId = noteId
    return () => {
      const host = hostRef.current
      if (host && !restoringScrollRef.current && host.scrollHeight > host.clientHeight) {
        const max = Math.max(0, host.scrollHeight - host.clientHeight)
        onScrollLatest.current?.(host.scrollTop, false, currentId, max > 0 ? host.scrollTop / max : 0)
      }
      cancelRestore()
    }
  }, [noteId, cancelRestore])

  const [slash, setSlash] = useState<SlashState | null>(null)
  const [slashIndex, setSlashIndex] = useState(0)
  const [wiki, setWiki] = useState<SlashState | null>(null)
  const [wikiIndex, setWikiIndex] = useState(0)
  const [bubble, setBubble] = useState<BubbleState | null>(null)
  const [bubbleFormatOpen, setBubbleFormatOpen] = useState(false)
  const [activeFormat, setActiveFormat] = useState<BlockFormatId>('paragraph')
  const [linkDraft, setLinkDraft] = useState<{ url: string; error?: string } | null>(null)
  const [inTable, setInTable] = useState(false)
  const [convertUndo, setConvertUndo] = useState<string | null>(null)
  const [, setMetaTick] = useState(0)

  useEffect(() => {
    if (!convertUndo) return
    const timer = setTimeout(() => setConvertUndo(null), 10000)
    return () => clearTimeout(timer)
  }, [convertUndo])
  const onLinkNoteLatest = useRef(onLinkNote)
  onLinkNoteLatest.current = onLinkNote

  // Re-render CsRef node views when statusInput (links/anchors/files) updates
  useEffect(() => {
    setMetaTick((t) => t + 1)
  }, [statusInput])

  const uploadAndInsertImages = useCallback(async (ed: Editor, files: File[]) => {
    const imgs = files.filter((f) => /^image\/(png|jpeg|jpg|webp|gif)$/i.test(f.type))
    if (imgs.length === 0) return false
    for (const file of imgs) {
      try {
        const saved = await saveBlobToNoteAsset(file)
        if (saved) {
          ed.chain().focus().setImage({ src: saved.url, alt: file.name || '笔记图片' }).run()
        }
      } catch (err) {
        onNotifyLatest.current((err as Error).message || '保存图片失败', 'error')
      }
    }
    return true
  }, [])

  const slashItems = useMemo<SlashItem[]>(() => [
    ...BLOCK_FORMATS.map((item) => ({
      id: item.id,
      label: item.label,
      hint: item.hint,
      keywords: item.keywords,
      run: (ed: Editor) => { applyBlockFormat(ed, item.id) }
    })),
    {
      id: 'table', label: '表格', hint: '3 × 3', keywords: 'table 表格 对比',
      run: (ed) => ed.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()
    },
    {
      id: 'math', label: '数学公式', hint: 'KaTeX', keywords: 'math latex formula 公式 数学',
      run: (ed) => ed.chain().focus().insertContent({ type: 'mathBlock', attrs: { latex: '' } }).run()
    },
    {
      id: 'image', label: '本地图片', hint: '选择图片', keywords: 'image img pic 图片 截图',
      run: () => onRequestPickImage()
    },
    {
      id: 'source', label: '插入课件来源', hint: 'csref', keywords: 'source ref csref 来源 引用 课件',
      run: () => onRequestInsertSource()
    },
    {
      id: 'wikilink', label: '关联笔记（互链）', hint: '[[', keywords: 'note link wikilink 笔记 互链 双链',
      run: (ed) => ed.chain().focus().insertContent('[[').run()
    },
    {
      id: 'hr', label: '分割线', hint: '---', keywords: 'hr divider line 分割线',
      run: (ed) => ed.chain().focus().setHorizontalRule().run()
    }
  ], [onRequestInsertSource, onRequestPickImage])

  const filteredSlash = useMemo(() => {
    if (!slash) return []
    const q = slash.query.trim().toLowerCase()
    const available = slashItems.filter(item => showRelationEntries || item.id !== 'wikilink')
    if (!q) return available
    return available.filter(
      (item) => item.label.toLowerCase().includes(q) || item.keywords.toLowerCase().includes(q)
    )
  }, [slash, slashItems])

  const filteredWiki = useMemo(() => {
    if (!wiki) return []
    const q = wiki.query.trim().toLowerCase()
    const list = noteCandidates.filter((n) => n.id !== noteId)
    if (!q) return list.slice(0, 10)
    return list.filter((n) => n.title.toLowerCase().includes(q)).slice(0, 10)
  }, [wiki, noteCandidates, noteId])

  const slashRef = useRef<{ state: SlashState | null; items: SlashItem[]; index: number }>({
    state: null,
    items: [],
    index: 0
  })
  slashRef.current = { state: slash, items: filteredSlash, index: slashIndex }

  const wikiRef = useRef<{ state: SlashState | null; items: NoteLinkCandidate[]; index: number }>({
    state: null,
    items: [],
    index: 0
  })
  wikiRef.current = { state: wiki, items: filteredWiki, index: wikiIndex }

  const executeWikiItem = useCallback(async (ed: Editor, candidate: NoteLinkCandidate) => {
    const st = wikiRef.current.state
    setWiki(null)
    try {
      const created = await onLinkNoteLatest.current?.(candidate.id)
      if (!created) return
      const chain = ed.chain().focus()
      if (st) chain.deleteRange({ from: st.from, to: st.to })
      chain.insertContent({ type: 'csref', attrs: { linkId: created.linkId, label: created.label } }).run()
    } catch (err) {
      onNotifyLatest.current((err as Error).message || '建立笔记互链失败', 'error')
    }
  }, [])

  const updateOverlays = useCallback((ed: Editor) => {
    const host = hostRef.current
    if (!host) return
    const { state, view } = ed
    const { selection } = state
    setInTable(ed.isActive('table'))
    setActiveFormat(activeBlockFormat(ed))

    // 1. Slash command & `[[` note interlink detection
    if (selection.empty) {
      setBubble(null)
      setBubbleFormatOpen(false)
      const $from = selection.$from
      if ($from.parent.isTextblock && $from.parent.type.name !== 'codeBlock') {
        const textBefore = $from.parent.textBetween(0, $from.parentOffset, undefined, '\ufffc')
        const wikiMatch = textBefore.match(/\[\[([^\[\]\n]{0,24})$/)
        if (showRelationEntries && wikiMatch) {
          const triggerLen = wikiMatch[1].length + 2
          const from = selection.from - triggerLen
          const to = selection.from
          const coords = view.coordsAtPos(selection.from)
          const rect = host.getBoundingClientRect()
          const x = Math.max(8, Math.min(coords.left - rect.left, Math.max(8, rect.width - 244)))
          const y = coords.bottom - rect.top + host.scrollTop + 6
          setSlash(null)
          setWiki({ from, to, query: wikiMatch[1], x, y })
          setWikiIndex(0)
          return
        }
        const match = textBefore.match(/(?:^|\s)\/([^\s/]{0,20})$/)
        if (match) {
          const slashLen = match[1].length + 1
          const from = selection.from - slashLen
          const to = selection.from
          const coords = view.coordsAtPos(selection.from)
          const rect = host.getBoundingClientRect()
          const x = Math.max(8, Math.min(coords.left - rect.left, Math.max(8, rect.width - 244)))
          const y = coords.bottom - rect.top + host.scrollTop + 6
          setWiki(null)
          setSlash({ from, to, query: match[1], x, y })
          setSlashIndex(0)
          return
        }
      }
      setSlash(null)
      setWiki(null)
      return
    }

    // 2. Bubble toolbar detection for non-empty text selections
    setSlash(null)
    setWiki(null)
    const codeOnly = ed.isActive('codeBlock')
    const text = state.doc.textBetween(selection.from, selection.to, ' ').trim()
    if (!text) {
      setBubble(null)
      setBubbleFormatOpen(false)
      return
    }
    const startCoords = view.coordsAtPos(selection.from)
    const endCoords = view.coordsAtPos(selection.to)
    const rect = host.getBoundingClientRect()
    const availableW = Math.max(120, host.clientWidth - 16)
    const estW = Math.min(Math.max(bubbleRef.current?.offsetWidth || (codeOnly ? 196 : 376), codeOnly ? 196 : 0), availableW)
    const midX = (startCoords.left + endCoords.right) / 2 - rect.left
    const x = Math.max(8, Math.min(midX - estW / 2, host.clientWidth - estW - 8))
    const relTop = Math.min(startCoords.top, endCoords.top) - rect.top
    const relBottom = Math.max(startCoords.bottom, endCoords.bottom) - rect.top
    // Flip below the selection when near the top of the viewport so we never cover line 1
    const y = relTop >= 46
      ? relTop + host.scrollTop - 42
      : relBottom + host.scrollTop + 8
    const bubbleRelY = y - host.scrollTop
    const menuUp = host.clientHeight - bubbleRelY < 290 && bubbleRelY > 250
    setBubble({ x, y, menuUp, codeOnly })
  }, [])

  const executeSlashItem = useCallback((ed: Editor, item: SlashItem) => {
    const st = slashRef.current.state
    if (st) {
      ed.chain().focus().deleteRange({ from: st.from, to: st.to }).run()
    }
    setSlash(null)
    item.run(ed)
  }, [])

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3, 4, 5, 6] },
        codeBlock: false,
        link: false,
        dropcursor: { color: 'var(--brand-primary)', width: 2 }
      }),
      NoteCodeBlockNode,
      Link.configure({
        openOnClick: false,
        autolink: true,
        HTMLAttributes: { class: 'wysiwyg-link' }
      }),
      Highlight.configure({ multicolor: false }),
      Placeholder.configure({ placeholder }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Table.configure({ resizable: false }),
      TableRow,
      TableHeader,
      TableCell,
      CsRefNode.configure({
        onOpenRef: (id) => onOpenRefLatest.current(id),
        getStatusInput: () => statusInputRef.current
      }),
      MathInlineNode,
      MathBlockNode,
      CarrelUiNode.configure({
        onOpenRef: (id) => onOpenRefLatest.current(id),
        getStatusInput: () => statusInputRef.current,
        onCardConverted: (title) => setConvertUndo(title)
      }),
      NoteImageNode.configure({ onOpenRef: id => onOpenRefLatest.current(id) }),
      NoteTabExtension
    ],
    content: markdownToEditorHtml(markdown),
    editorProps: {
      attributes: {
        class: 'wysiwyg-prose',
        spellcheck: 'false'
      },
      handleDOMEvents: {
        // Clear any selection outside the editor so the browser anchors the new caret/drag cleanly.
        mousedown: (view, event) => {
          if (event.button !== 0) return false
          if (event.target instanceof Element && event.target.closest('[contenteditable="false"], button, input, textarea, select, a')) {
            return false
          }
          const domSel = window.getSelection()
          const outsideSelection = Boolean(
            domSel && domSel.rangeCount > 0 && (!domSel.anchorNode || !view.dom.contains(domSel.anchorNode))
          )
          if (outsideSelection) domSel?.removeAllRanges()
          return false
        }
      },
      handleKeyDown: (view, event) => {
        const curWiki = wikiRef.current
        if (curWiki.state && curWiki.items.length > 0) {
          if (event.key === 'ArrowDown') {
            event.preventDefault()
            setWikiIndex((i) => (i + 1) % curWiki.items.length)
            return true
          }
          if (event.key === 'ArrowUp') {
            event.preventDefault()
            setWikiIndex((i) => (i - 1 + curWiki.items.length) % curWiki.items.length)
            return true
          }
          if (event.key === 'Enter' || event.key === 'Tab') {
            event.preventDefault()
            const item = curWiki.items[curWiki.index] ?? curWiki.items[0]
            if (item && editor) void executeWikiItem(editor, item)
            return true
          }
          if (event.key === 'Escape') {
            event.preventDefault()
            setWiki(null)
            return true
          }
        }
        const cur = slashRef.current
        if (cur.state && cur.items.length > 0) {
          if (event.key === 'ArrowDown') {
            event.preventDefault()
            setSlashIndex((i) => (i + 1) % cur.items.length)
            return true
          }
          if (event.key === 'ArrowUp') {
            event.preventDefault()
            setSlashIndex((i) => (i - 1 + cur.items.length) % cur.items.length)
            return true
          }
          if (event.key === 'Enter' || event.key === 'Tab') {
            event.preventDefault()
            const item = cur.items[cur.index] ?? cur.items[0]
            if (item && editor) executeSlashItem(editor, item)
            return true
          }
          if (event.key === 'Escape') {
            event.preventDefault()
            setSlash(null)
            return true
          }
        }
        // Let TipTap handle its native history undo/redo first; fall back to store undo if needed
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
          if (!event.shiftKey && onUndoLatest.current && editor && !editor.can().undo()) {
            event.preventDefault()
            onUndoLatest.current()
            return true
          }
          if (event.shiftKey && onRedoLatest.current && editor && !editor.can().redo()) {
            event.preventDefault()
            onRedoLatest.current()
            return true
          }
        }
        void view
        return false
      },
      handlePaste: (view, event): boolean => {
        const files = Array.from(event.clipboardData?.files ?? [])
        if (files.some((f) => f.type.startsWith('image/'))) {
          event.preventDefault()
          if (editor) void uploadAndInsertImages(editor, files)
          return true
        }
        const text = event.clipboardData?.getData('text/plain') ?? ''
        if (editor && !view.state.selection.$from.parent.type.spec.code &&
          !event.clipboardData?.getData('text/html') && looksLikeMarkdown(text)) {
          const template = document.createElement('template')
          template.innerHTML = markdownToEditorHtml(text).trim()
          const first = template.content.firstElementChild
          const inline = template.content.childElementCount === 1 && first?.tagName === 'P'
          return editor.commands.insertContent(inline ? first.innerHTML : template.innerHTML)
        }
        return false
      },
      handleDrop: (_view, event) => {
        const files = Array.from(event.dataTransfer?.files ?? [])
        if (files.some((f) => f.type.startsWith('image/'))) {
          event.preventDefault()
          if (editor) void uploadAndInsertImages(editor, files)
          return true
        }
        return false
      }
    },
    onUpdate: ({ editor: ed }) => {
      if (syncingRef.current || ed.isDestroyed) return
      setConvertUndo(null)
      const json = ed.getJSON() as ProseNode
      const nextMd = docToMarkdown(json)
      if (nextMd !== lastEmittedRef.current) {
        lastEmittedRef.current = nextMd
        onChangeLatest.current(nextMd)
      }
      const offset = editorSelectionToMarkdownOffset(json, ed.state.selection.$from.index(0), nextMd)
      onSelectionOffsetLatest.current?.(offset)
      updateOverlays(ed)
    },
    onSelectionUpdate: ({ editor: ed }) => {
      if (syncingRef.current || ed.isDestroyed) return
      const offset = editorSelectionToMarkdownOffset(
        ed.getJSON() as ProseNode,
        ed.state.selection.$from.index(0),
        lastEmittedRef.current
      )
      onSelectionOffsetLatest.current?.(offset)
      updateOverlays(ed)
    },
    onFocus: ({ editor: ed }) => {
      onFocusChange?.(true)
      if (!syncingRef.current && !ed.isDestroyed) {
        const offset = editorSelectionToMarkdownOffset(
          ed.getJSON() as ProseNode,
          ed.state.selection.$from.index(0),
          lastEmittedRef.current
        )
        onSelectionOffsetLatest.current?.(offset)
      }
    },
    onBlur: () => {
      onFocusChange?.(false)
      // Delay hiding overlays slightly so button clicks inside bubble/slash complete
      setTimeout(() => {
        if (!hostRef.current?.contains(document.activeElement)) {
          setBubble(null)
          setBubbleFormatOpen(false)
          setSlash(null)
          setWiki(null)
        }
      }, 140)
    }
  }, [])

  // Switch note cleanly or sync external mutations without tearing down the TipTap instance
  useEffect(() => {
    if (!editor || editor.isDestroyed) return
    const switchedNote = lastNoteIdRef.current !== noteId
    if (!switchedNote && markdown === lastEmittedRef.current) return

    syncingRef.current = true
    try {
      lastNoteIdRef.current = noteId
      lastEmittedRef.current = markdown
      editor.commands.setContent(markdownToEditorHtml(markdown), { emitUpdate: false })
      // External changes have their own per-note checkpoints. Native undo of
      // setContent would replace the whole document and revive removed chips.
      editor.view.updateState(EditorState.create({
        doc: editor.state.doc,
        plugins: editor.state.plugins
      }))
      if (switchedNote) {
        setLinkDraft(null)
        setSlash(null)
        setWiki(null)
        setBubble(null)
        setBubbleFormatOpen(false)
        setActiveFormat('paragraph')
        setInTable(false)
        setConvertUndo(null)
      }
    } finally {
      syncingRef.current = false
    }
  }, [editor, noteId, markdown])

  useEffect(() => {
    if (!bubbleFormatOpen) return
    const onDown = (event: MouseEvent) => {
      if (bubbleFormatRef.current?.contains(event.target as Node)) return
      setBubbleFormatOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setBubbleFormatOpen(false)
      }
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [bubbleFormatOpen])

  const selectBlockFormat = useCallback((format: BlockFormatId) => {
    if (!editor || editor.isDestroyed) return
    applyBlockFormat(editor, format)
    setBubbleFormatOpen(false)
    updateOverlays(editor)
  }, [editor, updateOverlays])

  const readRange = useCallback((from: number, to: number): WysiwygSelection | null => {
    if (!editor || editor.isDestroyed || from < 0 || from >= to || to > editor.state.doc.content.size) return null
    let hasProtectedContent = false
    editor.state.doc.nodesBetween(from, to, (node) => {
      if (node.isAtom && !node.isText && node.type.name !== 'hardBreak') hasProtectedContent = true
    })
    const text = editor.state.doc.textBetween(from, to, '\n')
    if (!text.trim()) return null
    return { from, to, text, hasProtectedContent }
  }, [editor])

  const readSelection = useCallback(() => {
    if (!editor) return null
    const { from, to } = editor.state.selection
    return readRange(from, to)
  }, [editor, readRange])

  const matchesTarget = useCallback((target: RewriteTarget) => {
    if (target.mode !== 'wysiwyg' || target.noteId !== lastNoteIdRef.current ||
        target.bodySnapshot !== lastEmittedRef.current) return false
    const range = readRange(target.start, target.end)
    return !!range && !range.hasProtectedContent && range.text === target.original
  }, [readRange])

  useImperativeHandle(ref, () => ({
    focus: () => {
      if (!editor || editor.isDestroyed) return
      editor.view.focus()
    },
    getSelection: readSelection,
    matchesTarget,
    replaceRange: (target, markdownText) => {
      if (!editor || !matchesTarget(target) || !markdownText.trim()) return false
      const { start: from, end: to } = target
      const doc = editor.state.doc
      const html = markdownToEditorHtml(markdownText)
      // A single paragraph replacing part of a line must not split that line.
      const fragment = document.createElement('template')
      fragment.innerHTML = html.trim()
      const first = fragment.content.firstElementChild
      const inline = doc.resolve(from).sameParent(doc.resolve(to)) &&
        fragment.content.childNodes.length === 1 && first?.tagName === 'P'
      const content = inline ? first.innerHTML : html
      return !!content.trim() && editor.chain().focus().insertContentAt({ from, to }, content).run()
    },
    insertCsRef: (linkId, label) => {
      editor?.chain().focus().insertContent({ type: 'csref', attrs: { linkId, label } }).run()
    },
    insertImageUrl: (url, alt = '笔记图片') => {
      editor?.chain().focus().setImage({ src: url, alt }).run()
    },
    insertTable: () => {
      editor?.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()
    },
    insertMathBlock: () => {
      editor?.chain().focus().insertContent({ type: 'mathBlock', attrs: { latex: '' } }).run()
    },
    insertCodeBlock: () => {
      if (!editor) return
      applyBlockFormat(editor, 'codeBlock')
      updateOverlays(editor)
    },
    triggerSlash: () => {
      if (!editor) return
      const { selection } = editor.state
      if (!selection.empty) {
        editor.chain().focus().setTextSelection(selection.to).run()
      }
      const { $from } = editor.state.selection
      const textBefore = $from.parent.isTextblock
        ? $from.parent.textBetween(0, $from.parentOffset, undefined, '\ufffc')
        : ''
      const needsSpace = textBefore.length > 0 && !/\s$/.test(textBefore)
      editor.chain().focus().insertContent(needsSpace ? ' /' : '/').run()
    },
    scrollToText: (snippet: string, offset?: number) => {
      cancelRestore()
      const host = hostRef.current
      if (!host || !editor || editor.isDestroyed || !snippet.trim()) return
      const pos = offset === undefined ? undefined : editorBlockPosition(editor.state.doc, lastEmittedRef.current, offset)
      let hit = pos === undefined ? null : editor.view.nodeDOM(pos)
      if (!(hit instanceof Element)) {
        const template = document.createElement('template')
        template.innerHTML = markdownToEditorHtml(snippet)
        const needle = (template.content.textContent || '').trim().split('\n')[0].slice(0, 32)
        const refId = template.content.querySelector('[data-csref]')?.getAttribute('data-csref')
        const blocks = Array.from(host.querySelectorAll('.wysiwyg-prose > *'))
        hit = (refId && blocks.find(el => el.querySelector(`[data-ref="${CSS.escape(refId)}"]`))) ||
          (needle && blocks.find(el => el.textContent?.includes(needle))) || null
      }
      if (!(hit instanceof Element)) return
      jumpFlash.current?.cancel()
      hit.scrollIntoView({ block: 'center', behavior: 'smooth' })
      // Animating without mutating class/style keeps ProseMirror from reparsing the target.
      const target = hit.querySelector('.wysiwyg-image-figure') ?? hit
      const rootStyle = getComputedStyle(document.documentElement)
      const flashBg = rootStyle.getPropertyValue('--evidence-hover').trim() || '#d6e8e0'
      const flashRing = rootStyle.getPropertyValue('--accent-gold').trim() || '#61927e'
      const highlight = { backgroundColor: flashBg, boxShadow: `0 0 0 3px ${flashRing}` }
      // Hold the highlight while smooth scrolling brings a distant block into view.
      jumpFlash.current = target.animate([highlight, { ...highlight, offset: 0.45 }, {}], 1500)
    },
    restorePosition: ({ scrollTop, scrollRatio, selectionOffset, preferSelection }) => {
      cancelRestore()
      const host = hostRef.current
      if (!host || !editor || editor.isDestroyed) return

      const resolveBlockPos = (offset: number): number | undefined => {
        const doc = editor.state.doc
        const direct = editorBlockPosition(doc, lastEmittedRef.current, offset)
        if (direct !== undefined) return direct
        if (offset > 0 && doc.childCount > 0) {
          let pos = 0
          for (let i = 0; i < doc.childCount - 1; i++) pos += doc.child(i).nodeSize
          return pos
        }
        return undefined
      }

      // Restore ProseMirror caret quietly without focusing or jumping scroll.
      if (selectionOffset !== undefined && selectionOffset > 0) {
        const pos = resolveBlockPos(selectionOffset)
        if (pos !== undefined) {
          syncingRef.current = true
          try {
            const doc = editor.state.doc
            const inside = Math.min(pos + 1, doc.content.size)
            const selection = TextSelection.near(doc.resolve(inside))
            editor.view.dispatch(editor.state.tr.setSelection(selection))
          } catch {
            // Keep existing selection when an atom block cannot take a text caret.
          } finally {
            syncingRef.current = false
          }
        }
      }

      const targetTop = Math.max(0, Math.round(scrollTop))
      const hasRatio = typeof scrollRatio === 'number' && Number.isFinite(scrollRatio) && scrollRatio > 0
      if (!preferSelection && targetTop <= 0 && !hasRatio) {
        host.scrollTop = 0
        return
      }

      let active = true
      let rafId = 0
      let animCancel: (() => void) | null = null
      let animStarted = false
      const start = performance.now()
      restoringScrollRef.current = true

      const stop = () => {
        if (!active) return
        active = false
        restoringScrollRef.current = false
        window.cancelAnimationFrame(rafId)
        window.clearTimeout(timerId)
        animCancel?.()
        animCancel = null
        resize?.disconnect()
        host.removeEventListener('wheel', stop)
        host.removeEventListener('pointerdown', stop)
        host.removeEventListener('touchstart', stop)
        host.removeEventListener('keydown', stop)
        window.removeEventListener(resumeEvent, stop)
        if (restoreCleanupRef.current === stop) restoreCleanupRef.current = null
      }
      restoreCleanupRef.current = stop

      const computeTarget = (maxScroll: number): number => {
        if (hasRatio && maxScroll > 0) {
          const ratioTop = Math.round(scrollRatio! * maxScroll)
          if (targetTop <= 0 || Math.abs(targetTop - ratioTop) > Math.max(120, host.clientHeight * 0.35)) {
            return Math.min(ratioTop, maxScroll)
          }
        }
        return Math.min(targetTop, maxScroll)
      }

      const launchGlide = (destination: number, emitAfter = false) => {
        if (!active || animStarted) return
        animStarted = true
        resize?.disconnect()
        animCancel = animateScrollTop(host, destination, {
          mode: 'restore',
          onDone: () => {
            const landed = host.scrollTop
            const max = Math.max(0, host.scrollHeight - host.clientHeight)
            stop()
            if (emitAfter) onScrollLatest.current?.(landed, false, undefined, max > 0 ? landed / max : 0)
          },
          onCancel: () => {
            stop()
          }
        })
      }

      const apply = () => {
        if (!active || animStarted || editor.isDestroyed) return
        if (preferSelection && selectionOffset !== undefined && selectionOffset > 0) {
          const pos = resolveBlockPos(selectionOffset)
          const hit = pos === undefined ? null : editor.view.nodeDOM(pos)
          if (hit instanceof Element && hit.getBoundingClientRect().height > 0) {
            const hostRect = host.getBoundingClientRect()
            const hitRect = hit.getBoundingClientRect()
            const centered = hitRect.top - hostRect.top + host.scrollTop - (host.clientHeight - hitRect.height) / 2
            launchGlide(centered, true)
            return
          }
        } else {
          const maxScroll = Math.max(0, host.scrollHeight - host.clientHeight)
          const nextTop = computeTarget(maxScroll)
          const elapsed = performance.now() - start
          if (maxScroll > 0 && (maxScroll >= nextTop - 2 || elapsed >= 180)) {
            launchGlide(nextTop)
            return
          } else if (elapsed >= 320) {
            launchGlide(nextTop)
            return
          }
        }
        if (performance.now() - start > 1000) {
          stop()
          return
        }
        rafId = window.requestAnimationFrame(apply)
      }

      const prose = host.querySelector('.wysiwyg-prose')
      const resize = typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            if (!animStarted) apply()
          })
        : null
      if (resize) {
        resize.observe(host)
        if (prose) resize.observe(prose)
      }
      host.addEventListener('wheel', stop, { passive: true })
      host.addEventListener('pointerdown', stop, { passive: true })
      host.addEventListener('touchstart', stop, { passive: true })
      host.addEventListener('keydown', stop)
      window.addEventListener(resumeEvent, stop)
      const timerId = window.setTimeout(stop, 1300)
      apply()
    }
  }), [editor, readSelection, matchesTarget, updateOverlays, cancelRestore])

  const closeLink = () => {
    setLinkDraft(null)
    editor?.commands.focus()
  }

  const applyLink = () => {
    if (!editor || !linkDraft) return
    const href = linkDraft.url.trim()
    if (!href) {
      setLinkDraft({ url: '', error: '请输入链接地址，或取消编辑。' })
      return
    }
    if (!editor.chain().setLink({ href }).run()) {
      setLinkDraft({ url: href, error: '无法添加此链接，请检查地址和协议。' })
      return
    }
    closeLink()
  }

  const focusBottomCanvas = (event: React.MouseEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !editor || editor.isDestroyed) return
    const target = event.target
    const isCanvas = target === hostRef.current ||
      (target instanceof HTMLElement && (
        target.classList.contains('note-paper-sheet') ||
        target.firstElementChild === editor.view.dom
      ))
    if (!isCanvas) return
    const editorRect = editor.view.dom.getBoundingClientRect()
    // Ignore clicks above the editor body (e.g. top paper padding near the title).
    if (event.clientY < editorRect.top) return
    event.preventDefault()
    const domSel = window.getSelection()
    if (domSel && domSel.rangeCount > 0 && (!domSel.anchorNode || !editor.view.dom.contains(domSel.anchorNode))) {
      domSel.removeAllRanges()
    }
    // Clicks in the left/right margin beside content place the caret on that line
    // instead of jumping to the end of the document.
    if (event.clientY <= editorRect.bottom) {
      const clampedX = Math.min(Math.max(event.clientX, editorRect.left + 4), Math.max(editorRect.left + 4, editorRect.right - 4))
      const hit = editor.view.posAtCoords({ left: clampedX, top: event.clientY })
      if (hit) {
        editor.commands.setTextSelection(hit.pos)
        editor.view.focus()
      }
      return
    }
    const doc = editor.state.doc
    const last = doc.lastChild
    if (last && last.type.name !== 'paragraph') {
      const end = doc.content.size
      editor.chain().insertContentAt(end, { type: 'paragraph' }).focus('end').run()
    } else {
      editor.commands.setTextSelection(doc.content.size)
      editor.view.focus()
    }
  }

  const tableBar = inTable && editor ? (
    <div className="wysiwyg-table-bar" role="toolbar" aria-label="表格操作">
      <button type="button" onClick={() => editor.chain().focus().addRowAfter().run()}>+ 加一行</button>
      <button type="button" onClick={() => editor.chain().focus().addColumnAfter().run()}>+ 加一列</button>
      <button type="button" onClick={() => editor.chain().focus().deleteRow().run()}>删行</button>
      <button type="button" onClick={() => editor.chain().focus().deleteColumn().run()}>删列</button>
      <button type="button" className="is-danger" onClick={() => editor.chain().focus().deleteTable().run()}>删表</button>
    </div>
  ) : null

  const convertUndoBar = convertUndo && editor ? (
    <div className="wysiwyg-convert-undo" role="status" aria-live="polite">
      <span>已将「{convertUndo}」转为正文</span>
      <button
        type="button"
        className="wysiwyg-convert-undo-btn"
        onClick={() => {
          editor.chain().focus().undo().run()
          setConvertUndo(null)
        }}
      >
        撤回
      </button>
      <button
        type="button"
        className="wysiwyg-convert-undo-close"
        aria-label="关闭提示"
        onClick={() => setConvertUndo(null)}
      >
        ×
      </button>
    </div>
  ) : null

  return (
    <div
      ref={hostRef}
      className="wysiwyg-host"
      onMouseDown={focusBottomCanvas}
      onScroll={(e) => {
        const el = e.currentTarget
        const max = Math.max(0, el.scrollHeight - el.clientHeight)
        onScrollLatest.current?.(el.scrollTop, restoringScrollRef.current, undefined, max > 0 ? el.scrollTop / max : 0)
      }}
    >
      {formatHost && editor && createPortal(<PageFormats editor={editor} />, formatHost)}
      {pageHeader ? (
        <div className="note-paper-sheet">
          {pageHeader}
          {tableBar}
          {convertUndoBar}
          <CardNoteId.Provider value={noteId}>
            <EditorContent editor={editor} className="note-editor-content" />
          </CardNoteId.Provider>
        </div>
      ) : (
        <>
          {tableBar}
          {convertUndoBar}
          <CardNoteId.Provider value={noteId}>
            <EditorContent editor={editor} />
          </CardNoteId.Provider>
        </>
      )}
      {pageSources}

      {linkDraft && editor && (
        <ActionDialog
          title={editor.isActive('link') ? '编辑链接' : '添加链接'}
          action="应用"
          onConfirm={applyLink}
          onClose={closeLink}
          extraAction={editor.isActive('link') && (
            <button type="button" className="btn btn-ghost action-extra" onClick={() => {
              editor.commands.unsetLink()
              closeLink()
            }}>移除链接</button>
          )}
        >
          <label className="field">
            <span>链接地址</span>
            <input
              data-dialog-input value={linkDraft.url} placeholder="https://…" spellCheck={false}
              aria-invalid={!!linkDraft.error} onChange={(event) => setLinkDraft({ url: event.target.value })}
            />
          </label>
          {linkDraft.error && <p role="alert" className="msg-error">{linkDraft.error}</p>}
        </ActionDialog>
      )}
      {bubble && editor && !linkDraft ? (
        <div
          ref={bubbleRef}
          className="wysiwyg-bubble"
          role="toolbar"
          aria-label="选中格式"
          style={{ left: bubble.x, top: bubble.y }}
          onMouseDown={(e) => e.preventDefault()}
        >
          <div className="wysiwyg-bubble-format" ref={bubbleFormatRef}>
            <button
              type="button"
              className={`wysiwyg-bubble-format-btn${bubbleFormatOpen ? ' is-open' : ''}`}
              title="切换段落格式"
              aria-haspopup="menu"
              aria-expanded={bubbleFormatOpen}
              onClick={() => setBubbleFormatOpen((open) => !open)}
            >
              <span>{blockFormatOf(activeFormat).shortLabel}</span>
              <IconDisclosure size={10} expanded={bubbleFormatOpen} />
            </button>
            {bubbleFormatOpen ? (
              <div
                className={`wysiwyg-bubble-menu${bubble.menuUp ? ' is-up' : ''}`}
                role="menu"
                aria-label="段落格式"
              >
                {BLOCK_FORMATS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={activeFormat === item.id}
                    className={`note-format-item${activeFormat === item.id ? ' is-active' : ''}`}
                    onClick={() => selectBlockFormat(item.id)}
                  >
                    <span className="note-format-label">{item.label}</span>
                    <span className="note-format-hint">{item.hint}</span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          {!bubble.codeOnly ? (
            <>
              <span className="wysiwyg-bubble-sep" />
              <button
                type="button"
                className={editor.isActive('bold') ? 'is-active' : ''}
                title="加粗"
                onClick={() => editor.chain().focus().toggleBold().run()}
              >
                <strong>B</strong>
              </button>
              <button
                type="button"
                className={editor.isActive('italic') ? 'is-active' : ''}
                title="斜体"
                onClick={() => editor.chain().focus().toggleItalic().run()}
              >
                <em>I</em>
              </button>
              <button
                type="button"
                className={editor.isActive('strike') ? 'is-active' : ''}
                title="删除线"
                onClick={() => editor.chain().focus().toggleStrike().run()}
              >
                <s>S</s>
              </button>
              <button
                type="button"
                className={editor.isActive('highlight') ? 'is-active' : ''}
                title="高亮"
                onClick={() => editor.chain().focus().toggleHighlight().run()}
              >
                高亮
              </button>
              <button
                type="button"
                className={editor.isActive('code') ? 'is-active' : ''}
                title="行内代码"
                onClick={() => editor.chain().focus().toggleCode().run()}
              >
                {'</>'}
              </button>
              <button
                type="button"
                className={editor.isActive('link') ? 'is-active' : ''}
                title="链接"
                aria-haspopup="dialog"
                onClick={() => {
                  setBubbleFormatOpen(false)
                  setLinkDraft({ url: String(editor.getAttributes('link').href ?? '') })
                }}
              >
                链接
              </button>
              <button
                type="button"
                title="转为行内公式"
                onClick={() => {
                  const sel = readSelection()
                  if (!sel) return
                  editor.chain().focus().insertContentAt({ from: sel.from, to: sel.to }, {
                    type: 'mathInline',
                    attrs: { latex: sel.text.replace(/^\$+|\$+$/g, '').trim() }
                  }).run()
                }}
              >
                fx
              </button>
            </>
          ) : null}
          <span className="wysiwyg-bubble-sep" />
          <button
            type="button"
            className="is-ai"
            title="调用 AI 局部改写选中片段"
            onClick={() => {
              setBubbleFormatOpen(false)
              const sel = readSelection()
              if (sel) onRequestRewrite(sel)
            }}
          >
            AI 整理
          </button>
        </div>
      ) : null}

      {slash && filteredSlash.length > 0 && editor ? (
        <div
          className="wysiwyg-slash"
          role="listbox"
          aria-label="插入内容块"
          style={{ left: slash.x, top: slash.y }}
          onMouseDown={(e) => e.preventDefault()}
        >
          {filteredSlash.map((item, idx) => (
            <button
              key={item.id}
              type="button"
              role="option"
              aria-selected={idx === slashIndex}
              className={`wysiwyg-slash-item${idx === slashIndex ? ' is-active' : ''}`}
              onMouseEnter={() => setSlashIndex(idx)}
              onClick={() => executeSlashItem(editor, item)}
            >
              <span className="wysiwyg-slash-label">{item.label}</span>
              <span className="wysiwyg-slash-hint">{item.hint}</span>
            </button>
          ))}
        </div>
      ) : null}

      {wiki && editor ? (
        <div
          className="wysiwyg-slash"
          role="listbox"
          aria-label="选择关联笔记"
          style={{ left: wiki.x, top: wiki.y }}
          onMouseDown={(e) => e.preventDefault()}
        >
          {filteredWiki.length === 0 ? (
            <div className="wysiwyg-slash-item"><span className="wysiwyg-slash-hint">没有匹配的其他笔记</span></div>
          ) : (
            filteredWiki.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={idx === wikiIndex}
                className={`wysiwyg-slash-item${idx === wikiIndex ? ' is-active' : ''}`}
                onMouseEnter={() => setWikiIndex(idx)}
                onClick={() => void executeWikiItem(editor, item)}
              >
                <span className="wysiwyg-slash-label">{item.title || '未命名笔记'}</span>
                <span className="wysiwyg-slash-hint">互链</span>
              </button>
            ))
          )}
        </div>
      ) : null}
    </div>
  )
})
