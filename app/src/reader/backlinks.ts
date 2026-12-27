import type { ChatMessage, Session } from '../types'
import type { Anchor, ContentLink } from '../shared/contracts/content'
import type { Annotation } from '../shared/contracts/reader'
import type { LinkedNoteRef, RelationGraphState } from '../shared/services/relations'
import type { NoteBlock } from '../notes/contracts'

export interface ReaderBacklink {
  noteId: string
  title: string
  blockId?: string
  linkId?: string
  annotationId?: string
  page?: number
  quote?: string
  excerpt?: string
  viaAnswer?: boolean
  passage?: number
}

export function readerBacklinks (
  entries: LinkedNoteRef[], links: Record<string, ContentLink>, anchors: Record<string, Anchor>,
  blocksByNote: Record<string, NoteBlock[]>
): ReaderBacklink[] {
  const rows: ReaderBacklink[] = []
  for (const { note, items } of entries) {
    const blocks = blocksByNote[note.id] ?? []
    const title = note.title || '未命名笔记'
    if (!items.length) rows.push({ noteId: note.id, title })
    for (const item of items) {
      const link = item.linkId && links[item.linkId]
      const target = link ? anchors[link.toAnchorId]?.accepted.selector : undefined
      const annotationId = target && 'annotationId' in target ? target.annotationId : undefined
      // When the original block was split, the inline source still identifies the passage.
      const block = blocks.find(b => b.blockId === item.blockId) ??
        (item.linkId ? blocks.find(b => b.text.includes('csref:' + item.linkId + ')')) : undefined)
      rows.push({
        noteId: note.id, title, annotationId, linkId: item.linkId, page: item.page,
        quote: item.quote, blockId: block?.blockId ?? item.blockId, excerpt: block?.text
      })
    }
  }
  return rows
}

/** Only follow retained source links. A matching page and quote cannot identify an annotation. */
export function forAnnotation (rows: ReaderBacklink[], annotation: Annotation) {
  const unique = new Map<string, ReaderBacklink>()
  for (const row of rows) {
    if (row.annotationId !== annotation.id || !row.blockId) continue
    const key = JSON.stringify([row.noteId, row.blockId])
    if (!unique.has(key) || row.viaAnswer) unique.set(key, row)
  }
  return [...unique.values()]
}

export function annotationNoteLinks (
  state: Pick<RelationGraphState, 'links' | 'anchors' | 'resources' | 'notes'>,
  turns: Map<string, AnnotationTurn[]>, blocksByNote: Record<string, NoteBlock[]>
) {
  const answers = new Map<string, AnnotationTurn>()
  for (const group of turns.values()) {
    for (const turn of group) answers.set(turn.messageId, turn)
  }
  const notes = new Map(state.notes.map(note => [note.id, note]))
  const rows: ReaderBacklink[] = []
  for (const link of Object.values(state.links)) {
    const from = state.anchors[link.fromAnchorId]
    const to = state.anchors[link.toAnchorId]
    const source = from && state.resources[from.resourceId]
    const target = to && state.resources[to.resourceId]
    if (source?.kind !== 'note' || !target) continue
    const note = notes.get(source.sourceId)
    if (!note) continue
    const selector = to.accepted.selector
    let annotationId: string | undefined
    if (target.kind === 'document' && (selector.type === 'document-region' || selector.type === 'document-text')) {
      annotationId = selector.annotationId
    } else if (target.kind === 'conversation' && selector.type === 'message') {
      const turn = answers.get(selector.messageId)
      if (turn?.sessionId === target.sourceId) annotationId = turn.annotationId
    }
    if (!annotationId) continue
    const blocks = blocksByNote[note.id] ?? []
    const origin = from.accepted.selector
    const token = 'csref:' + link.id + ')'
    // Removing a source chip in either editor can leave an old ContentLink in storage.
    const visible = note.body.includes(token)
    if (!visible && (!from.snapshot?.text || from.snapshot.text.includes(token))) continue
    const anchored = origin.type === 'note-block' && blocks.find(block => block.blockId === origin.blockId)
    const block = anchored || blocks.find(block => block.text.includes(token))
    if (!block) continue
    rows.push({
      noteId: note.id, title: note.title || '未命名笔记', linkId: link.id, annotationId,
      blockId: block.blockId, excerpt: block.text,
      passage: blocks.filter(item => item.from <= block.from && item.text.trim()).length,
      viaAnswer: selector.type === 'message' || link.relation === 'derived_from'
    })
  }
  return rows
}

export interface AnnotationTurn {
  annotationId: string
  sessionId: string
  messageId: string
  question: string
  createdAt: number
}

/** Invert the same proven links shown in the annotation card. One capture can
 * have both an AI answer and its screenshot in the footer. Show one shortcut. */
export function noteAnnotationSources (
  rows: ReaderBacklink[], annotations: Annotation[], links: Record<string, ContentLink>,
  anchors: Record<string, Anchor>, body: string
) {
  const byId = new Map(annotations.map(a => [a.id, a]))
  const sources = new Map<string, Annotation>()
  const seen = new Map<string, string>()
  for (const { annotationId, blockId, linkId } of rows) {
    if (!annotationId || !linkId || !blockId || !body.includes('](csref:' + linkId + ')')) continue
    const annotation = byId.get(annotationId)
    const target = anchors[links[linkId]?.toAnchorId]
    if (!annotation || !target) continue
    const message = target.accepted.selector.type === 'message'
    if (!message && target.resourceId !== annotation.resourceId) continue
    const key = JSON.stringify([blockId, annotationId])
    const previous = seen.get(key)
    if (previous && !message) continue
    if (previous) sources.delete(previous)
    seen.set(key, linkId)
    sources.set(linkId, annotation)
  }
  return sources
}

/** Use the two ends of an explicit turn. Never infer the origin from page context. */
export function annotationTurns (messages: ChatMessage[], sessions: Session[]) {
  const active = new Set(sessions.filter(session => !session.archivedAt).map(session => session.id))
  const byId = new Map(messages.map(message => [message.id, message]))
  const byAnnotation = new Map<string, AnnotationTurn[]>()
  for (const answer of messages) {
    const { originAnnotationId: id, questionMessageId, sessionId } = answer
    if (!id || !questionMessageId || !active.has(sessionId) || answer.role !== 'assistant') continue
    if ((answer.status !== 'done' && answer.status !== 'stopped') || !answer.content.trim()) continue
    const prompt = byId.get(questionMessageId)
    if (prompt?.role !== 'user' || prompt.sessionId !== sessionId || prompt.originAnnotationId !== id) continue
    const rows = byAnnotation.get(id) ?? []
    rows.push({ annotationId: id, sessionId, messageId: answer.id, question: prompt.content, createdAt: prompt.createdAt })
    byAnnotation.set(id, rows)
  }
  for (const rows of byAnnotation.values()) rows.sort((a, b) => b.createdAt - a.createdAt)
  return byAnnotation
}
