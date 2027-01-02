// Custom TipTap atomic nodes for Carrel:
// 1. CsRefNode      — `[label](csref:id)` interactive warm-ochre source chip
// 2. MathInlineNode — `$latex$` live KaTeX inline formula with inline editor
// 3. MathBlockNode  — `$$latex$$` live KaTeX display formula with inline editor
// 4. NoteImageNode  — `![alt](note-asset:id)` local-first image resolved from userData/note-assets
// 5. CarrelUiNode   — `carrel-ui` interactive card with plain-text editor
// 6. NoteCodeBlockNode — fenced code block with language selector, copy button, and live highlight.js decorations

import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '../store'
import { AnnotationSource, AnnotationSources } from './AnnotationSource'
import { IconClose, IconSource, IconTrash } from '../components/Icons'
import { Node, mergeAttributes, nodeInputRule } from '@tiptap/core'
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react'
import CodeBlock from '@tiptap/extension-code-block'
import Image from '@tiptap/extension-image'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import katex from 'katex'
import { CODE_LANGUAGES, canonicalCodeLanguage, highlightCodeSpans } from '../lib/highlight'
import { resolveNoteImageUrl } from './noteImageCache'
import type { SourceStatusInput } from './sourceStatus'
import { sourceStatus } from './sourceStatus'
import { IntelligentUiWidget } from '../components/chat/IntelligentUiWidgets'
import { intelligentUiToMarkdown, parseIntelligentUiBlock } from '../lib/intelligentUi'
import { CARD_TYPE_LABEL, cardToPlainText, isNoteCard, plainTextToCard } from '../lib/cardPlainText'
import { CardNoteId, useNoteCardProgress } from './cardProgress'
import { renderNoteMarkdown } from '../lib/markdownDoc'
import { markdownToEditorHtml } from './markdownCodec'
import '../components/chat/intelligentUi.css'

// ─── 1. CsRefNode (Atomic Source Chip) ────────────────────────────────────

export interface CsRefOptions {
  onOpenRef: (linkId: string) => void
  getStatusInput: () => SourceStatusInput
}

function CsRefView ({ node, extension, deleteNode, selected }: NodeViewProps) {
  const linkId = String(node.attrs.linkId ?? '')
  const fallbackLabel = String(node.attrs.label ?? '来源')
  const opts = extension.options as CsRefOptions
  const statusInput = opts.getStatusInput()
  const view = sourceStatus(linkId, statusInput)
  const liveSessionTitle = useStore((s) =>
    view.resource?.kind === 'conversation'
      ? s.sessions.find((session) => session.id === view.resource?.sourceId)?.title
      : undefined
  )
  const liveConversationLabel = liveSessionTitle && view.resource?.kind === 'conversation' && view.status === 'ok'
    ? `${liveSessionTitle} · 回答`
    : null
  const displayLabel = liveConversationLabel && fallbackLabel.endsWith(' · 回答')
    ? liveConversationLabel
    : (fallbackLabel || view.label)
  const displayTitle = liveConversationLabel ?? view.title
  const annotation = useContext(AnnotationSources).get(linkId)

  return (
    <NodeViewWrapper as="span" contentEditable={false}>
      <span className={`wysiwyg-csref-wrap${selected ? ' is-selected' : ''}`}>
        <button
          type="button"
          className={`wysiwyg-csref is-${view.status}`}
          data-ref={linkId}
          title={displayTitle}
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => {
            e.preventDefault()
            e.stopPropagation()
            opts.onOpenRef(linkId)
          }}
        >
          <IconSource className="wysiwyg-csref-arrow" size={12} />
          <span className="wysiwyg-csref-text">{displayLabel}</span>
        </button>
        <button
          type="button"
          className="wysiwyg-csref-del"
          title="移除该来源锚点"
          aria-label="移除来源锚点"
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => {
            e.preventDefault()
            e.stopPropagation()
            deleteNode()
          }}
        >
          <IconClose size={12} />
        </button>
      </span>
      {annotation && <AnnotationSource item={annotation} />}
    </NodeViewWrapper>
  )
}

