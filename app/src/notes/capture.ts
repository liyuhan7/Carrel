// Capture helpers shared by the reader entry, the notes entry and AI drafts.
// Pure functions only: no React, no store access.

import type { CapturePlacement, NoteBlock, NoteSourceCandidate, WritingPosition } from './contracts'
import { placementFromPosition } from './placement.ts'
import { stripCiteLines } from '../lib/verify.ts'

export interface CaptureSource {
  fileId: string
  fileName: string
  page: number
  text: string
}

// Skip literal code before reading citation markers, including in a selection
// which only contains one line of an example.
const CODE = /(^[ \t]{0,3}(\x60{3,}|~{3,})[^\n]*\n[\s\S]*?^[ \t]{0,3}\2[ \t]*$|(\x60+)[^\n]*?\3)/gm
const MARKER = /[ \t]*(\[\[\s*(?:c\d+|(?:d\d+\s*[:：]\s*)?p\s*\d+)\s*\]\])/gi

function outsideCode (text: string, transform: (part: string) => string) {
  let cursor = 0
  let output = ''
  for (const match of text.matchAll(CODE)) {
    output += transform(text.slice(cursor, match.index)) + match[0]
    cursor = match.index + match[0].length
  }
  return output + transform(text.slice(cursor))
}

function normalize (marker: string) {
  return marker.replace(/\s+/g, '').replace('：', ':').toLowerCase()
}

export function citationMarkers (content: string) {
  const markers: string[] = []
  outsideCode(content, part => {
    for (const match of part.matchAll(MARKER)) markers.push(normalize(match[1]))
    return ''
  })
  return markers
}

export function stripCiteMarkers (text: string): string {
  return outsideCode(stripCiteLines(text), part => part.replace(MARKER, '')).trim()
}

export function sourceGroups (candidates: NoteSourceCandidate[]) {
  const groups = new Map<string, number[]>()
  candidates.forEach(({ resourceId, selector }, i) => {
    const key = selector.type === 'document-text' ? 'page:' + resourceId + ':' + selector.page : 'single:' + i
    const group = groups.get(key)
    if (group) group.push(i)
    else groups.set(key, [i])
  })
  return [...groups.values()]
}

function matchesMarker (candidate: NoteSourceCandidate, raw: string, docs?: Record<string, string | undefined>) {
  const marker = normalize(raw)
  if (candidate.markers) return candidate.markers.includes(marker)
  // Legacy callers without an answer index may resolve a unique page only.
  const page = marker.match(/^\[\[(?:(d\d+):)?p(\d+)\]\]$/)
  return page && candidate.selector.type === 'document-text' && candidate.selector.page === Number(page[2]) &&
    (!page[1] || docs?.[page[1].toUpperCase()] === candidate.resourceId)
}

function shortTitle (name: string): string {
  const base = name.replace(/\.[^.]+$/, '').trim()
  return base.length > 10 ? `${base.slice(0, 10)}…` : base
}

// The editor's atomic csref syntax cannot contain literal square brackets.
function chip (label: string, index: number) {
  const safe = label.replaceAll('[', '［').replaceAll(']', '］').replace(/[\r\n]/g, ' ')
  return '[' + safe + '](csref:NEW' + (index + 1) + ')'
}

/** One inline link per resolved marker plus one local footer per insertion.
 * Both use exactly the order of insertService's selected link array. */
