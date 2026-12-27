import type { ChatMessage, FileRec } from '../types'
import { effectivePdfRevision } from '../lib/office'

/** The changed flag refers to the original import, which can predate this answer. */
export function evidenceVersionChanged (message: ChatMessage, file: FileRec, page: number, hasRects: boolean) {
  const evidence = file.id === message.fileId ? message.evidence : undefined
  const hash = evidence?.hash || message.docRegistry?.find(d => d.fileId === file.id)?.hash
  const region = hasRects ? evidence?.regionDraft : undefined
  if (region && (region.selector.page !== page || region.revision !== effectivePdfRevision(file))) return true
  if (hasRects && evidence?.region && !region && file.kind !== 'pdf') return true
  return hash ? hash !== file.hash : !region && !!file.changed
}