export const CsRefNode = Node.create<CsRefOptions>({
  name: 'csref',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,

  addOptions () {
    return {
      onOpenRef: () => {},
      getStatusInput: () => ({ links: {}, anchors: {}, resources: {}, notes: [], files: [], refs: [] })
    }
  },

  addAttributes () {
    return {
      linkId: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-csref') || ''
      },
      label: {
        default: '来源',
        parseHTML: (el) => el.getAttribute('data-label') || el.textContent || '来源'
      }
    }
  },

  parseHTML () {
    return [{ tag: 'span[data-csref]' }]
  },

  renderHTML ({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { 'data-csref': HTMLAttributes.linkId, 'data-label': HTMLAttributes.label })]
  },

  addNodeView () {
    return ReactNodeViewRenderer(CsRefView)
  }
})

// ─── 2. MathInlineNode ($...$) ────────────────────────────────────────────

function renderKatex (latex: string, displayMode: boolean): string {
  const source = latex.trim()
  if (!source) return ''
  try {
    return katex.renderToString(source, { displayMode, throwOnError: false, strict: false })
  } catch {
    return source
  }
}

function MathInlineView ({ node, updateAttributes, deleteNode, selected }: NodeViewProps) {
  const latex = String(node.attrs.latex ?? '')
  const [editing, setEditing] = useState(!latex)
  const [draft, setDraft] = useState(latex)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    setDraft(latex)
  }, [latex])

  useEffect(() => {
    if (editing) requestAnimationFrame(() => inputRef.current?.focus())
  }, [editing])

  const html = useMemo(() => renderKatex(draft || latex, false), [draft, latex])

  const commit = () => {
    const clean = draft.trim()
    if (!clean) {
      deleteNode()
      return
    }
    updateAttributes({ latex: clean })
    setEditing(false)
  }

  return (
    <NodeViewWrapper as="span" className={`wysiwyg-math-inline${selected ? ' is-selected' : ''}`} contentEditable={editing ? undefined : false}>
      {editing ? (
        <span
          className="wysiwyg-math-inline-edit"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <input
            ref={inputRef}
            className="wysiwyg-math-input"
            value={draft}
            placeholder="例如 E = mc^2"
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                commit()
              } else if (e.key === 'Escape') {
                e.preventDefault()
                if (!latex) deleteNode()
                else {
                  setDraft(latex)
                  setEditing(false)
                }
              }
            }}
          />
        </span>
      ) : (
        <span
          className="wysiwyg-math-render"
          title="点击编辑公式"
          onClick={() => setEditing(true)}
          dangerouslySetInnerHTML={{ __html: html || '<span class="wysiwyg-math-empty">公式</span>' }}
        />
      )}
    </NodeViewWrapper>
  )
}

export const MathInlineNode = Node.create({
  name: 'mathInline',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,

  addAttributes () {
    return {
      latex: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-math-inline') || ''
      }
    }
  },

  parseHTML () {
    return [{ tag: 'span[data-math-inline]' }]
  },

  renderHTML ({ HTMLAttributes }) {
    return ['span', mergeAttributes({ 'data-math-inline': HTMLAttributes.latex })]
  },

  addInputRules () {
    return [
      nodeInputRule({
        find: /\$([^$\n]+)\$$/,
        type: this.type,
        getAttributes: (match) => ({ latex: match[1].trim() })
      })
    ]
  },

  addNodeView () {
    return ReactNodeViewRenderer(MathInlineView, {
      stopEvent: ({ event }) => {
        const target = event.target instanceof Element ? event.target : null
        return Boolean(target?.closest('.wysiwyg-math-inline-edit, input, button'))
      },
      ignoreMutation: () => true
    })
  }
})

// ─── 3. MathBlockNode ($$...$$) ───────────────────────────────────────────