export function buildAnswerCaptureMarkdown (input: {
  content: string
  candidates: NoteSourceCandidate[]
  resourceTitles?: Record<string, string | undefined>
  /** Optional mapping from uppercase docKey (e.g. `D2`) to document resourceId. */
  docKeyToResourceId?: Record<string, string | undefined>
}): string {
  // Draft text (including model output) cannot supply its own internal links.
  const cleaned = outsideCode(stripCiteLines(input.content), part => part
    .replace(/\[([^\]\n]*)\]\(csref:[^)]+\)/gi, '$1')
    .replace(/\\\((.+?)\\\)/g, (_, latex: string) => '$' + latex.trim() + '$')
    .replace(/\\\[([\s\S]+?)\\\]/g, (_, latex: string) => '$$\n' + latex.trim() + '\n$$')
  ).trim()
  if (!cleaned) return ''

  const selected = input.candidates.filter((candidate) => candidate.selected)
  const withInline = outsideCode(cleaned, part => part.replace(MARKER, (match, marker: string) => {
    // Resolve against all original candidates before filtering. Deselecting A
    // must never move its inline marker onto B just because they share a page.
    const matches = input.candidates.filter(candidate => matchesMarker(candidate, marker, input.docKeyToResourceId))
    const source = matches.length === 1 ? matches[0] : undefined
    if (!source?.selected || source.selector.type !== 'document-text') return ''
    const page = source.selector.page
    const title = /d\d+/i.test(marker) ? input.resourceTitles?.[source.resourceId] : undefined
    const label = source.citationNumber ? '〔' + source.citationNumber + '〕'
      : (title ? shortTitle(title) + ' · ' : '') + '第 ' + page + ' 页'
    return (match.startsWith('[') ? '' : ' ') + chip(label, selected.indexOf(source))
  })).trim()

  if (!withInline) return ''
  const footer = sourceGroups(selected).map(group => group.map((index, position) => {
    const { selector, resourceId, citationNumber } = selected[index]
    const title = input.resourceTitles?.[resourceId] || '资料'
    if (selector.type === 'message') return chip('AI 回答', index)
    if (selector.type === 'document-region') return chip('框选 · ' + sourceLabel(title, selector.page), index)
    if (selector.type !== 'document-text') return chip(title, index)
    const page = position === 0 ? sourceLabel(title, selector.page) : ''
    const number = group.length > 1 ? '〔' + (citationNumber ?? position + 1) + '〕' : ''
    return chip(page + number, index)
  }).join(' ')).join('  ')
  const screenshots = selected.map((candidate, index) =>
    candidate.selector.type === 'document-region' && candidate.regionImageId
      ? regionImageMarkdown(candidate.regionImageId, candidate.selector.page, index) : ''
  ).filter(Boolean)
  const body = [withInline, ...screenshots].join('\n\n')
  return footer ? body + '\n\n' + footer : body
}

export function sourceLabel (fileName: string, page: number): string {
  return `${fileName} · 第 ${page} 页`
}

/** Quote block plus an optional inline `csref:` source line. */
export function buildCaptureMarkdown (input: {
  quote: string
  label?: string
  withSource: boolean
}): string {
  const quote = input.quote.trim()
  const quoted = quote
    .split('\n')
    .map((line) => (line.trim() ? `> ${line}` : '>'))
    .join('\n')
  if (!input.withSource || !input.label) return quoted
  return `${quoted}\n\n[来源：${input.label}](csref:NEW)`
}

export function captureTargetNoteId (
  notes: Array<{ id: string }>,
  activeNoteId: string | null,
  rememberedNoteId: string | null
): string | null {
  const remembered = rememberedNoteId && notes.some((note) => note.id === rememberedNoteId)
    ? rememberedNoteId
    : null
  if (remembered) return remembered
  if (activeNoteId && notes.some((note) => note.id === activeNoteId)) return activeNoteId
  return notes[0]?.id ?? null
}

/** Placement implied by the note's last persisted writing position. */
export function capturePlacement (
  position: WritingPosition | undefined,
  blocks: NoteBlock[]
): CapturePlacement {
  return placementFromPosition(position, blocks)
}

/** One candidate per verified citation, all `derived_from` by default. */
export function draftCandidates (
  citations: Array<{ page: number; quote: string; verified: boolean }> | undefined
): Array<{ page: number; quote: string }> {
  return (citations ?? []).filter((citation) => citation.verified)
}

export function sourceCandidate (
  resourceId: string,
  selector: NoteSourceCandidate['selector'],
  relation: NoteSourceCandidate['relation'],
  selected = true
): NoteSourceCandidate {
  return { resourceId, selector, relation, selected }
}

/** The Markdown image title carries the same link ID as its visible source.
 * Ordinary images still round-trip without a title. */
export function regionImageMarkdown (assetId: string, page: number, index?: number) {
  if (!/^[\w.-]+$/.test(assetId)) throw new Error('框选截图标识无效')
  const title = index === undefined ? '' : ' "csref:NEW' + (index + 1) + '"'
  return '![第 ' + page + ' 页框选截图](note-asset:' + assetId + title + ')'
}

export function regionCaptureMarkdown (assetId: string, page: number, body: string, name: string, withSource: boolean) {
  return [
    regionImageMarkdown(assetId, page, withSource ? 0 : undefined),
    body.trim() && buildCaptureMarkdown({ quote: body, withSource: false }),
    withSource && chip('框选 · ' + sourceLabel(name, page), 0)
  ].filter(Boolean).join('\n\n')
}
