import { useLayoutEffect, useRef, useState } from 'react'
import { FilePreview } from '../components/FilePreview'
import { Select } from '../components/Select'
import { displayFileName } from '../lib/format'
import { geometryBounds } from '../reader/geometry'
import { useStore } from '../store'
import type { Note } from '../types'
import { openNoteSource } from './openSource'
import { sourceGroups, type SourcePoint } from './sourceLayout'
import { sourceStatus, statusLabel, type SourceStatusInput } from './sourceStatus'

interface SourceProps {
  note: Note
  input: SourceStatusInput
}

interface NoteSourcesProps extends SourceProps {
  open: boolean
  onRequestInsertSource?: () => void
}

function SourceDetail ({ note, input, id, wide }: SourceProps & { id: string; wide: boolean }) {
  const { status, label, title, anchor, resource, link } = sourceStatus(id, input)
  const legacy = !link && note.refs.find(ref => ref.id === id)
  const fileId = resource?.kind === 'document' ? resource.sourceId : legacy ? legacy.fileId : null
  const file = useStore(state => state.files.find(item => item.id === fileId))
  const course = useStore(state => state.courses.find(item => item.id === file?.courseId))
  const selector = anchor?.accepted.selector
  const paged = selector?.type === 'document-text' || selector?.type === 'document-region'
  const page = paged ? selector.page : legacy ? legacy.page : undefined
  const rects = selector?.type === 'document-text' ? selector.rects
    : selector?.type === 'document-region' ? [geometryBounds(selector.geometry)] : []
  const unavailable = ['missing', 'deleted', 'orphaned'].includes(status)
  const changed = file?.changed || (paged && anchor?.accepted.revision !== resource?.revision)
  const name = file ? displayFileName(file.name) : resource?.title || (unavailable ? '' : label)
  const quote = selector && 'quote' in selector ? selector.quote?.exact : legacy ? legacy.quote : ''
  const info = [course?.name, page && `第 ${page} 页`].filter(Boolean).join(' · ')
  return (
    <>
      {wide && file && !changed && !file.missing && !unavailable && selector?.type !== 'document-flow' && (
        <div className="note-source-paper" aria-hidden="true">
          <FilePreview file={file} page={page} width={220} fill />
          {rects?.map((rect, index) => rect && (
            <i key={index} style={{
              left: rect[0] * 100 + '%', top: rect[1] * 100 + '%',
              width: rect[2] * 100 + '%', height: rect[3] * 100 + '%'
            }} />
          ))}
        </div>
      )}
      {name && <strong title={name}>{name}</strong>}
      {info && <span title={info}>{info}</span>}
      {wide && quote && (!file || !paged || changed || unavailable) && <p>{quote}</p>}
      {unavailable || file?.missing
        ? <span className="note-source-error">{file?.missing ? '来源文件缺失' : statusLabel(status)}</span>
        : <button className="link" type="button" title={title} data-nav-jump="" onClick={() => void openNoteSource(note, id)}>
            {changed ? '资料已修改，重新定位' : resource?.kind === 'conversation' ? '回到会话' : resource?.kind === 'note' ? '打开笔记' : '回到原文'}
          </button>}
    </>
  )
}

export function NoteSources ({ note, input, open, onRequestInsertSource }: NoteSourcesProps) {
  const rail = useRef<HTMLElement>(null)
  const [points, setPoints] = useState<SourcePoint[]>([])
  const [selected, setSelected] = useState(0)
  const [wide, setWide] = useState(() => window.innerWidth >= 1200)

  useLayoutEffect(() => {
    if (!open) return
    const host = rail.current!.parentElement!
    const article = host.querySelector<HTMLElement>('.note-head')!
    const media = window.matchMedia('(min-width: 1200px)')

    const measure = () => {
      const base = host.getBoundingClientRect().top - host.scrollTop
      const body = host.querySelector<HTMLElement>('.wysiwyg-prose')
      const chips = Array.from(host.querySelectorAll<HTMLElement>('.wysiwyg-csref[data-ref]'))
      const items = chips.map(chip => {
        const paragraph = chip.closest('p')
        const previous = paragraph?.previousElementSibling
        const target = previous?.matches('blockquote') && paragraph?.firstElementChild?.contains(chip)
          ? previous : chip
        return { id: chip.dataset.ref!, top: Math.round(target.getBoundingClientRect().top - base) }
      })
      const first = Math.round((body?.getBoundingClientRect().top ?? article.getBoundingClientRect().bottom) - base)
      const ids = new Set(items.map(item => item.id))
      for (const ref of note.refs) {
        if (!ids.has(ref.id)) items.push({ id: ref.id, top: items.at(-1)?.top ?? first })
      }
      setWide(media.matches)
      setPoints(old => old.length === items.length && old.every((item, i) =>
        item.id === items[i].id && item.top === items[i].top) ? old : items)
    }

    // TipTap mounts React node views after the editor transaction. Measure the final
    // rendered lines again when font, image or block size changes.
    const editor = host.querySelector('.note-editor-content')!
    const resize = new ResizeObserver(measure)
    resize.observe(editor)
    resize.observe(article)
    const observer = new MutationObserver(measure)
    observer.observe(editor, { childList: true, subtree: true, attributeFilter: ['data-ref'] })
    media.addEventListener('change', measure)
    measure()
    return () => {
      resize.disconnect()
      observer.disconnect()
      media.removeEventListener('change', measure)
    }
  }, [note.refs, open])

  const groups = open ? sourceGroups(points, wide ? 485 : 0) : []
  const isEmpty = open && groups.length === 0

  return (
    <aside
      id="note-sources-rail"
      className={`note-sources${isEmpty ? ' is-empty' : ''}`}
      ref={rail}
      aria-label="侧边旁注"
      hidden={!open}
    >
      {isEmpty ? (
        <div className="note-sources-empty">
          <strong>暂无来源旁注</strong>
          <p>在正文插入来源后，可在此对照原文。</p>
          {onRequestInsertSource ? (
            <button type="button" className="link" onClick={onRequestInsertSource}>
              插入来源
            </button>
          ) : null}
        </div>
      ) : groups.map(({ top, entries }) => {
        const current = entries.find(item => item.number === selected) ?? entries[0]
        return (
          <section key={entries[0].number} style={{ top }}>
            {entries.length === 1 ? <b>来源 {current.number}</b> : (
              <Select className="select" aria-label="此处的来源" value={current.number}
                onChange={event => setSelected(Number(event.target.value))}>
                {entries.map(entry => (
                  <option value={entry.number} key={entry.number}>来源 {entry.number} · 共 {entries.length} 条</option>
                ))}
              </Select>
            )}
            <SourceDetail note={note} input={input} id={current.id} wide={wide} />
          </section>
        )
      })}
    </aside>
  )
}