function MathBlockView ({ node, updateAttributes, deleteNode, selected }: NodeViewProps) {
  const latex = String(node.attrs.latex ?? '')
  const [editing, setEditing] = useState(!latex)
  const [draft, setDraft] = useState(latex)
  const areaRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    setDraft(latex)
  }, [latex])

  useEffect(() => {
    if (editing) requestAnimationFrame(() => areaRef.current?.focus())
  }, [editing])

  const html = useMemo(() => renderKatex(draft, true), [draft])

  const commit = () => {
    const clean = draft.trim()
    if (!clean) {
      deleteNode()
      return
    }
    updateAttributes({ latex: clean })
    setEditing(false)
  }

  return (
    <NodeViewWrapper className={`wysiwyg-math-block${selected ? ' is-selected' : ''}`} contentEditable={editing ? undefined : false}>
      {editing ? (
        <div
          className="wysiwyg-math-editor"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <textarea
            ref={areaRef}
            rows={2}
            className="wysiwyg-math-textarea"
            value={draft}
            placeholder="输入 LaTeX 公式，例如 \\sum_{i=1}^{n} x_i"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                e.preventDefault()
                commit()
              } else if (e.key === 'Escape') {
                e.preventDefault()
                if (!latex) deleteNode()
                else {
                  setDraft(latex)
                  setEditing(false)
                }
              }
            }}
          />
          {draft.trim() ? (
            <div className="wysiwyg-math-preview" dangerouslySetInnerHTML={{ __html: html }} />
          ) : null}
          <div className="wysiwyg-math-actions">
            <button type="button" className="btn btn-ghost btn-small" onClick={() => (!latex ? deleteNode() : setEditing(false))}>
              取消
            </button>
            <button type="button" className="btn btn-primary btn-small" onClick={commit}>
              完成公式
            </button>
          </div>
        </div>
      ) : (
        <div
          className="wysiwyg-math-display"
          title="点击编辑公式"
          onClick={() => setEditing(true)}
          dangerouslySetInnerHTML={{ __html: html || '<span class="wysiwyg-math-empty">点击输入公式</span>' }}
        />
      )}
    </NodeViewWrapper>
  )
}

export const MathBlockNode = Node.create({
  name: 'mathBlock',
  group: 'block',
  atom: true,
  selectable: true,

  addAttributes () {
    return {
      latex: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-math-block') || ''
      }
    }
  },

  parseHTML () {
    return [{ tag: 'div[data-math-block]' }]
  },

  renderHTML ({ HTMLAttributes }) {
    return ['div', mergeAttributes({ 'data-math-block': HTMLAttributes.latex })]
  },

  addNodeView () {
    return ReactNodeViewRenderer(MathBlockView, {
      stopEvent: ({ event }) => {
        const target = event.target instanceof Element ? event.target : null
        return Boolean(target?.closest('.wysiwyg-math-editor, textarea, button'))
      },
      ignoreMutation: () => true
    })
  }
})

// ─── 4. NoteImageNode (Local note-asset: Resolver) ────────────────────────

function NoteImageView ({ node, deleteNode, selected, extension }: NodeViewProps) {
  const ref = String(node.attrs.title ?? '').match(/^csref:([\w.-]+)$/)?.[1]
  const src = String(node.attrs.src ?? '')
  const alt = String(node.attrs.alt ?? '')
  const [resolved, setResolved] = useState<string | null>(src.startsWith('note-asset:') ? null : src)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    setFailed(false)
    if (!src) {
      setResolved(null)
      return
    }
    if (!src.startsWith('note-asset:')) {
      setResolved(src)
      return
    }
    void resolveNoteImageUrl(src).then((url) => {
      if (cancelled) return
      if (url) setResolved(url)
      else setFailed(true)
    })
    return () => { cancelled = true }
  }, [src])

  return (
    <NodeViewWrapper className={`wysiwyg-image-wrap${selected ? ' is-selected' : ''}`} contentEditable={false}>
      <figure className="wysiwyg-image-figure" data-drag-handle="">
        <span className="wysiwyg-image-drag" aria-hidden="true" title="拖动调整图片位置">⋮⋮</span>
        {failed ? (
          <div className="wysiwyg-image-fallback">
            {src.startsWith('note-asset:') ? '本地图片缺失或无法读取' : '外部图片无法加载（本地模式不加载网络图片）'}
          </div>
        ) : resolved && ref ? (
          <div
            role="button"
            tabIndex={0}
            className="region-image-link"
            data-ref={ref}
            title="点击回到课件框选位置，拖动调整位置"
            onClick={() => extension.options.onOpenRef(ref)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                extension.options.onOpenRef(ref)
              }
            }}
          >
            <img src={resolved} alt={alt || '框选截图'} className="wysiwyg-image" draggable={false} onError={() => setFailed(true)} />
          </div>
        ) : resolved ? (
          <img src={resolved} alt={alt || '笔记图片'} className="wysiwyg-image" draggable={false} onError={() => setFailed(true)} />
        ) : (
          <div className="wysiwyg-image-loading">加载图片…</div>
        )}
        <button
          type="button"
          className="wysiwyg-image-del"
          title="删除图片"
          aria-label="删除图片"
          draggable={false}
          onMouseDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation()
            deleteNode()
          }}
        >
          <IconTrash size={14} />
        </button>
      </figure>
    </NodeViewWrapper>
  )
}

