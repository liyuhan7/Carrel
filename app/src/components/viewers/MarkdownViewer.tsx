import { useEffect, useMemo, useRef, useState } from 'react'
import 'katex/dist/katex.min.css'
import 'highlight.js/styles/github.css'
import { textCache, useStore } from '../../store'
import type { FileRec } from '../../types'
import { markdownHeadingId, renderMarkdownDocument } from '../../lib/markdownDoc'
import { useMarkdownImages } from './useMarkdownImages'
import { useFlowPosition } from './useFlowPosition'
import {
  captureContainerSelection,
  clearDomFindHighlights,
  findRangesInContainer,
  paintDomFindHighlights,
  revealMarkdownQuote,
  scrollRangeIntoView,
  type DomSelectPayload
} from '../../lib/domPreview'

interface Props {
  file: FileRec
  resourceId: string | null
  zoom: number
  searchTerm: string
  matchIndex: number
  showToc: boolean
  showSource: boolean
  onMatchCount: (count: number) => void
  onSelect: (payload: DomSelectPayload) => void
}

export function MarkdownViewer ({
  file,
  resourceId,
  zoom,
  searchTerm,
  matchIndex,
  showToc,
  showSource,
  onMatchCount,
  onSelect
}: Props) {
  const [raw, setRaw] = useState<string>(() => textCache.get(file.id)?.[0] ?? '')
  const [loading, setLoading] = useState<boolean>(() => !textCache.has(file.id))
  const [error, setError] = useState<string | null>(null)
  const contentRef = useRef<HTMLDivElement | null>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const focus = useStore((s) => s.focusQuote?.fileId === file.id ? s.focusQuote : null)
  const rangesRef = useRef<Range[]>([])

  useEffect(() => {
    const cached = textCache.get(file.id)?.[0]
    if (cached !== undefined) {
      setRaw(cached)
      setLoading(false)
      setError(null)
      return
    }
    let cancelled = false
    setLoading(true)
    setError(null)
    void (async () => {
      try {
        const text = await window.cs.readText(file.path)
        textCache.set(file.id, [text])
        if (!cancelled) {
          setRaw(text)
          setLoading(false)
        }
      } catch (err) {
        if (!cancelled) {
          setError((err as Error).message || '无法读取文档')
          setLoading(false)
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [file.id, file.path, file.hash])

  const rendered = useMemo(() => renderMarkdownDocument(raw || '_没有可显示的内容_'), [raw])
  const markup = useMemo(() => ({ __html: rendered.html }), [rendered.html])

  useMarkdownImages(contentRef, file.path, showSource || loading ? null : rendered.html)

  useFlowPosition(resourceId, stageRef, contentRef, loading || error ? null : showSource ? 'source' : rendered.html)

  const pending = useStore(s => s.selection?.fileId === file.id ? s.selection.text : '')
  useEffect(() => {
    if (!pending || !contentRef.current || !CSS.highlights) return
    const hit = findRangesInContainer(contentRef.current, pending)[0]
    if (hit) CSS.highlights.set('carrel-selection', new Highlight(hit))
    return () => { CSS.highlights.delete('carrel-selection') }
  }, [pending, rendered.html, showSource])

  // Non-destructive find-in-page highlighting via CSS Custom Highlight API.
  useEffect(() => {
    const ranges = paintDomFindHighlights(contentRef.current, searchTerm, matchIndex)
    rangesRef.current = ranges
    onMatchCount(ranges.length)
    if (ranges.length > 0) {
      const idx = ((matchIndex % ranges.length) + ranges.length) % ranges.length
      scrollRangeIntoView(ranges[idx])
    }
    return () => {
      clearDomFindHighlights()
    }
  }, [searchTerm, matchIndex, rendered.html, showSource, onMatchCount])

  // Wait for the lazy viewer and the right document. Consume each jump once
  // so reopening a tab cannot replay an old search or disturb in-page find.
  useEffect(() => {
    if (!focus || loading || !contentRef.current) return
    const clearFocus = () => {
      if (useStore.getState().focusQuote === focus) useStore.setState({ focusQuote: null })
    }
    const clearHighlight = revealMarkdownQuote(contentRef.current, focus.quote)
    const timer = window.setTimeout(clearFocus, 2400)
    return () => {
      window.clearTimeout(timer)
      clearHighlight?.()
      clearFocus()
    }
  }, [focus, loading, markup, showSource])

  const handleMouseUp = (event: React.MouseEvent) => {
    const hit = captureContainerSelection(contentRef.current, 1, { x: event.clientX, y: event.clientY })
    if (hit) onSelect(hit)
  }

  const jumpToHeading = (id: string) => {
    const target = contentRef.current?.querySelector<HTMLElement>(`#${CSS.escape(id)}`)
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const handleLink = (event: React.MouseEvent<HTMLElement>) => {
    const link = (event.target as Element).closest('a')
    const href = link?.getAttribute('href')?.trim()
    if (!link || (link.target === '_blank' && /^https?:\/\//i.test(href ?? ''))) return
    event.preventDefault()
    if (!href) return
    const store = useStore.getState()
    if (href.startsWith('#')) {
      const id = markdownHeadingId(href, rendered.headings)
      if (id) jumpToHeading(id)
      else store.notify('未找到对应的文档标题')
      return
    }
    // Keep local links inside Carrel. Only open documents already in the library.
    if (/^(?:[a-z][a-z\d+.-]*:|[/\\])/i.test(href)) return
    try {
      const fileUrl = (path: string) => new URL('file:///' + path.replace(/\\/g, '/').replace(/^\/+/, '').split('/').map(encodeURIComponent).join('/'))
      const target = new URL(href, fileUrl(file.path))
      const match = store.files.find((item) => fileUrl(item.path).pathname === target.pathname)
      if (!match) return store.notify('请先将链接指向的文档导入资料库')
      if (match.id !== file.id && !match.missing) window.dispatchEvent(new Event('carrel:follow-document'))
      void store.openFile(match.id)
    } catch {
      store.notify('无法识别文档链接')
    }
  }

  if (error) return <div className="doc-error">{error}</div>
  if (loading) return <div className="doc-loading">正在打开文档…</div>

  const fontSize = Math.round(15 * zoom * 10) / 10
  const maxWidth = Math.round(700 * Math.max(0.85, Math.min(1.6, zoom)))

  return (
    <div className="md-layout">
      {showToc && !showSource && rendered.headings.length > 0 ? (
        <aside className="md-toc" aria-label="文档目录">
          <div className="md-toc-title">目录</div>
          <nav className="md-toc-list">
            {rendered.headings.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`md-toc-item level-${Math.min(4, item.level)}`}
                title={item.text}
                onClick={() => jumpToHeading(item.id)}
              >
                {item.text}
              </button>
            ))}
          </nav>
        </aside>
      ) : null}

      <div ref={stageRef} className="md-stage" onMouseUp={handleMouseUp}>
        {showSource ? (
          <div ref={contentRef} className="md-page md-source" style={{ maxWidth, fontSize: `${Math.max(12, fontSize - 1)}px` }}>
            <pre>{raw || ''}</pre>
          </div>
        ) : (
          <article
            ref={contentRef}
            className="md-page"
            onClick={handleLink}
            onAuxClick={handleLink}
            style={{ maxWidth, fontSize: `${fontSize}px` }}
            dangerouslySetInnerHTML={markup}
          />
        )}
      </div>
    </div>
  )
}
