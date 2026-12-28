import type { ChatMessage, FileRec } from '../types'
import type { NoteSourceCandidate } from '../notes/contracts'
import { effectivePdfRevision, isPdfMode } from '../lib/office.ts'
import { cropBounds } from './bounds.ts'

/** Old answers retained only the bounding box, never infer an annotation from its page. */
export function answerRegionLocation (message: ChatMessage) {
  const evidence = message.evidence
  if (!evidence?.region || !message.page || message.page < 1 || !Number.isSafeInteger(message.page)) return
  const draft = evidence.regionDraft
  const rect = evidence.rects?.[0]
  const selector = draft?.selector ?? (rect && { type: 'document-region' as const, page: message.page,
    geometry: { type: 'rect' as const, rect } })
  if (!selector || selector.page !== message.page) return
  const box = cropBounds(selector.geometry)
  if (!box) return
  // A quick prompt may carry an existing selection without being initiated
  // by that annotation. Keep the region, but never manufacture a backlink.
  const source = selector.annotationId && selector.annotationId !== message.originAnnotationId
    ? { ...selector, annotationId: undefined } : selector
  return { selector: source, box, revision: draft?.revision ?? evidence.hash }
}

export function answerRegion (message: ChatMessage, resourceId: string): NoteSourceCandidate | undefined {
  const location = answerRegionLocation(message)
  if (!location) return
  const draft = message.evidence?.regionDraft
  return {
    resourceId, selector: location.selector, revision: location.revision,
    ...(draft?.previewImageId && { regionImageId: draft.previewImageId }),
    relation: 'derived_from', selected: true
  }
}

/** Re-probe the actual file: persisted flags and cached PDF pages can be stale. */
export async function checkRegionFile (file: FileRec, revision: string, page?: number) {
  if (file.missing || !isPdfMode(file)) throw new Error('原资料或预览不可用，无法定位框选区域')
  const legacy = revision === '0'
  if (!page || page < 1 || (file.pageCount && page > file.pageCount) ||
    (legacy ? file.changed : revision !== effectivePdfRevision(file))) {
    throw new Error('资料版本或页码已改变，无法确认框选位置，已保留摘录')
  }
  await checkFileRevision(file)
}

/** Also used when following a citation while the reader still has the old file cached. */
export async function checkFileRevision (file: FileRec) {
  const check = async (path: string, hash: string) => {
    const info = await window.cs.probe(path).catch(() => null)
    if (!info) throw new Error('找不到原资料或预览，已保留摘录')
    if (info.hash !== hash) throw new Error('资料已在外部修改，无法确认原文位置，请从资料库重新打开。')
  }
  await check(file.path, file.hash)
  if (file.kind !== 'pdf' && file.pdfPreview) await check(file.pdfPreview.path, file.pdfPreview.pdfHash)
}
