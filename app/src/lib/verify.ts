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

// Verification needs stricter matching than search for formulas and source code.
export function evidenceText (input: string): string {
  return input.normalize('NFC').replace(/[\s，。；、“”‘’]/gu, '')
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
const CITE_LINE = /^[ \t]*(?:[-*+][ \t]+|>[ \t]*)*@cite[ \t]+(?:(?:\[\[)?(c\d+)(?:\]\])?[ \t:：|｜]+)?(?:(D\d+)[ \t]*[:：][ \t]*)?(?:第[ \t]*)?p?[ \t]*(\d+)[ \t]*页?[ \t]*[|｜][ \t]*(.+?)[ \t]*$/gim
const CITE_ANY_LINE = /^[ \t]*(?:[-*+][ \t]+|>[ \t]*)*@cite\b[^\n]*$/gim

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
    const set = claims.get(id) ?? new Set<string>()
    set.add(JSON.stringify([key?.toUpperCase(), page, evidenceText(quote)]))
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
    if (!preferred || page < 1 || (id && !key && docs.length > 1)) continue
    let doc = preferred
    let hit = locateQuote(quote, doc.pages, page)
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

export function locateQuote (quote: string, pages: string[], preferredPage?: number): { page: number; ambiguous?: boolean } | null {
  const needle = evidenceText(quote)
  if (needle.length < 4) return null
  function match (page: number) {
    const text = evidenceText(pages[page - 1] ?? '')
    const at = text.indexOf(needle)
    if (at < 0) return null
    return { page, ...(text.indexOf(needle, at + 1) >= 0 && { ambiguous: true }) }
  }
  const preferred = preferredPage && match(preferredPage)
  if (preferred) return preferred
  let result = null
  for (let page = 1; page <= pages.length; page++) {
    if (page === preferredPage) continue
    const hit = match(page)
    if (!hit) continue
    if (result) return null
    result = hit
  }
  return result
}

export function stripInlineMarkers (text: string): string {
  return text.replace(INLINE_MARKER, '')
}

export function hasAnswerBody (text: string): boolean {
  return Boolean(stripInlineMarkers(stripCiteLines(flattenMessageUiToMarkdown(text))).trim())
}
