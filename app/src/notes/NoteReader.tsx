import { forwardRef, memo, useContext, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { AnnotationSources, annotationLabel, annotationTitle, revealAnnotation } from './AnnotationSource'
import { useStore } from '../store'
import { ReflectionForm } from './ReflectionForm'
import { originsByOffset, readingCue } from './recall'
import { markdownHeadingId, renderNoteMarkdown } from '../lib/markdownDoc'
import { resolveNoteImageUrl } from './noteImageCache'
import { sourceStatus, type SourceStatusInput } from './sourceStatus'
import { IntelligentUiWidget } from '../components/chat/IntelligentUiWidgets'
import type { IntelligentUiBlock } from '../lib/intelligentUi'
import { useNoteCardProgress } from './cardProgress'
import '../components/chat/intelligentUi.css'
import './noteReader.css'

export interface NoteReaderHandle {
  reveal: (offset: number) => void
}

// Keep the hydrated image URLs and source metadata intact when toggling recall.
const ReadingContent = memo(function ReadingContent ({ html }: { html: string }) {
  return <div dangerouslySetInnerHTML={{ __html: html }} />
})

function ReadingCard ({ spec, statusInput, noteId, occurrence }: {
  noteId: string
  occurrence: number
  spec: Exclude<IntelligentUiBlock, { type: 'prompt-form' }>
  statusInput: SourceStatusInput
}) {
  const { progress, setProgress } = useNoteCardProgress(noteId, JSON.stringify(spec), occurrence)
  const noteEnv = useMemo(() => ({
    csref: (id: string) => {
      const view = sourceStatus(id, statusInput)
      return { status: view.status, title: view.title }
    }
  }), [statusInput])
  return <IntelligentUiWidget spec={spec} mode="note" noteEnv={noteEnv} progress={progress} onProgress={setProgress} />
}

interface NoteReaderProps {
  noteId: string
  body: string
  statusInput: SourceStatusInput
  onOpenRef: (refId: string) => void
  onEdit: () => void
}

export const NoteReader = forwardRef<NoteReaderHandle, NoteReaderProps>(function NoteReader (
  { noteId, body, statusInput, onOpenRef, onEdit }, ref
) {
  const root = useRef<HTMLElement>(null)
  const annotationSources = useContext(AnnotationSources)
  const [recall, setRecall] = useState(false)
  const [reflect, setReflect] = useState(false)
  const [revealed, setRevealed] = useState<Set<number>>(new Set())
  const { blocks, headings } = useMemo(() => renderNoteMarkdown(body), [body])
  const occurrences = useMemo(() => {
    const counts = new Map<string, number>()
    return blocks.map(({ uiSpec }) => {
      if (!uiSpec) return 0
      const raw = JSON.stringify(uiSpec)
      const count = counts.get(raw) ?? 0
      counts.set(raw, count + 1)
      return count
    })
  }, [blocks])
  const storedBlocks = useStore(s => s.noteBlocks[noteId])
  const cues = useMemo(() => {
    const origins = originsByOffset(noteId, storedBlocks ?? [], statusInput)
    return blocks.map(b => readingCue(body.slice(b.from, b.to), origins.get(b.from)))
  }, [noteId, blocks, body, storedBlocks, statusInput])
  const toggle = (offset: number) => setRevealed(prev => {
    const next = new Set(prev)
    if (next.has(offset)) next.delete(offset)
    else next.add(offset)
    return next
  })

  useEffect(() => { setRevealed(new Set()) }, [body])

  useEffect(() => {
    let active = true
    for (const image of root.current?.querySelectorAll<HTMLImageElement>('img[data-local-src]') ?? []) {
      void resolveNoteImageUrl(image.dataset.localSrc!).then(url => {
        if (!active) return
        if (url) image.src = url
        else image.replaceWith(document.createTextNode(image.alt + '（图片缺失）'))
      })
    }
    return () => { active = false }
  }, [blocks])

  useEffect(() => {
    for (const link of root.current?.querySelectorAll<HTMLAnchorElement>('a[data-ref]') ?? []) {
      const view = sourceStatus(link.dataset.ref!, statusInput)
      link.title = view.title
      link.dataset.status = view.status
    }
  }, [blocks, statusInput])

  // Hydrate a separate action beside each retained source without changing Markdown.
  useEffect(() => {
    const buttons = new Map<HTMLElement, HTMLButtonElement>()
    for (const link of root.current?.querySelectorAll<HTMLAnchorElement>('a[data-ref]') ?? []) {
      const item = annotationSources.get(link.dataset.ref!)
      if (!item || link.classList.contains('region-image-link')) continue
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'note-annotation-source'
      button.dataset.navJump = ''
      button.title = annotationTitle(item)
      button.textContent = '↗ ' + annotationLabel(item)
      button.onclick = () => void revealAnnotation(item.id)
      link.after(button)
      buttons.set(link, button)
    }

    // Treat each link and its associated annotation action as one foldable item.
    const cleanups: Array<() => void> = []
    const pageKey = (el: HTMLElement) => {
      const anchor = sourceStatus(el.dataset.ref!, statusInput).anchor
      const selector = anchor?.accepted.selector
      return selector?.type === 'document-text' && anchor ? anchor.resourceId + ':' + selector.page : undefined
    }
    for (const first of root.current?.querySelectorAll<HTMLElement>('a[data-ref]') ?? []) {
      if (!/ · 第 \d+ 页〔\d+〕$/.test(first.textContent ?? '')) continue
      const key = pageKey(first)
      if (!key) continue
      const rest: HTMLElement[] = []
      for (let next = first.nextSibling; next; next = next.nextSibling) {
        if (next.nodeType === Node.TEXT_NODE && !next.textContent?.trim()) continue
        if (next instanceof HTMLButtonElement && next.classList.contains('note-annotation-source')) continue
        if (!(next instanceof HTMLAnchorElement) || !next.dataset.ref ||
          !/^〔\d+〕$/.test(next.textContent ?? '') || pageKey(next) !== key) break
        rest.push(next)
      }
      if (!rest.length) continue
      const toggle = document.createElement('button')
      toggle.type = 'button'
      toggle.className = 'source-fold'
      const expand = (open: boolean) => {
        toggle.setAttribute('aria-expanded', String(open))
        toggle.textContent = open ? '收起' : '另 ' + rest.length + ' 处 ▾'
        toggle.setAttribute('aria-label', (open ? '收起' : '展开') + '同页另外 ' + rest.length + ' 处来源')
        for (const link of rest) {
          link.hidden = !open
          const action = buttons.get(link)
          if (action) action.hidden = !open
        }
      }
      toggle.onclick = () => expand(toggle.getAttribute('aria-expanded') !== 'true')
      const last = rest.at(-1)!
      const end = buttons.get(last) ?? last
      end.after(toggle)
      expand(true)
      cleanups.push(() => { toggle.remove(); rest.forEach(link => { link.hidden = false }) })
    }
    return () => {
      cleanups.forEach(cleanup => cleanup())
      buttons.forEach(button => button.remove())
    }
  }, [blocks, statusInput, annotationSources])

  useImperativeHandle(ref, () => ({
    reveal (offset) {
      const index = blocks.findIndex(block => block.to > offset)
      const hit = root.current?.children[index < 0 ? blocks.length - 1 : index]
      if (!hit) return
      if (recall) setRevealed(prev => new Set(prev).add(Number(hit.getAttribute('data-offset'))))
      hit.scrollIntoView({ block: 'center' })
      hit.classList.add('wysiwyg-block-flash')
      setTimeout(() => hit.classList.remove('wysiwyg-block-flash'), 1600)
    }
  }), [blocks, recall])

  const jump = (id: string) => {
    if (id) root.current?.querySelector('#' + CSS.escape(id))?.scrollIntoView({ block: 'start' })
  }

  return (
    <>
      <div className="note-reader-tools">
          {headings.length > 1 && <select aria-label="跳转到笔记标题" value="" onChange={event => jump(event.currentTarget.value)}>
            <option value="">目录 · {headings.length} 节</option>
            {headings.map(h => <option key={h.id} value={h.id}>{'　'.repeat(h.level - 1)}{h.text}</option>)}
          </select>}
          {cues.some(c => c.cover) && (
            <button type="button" aria-pressed={recall} onClick={() => {
              setRecall(!recall)
              setRevealed(new Set())
            }}>{recall ? '结束回忆' : '遮住回忆'}</button>
          )}
          <button type="button" aria-expanded={reflect} onClick={() => setReflect(!reflect)}>写下理解</button>
      </div>
      {reflect && <ReflectionForm noteId={noteId} close={() => setReflect(false)} />}
      <article
        className="note-preview note-reader"
        aria-label="Markdown 阅读"
        tabIndex={0}
        ref={root}
        onClick={event => {
          const link = (event.target as Element).closest('a')
          if (!link) return
          const href = link.getAttribute('href') ?? ''
          if (/^https?:/i.test(href)) return
          event.preventDefault()
          if (link.dataset.ref) onOpenRef(link.dataset.ref)
          else if (href.startsWith('#')) {
            const id = markdownHeadingId(href, headings)
            if (id) jump(id)
          }
        }}
      >
        {blocks.map((block, i) => {
          const { origin, marker, cover } = cues[i]
          const canReveal = recall && cover
          const hidden = canReveal && !revealed.has(block.from)
          return (
            <div className="note-reading-block" key={block.from} data-offset={block.from} data-marker={marker}>
              {origin && <span className="note-origin" data-origin={origin}>{origin}</span>}
              {canReveal && (
                <button type="button" className="note-uncover" aria-expanded={!hidden} onClick={() => toggle(block.from)}>
                  {hidden ? (marker === '答案' ? '查看答案' : '揭晓这一段') : '重新遮住'}
                </button>
              )}
              <div hidden={hidden}>
                {block.uiSpec
                  ? <ReadingCard spec={block.uiSpec} statusInput={statusInput} noteId={noteId} occurrence={occurrences[i]} />
                  : <ReadingContent html={block.html} />}
              </div>
            </div>
          )
        })}
        {!blocks.length && <button type="button" className="btn btn-ghost" onClick={onEdit}>笔记还是空的，开始写作</button>}
      </article>
    </>
  )
})