export const NoteImageNode = Image.extend<import('@tiptap/extension-image').ImageOptions & {
  onOpenRef: (linkId: string) => void
}>({
  inline: false,
  group: 'block',
  draggable: true,

  addNodeView () {
    return ReactNodeViewRenderer(NoteImageView)
  }
})

// ─── 5. CarrelUiNode (```carrel-ui Interactive Note Card) ────────────────

export interface CarrelUiOptions extends CsRefOptions {
  onCardConverted?: (title: string) => void
}

function CarrelUiView ({ node, updateAttributes, deleteNode, selected, editor, getPos, extension }: NodeViewProps) {
  const raw = String(node.attrs.raw ?? '')
  const spec = useMemo(() => {
    const parsed = parseIntelligentUiBlock(raw)
    return parsed && isNoteCard(parsed) ? parsed : null
  }, [raw])
  const opts = extension.options as CarrelUiOptions
  const statusInput = opts.getStatusInput()
  const noteEnv = useMemo(() => ({
    csref: (id: string) => {
      const view = sourceStatus(id, statusInput)
      return { status: view.status, title: view.title }
    }
  }), [statusInput])
  const noteId = useContext(CardNoteId)
  const position = getPos()
  let occurrence = 0
  if (position != null) editor.state.doc.nodesBetween(0, position, item => {
    if (item.type.name === 'carrelUi' && item.attrs.raw === raw) occurrence++
  })
  const { progress, setProgress } = useNoteCardProgress(noteId, raw, occurrence)
  const [mode, setMode] = useState<'view' | 'edit' | 'convert'>('view')
  const [draftText, setDraftText] = useState('')
  const [error, setError] = useState('')
  const areaRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (mode !== 'edit') return
    requestAnimationFrame(() => {
      const el = areaRef.current
      if (!el) return
      el.focus()
      el.style.height = 'auto'
      el.style.height = `${Math.min(420, Math.max(120, el.scrollHeight))}px`
    })
  }, [mode])

  const convertMarkdown = useMemo(() => {
    if (mode !== 'convert' || !spec) return ''
    return intelligentUiToMarkdown(spec, progress)
  }, [mode, spec, progress])

  const convertPreviewHtml = useMemo(() => {
    if (!convertMarkdown) return ''
    return renderNoteMarkdown(convertMarkdown).blocks.map((block) => block.html).join('')
  }, [convertMarkdown])

  const startEdit = () => {
    if (!spec) return
    setDraftText(cardToPlainText(spec))
    setError('')
    setMode('edit')
  }

  const commitEdit = () => {
    if (!spec) return
    const result = plainTextToCard(spec.type, draftText)
    if (!result.ok) {
      setError(result.error)
      return
    }
    updateAttributes({ raw: JSON.stringify(result.spec) })
    setMode('view')
    setError('')
  }

  const openConvertPreview = () => {
    if (!spec) return
    setError('')
    setMode('convert')
  }

  const confirmConvertToPlain = () => {
    if (!spec || !convertMarkdown) return
    const html = markdownToEditorHtml(convertMarkdown)
    const pos = typeof getPos === 'function' ? getPos() : undefined
    if (typeof pos === 'number') {
      const label = ('title' in spec && spec.title) ? spec.title : CARD_TYPE_LABEL[spec.type]
      editor.chain().focus().insertContentAt({ from: pos, to: pos + node.nodeSize }, html).run()
      opts.onCardConverted?.(label)
    }
  }

  if (!spec) {
    return (
      <NodeViewWrapper className="wysiwyg-card-block" contentEditable={false}>
        <div className="wysiwyg-card-invalid">
          <span>卡片数据无法解析</span>
          <button type="button" className="btn btn-ghost btn-small" onClick={() => deleteNode()}>删除</button>
        </div>
      </NodeViewWrapper>
    )
  }

  return (
    <NodeViewWrapper
      className={`wysiwyg-card-block${selected ? ' is-selected' : ''}${mode !== 'view' ? ' is-editing' : ''}`}
      contentEditable={mode === 'edit' ? undefined : false}
    >
      {mode === 'edit' ? (
        <div
          className="wysiwyg-card-editor"
          onMouseDown={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="wysiwyg-card-editor-head" contentEditable={false}>
            <strong>编辑 · {CARD_TYPE_LABEL[spec.type]}</strong>
          </div>
          <div className="wysiwyg-card-editor-body">
            <textarea
              ref={areaRef}
              className="wysiwyg-card-textarea"
              aria-label={`编辑${CARD_TYPE_LABEL[spec.type]}`}
              value={draftText}
              onChange={(e) => {
                setDraftText(e.target.value)
                if (error) setError('')
                e.target.style.height = 'auto'
                e.target.style.height = `${Math.min(420, Math.max(120, e.target.scrollHeight))}px`
              }}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                  e.preventDefault()
                  commitEdit()
                } else if (e.key === 'Escape') {
                  e.preventDefault()
                  setMode('view')
                  setError('')
                }
              }}
            />
          </div>
          {error ? <p className="wysiwyg-card-error" role="alert" contentEditable={false}>{error}</p> : null}
          <div className="wysiwyg-card-editor-actions" contentEditable={false}>
            <button type="button" className="btn btn-ghost btn-small" onClick={openConvertPreview}>
              转为正文
            </button>
            <div className="wysiwyg-card-editor-right">
              <button type="button" className="btn btn-ghost btn-small" onClick={() => { setMode('view'); setError('') }}>
                取消
              </button>
              <button type="button" className="btn btn-primary btn-small" onClick={commitEdit}>
                完成
              </button>
            </div>
          </div>
        </div>
      ) : mode === 'convert' ? (
        <div
          className="wysiwyg-card-convert"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="wysiwyg-card-editor-head">
            <strong>转为正文预览 · {CARD_TYPE_LABEL[spec.type]}</strong>
          </div>
          <div
            className="wysiwyg-card-convert-preview note-reader"
            aria-label="转为正文预览"
            onClick={(event) => {
              if ((event.target as Element).closest('a')) event.preventDefault()
            }}
            dangerouslySetInnerHTML={{ __html: convertPreviewHtml }}
          />
          <div className="wysiwyg-card-editor-actions">
            <div className="wysiwyg-card-editor-right">
              <button type="button" className="btn btn-ghost btn-small" onClick={() => setMode('view')}>
                取消
              </button>
              <button type="button" className="btn btn-primary btn-small" onClick={confirmConvertToPlain}>
                确认转为正文
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div
          className="wysiwyg-card-stage"
          onClick={(event) => {
            const link = (event.target as Element).closest<HTMLAnchorElement>('a[data-ref]')
            if (!link) return
            event.preventDefault()
            event.stopPropagation()
            if (link.dataset.ref) opts.onOpenRef(link.dataset.ref)
          }}
        >
          <div className="wysiwyg-card-bar">
            <button type="button" onClick={startEdit}>编辑</button>
            <button type="button" onClick={openConvertPreview}>转为正文</button>
            <button type="button" className="is-danger" onClick={() => deleteNode()}>删除</button>
          </div>
          <IntelligentUiWidget
            spec={spec}
            mode="note"
            noteEnv={noteEnv}
            progress={progress}
            onProgress={setProgress}
          />
        </div>
      )}
    </NodeViewWrapper>
  )
}

