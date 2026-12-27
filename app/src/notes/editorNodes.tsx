// Custom TipTap atomic nodes for Carrel:
// 1. CsRefNode      — `[label](csref:id)` interactive warm-ochre source chip
// 2. MathInlineNode — `$latex$` live KaTeX inline formula with inline editor
// 3. MathBlockNode  — `$$latex$$` live KaTeX display formula with inline editor
// 4. NoteImageNode  — `![alt](note-asset:id)` local-first image resolved from userData/note-assets

import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { AnnotationSource, AnnotationSources } from './AnnotationSource'
import { IconClose, IconSource, IconTrash } from '../components/Icons'
import { Node, mergeAttributes, nodeInputRule } from '@tiptap/core'
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react'
import Image from '@tiptap/extension-image'
import katex from 'katex'
import { resolveNoteImageUrl } from './noteImageCache'
import type { SourceStatusInput } from './sourceStatus'
import { sourceStatus } from './sourceStatus'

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
  const displayLabel = fallbackLabel || view.label
  const annotation = useContext(AnnotationSources).get(linkId)

  return (
    <NodeViewWrapper as="span" contentEditable={false}>
      <span className={`wysiwyg-csref-wrap${selected ? ' is-selected' : ''}`}>
        <button
          type="button"
          className={`wysiwyg-csref is-${view.status}`}
          data-ref={linkId}
          title={view.title}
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
    <NodeViewWrapper as="span" className={`wysiwyg-math-inline${selected ? ' is-selected' : ''}`} contentEditable={false}>
      {editing ? (
        <span className="wysiwyg-math-inline-edit">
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
    return ReactNodeViewRenderer(MathInlineView)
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
    <NodeViewWrapper className={`wysiwyg-math-block${selected ? ' is-selected' : ''}`} contentEditable={false}>
      {editing ? (
        <div className="wysiwyg-math-editor">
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
    return ReactNodeViewRenderer(MathBlockView)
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
      <figure className="wysiwyg-image-figure">
        {failed ? (
          <div className="wysiwyg-image-fallback">本地图片缺失或无法读取</div>
        ) : resolved && ref ? (
          <button type="button" className="region-image-link" data-ref={ref} title="回到课件框选位置"
            onMouseDown={event => event.preventDefault()}
            onClick={() => extension.options.onOpenRef(ref)}>
            <img src={resolved} alt={alt || '框选截图'} className="wysiwyg-image" />
          </button>
        ) : resolved ? (
          <img src={resolved} alt={alt || '笔记图片'} className="wysiwyg-image" />
        ) : (
          <div className="wysiwyg-image-loading">加载图片…</div>
        )}
        <button
          type="button"
          className="wysiwyg-image-del"
          title="删除图片"
          aria-label="删除图片"
          onClick={() => deleteNode()}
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
