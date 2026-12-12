import type { Note } from '../types'

/** Preserve readable labels without exposing internal link IDs in lists. */
export function noteExcerpt (body: string): string {
  return body
    .replace(/\(csref:[^)]+\)/g, '')
    .replace(/[#>*`\n\-[\]()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function sourceCount (note: Pick<Note, 'refs' | 'body'>): number {
  const ids = new Set(note.refs.map((ref) => ref.id))
  for (const match of note.body.matchAll(/\]\(csref:([^\s)]+)\)/g)) ids.add(match[1])
  return ids.size
}