export const CarrelUiNode = Node.create<CarrelUiOptions>({
  name: 'carrelUi',
  group: 'block',
  atom: true,
  selectable: true,

  addOptions () {
    return {
      onOpenRef: () => {},
      getStatusInput: () => ({ links: {}, anchors: {}, resources: {}, notes: [], files: [], refs: [] }),
      onCardConverted: undefined
    }
  },

  addAttributes () {
    return {
      raw: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-carrel-ui') || ''
      }
    }
  },

  parseHTML () {
    return [{ tag: 'div[data-carrel-ui]' }]
  },

  renderHTML ({ HTMLAttributes }) {
    return ['div', mergeAttributes({ 'data-carrel-ui': HTMLAttributes.raw })]
  },

  addNodeView () {
    return ReactNodeViewRenderer(CarrelUiView, {
      stopEvent: ({ event }) => {
        const target = event.target instanceof Element ? event.target : null
        return Boolean(target?.closest('.wysiwyg-card-editor, .wysiwyg-card-convert, .wysiwyg-card-bar, textarea, input, button, select, label, a[data-ref]'))
      },
      ignoreMutation: () => true
    })
  }
})

// ─── 6. NoteCodeBlockNode (Language Picker + Copy + highlight.js) ─────────

const codeHighlightKey = new PluginKey<DecorationSet>('noteCodeHighlight')

