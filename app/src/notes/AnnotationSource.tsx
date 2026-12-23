import { createContext, useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useStore } from '../store'
import type { Note } from '../types'
import type { Annotation } from '../shared/contracts/reader'
import { annotationNoteLinks, annotationTurns, noteAnnotationSources } from '../reader/backlinks'
import { useNoteUi } from './ui'

export const AnnotationSources = createContext<ReadonlyMap<string, Annotation>>(new Map())

export function useAnnotationSources (note: Note) {
  const annotations = useStore(s => s.annotations)
  // Token updates on a streaming answer should not rebuild every note shortcut.
  const messages = useStore(useShallow(s => s.messages.filter(m => m.originAnnotationId && m.status !== 'streaming')))
  const sessions = useStore(s => s.sessions)
  const links = useStore(s => s.links)
  const anchors = useStore(s => s.anchors)
  const resources = useStore(s => s.resources)
  const blocks = useStore(s => s.noteBlocks[note.id])
  const turns = useMemo(() => annotationTurns(messages, sessions), [messages, sessions])
  return useMemo(() => {
    if (!blocks?.length || !annotations.length) return new Map<string, Annotation>()
    const rows = annotationNoteLinks({ notes: [note], links, anchors, resources }, turns, { [note.id]: blocks })
    return noteAnnotationSources(rows, annotations, links, anchors, note.body)
  }, [note, blocks, annotations, links, anchors, resources, turns])
}

export async function revealAnnotation (id: string) {
  const state = useStore.getState()
  const annotation = state.annotations.find(item => item.id === id)
  if (!annotation) return state.notify('原标注已删除，笔记内容仍保留', 'error')
  const resource = state.resources[annotation.resourceId]
  const file = state.files.find(item => item.id === resource?.sourceId)
  if (!file || file.missing || resource?.kind !== 'document' || resource.availability === 'missing' || resource.availability === 'deleted') {
    return state.notify('无法打开原标注，请先恢复来源资料', 'error')
  }
  try {
    if (state.view !== 'workspace' || state.workspace.activeTab !== file.id) await state.openFile(file.id)
    const current = useStore.getState()
    if (current.view !== 'workspace' || current.workspace.activeTab !== file.id) return
    current.setReaderPanel('doc')
    useNoteUi.setState({ annotationJump: { fileId: file.id, annotationId: id } })
  } catch {
    state.notify('打开原标注失败，请检查来源资料', 'error')
  }
}

export function annotationLabel (item: Annotation) {
  return item.kind === 'note' ? '原批注' : '原标注'
}

export function annotationTitle (item: Annotation) {
  return '查看' + annotationLabel(item) + (item.body ? ' · ' + item.body.slice(0, 80) : '')
}

export function AnnotationSource ({ item, detail }: { item: Annotation; detail?: boolean }) {
  return (
    <button type="button" className="note-annotation-source" data-nav-jump=""
      title={annotationTitle(item)} onMouseDown={event => event.preventDefault()}
      onClick={event => { event.stopPropagation(); void revealAnnotation(item.id) }}>
      ↗ {annotationLabel(item)}{detail && item.body ? ' · ' + item.body.slice(0, 16) : ''}
    </button>
  )
}
