import type { Note, RewriteState } from '../types'

export type RewriteTarget = Pick<RewriteState, 'noteId' | 'sourceBody' | 'start' | 'end' | 'original'>

// A selection can touch just the label or the ID without containing "csref:".
export function touchesSource (body: string, start: number, end: number): boolean {
  for (const match of body.matchAll(/\[[^\]\n]*\]\(csref:[^)\n]+\)/g)) {
    if (start < match.index + match[0].length && end > match.index) return true
  }
  return body.slice(start, end).includes('csref:')
}

// Checking just the selected substring is unsafe if the same text occurs twice.
export function matchesRewriteTarget (note: Pick<Note, 'id' | 'body'>, target: RewriteTarget): boolean {
  const { start, end, original } = target
  return note.id === target.noteId && note.body === target.sourceBody &&
    Number.isInteger(start) && Number.isInteger(end) && start >= 0 && end > start && end <= note.body.length &&
    Boolean(original.trim()) && note.body.slice(start, end) === original && !touchesSource(note.body, start, end)
}

export function rewrittenBody (note: Pick<Note, 'id' | 'body'>, rewrite: RewriteState): string | null {
  if (rewrite.status !== 'done' || !rewrite.text.trim() || !matchesRewriteTarget(note, rewrite)) return null
  return note.body.slice(0, rewrite.start) + rewrite.text + note.body.slice(rewrite.end)
}
