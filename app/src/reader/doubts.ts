import type { Annotation, SelectionDraft } from '../shared/contracts/reader'
import type { Anchor, Resource } from '../shared/contracts/content'
import type { FileRec } from '../types'

export interface Doubt {
  file: FileRec
  annotation: Annotation
  page: number
  quote?: string
}

/** Derive the list from live materials; moves, trash and restoration need no secondary index. */
export function listDoubts (
  files: FileRec[], annotations: Annotation[], resources: Record<string, Resource>, anchors: Record<string, Anchor>
): Doubt[] {
  const byId = new Map(files.map(file => [file.id, file]))
  const result: Doubt[] = []
  for (const annotation of annotations) {
    if (!annotation.doubt) continue
    const resource = resources[annotation.resourceId]
    const file = resource?.kind === 'document' && byId.get(resource.sourceId)
    if (!file) continue
    const selector = anchors[annotation.anchorId]?.accepted.selector
    const page = selector && 'page' in selector ? selector.page : 1
    result.push({ file, annotation, page, quote: selector?.type === 'document-text' ? selector.quote.exact : undefined })
  }
  return result.sort((a, b) => a.file.name.localeCompare(b.file.name, 'zh-CN', { numeric: true }) ||
    a.page - b.page || a.annotation.createdAt - b.annotation.createdAt)
}

export function pageDoubtSelection (resourceId: string, revision: string, page: number): SelectionDraft {
  return {
    kind: 'region', resourceId, revision,
    selector: { type: 'document-region', page, point: true, geometry: { type: 'rect', rect: [0.92, 0.035, 0.04, 0.04] } }
  }
}

export function doubtTitle ({ annotation, quote, page }: Doubt): string {
  return annotation.body || quote || (annotation.wholePage ? '第 ' + page + ' 页' : '这处区域')
}
