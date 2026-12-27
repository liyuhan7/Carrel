import type { Rect } from '../shared/contracts/content'
import type { Annotation, AnnotationStyle, ResolvedAnnotation, SelectionDraft } from '../shared/contracts/reader'
import { rectsFromRange } from '../lib/textLayer'

export type MarkKind = 'highlight' | 'underline' | 'strikethrough'
export interface MarkPiece {
  selection: SelectionDraft
  style: AnnotationStyle
}

interface Glyph {
  node: Text
  start: number
  end: number
  x: number
  y: number
}

function overlaps ([x, y, w, h]: Rect, [left, top, width, height]: Rect) {
  return x < left + width && left < x + w && y < top + height && top < y + h
}

// Use actual glyph positions so repeated quotes, proportional fonts and zoom
// do not require guessing character offsets from a rectangle's width.
function glyphsOnPage (page: HTMLElement, relevant: Rect[]) {
  const box = page.getBoundingClientRect()
  const glyphs: Glyph[] = []
  const range = document.createRange()
  for (const span of page.querySelectorAll('.textLayer span')) {
    const node = span.firstChild
    if (!(node instanceof Text)) continue
    const bounds = span.getBoundingClientRect()
    const rect: Rect = [(bounds.left - box.left) / box.width, (bounds.top - box.top) / box.height,
      bounds.width / box.width, bounds.height / box.height]
    if (!relevant.some(area => overlaps(area, rect))) continue
    let end = 0
    for (const character of node.data) {
      const start = end
      end += character.length
      if (!character.trim()) continue
      range.setStart(node, start)
      range.setEnd(node, end)
      const glyph = range.getBoundingClientRect()
      glyphs.push({ node, start, end,
        x: (glyph.left + glyph.width / 2 - box.left) / box.width,
        y: (glyph.top + glyph.height / 2 - box.top) / box.height })
    }
  }
  return glyphs
}

export function planTextMark (draft: SelectionDraft, kind: MarkKind, style: AnnotationStyle, items: ResolvedAnnotation[]) {
  const selector = draft.selector
  if (selector.type !== 'document-text' || !selector.rects?.length) return
  const selected = selector.rects
  const candidates = items.filter(({ annotation, page, rects }) =>
    annotation.resourceId === draft.resourceId && page === selector.page && annotation.kind === kind &&
    !annotation.doubt && !annotation.body && rects?.some(rect => selected.some(area => overlaps(rect, area))))
  if (!candidates.length) return
  const page = document.querySelector<HTMLElement>('[data-pdf-page="' + selector.page + '"]')
  if (!page) throw new Error('请等待页面加载完成后再标记')
  const glyphs = glyphsOnPage(page, [...selected, ...candidates.flatMap(item => item.rects ?? [])])
  const coveredBy = (rects: Rect[]) => glyphs.map(glyph => rects.some(([x, y, w, h]) =>
    glyph.x >= x && glyph.x < x + w && glyph.y >= y && glyph.y < y + h))
  const picked = coveredBy(selected)
  if (!picked.some(Boolean)) throw new Error('无法定位选中文字，请重新选择')
  const existing = candidates.map(item => ({ annotation: item.annotation, mask: coveredBy(item.rects ?? []) }))
    .filter(item => item.mask.some((value, i) => value && picked[i]))
  if (!existing.length) return
  const missing = picked.map((value, i) => value && !existing.some(item => item.mask[i]))
  const remove: Annotation[] = []
  const add: MarkPiece[] = []
  const appendRuns = (mask: boolean[], style: AnnotationStyle) => {
    for (let i = 0; i < mask.length; i++) {
      if (!mask[i]) continue
      const first = glyphs[i]
      while (mask[i + 1]) i++
      const last = glyphs[i]
      const range = document.createRange()
      range.setStart(first.node, first.start)
      range.setEnd(last.node, last.end)
      const text = range.toString().replace(/\s+/g, ' ').trim()
      const rects = rectsFromRange(page, range)
      if (!text || !rects.length) throw new Error('无法定位标记边界，请重新选择')
      add.push({ style, selection: {
        ...draft, kind: 'text', text, selector: { ...selector, rects, quote: { exact: text } }
      } })
    }
  }
  if (missing.some(Boolean)) {
    appendRuns(missing, style)
  } else {
    for (const { annotation, mask } of existing) {
      remove.push(annotation)
      appendRuns(mask.map((value, i) => value && !picked[i]), annotation.style)
    }
  }
  return { remove, add }
}
