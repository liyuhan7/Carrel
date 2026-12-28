import type { ChatMessage, Citation, DocManifestEntry } from '../types'
import { flattenMessageUiToMarkdown } from './intelligentUi.ts'
import { answerRegionLocation } from '../region/source.ts'

export const INLINE_MARKER = /\[\[\s*(?:(c\d+)|(?:(D\d+)\s*[:：]\s*)?p\s*(\d+))\s*\]\]/gi

export interface CitationTarget {
  citation?: Citation
  number?: number
  page?: number
  fileId?: string
  docKey?: string
  ambiguous?: boolean
  groupedWithRegion?: boolean
}

/** A crop is a visual source, never a verified quotation. Old answers sometimes
 * repeated orphan ids in every table cell. Group them only for a single crop
 * without a text ledger or other attached sources. Keep the stored answer intact. */
export function messageCitationIndex (message: ChatMessage) {
  const { fileId, evidence, contextReceipt: receipt, docRegistry, citations = [] } = message
  const location = message.withImage && fileId ? answerRegionLocation(message) : undefined
  const region = location && fileId ? { fileId, page: location.selector.page, box: location.box } : undefined
  const groupIds = Boolean(region && receipt?.mode === 'selection' &&
    receipt.fileCount === 1 && receipt.pagesIncluded === 1 && !receipt.noteCount && !receipt.annotationCount &&
    !docRegistry?.some(doc => doc.fileId !== fileId) && !citations.length && !evidence?.hasTextLedger &&
    !evidence?.text && !evidence?.pages?.length && !evidence?.notes?.length && !evidence?.annotations &&
    !message.webSources?.length && !message.toolTrace?.length)
  return { ...citationIndex(message.content, citations, docRegistry, fileId, groupIds), region }
}

/** Explicit ids are answer-local. Legacy page references only qualify if unique
 * across the complete candidate set, before note-source filtering. */
export function citationIndex (
  content: string,
  citations: Citation[],
  registry: DocManifestEntry[] = [],
  defaultFileId?: string,
  groupRegionIds = false
) {
  const docs = new Map(registry.map(d => [d.docKey.toUpperCase(), d.fileId]))
  const byId = new Map<string, Citation[]>()
  const byPage = new Map<number, Citation[]>()
  const ordered: Citation[] = []
  const numbers = new Map<Citation, number>()
  const primary = defaultFileId ?? (registry.length === 1 ? registry[0].fileId : undefined)
  for (const c of citations) {
    if (!c.verified) continue
    if (c.citeId) {
      const id = c.citeId.toLowerCase()
      byId.set(id, [...byId.get(id) ?? [], c])
    }
    byPage.set(c.page, [...byPage.get(c.page) ?? [], c])
  }
  function resolve (marker: string): CitationTarget {
    const match = marker.matchAll(INLINE_MARKER).next().value
    if (!match || match[0] !== marker) return {}
    const id = match[1]?.toLowerCase()
    const key = match[2]?.toUpperCase()
    const page = match[3] ? Number(match[3]) : undefined
    const fileId = key ? docs.get(key) : primary
    const candidates = id ? byId.get(id) ?? [] : (byPage.get(page!) ?? []).filter(c => {
      if (!key) return true
      if (fileId && c.fileId) return c.fileId === fileId
      return c.docKey?.toUpperCase() === key
    })
    // An unqualified old page marker must not inherit another document's
    // excerpt merely because the primary document has no matching ledger row.
    const foreign = !id && !key && candidates.some(c => {
      const source = c.fileId ?? docs.get(c.docKey?.toUpperCase() ?? '')
      return source ? source !== primary : !!c.docKey || registry.length > 1
    })
    const c = candidates.length === 1 && !foreign ? candidates[0] : undefined
    const ambiguous = foreign || candidates.length > 1 || c?.ambiguous
    if (c) return {
      citation: c, number: numbers.get(c), ambiguous, page: c.page,
      fileId: c.fileId ?? (c.docKey ? docs.get(c.docKey.toUpperCase()) : fileId),
      docKey: c.docKey ?? key
    }
    if (id && groupRegionIds) return { groupedWithRegion: true }
    return { page, docKey: key, fileId: id ? undefined : fileId, ambiguous }
  }
  function add (c: Citation) {
    if (!numbers.has(c)) numbers.set(c, ordered.push(c))
  }
  const unresolved = new Set<string>()
  const groupedIds = new Set<string>()
  // Code examples are rendered literally and do not consume numbers, while
  // validated Intelligent UI blocks participate in citation ordering as prose.
  const prose = flattenMessageUiToMarkdown(content).replace(/(`+|~{3,})[\s\S]*?\1/g, '')
  for (const [marker, id] of prose.matchAll(INLINE_MARKER)) {
    const { citation, groupedWithRegion, docKey, page } = resolve(marker)
    if (citation) add(citation)
    else if (groupedWithRegion) groupedIds.add(id.toLowerCase())
    else unresolved.add(id?.toLowerCase() ?? `${docKey ?? ''}:p${page}`)
  }
  for (const c of citations) if (c.verified) add(c)
  return { ordered, resolve, unverified: unresolved.size, groupedIds: groupedIds.size }
}

interface CitationGroup {
  key: string
  fileId?: string
  page: number
  title: string
  rows: Array<{ citation: Citation; number: number }>
}

/** Keep same-named documents distinct, even when their page numbers coincide. */
export function citationGroups (ordered: Citation[], registry: DocManifestEntry[], defaultFileId?: string) {
  const groups = new Map<string, CitationGroup>()
  ordered.forEach((citation, i) => {
    const fileId = citation.fileId ?? (citation.docKey
      ? registry.find(d => d.docKey.toUpperCase() === citation.docKey?.toUpperCase())?.fileId : defaultFileId)
    const page = citation.page
    const key = JSON.stringify([fileId ?? citation.docKey, page])
    const doc = registry.find(d => d.fileId === fileId)
    const duplicate = doc && registry.some(d => d.fileId !== fileId && d.fileName === doc.fileName)
    const title = doc ? (duplicate ? doc.docKey + ' · ' : '') + doc.fileName : citation.docKey ?? '原资料'
    const group: CitationGroup = groups.get(key) ?? { key, fileId, page, title, rows: [] }
    group.rows.push({ citation, number: i + 1 })
    groups.set(key, group)
  })
  return [...groups.values()]
}
