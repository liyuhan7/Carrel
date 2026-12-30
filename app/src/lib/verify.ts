import { INLINE_MARKER } from './citations.ts'
import { flattenMessageUiToMarkdown } from './intelligentUi.ts'
import type { Citation } from '../types'

// Search is more tolerant than evidence matching.
export function normalize (input: string): string {
  return input
    .normalize('NFKC')
    .toLowerCase()
    // Treat operators as content. Dropping them makes a == b match a != b.
    .replace(/[\s\p{P}]/gu, char => '!%&*+-/:?@_#\\'.includes(char) ? char : '')
}

// Verification needs stricter matching than search for formulas and source code,
// while tolerating PDF full/half-width punctuation and bullet extraction artifacts.
export function evidenceText (input: string): string {
  return input
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\uFEFF\uF000-\uF0FF]/gu, '')
    .replace(/[—–―]/gu, '-')
    .replace(/[\s，。；、“”‘’：！？《》「」『』,;:!?•▪▫◦●○◆◇■□▸►➤➢✓✔※]/gu, '')
    .replace(/(?<![A-Za-z0-9])\.(?![A-Za-z0-9])/g, '')
}

export interface ParsedAnswer {
  content: string
  citations: Citation[]
  hasTextLedger?: boolean
}

export interface MultiDocPages {
  docKey: string
  fileId: string
  pages: string[]
}

// New answers use explicit ids. Retain old page-only ledgers for saved chats.
const CITE_LINE = /^[ \t]*(?:[-*+][ \t]+|>[ \t]*|\d+[.)、][ \t]+)*(?:\*\*|`)?@cite(?:\*\*|`)?[ \t]+(?:(?:\[\[)?(c\d+)(?:\]\])?[ \t:：|｜]+)?(?:(D\d+)[ \t]*[:： \t][ \t]*)?(?:第[ \t]*)?(?:p\.?[ \t]*)?(\d+)[ \t]*页?[ \t]*[|｜][ \t]*(.+?)[ \t]*`?[ \t]*$/gim
const CITE_ANY_LINE = /^[ \t]*(?:[-*+][ \t]+|>[ \t]*|\d+[.)、][ \t]+)*(?:\*\*|`)?@cite\b[^\n]*$/gim

export function parseAnswer (raw: string, pages: string[]): ParsedAnswer {
  const parsed = parseAnswerMulti(raw, [{ docKey: 'D1', fileId: '', pages }])
  return { ...parsed, citations: parsed.citations.map(({ fileId, docKey, ...c }) => c) }
}

