// Pure note export pipeline for Markdown (.md + .assets/) and PDF with card previews.
// Strips app-bound `csref:` links, preserves images (`note-asset:`), converts learning
// cards to clean Markdown for .md export, and preserves structured card specs for PDF.

import { hashString } from '../index/text.ts'
import { isNoteCard } from '../lib/cardPlainText.ts'
import { parseIntelligentUiBlock, type IntelligentUiBlock } from '../lib/intelligentUi.ts'
import { renderExportNoteHtml } from '../lib/markdownDoc.ts'
import type { CardProgress } from '../lib/learningCards.ts'
import type { Note, NotePdfSegment } from '../types'
import { exportCardToMarkdown } from './cardExport.ts'

export const ASSET_DIR_PLACEHOLDER = '__CARREL_EXPORT_ASSETS__'

const FENCE_OPEN = /^[ \t]{0,3}(`{3,}|~{3,})([^\n]*)$/
const UI_FENCE_LANG = /^(?:carrel[-_]?ui|ui)$/i
const WINDOWS_RESERVED = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i

export interface NoteExportContext {
  courseName: string
}

export interface MarkdownExportBuildResult {
  baseName: string
  markdown: string
  assetPlaceholder: string
  assets: Array<{ assetId: string; fileName: string }>
}

export interface PdfExportBuildResult {
  baseName: string
  title: string
  courseName: string
  dateLabel: string
  segments: NotePdfSegment[]
}

export function sanitizeExportFilename (name: string, fallback = '未命名笔记', maxLen = 72): string {
  let clean = String(name || '')
    .replace(/[\u0000-\u001f<>:"/\\|?*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\s]+|[.\s]+$/g, '')
  if (!clean) clean = fallback
  if (WINDOWS_RESERVED.test(clean)) clean = `${clean}_note`
  if (clean.length > maxLen) {
    clean = clean.slice(0, maxLen).replace(/[.\s]+$/g, '') || fallback
  }
  return clean
}

interface FenceSegment {
  kind: 'prose' | 'code' | 'ui'
  text: string
  info?: string
  body?: string
}

function scanDocumentSegments (raw: string): FenceSegment[] {
  const lines = raw.replace(/\r\n?/g, '\n').split('\n')
  const segments: FenceSegment[] = []
  let prose: string[] = []
  let open: { char: string; len: number; info: string; body: string[]; raw: string[] } | null = null

  const flushProse = () => {
    if (prose.length > 0) {
      segments.push({ kind: 'prose', text: prose.join('\n') })
      prose = []
    }
  }

  for (const line of lines) {
    if (!open) {
      const m = line.match(FENCE_OPEN)
      if (m && !(m[1][0] === '`' && m[2].includes('`'))) {
        flushProse()
        open = { char: m[1][0], len: m[1].length, info: m[2].trim(), body: [], raw: [line] }
        continue
      }
      prose.push(line)
      continue
    }

    open.raw.push(line)
    const closePattern = new RegExp(`^[ \\t]{0,3}${open.char}{${open.len},}[ \\t]*$`)
    if (closePattern.test(line)) {
      const lang = open.info.split(/\s+/)[0] ?? ''
      segments.push(
        UI_FENCE_LANG.test(lang)
          ? { kind: 'ui', text: open.raw.join('\n'), info: open.info, body: open.body.join('\n') }
          : { kind: 'code', text: open.raw.join('\n'), info: open.info, body: open.body.join('\n') }
      )
      open = null
    } else {
      open.body.push(line)
    }
  }

  if (open) {
    segments.push({ kind: 'code', text: open.raw.join('\n'), info: open.info, body: open.body.join('\n') })
  }
  flushProse()
  return segments
}

function mapOutsideInlineCode (text: string, transform: (chunk: string) => string): string {
  const out: string[] = []
  let cursor = 0
  let i = 0
  while (i < text.length) {
    if (text[i] === '`') {
      let len = 1
      while (i + len < text.length && text[i + len] === '`') len++
      const close = text.indexOf('`'.repeat(len), i + len)
      if (close !== -1) {
        if (i > cursor) out.push(transform(text.slice(cursor, i)))
        out.push(text.slice(i, close + len))
        cursor = close + len
        i = cursor
        continue
      }
      i += len
      continue
    }
    i++
  }
  if (cursor < text.length) out.push(transform(text.slice(cursor)))
  return out.join('')
}

function lookupCardProgress (
  note: Note,
  normalizedRaw: string,
  originalBody: string,
  seenCounts: Map<string, number>
): CardProgress | undefined {
  const occurrence = seenCounts.get(normalizedRaw) ?? 0
  seenCounts.set(normalizedRaw, occurrence + 1)
  if (!note.cardProgress) return undefined
  const direct = note.cardProgress[`${hashString(normalizedRaw)}-${occurrence}`]
  if (direct) return direct
  return note.cardProgress[`${hashString(originalBody.trim())}-${occurrence}`]
}

function stripCsrefInCardValue (value: unknown): unknown {
  if (typeof value === 'string') {
    return value
      .replace(/[ \t]*\[[^\]\n]+\]\(csref:[^)\s]+\)/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim()
  }
  if (Array.isArray(value)) return value.map(stripCsrefInCardValue)
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = stripCsrefInCardValue(v)
    }
    return out
  }
  return value
}

