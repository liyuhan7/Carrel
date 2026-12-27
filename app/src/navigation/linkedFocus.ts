import { useStore } from '../store'
import { locateQuoteRects } from '../lib/textLayer'
import { findRangesInContainer } from '../lib/domPreview'
import { effectivePdfRevision } from '../lib/office'
import { evidenceVersionChanged } from '../evidence/revision'
import { cropBounds } from '../region/bounds'
import type { Rect } from '../types'

/** Preview related passages in visible panels only. Hover never opens a file or scrolls. */
export function observeLinks () {
  // Only source references can preview their target. A backlink to a note
  // would otherwise resolve to the message containing the backlink itself.
  const trigger = '.cite,[data-ref],.evidence-jump'
  const clear = () => {
    document.querySelectorAll('.source-glow').forEach(el=>el.classList.remove('source-glow'))
    document.querySelectorAll('.source-overlay').forEach(el=>el.remove())
    CSS.highlights?.delete('source-glow')
  }
  const preview = (e:Event) => {
    const el = e.target instanceof Element ? e.target.closest<HTMLElement>(trigger) : null
    if (!el) return
    clear()
    const s = useStore.getState()
    const linkId = el.dataset.ref
    const messageId = el.closest<HTMLElement>('[data-message-id]')?.dataset.messageId
    const msg = s.messages.find(m=>m.id===messageId)
    const resolve = (id?:string) => {
      const link = id && s.links[id]
      const anchor = link ? s.anchors[link.toAnchorId] : undefined
      return { revision: anchor?.accepted.revision, selector:anchor?.accepted.selector, source:anchor && s.resources[anchor.resourceId]?.sourceId }
    }
    const {selector,source} = resolve(linkId)
    const page = selector && 'page' in selector ? selector.page : Number(el.dataset.page ?? 1)
    const doc = source || el.dataset.fileId || msg?.fileId
    let quote = ''
    let boxes: Rect[] | undefined
    if (selector?.type === 'message') {
      document.querySelectorAll<HTMLElement>('[data-message-id]').forEach(row=>{
        if (row.dataset.messageId === selector.messageId) row.classList.add('source-glow')
      })
    } else if (selector?.type === 'document-region') {
      const file = s.files.find(file => file.id === source)
      const { revision } = resolve(linkId)
      if (!file || file.missing || (revision === '0' ? file.changed : revision !== effectivePdfRevision(file))) return
      const box = cropBounds(selector.geometry)
      if (box) boxes = [box]
    } else if (selector?.type === 'document-text' || selector?.type === 'document-flow') {
      quote = selector.quote.exact
      if (selector.type === 'document-text') boxes = selector.rects
    } else if (el.matches('.evidence-jump') && el.dataset.quote == null) {
      boxes = msg?.evidence?.rects
      quote = msg?.evidence?.text ?? ''
    } else quote = el.dataset.quote ?? ''
    el.classList.add('source-glow')
    document.querySelectorAll<HTMLElement>(trigger).forEach(other=>{
      const id = other.dataset.ref
      const ref = resolve(id)
      const sel = ref.selector
      const mid = other.closest<HTMLElement>('[data-message-id]')?.dataset.messageId
      // An answer-level link doesn't establish which of its citations a note kept.
      const sameQuote = quote && ref.source===doc && sel?.type==='document-text' && sel.page===page && sel.quote.exact===quote
      const samePage = other.matches('.cite') && quote && Number(other.dataset.page)===page &&
        (other.dataset.fileId || s.messages.find(m=>m.id===mid)?.fileId)===doc && other.dataset.quote===quote
      if ((id && id===linkId) || sameQuote || samePage) other.classList.add('source-glow')
    })
    if (!doc || doc!==s.workspace.activeTab || !Number.isInteger(page)) return
    const file = s.files.find(f => f.id === doc)
    if (msg && file && evidenceVersionChanged(msg, file, page, !!boxes?.length)) return
    const surface = document.querySelector<HTMLElement>('[data-pdf-page="'+page+'"]')
    if (surface) {
      for (const [x,y,w,h] of (boxes?.length ? boxes : locateQuoteRects(surface,quote))) {
        const mark = document.createElement('span')
        mark.className='source-overlay'
        Object.assign(mark.style,{left:x*100+'%',top:y*100+'%',width:w*100+'%',height:h*100+'%'})
        surface.append(mark)
      }
    }
    const md = document.querySelector<HTMLElement>('.md-page')
    if (md && quote && CSS.highlights) CSS.highlights.set('source-glow',new Highlight(...findRangesInContainer(md,quote)))
  }
  const leave = (e:Event) => { if (e.target instanceof Element && e.target.closest(trigger)) clear() }
  const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') clear() }
  document.addEventListener('keydown', escape)
  document.addEventListener('pointerover',preview)
  document.addEventListener('focusin',preview)
  document.addEventListener('pointerout',leave)
  document.addEventListener('focusout',leave)
  document.addEventListener('click',clear)
  return ()=>{
    clear()
    document.removeEventListener('keydown', escape)
    document.removeEventListener('pointerover',preview)
    document.removeEventListener('focusin',preview)
    document.removeEventListener('pointerout',leave)
    document.removeEventListener('focusout',leave)
    document.removeEventListener('click',clear)
  }
}
