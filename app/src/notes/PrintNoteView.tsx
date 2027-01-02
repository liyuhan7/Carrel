import { useEffect, useRef, useState } from 'react'
import 'katex/dist/katex.min.css'
import 'highlight.js/styles/github.css'
import '../themes.css'
import '../components/chat/intelligentUi.css'
import { IntelligentUiWidget } from '../components/chat/IntelligentUiWidgets'
import { applyTheme, readStoredTheme } from '../lib/theme'
import type { NotePdfSegment } from '../types'
import './printNote.css'

interface PrintPayload {
  jobId: string
  title: string
  courseName: string
  dateLabel: string
  segments: NotePdfSegment[]
}

const noopProgress = () => {}

async function waitForMediaAndFonts (container: HTMLElement): Promise<void> {
  if (document.fonts?.ready) {
    await document.fonts.ready.catch(() => {})
  }
  const imgs = Array.from(container.querySelectorAll('img'))
  await Promise.all(
    imgs.map((img) => {
      if (img.complete) return Promise.resolve()
      return new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timer)
          resolve()
        }
        const timer = window.setTimeout(done, 4000)
        img.addEventListener('load', done, { once: true })
        img.addEventListener('error', done, { once: true })
      })
    })
  )
  await new Promise<void>((resolve) => window.setTimeout(resolve, 60))
}

export function PrintNoteView () {
  const [payload, setPayload] = useState<PrintPayload | null>(null)
  const rootRef = useRef<HTMLElement>(null)

  useEffect(() => {
    try {
      applyTheme(readStoredTheme())
    } catch {
      document.documentElement.dataset.theme = 'pine'
    }
    const off = window.csPrint?.onRender((next) => {
      setPayload(next)
    })
    window.csPrint?.notifyBooted()
    return () => { off?.() }
  }, [])

  useEffect(() => {
    if (!payload) return
    let cancelled = false
    const el = rootRef.current
    if (!el) {
      window.csPrint?.notifyError(payload.jobId, '打印容器未就绪')
      return
    }
    void waitForMediaAndFonts(el)
      .then(() => {
        if (!cancelled) window.csPrint?.notifyReady(payload.jobId)
      })
      .catch((err) => {
        if (!cancelled) window.csPrint?.notifyError(payload.jobId, (err as Error)?.message || '打印渲染异常')
      })
    return () => { cancelled = true }
  }, [payload])

  if (!payload) return null

  return (
    <article ref={rootRef} className="print-note-doc">
      <header className="print-note-header">
        <h1 className="print-note-title">{payload.title}</h1>
        <div className="print-note-meta">
          <span>{payload.courseName}</span>
          {payload.dateLabel ? (
            <>
              <span aria-hidden="true">·</span>
              <time>{payload.dateLabel}</time>
            </>
          ) : null}
        </div>
      </header>
      <div className="print-note-body">
        {payload.segments.map((seg, idx) =>
          seg.kind === 'html' ? (
            <div key={idx} className="print-note-segment" dangerouslySetInnerHTML={{ __html: seg.html }} />
          ) : (
            <div key={idx} className="print-note-card">
              <IntelligentUiWidget
                spec={seg.spec}
                mode="print"
                progress={seg.progress}
                onProgress={noopProgress}
              />
            </div>
          )
        )}
      </div>
    </article>
  )
}
