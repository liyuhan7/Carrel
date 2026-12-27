import { answerRegion } from '../region/source.ts'
import type { ChatMessage, FileRec } from '../types'
import type { Resource, ResourceRef } from '../shared/contracts/content'
import type { NoteSourceCandidate } from './contracts'
import { citationIndex } from '../lib/citations.ts'
import { cardAnswerRevision } from '../index/units.ts'
import { citationMarkers, stripCiteMarkers } from './capture.ts'

/** Both direct save and the editable draft use the answer's original document identities. */
export async function answerSources (
  message: ChatMessage, text: string, excerpt: boolean, files: FileRec[],
  ensureResource: (ref: ResourceRef & { title?: string }) => Promise<Resource>,
  sessionTitle?: string
) {
  const conversation = await ensureResource({
    kind: 'conversation', sourceId: message.sessionId, title: sessionTitle || undefined
  })
  const candidates: NoteSourceCandidate[] = [{
    resourceId: conversation.id,
    selector: { type: 'message', messageId: message.id, cardRevision: cardAnswerRevision(message.content),
      quote: { exact: stripCiteMarkers(text) } },
    relation: 'derived_from',
    selected: true
  }]
  const resourceTitles: Record<string, string | undefined> = {}
  const docKeyToResourceId: Record<string, string | undefined> = {}
  const registry = message.docRegistry ?? []
  const displayName = (file: FileRec) => {
    const doc = registry.find(d => d.fileId === file.id)
    return doc && registry.some(d => d.fileId !== file.id && d.fileName === doc.fileName)
      ? doc.docKey + ' · ' + file.name : file.name
  }
  const index = citationIndex(message.content, message.citations ?? [], registry, message.fileId)
  const markers = new Set(citationMarkers(message.content))
  const selectedMarkers = new Set(citationMarkers(text))
  const resources = new Map<string, Resource>()
  for (const [position, citation] of index.ordered.entries()) {
    if (!citation.verified) continue
    const entry = registry.find(item => item.docKey.toUpperCase() === citation.docKey?.toUpperCase())
    const fileId = citation.fileId ?? entry?.fileId ?? (!citation.docKey ? message.fileId : undefined)
    const file = files.find(item => item.id === fileId)
    if (!file) continue
    const resource = resources.get(file.id) ?? await ensureResource({ kind: 'document', sourceId: file.id, title: file.name })
    resources.set(file.id, resource)
    resourceTitles[resource.id] = displayName(file)
    if (entry) docKeyToResourceId[entry.docKey.toUpperCase()] = resource.id
    const resolved = [...markers].filter(marker => index.resolve(marker).citation === citation)
    candidates.push({
      resourceId: resource.id,
      selector: { type: 'document-text', page: citation.page, quote: { exact: citation.quote } },
      relation: 'derived_from',
      markers: resolved,
      citationNumber: position + 1,
      selected: !excerpt || resolved.some(marker => selectedMarkers.has(marker))
    })
  }
  const original = files.find(file => file.id === message.fileId)
  if (original && message.evidence?.region) {
    const resource = resources.get(original.id) ?? await ensureResource({
      kind: 'document', sourceId: original.id, title: original.name
    })
    const region = answerRegion(message, resource.id)
    if (region) {
      resourceTitles[resource.id] = displayName(original)
      // Older messages have coordinates but no image. Recreate the crop only
      // if the exact original revision is still available. Never replace the
      // message's region with today's page when the file has changed.
      if (!region.regionImageId && region.revision && region.selector.type === 'document-region' &&
        !original.missing && typeof window !== 'undefined' && window.cs) {
        try {
          const { regionInput, saveRegionImage } = await import('../region/region')
          const crop = await regionInput(original, {
            kind: 'region', resourceId: resource.id, revision: region.revision, selector: region.selector
          }, true)
          if (crop.image) region.regionImageId = await saveRegionImage(crop.image)
        } catch {
          // The answer is still useful. Show that only the location could be retained.
        }
      }
      candidates.push(region)
    }
  }
  return { candidates, resourceTitles, docKeyToResourceId }
}
