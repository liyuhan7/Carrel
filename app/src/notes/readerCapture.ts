import type { FileRec } from '../types'
import type { ContentSelector } from '../shared/contracts/content'
import type { Annotation } from '../shared/contracts/reader'
import { regionInput, saveRegionImage } from '../region/region'
import { buildCaptureMarkdown, regionCaptureMarkdown, sourceLabel } from './capture'

/** One path for the selection menu, annotation card and both note-side actions. */
export async function readerCapture (
  file: FileRec, resourceId: string, selector: ContentSelector, revision: string | undefined,
  page: number, text: string, withSource: boolean, annotations: Annotation[]
) {
  if (selector.type !== 'document-region' || selector.point) {
    return buildCaptureMarkdown({ quote: text, label: sourceLabel(file.name, page), withSource })
  }
  if (!revision) throw new Error('缺少框选位置的资料版本，请重新框选')
  const { image } = await regionInput(file, { kind: 'region', selector, revision, resourceId }, true)
  if (!image) throw new Error('无法裁剪该区域，请重新框选')
  const comment = annotations.find(a => a.id === selector.annotationId && a.resourceId === resourceId)?.body
  return regionCaptureMarkdown(await saveRegionImage(image), selector.page, comment ?? '', file.name, withSource)
}
