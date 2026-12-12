import { useEffect, useMemo, useRef, useState } from 'react'
import 'katex/dist/katex.min.css'
import 'highlight.js/styles/github.css'
import { textCache, useStore } from '../../store'
import type { FileRec } from '../../types'
import { renderMarkdownDocument } from '../../lib/markdownDoc'
import {
  captureContainerSelection,
  clearDomFindHighlights,
  findDomQuote,
  paintDomFindHighlights,
  scrollRangeIntoView,
  scrollWithinPane,
  type DomSelectPayload
} from '../../lib/domPreview'

interface Props {
  file: FileRec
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
  const rangesRef = useRef<Range[]>([])
  const focusQuote = useStore((s) => s.focusQuote)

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

  // Resolve relative local images inside the rendered Markdown via main process.
  useEffect(() => {
    if (showSource) return
    const root = contentRef.current
    if (!root) return
    const imgs = Array.from(root.querySelectorAll<HTMLImageElement>('img[data-local-src]'))
    if (!imgs.length) return

    let cancelled = false
    const urls: string[] = []

    void (async () => {
      for (const img of imgs) {
        const rel = img.getAttribute('data-local-src')
        if (!rel) continue
        try {
          const asset = await window.cs.readDocAsset(file.path, rel)
          if (cancelled || !asset) continue
          const buffer = asset.bytes.buffer.slice(
            asset.bytes.byteOffset,
            asset.bytes.byteOffset + asset.bytes.byteLength
          ) as ArrayBuffer
          const blobUrl = URL.createObjectURL(new Blob([buffer], { type: asset.mime }))
          urls.push(blobUrl)
          img.src = blobUrl
        } catch {
          // Leave fallback empty pixel when asset cannot be read.
        }
      }
    })()

    return () => {
      cancelled = true
      for (const url of urls) URL.revokeObjectURL(url)
    }
  }, [file.path, rendered.html, showSource])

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

  useEffect(() => {
    if (loading || error || focusQuote?.fileId !== file.id || !focusQuote.quote) return
    const container = contentRef.current
    if (!container) return
    const range = findDomQuote(container, focusQuote.quote)
    if (range) scrollRangeIntoView(range)
    else useStore.getState().notify('已打开资料，未能定位引用原文。可用文内查找核对。')
    // Don't replay the jump if the reader is later collapsed or remounted.
    if (useStore.getState().focusQuote === focusQuote) useStore.setState({ focusQuote: null })
  }, [file.id, focusQuote, loading, error])

  const handleMouseUp = (event: React.MouseEvent) => {
    const hit = captureContainerSelection(contentRef.current, 1, { x: event.clientX, y: event.clientY })
    if (hit) onSelect(hit)
  }

  const jumpToHeading = (id: string) => {
    const target = contentRef.current?.querySelector<HTMLElement>(`#${CSS.escape(id)}`)
    if (target) scrollWithinPane(target, 'start')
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

      <div className="md-stage" onMouseUp={handleMouseUp}>
        {showSource ? (
          <div ref={contentRef} className="md-page md-source" style={{ maxWidth, fontSize: `${Math.max(12, fontSize - 1)}px` }}>
            <pre>{raw || ''}</pre>
          </div>
        ) : (
          <article
            ref={contentRef}
            className="md-page"
            style={{ maxWidth, fontSize: `${fontSize}px` }}
            dangerouslySetInnerHTML={{ __html: rendered.html }}
          />
        )}
      </div>
    </div>
  )
}
