import { createContext } from 'react'
import { hashString } from '../index/text'
import type { CardProgress } from '../lib/learningCards'
import { useStore } from '../store'

export const CardNoteId = createContext('')

// Both renderers use the schema-normalized JSON. Moving a card or editing
// nearby text keeps progress. Changed questions cannot inherit old answers.
export function useNoteCardProgress (noteId: string, raw: string, occurrence: number) {
  const key = hashString(raw) + '-' + occurrence
  const progress = useStore(s => s.notes.find(n => n.id === noteId)?.cardProgress?.[key])
  const save = useStore(s => s.saveNoteCardProgress)
  return { progress, setProgress: (next: CardProgress) => save(noteId, key, next) }
}