function buildCodeDecorations (doc: ProseMirrorNode, nodeName: string): DecorationSet {
  const decorations: Decoration[] = []
  doc.descendants((node, pos) => {
    if (node.type.name !== nodeName) return
    const lang = String(node.attrs?.language ?? '')
    if (!lang || !node.textContent) return
    for (const span of highlightCodeSpans(node.textContent, lang)) {
      const from = pos + 1 + span.from
      const to = pos + 1 + span.to
      if (from >= pos + 1 && to <= pos + node.nodeSize - 1 && to > from) {
        decorations.push(Decoration.inline(from, to, { class: span.className }))
      }
    }
  })
  return DecorationSet.create(doc, decorations)
}

function NoteCodeBlockView ({ node, updateAttributes }: NodeViewProps) {
  const rawLang = String(node.attrs.language ?? '')
  const canonical = canonicalCodeLanguage(rawLang)
  const known = CODE_LANGUAGES.some((item) => item.value === canonical)
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current)
  }, [])

  const copyCode = () => {
    const markCopied = () => {
      setCopied(true)
      if (timerRef.current) clearTimeout(timerRef.current)
      timerRef.current = setTimeout(() => setCopied(false), 1500)
    }
    const text = node.textContent
    void navigator.clipboard?.writeText(text).then(markCopied).catch(() => {
      try {
        const area = document.createElement('textarea')
        area.value = text
        area.style.position = 'fixed'
        area.style.opacity = '0'
        document.body.appendChild(area)
        area.select()
        if (document.execCommand('copy')) markCopied()
        area.remove()
      } catch {}
    })
  }

  return (
    <NodeViewWrapper className="wysiwyg-code-block">
      <div className="wysiwyg-code-head" contentEditable={false}>
        <select
          className="wysiwyg-code-lang"
          aria-label="代码语言"
          value={known ? canonical : rawLang}
          onMouseDown={(event) => event.stopPropagation()}
          onChange={(event) => updateAttributes({ language: event.target.value || null })}
        >
          {!known && rawLang ? <option value={rawLang}>{rawLang}</option> : null}
          {CODE_LANGUAGES.map((item) => (
            <option key={item.value || 'plain'} value={item.value}>{item.label}</option>
          ))}
        </select>
        <button
          type="button"
          className="wysiwyg-code-copy"
          onMouseDown={(event) => event.preventDefault()}
          onClick={copyCode}
        >
          {copied ? '已复制' : '复制'}
        </button>
      </div>
      <pre className="hljs"><NodeViewContent className="wysiwyg-code-content" /></pre>
    </NodeViewWrapper>
  )
}

export const NoteCodeBlockNode = CodeBlock.extend({
  addNodeView () {
    return ReactNodeViewRenderer(NoteCodeBlockView)
  },

  addProseMirrorPlugins () {
    const parentPlugins = this.parent?.() ?? []
    const nodeName = this.name
    const highlightPlugin = new Plugin<DecorationSet>({
      key: codeHighlightKey,
      state: {
        init: (_, state) => buildCodeDecorations(state.doc, nodeName),
        apply: (tr, old) => (tr.docChanged ? buildCodeDecorations(tr.doc, nodeName) : old)
      },
      props: {
        decorations (state) {
          return codeHighlightKey.getState(state)
        }
      }
    })
    return [...parentPlugins, highlightPlugin]
  }
})