function createTextCleaner (
  rewriteNoteAssets: boolean,
  registerAsset: (assetId: string) => string
) {
  return (raw: string): string => mapOutsideInlineCode(raw, (chunk) => {
    // 1. Region screenshot images carrying `"csref:<id>"` title -> keep clean image only
    let out = chunk.replace(
      /!\[([^\]]*)\]\(note-asset:([a-z0-9._-]+)[ \t]+"csref:([\w.-]+)"\)/gi,
      (_m, alt: string, assetId: string) => `![${alt}](${registerAsset(assetId)})`
    )

    // 2. Ordinary local note-asset images
    out = out.replace(
      /!\[([^\]]*)\]\(note-asset:([a-z0-9._-]+)([ \t]+"[^"\n]*")?\)/gi,
      (_m, alt: string, assetId: string, titlePart: string | undefined) => {
        const url = rewriteNoteAssets ? registerAsset(assetId) : `note-asset:${assetId}`
        return `![${alt}](${url}${titlePart ?? ''})`
      }
    )

    // 3. Standalone app-bound source lines: `[来源：...](csref:id)`
    out = out.replace(/^[ \t]*\[([^\]]+)\]\(csref:([^)\s]+)\)[ \t]*$/gm, '')

    // 4. Inline app-bound source links: `[label](csref:id)`
    out = out.replace(/[ \t]*\[([^\]]+)\]\(csref:([^)\s]+)\)/g, '')

    return out
  })
}

function hasLeadingH1 (body: string): boolean {
  const firstLine = body.split('\n').find((line) => line.trim().length > 0)
  return Boolean(firstLine && /^#[ \t]+/.test(firstLine))
}

export function buildMarkdownExport (note: Note): MarkdownExportBuildResult {
  const title = note.title.trim() || '未命名笔记'
  const baseName = sanitizeExportFilename(title)
  const assetMap = new Map<string, string>()
  const seenCardCounts = new Map<string, number>()

  const registerAsset = (assetId: string): string => {
    if (!assetMap.has(assetId)) assetMap.set(assetId, assetId)
    return `./${ASSET_DIR_PLACEHOLDER}/${encodeURIComponent(assetId)}`
  }

  const cleanText = createTextCleaner(true, registerAsset)
  const segments = scanDocumentSegments(note.body)
  const rebuilt: string[] = []

  for (const seg of segments) {
    if (seg.kind === 'code') {
      rebuilt.push(seg.text)
      continue
    }
    if (seg.kind === 'prose') {
      rebuilt.push(cleanText(seg.text))
      continue
    }

    const parsed = parseIntelligentUiBlock(seg.body ?? '')
    if (!parsed || !isNoteCard(parsed)) {
      rebuilt.push(seg.text)
      continue
    }

    const normalizedRaw = JSON.stringify(parsed)
    const progress = lookupCardProgress(note, normalizedRaw, seg.body ?? '', seenCardCounts)
    rebuilt.push(
      exportCardToMarkdown(parsed, {
        progress,
        transformText: cleanText
      })
    )
  }

  const body = rebuilt
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/(?:^|\n)---(?:\n+---)+(?=\n|$)/g, (match) => (match.startsWith('\n') ? '\n---' : '---'))
    .trim()

  const parts: string[] = []
  if (!hasLeadingH1(body)) parts.push(`# ${title}`)
  if (body) parts.push(body)

  return {
    baseName,
    markdown: parts.join('\n\n') + '\n',
    assetPlaceholder: ASSET_DIR_PLACEHOLDER,
    assets: [...assetMap.entries()].map(([assetId, fileName]) => ({ assetId, fileName }))
  }
}

export function buildPdfExport (
  note: Note,
  context: NoteExportContext
): PdfExportBuildResult {
  const title = note.title.trim() || '未命名笔记'
  const baseName = sanitizeExportFilename(title)
  const seenCardCounts = new Map<string, number>()
  const cleanText = createTextCleaner(false, (assetId) => `note-asset:${assetId}`)

  const rawSegments = scanDocumentSegments(note.body)
  const outSegments: NotePdfSegment[] = []
  let proseBuffer: string[] = []

  const flushProse = () => {
    if (proseBuffer.length === 0) return
    const chunk = proseBuffer.join('\n').replace(/\n{3,}/g, '\n\n').trim()
    proseBuffer = []
    if (!chunk) return
    const html = renderExportNoteHtml(chunk)
    if (html.trim()) outSegments.push({ kind: 'html', html })
  }

  for (const seg of rawSegments) {
    if (seg.kind === 'code') {
      proseBuffer.push(seg.text)
      continue
    }
    if (seg.kind === 'prose') {
      proseBuffer.push(cleanText(seg.text))
      continue
    }

    const parsed = parseIntelligentUiBlock(seg.body ?? '')
    if (!parsed || !isNoteCard(parsed)) {
      proseBuffer.push(seg.text)
      continue
    }

    flushProse()
    const normalizedRaw = JSON.stringify(parsed)
    const progress = lookupCardProgress(note, normalizedRaw, seg.body ?? '', seenCardCounts)
    const cleanedSpec = stripCsrefInCardValue(parsed) as IntelligentUiBlock
    outSegments.push({ kind: 'card', spec: cleanedSpec, progress })
  }
  flushProse()

  const dateLabel = new Date(note.updatedAt).toLocaleDateString('zh-CN', {
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  })

  return {
    baseName,
    title,
    courseName: context.courseName || '未归类',
    dateLabel,
    segments: outSegments
  }
}
