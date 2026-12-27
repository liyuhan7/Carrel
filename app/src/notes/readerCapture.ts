import type { FileRec } from '../types'
import type { ContentSelector } from '../shared/contracts/content'
import type { Annotation } from '../shared/contracts/reader'
import { regionInput, saveRegionImage } from '../region/region'
import { pageMarker } from '../reader/annotationQuestion'
import { buildCaptureMarkdown, regionCaptureMarkdown, sourceLabel } from './capture'

/** Both the reader and the note's source picker must keep the same marker identity. */
export function annotationCapture (
  selector: Extract<ContentSelector, { type: 'document-region' | 'document-text' }>,
  annotation: Annotation, revision: string, page: number, includeComment: boolean
) {
  const base = { resourceId: annotation.resourceId, revision }
  const origin = { page, annotationId: annotation.id }
  if (selector.type === 'document-text') {
    const text = [selector.quote.exact, includeComment && annotation.body].filter(Boolean).join('\n')
    return { text, textAnchor: { ...base, kind: 'text' as const, text, selector: { ...selector, ...origin } } }
  }
  const marker = pageMarker(selector, annotation)
  const label = marker === 'whole' ? '整页疑问' : marker ? '点批注' : '框选截图'
  return {
    text: annotation.body?.trim() || '第 ' + page + ' 页' + label,
    region: { ...base, kind: 'region' as const, selector: { ...selector, ...origin, ...(marker && { point: true }) } }
  }
}

/** One path for the selection menu, annotation card and both note-side actions. */
export async function readerCapture (
  file: FileRec, resourceId: string, selector: ContentSelector, revision: string | undefined,
  page: number, text: string, withSource: boolean, annotations: Annotation[]
) {
  const annotation = selector.type === 'document-region' || selector.type === 'document-text'
    ? annotations.find(a => a.id === selector.annotationId && a.resourceId === resourceId) : undefined
  if (selector.type === 'document-text' && annotation) {
    return buildCaptureMarkdown({
      quote: selector.quote.exact, comment: annotation.body, label: sourceLabel(file.name, page), withSource
    })
  }
  if (selector.type !== 'document-region' || pageMarker(selector, annotation)) {
    return buildCaptureMarkdown({ quote: text, label: sourceLabel(file.name, page), withSource })
  }
  if (!revision) throw new Error('缺少框选位置的资料版本，请重新框选')
  const { image } = await regionInput(file, { kind: 'region', selector, revision, resourceId }, true)
  if (!image) throw new Error('无法裁剪该区域，请重新框选')
  return regionCaptureMarkdown(await saveRegionImage(image), selector.page, annotation?.body ?? '', file.name, withSource)
}