export function parseAnswerMulti (
  raw: string,
  docs: MultiDocPages[],
  defaultFileId?: string
): ParsedAnswer {
  const byKey = new Map(docs.map(d => [d.docKey.toUpperCase(), d]))
  const primary = docs.find(d => d.fileId === defaultFileId) ?? docs[0]
  const rows = [...raw.matchAll(CITE_LINE)]
  const claims = new Map<string, Set<string>>()
  for (const [, rawId, key, page, quote] of rows) {
    if (!rawId) continue
    const id = rawId.toLowerCase()
    const cleanQuote = quote.trim().replace(/^[「“"']|[」”"']$/g, '')
    const set = claims.get(id) ?? new Set<string>()
    set.add(JSON.stringify([key?.toUpperCase(), page, evidenceText(cleanQuote)]))
    claims.set(id, set)
  }

  const unique = new Map<string, Citation>()
  const aliases = new Map<string, string>()
  for (const [, rawId, rawKey, rawPage, rawQuote] of rows) {
    const id = rawId?.toLowerCase()
    const key = rawKey?.toUpperCase()
    const page = Number(rawPage)
    const quote = rawQuote.trim().replace(/^[「“"']|[」”"']$/g, '')
    const preferred = key ? byKey.get(key) : primary
    if (!preferred || page < 1) continue
    let doc = preferred
    let hit = (id && !key && docs.length > 1) ? null : locateQuote(quote, doc.pages, page)
    // When a model omits docKey in a multi-file session, accept it only if the
    // quote uniquely matches one document in scope.
    if (!hit && id && !key && docs.length > 1) {
      const matchedDocs = docs
        .map(d => ({ d, hit: locateQuote(quote, d.pages, page) }))
        .filter((entry): entry is { d: MultiDocPages; hit: { page: number; ambiguous?: boolean } } => Boolean(entry.hit))
      if (matchedDocs.length === 1) {
        doc = matchedDocs[0].d
        hit = matchedDocs[0].hit
      }
    }
    // Keep uniquely recoverable legacy rows in the details, under their actual
    // document. Explicit ids must never borrow a match from another document.
    if (!hit && !id) {
      const others = docs.filter(d => d !== preferred && locateQuote(quote, d.pages))
      if (others.length === 1) {
        doc = others[0]
        hit = locateQuote(quote, doc.pages)
      }
    }
    if (!hit) continue
    const ref = JSON.stringify([doc.fileId, hit.page, evidenceText(quote)])
    const citation: Citation = unique.get(ref) ?? {
      page: hit.page, quote, verified: true, fileId: doc.fileId, docKey: doc.docKey,
      corrected: doc !== preferred || hit.page !== page,
      ...(hit.ambiguous && { ambiguous: true })
    }
    if (id && claims.get(id)?.size === 1) {
      citation.citeId ??= id
      aliases.set(id, citation.citeId)
    }
    unique.set(ref, citation)
  }
  const content = stripCiteLines(raw)
    .replace(/^[ \t]*(引用原文|来源清单|参考来源|引用清单)[ \t]*[:：]?[ \t]*$/gim, '')
    .replace(INLINE_MARKER, (marker, id?: string) => id ? '[[' + (aliases.get(id.toLowerCase()) ?? id.toLowerCase()) + ']]' : marker)
    .trim()
  return { content, citations: [...unique.values()], hasTextLedger: raw.search(CITE_ANY_LINE) !== -1 }
}

/** Drops the `@cite` ledger lines along with the blank lines they leave behind. */
export function stripCiteLines (text: string): string {
  return text
    .replace(CITE_ANY_LINE, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function matchSegments (segments: string[], text: string): { ambiguous?: boolean } | null {
  const findFrom = (start: number): number => {
    let from = start
    while (from < text.length) {
      const cursor = text.indexOf(segments[0], from)
      if (cursor < 0) return -1
      let pos = cursor + segments[0].length
      let matched = true
      for (let i = 1; i < segments.length; i++) {
        const next = text.indexOf(segments[i], pos)
        if (next < 0 || next - pos > 260) {
          matched = false
          break
        }
        pos = next + segments[i].length
      }
      if (matched) return cursor
      from = cursor + 1
    }
    return -1
  }
  const first = findFrom(0)
  if (first < 0) return null
  const second = findFrom(first + 1)
  return { ...(second >= 0 && { ambiguous: true }) }
}

export function locateQuote (quote: string, pages: string[], preferredPage?: number): { page: number; ambiguous?: boolean } | null {
  const hasEllipsis = /(?:…+|\.{3,})/.test(quote)
  const segments = hasEllipsis
    ? quote.split(/(?:…+|\.{3,})/).map(evidenceText).filter(Boolean)
    : []
  const useSegments = segments.length >= 2 && segments.every(s => s.length >= 3) && segments.join('').length >= 6
  const needle = useSegments ? '' : evidenceText(quote)
  const totalLen = useSegments ? segments.join('').length : needle.length
  if (!useSegments && needle.length < 4) return null

  function match (page: number): { page: number; ambiguous?: boolean } | null {
    const text = evidenceText(pages[page - 1] ?? '')
    if (!text) return null
    if (useSegments) {
      const hit = matchSegments(segments, text)
      return hit ? { page, ...hit } : null
    }
    const at = text.indexOf(needle)
    if (at < 0) return null
    return { page, ...(text.indexOf(needle, at + 1) >= 0 && { ambiguous: true }) }
  }
  const preferred = preferredPage && match(preferredPage)
  if (preferred) return preferred
  const hits: Array<{ page: number; ambiguous?: boolean }> = []
  for (let page = 1; page <= pages.length; page++) {
    if (page === preferredPage) continue
    const hit = match(page)
    if (hit) hits.push(hit)
  }
  if (hits.length === 0) return null
  if (hits.length === 1) return hits[0]
  if (preferredPage && totalLen >= 8) {
    hits.sort((a, b) => Math.abs(a.page - preferredPage) - Math.abs(b.page - preferredPage))
    const d0 = Math.abs(hits[0].page - preferredPage)
    const d1 = Math.abs(hits[1].page - preferredPage)
    if (d0 < d1) return { page: hits[0].page, ambiguous: true }
  }
  return null
}

export function stripInlineMarkers (text: string): string {
  return text.replace(INLINE_MARKER, '')
}

export function hasAnswerBody (text: string): boolean {
  return Boolean(stripInlineMarkers(stripCiteLines(flattenMessageUiToMarkdown(text))).trim())
}
