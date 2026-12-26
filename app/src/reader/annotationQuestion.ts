import type { Anchor, ContentSelector } from '../shared/contracts/content'
import type { Annotation, SelectionDraft } from '../shared/contracts/reader'

/** Page markers and legacy point notes have hit boxes, not screenshot bounds. */
export function pageMarker (selector: Extract<ContentSelector, { type: 'document-region' }>, annotation?: Annotation) {
  if (annotation?.wholePage) return 'whole' as const
  const box = selector.geometry.type === 'rect' && selector.geometry.rect
  const legacyPoint = selector.point === undefined && annotation?.kind === 'note' && box &&
    box[2] <= 0.024001 && box[3] <= 0.024001 && (box[2] >= 0.023999 || box[3] >= 0.023999)
  if (selector.point || legacyPoint) return 'point' as const
}

/** Keep a click's hit box for navigation, but only send the page as its context. */
export function annotationQuestion (annotation: Annotation, anchor: Anchor, page: number) {
  const selector = anchor.accepted.selector
  const base = { resourceId: annotation.resourceId, revision: anchor.accepted.revision }
  let draft: SelectionDraft
  let pageContext: 'point' | 'whole' | undefined
  if (selector.type === 'document-text') {
    draft = { ...base, kind: 'text', text: selector.quote.exact,
      selector: { ...selector, annotationId: annotation.id, page } }
  } else if (selector.type === 'document-region') {
    pageContext = pageMarker(selector, annotation)
    draft = { ...base, kind: 'region', selector: { ...selector, annotationId: annotation.id, page } }
  } else return null

  const intro = pageContext ? '请讲解这一页的核心内容，并举一个例子。' : '请解释标记的内容，并举一个例子。'
  const question = annotation.doubt
    ? (annotation.body ? intro + '\n我的疑问：' + annotation.body : intro)
    : annotation.body ?? ''
  const text = draft.kind === 'text' ? draft.text : pageContext ? '仅参考所在页，不识别点击位置' : '区域标注'
  return { question, selection: { page, draft, text, pageContext } }
}
