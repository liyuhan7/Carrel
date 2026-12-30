// Pure, DOM-free protocol, Zod schema validation, streaming block parser, and
// Markdown fallback converter for Carrel's chat Intelligent UI blocks.
import { learningMarkdown, learningSchemas, type CardProgress, type LearningProgress } from './learningCards.ts'
import type { CardPolicy } from './cardPolicy.ts'
import { z } from 'zod'

const nonEmptyText = z.string().trim().min(1)
const optionalText = z.string().trim().optional().transform((v) => (v && v.length > 0 ? v : undefined))

export const calloutBlockSchema = z.object({
  type: z.literal('callout'),
  variant: z.enum(['summary', 'definition', 'pitfall', 'tip']).catch('summary'),
  title: nonEmptyText,
  body: optionalText,
  bullets: z.array(nonEmptyText).max(8).optional()
}).refine((item) => Boolean(item.body || (item.bullets && item.bullets.length > 0)), {
  message: 'Callout requires body or bullets'
})

const comparisonRowSchema = z.object({
  dimension: nonEmptyText,
  values: z.array(z.string().trim()).min(2).max(4),
  highlight: z.boolean().optional()
})

export const comparisonBlockSchema = z.object({
  type: z.literal('comparison'),
  title: optionalText,
  subjects: z.array(nonEmptyText).min(2).max(4),
  rows: z.array(comparisonRowSchema).min(1).max(12),
  takeaway: optionalText
}).transform((data) => ({
  ...data,
  rows: data.rows.map((row) => ({
    ...row,
    values: data.subjects.map((_, idx) => row.values[idx]?.trim() || '—')
  }))
}))

const stepItemSchema = z.object({
  title: nonEmptyText,
  summary: optionalText,
  detail: nonEmptyText
})

export const stepsBlockSchema = z.object({
  type: z.literal('steps'),
  title: optionalText,
  steps: z.array(stepItemSchema).min(2).max(10),
  defaultExpanded: z.enum(['first', 'all']).optional()
})

const tabItemSchema = z.object({
  label: nonEmptyText,
  content: nonEmptyText
})

export const tabsBlockSchema = z.object({
  type: z.literal('tabs'),
  title: optionalText,
  tabs: z.array(tabItemSchema).min(2).max(6)
})

export const intelligentUiBlockSchema = z.discriminatedUnion('type', [
  calloutBlockSchema,
  comparisonBlockSchema,
  stepsBlockSchema,
  tabsBlockSchema,
  ...learningSchemas
])

export type CalloutBlock = z.infer<typeof calloutBlockSchema>
export type ComparisonBlock = z.infer<typeof comparisonBlockSchema>
export type StepsBlock = z.infer<typeof stepsBlockSchema>
export type TabsBlock = z.infer<typeof tabsBlockSchema>
export type IntelligentUiBlock = z.infer<typeof intelligentUiBlockSchema>
export type IntelligentUiType = IntelligentUiBlock['type']

export type MessageSegment =
  | { kind: 'markdown'; content: string }
  | { kind: 'code'; language: string; code: string; closed: boolean }
  | { kind: 'ui'; spec: IntelligentUiBlock }
  | { kind: 'ui-pending'; uiType: IntelligentUiType | null }

export const CALLOUT_VARIANT_LABEL: Record<CalloutBlock['variant'], string> = {
  summary: '核心结论',
  definition: '概念定义',
  pitfall: '易错点',
  tip: '学习提示'
}

export const PENDING_UI_LABEL: Record<IntelligentUiType, string> = {
  callout: '正在整理要点卡片…',
  comparison: '正在整理概念对比…',
  steps: '正在整理分步推导…',
  tabs: '正在整理多视角解析…',
  timeline: '正在梳理时间线…',
  diagram: '正在梳理关系…',
  'prompt-form': '正在整理选项…',
  'pros-cons': '正在整理观点…',
  checklist: '正在整理清单…',
  flashcards: '正在制作记忆卡…',
  quiz: '正在准备题目…',
  formula: '正在整理公式…',
  chart: '正在整理数据…',
  algorithm: '正在准备排序演示…',
  simulator: '正在准备实验…'
}

const UI_FENCE_LANG = /^(?:carrel[-_]?ui|ui)$/i
const FENCE_OPEN = /^[ \t]{0,3}(`{3,}|~{3,})([^\n]*)$/

function stripTrailingCommas (raw: string): string {
  return raw.replace(/,\s*([}\]])/g, '$1')
}

function escapeStrayBackslashes (raw: string): string {
  return raw.replace(/\\(?![\\/"bfnrtu])/g, '\\\\')
}

function tryJsonParse (raw: string): unknown {
  const trimmed = raw.trim().replace(/^\uFEFF/, '')
  if (!trimmed) return null
  for (const candidate of [
    trimmed,
    stripTrailingCommas(trimmed),
    escapeStrayBackslashes(stripTrailingCommas(trimmed))
  ]) {
    try {
      return JSON.parse(candidate)
    } catch {
      // Try next safe syntax repair.
    }
  }
  return null
}

type PlainRecord = Record<string, unknown>

function isPlainRecord (value: unknown): value is PlainRecord {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function firstString (record: PlainRecord, keys: string[]): string | undefined {
  for (const key of keys) {
    const val = record[key]
    if (typeof val === 'string' && val.trim()) return val.trim()
  }
  return undefined
}

const CITE_MARKER_STRIP = /\[\[\s*(?:c\d+|(?:D\d+\s*[:：]\s*)?p\s*\d+)\s*\]\]/gi

function sanitizePlainLine (value: string): { clean: string; markers: string[] } {
  const markers: string[] = []
  const clean = value
    .replace(CITE_MARKER_STRIP, (m) => {
      markers.push(m)
      return ''
    })
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
  return { clean, markers }
}

function normalizePoint (item: unknown): unknown {
  if (typeof item === 'string' && item.trim()) return { title: item.trim() }
  if (!isPlainRecord(item)) return item
  const title = firstString(item, ['title', 'label', 'name', 'text'])
  const detail = firstString(item, ['detail', 'description', 'body', 'content', 'note'])
  return {
    ...item,
    ...(title ? { title } : {}),
    ...(detail && item.detail === undefined ? { detail } : {})
  }
}

function normalizeCardObject (raw: unknown): unknown {
  if (!isPlainRecord(raw) || typeof raw.type !== 'string') return raw
  switch (raw.type) {
    case 'diagram': {
      const rawLayers = raw.layers
      if (!Array.isArray(rawLayers) || rawLayers.length < 2) return raw
      const rows: unknown[][] = rawLayers.every((entry) => isPlainRecord(entry))
        ? rawLayers.map((entry) => [entry])
        : rawLayers.every((entry) => Array.isArray(entry))
          ? rawLayers as unknown[][]
          : []
      if (rows.length < 2) return raw
      const normalizedRows: PlainRecord[][] = []
      for (let i = 0; i < rows.length; i++) {
        const prevLabels = i > 0 ? normalizedRows[i - 1].map((n) => String(n.label ?? '')).filter(Boolean) : []
        const rowOut: PlainRecord[] = []
        for (const item of rows[i]) {
          if (!isPlainRecord(item)) return raw
          const labelSource = firstString(item, ['label', 'title', 'name']) ?? ''
          const { clean: label, markers } = sanitizePlainLine(labelSource)
          const rawDetail = firstString(item, ['detail', 'description', 'summary', 'content', 'body'])
          const detail = rawDetail
            ? (markers.length ? `${rawDetail} ${markers.join('')}`.trim() : rawDetail)
            : undefined
          let from: unknown = item.from
          if (typeof from === 'string') {
            from = from.trim() ? [sanitizePlainLine(from).clean] : []
          } else if (Array.isArray(from)) {
            from = from
              .filter((entry): entry is string => typeof entry === 'string' && Boolean(entry.trim()))
              .map((entry) => sanitizePlainLine(entry).clean)
          } else if (from === undefined) {
            from = i === 0 ? [] : prevLabels.slice(0, 4)
          }
          rowOut.push({
            ...item,
            label,
            ...(detail !== undefined ? { detail } : {}),
            from
          })
        }
        normalizedRows.push(rowOut)
      }
      return { ...raw, layers: normalizedRows }
    }

    case 'steps': {
      const list = Array.isArray(raw.steps) ? raw.steps : Array.isArray(raw.items) ? raw.items : null
      if (!list) return raw
      return {
        ...raw,
        steps: list.map((item) => {
          if (!isPlainRecord(item)) return item
          const title = firstString(item, ['title', 'label', 'name'])
          const detail = firstString(item, ['detail', 'body', 'content', 'description'])
          if (!detail && typeof item.summary === 'string' && item.summary.trim()) {
            const { summary, ...rest } = item
            return { ...rest, ...(title ? { title } : {}), detail: summary.trim() }
          }
          return { ...item, ...(title ? { title } : {}), ...(detail ? { detail } : {}) }
        })
      }
    }

    case 'callout': {
      if (raw.body !== undefined) return raw
      const body = firstString(raw, ['content', 'text', 'description'])
      return body ? { ...raw, body } : raw
    }

    case 'tabs': {
      const list = Array.isArray(raw.tabs) ? raw.tabs : Array.isArray(raw.items) ? raw.items : null
      if (!list) return raw
      return {
        ...raw,
        tabs: list.map((item) => {
          if (!isPlainRecord(item)) return item
          const label = firstString(item, ['label', 'title', 'name'])
          const content = firstString(item, ['content', 'body', 'detail', 'text'])
          return { ...item, ...(label ? { label } : {}), ...(content ? { content } : {}) }
        })
      }
    }

    case 'timeline': {
      const list = Array.isArray(raw.events) ? raw.events : Array.isArray(raw.items) ? raw.items : null
      if (!list) return raw
      return {
        ...raw,
        events: list.map((item, idx) => {
          if (!isPlainRecord(item)) return item
          const title = firstString(item, ['title', 'label', 'name'])
          const detail = firstString(item, ['detail', 'body', 'content', 'description'])
          const date = firstString(item, ['date', 'time', 'stage', 'period']) ?? (title && detail ? `阶段 ${idx + 1}` : undefined)
          return { ...item, ...(date ? { date } : {}), ...(title ? { title } : {}), ...(detail ? { detail } : {}) }
        })
      }
    }

    case 'checklist': {
      if (!Array.isArray(raw.items)) return raw
      return { ...raw, items: raw.items.map(normalizePoint) }
    }

    case 'pros-cons': {
      return {
        ...raw,
        ...(Array.isArray(raw.pros) ? { pros: raw.pros.map(normalizePoint) } : {}),
        ...(Array.isArray(raw.cons) ? { cons: raw.cons.map(normalizePoint) } : {})
      }
    }

    case 'prompt-form': {
      if (!Array.isArray(raw.options)) return raw
      const title = firstString(raw, ['title', 'heading']) ?? '继续深入'
      return {
        ...raw,
        title,
        options: raw.options.map((item) => {
          if (!isPlainRecord(item)) return item
          const rawLabel = firstString(item, ['label', 'title'])
          const rawQuestion = firstString(item, ['question', 'prompt', 'followup', 'query'])
          const result = firstString(item, ['result', 'detail', 'body', 'text'])
          return {
            ...item,
            ...(rawLabel ? { label: sanitizePlainLine(rawLabel).clean } : {}),
            ...(rawQuestion ? { question: sanitizePlainLine(rawQuestion).clean } : {}),
            ...(result !== undefined ? { result } : {})
          }
        })
      }
    }

    default:
      return raw
  }
}

export function parseIntelligentUiBlock (raw: string): IntelligentUiBlock | null {
  const parsed = tryJsonParse(raw)
  if (!parsed || typeof parsed !== 'object') return null
  const normalized = normalizeCardObject(parsed)
  const result = intelligentUiBlockSchema.safeParse(normalized)
  return result.success ? result.data : null
}

export function detectPendingUiType (raw: string): IntelligentUiType | null {
  const match = raw.match(/"type"\s*:\s*"([a-z-]+)"/)
  return match && Object.hasOwn(PENDING_UI_LABEL, match[1]) ? match[1] as IntelligentUiType : null
}

function escapeTableCell (value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n+/g, ' ').trim()
}

/** Converts a validated Intelligent UI block into clean, citation-preserving Markdown. */
export function intelligentUiToMarkdown (spec: IntelligentUiBlock, state?: CardProgress): string {
  switch (spec.type) {
    case 'callout': {
      const label = CALLOUT_VARIANT_LABEL[spec.variant]
      const lines: string[] = [`> **${label} · ${spec.title}**`]
      if (spec.body) {
        lines.push('>')
        for (const line of spec.body.split(/\r?\n/)) {
          lines.push(line.trim() ? `> ${line}` : '>')
        }
      }
      if (spec.bullets?.length) {
        lines.push('>')
        for (const bullet of spec.bullets) {
          lines.push(`> - ${bullet}`)
        }
      }
      return lines.join('\n')
    }

    case 'comparison': {
      const parts: string[] = []
      if (spec.title) parts.push(`**${spec.title}**`)
      const header = ['维度', ...spec.subjects].map(escapeTableCell)
      const divider = header.map(() => '---')
      const rows = spec.rows.map((row) =>
        [row.dimension, ...row.values].map(escapeTableCell)
      )
      parts.push([
        `| ${header.join(' | ')} |`,
        `| ${divider.join(' | ')} |`,
        ...rows.map((cells) => `| ${cells.join(' | ')} |`)
      ].join('\n'))
      if (spec.takeaway) parts.push(spec.takeaway)
      return parts.join('\n\n')
    }

    case 'steps': {
      const parts: string[] = []
      if (spec.title) parts.push(`**${spec.title}**`)
      const list = spec.steps.map((step, index) => {
        const heading = step.summary
          ? `${index + 1}. **${step.title}**：${step.summary}`
          : `${index + 1}. **${step.title}**`
        const detail = step.detail
          .split(/\r?\n/)
          .map((line) => (line.trim() ? `   ${line}` : ''))
          .join('\n')
        return `${heading}\n${detail}`
      })
      parts.push(list.join('\n\n'))
      return parts.join('\n\n')
    }

    case 'tabs': {
      const parts: string[] = []
      if (spec.title) parts.push(`**${spec.title}**`)
      for (const tab of spec.tabs) {
        parts.push(`**${tab.label}**\n\n${tab.content}`)
      }
      return parts.join('\n\n')
    }
    default: return learningMarkdown(spec, state)
  }
}

interface RawFenceBlock {
  startLine: number
  endLine: number
  info: string
  body: string
  closed: boolean
  raw: string
}

function scanFences (lines: string[]): RawFenceBlock[] {
  const blocks: RawFenceBlock[] = []
  let open: { startLine: number; char: string; len: number; info: string; bodyLines: string[]; rawLines: string[] } | null = null

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (!open) {
      const match = line.match(FENCE_OPEN)
      if (match) {
        const marker = match[1]
        const info = match[2].trim()
        // CommonMark: backtick info strings cannot contain backticks.
        if (marker[0] === '`' && info.includes('`')) continue
        open = {
          startLine: i,
          char: marker[0],
          len: marker.length,
          info,
          bodyLines: [],
          rawLines: [line]
        }
      }
      continue
    }

    open.rawLines.push(line)
    const closePattern = new RegExp(`^[ \\t]{0,3}${open.char}{${open.len},}[ \\t]*$`)
    if (closePattern.test(line)) {
      blocks.push({
        startLine: open.startLine,
        endLine: i,
        info: open.info,
        body: open.bodyLines.join('\n'),
        closed: true,
        raw: open.rawLines.join('\n')
      })
      open = null
    } else {
      open.bodyLines.push(line)
    }
  }

  if (open) {
    blocks.push({
      startLine: open.startLine,
      endLine: lines.length - 1,
      info: open.info,
      body: open.bodyLines.join('\n'),
      closed: false,
      raw: open.rawLines.join('\n')
    })
  }

  return blocks
}

// Only salvage display fields. Never pass model metadata, expressions or a
// partially recovered object back through a card renderer.
const readableFields = new Set([
  'title', 'label', 'body', 'detail', 'explanation', 'content', 'takeaway', 'summary', 'text', 'description',
  'source', 'date', 'impact', 'name', 'front', 'back', 'question', 'answer', 'result', 'feedback',
  'proLabel', 'conLabel', 'dimension', 'meaning', 'symbol', 'latex', 'boundary', 'unit', 'range', 'intuition',
  'axis', 'value', 'labels', 'values', 'scores', 'array', 'subjects', 'bullets', 'options',
  'tabs', 'steps', 'events', 'layers', 'rows', 'items', 'questions', 'cards', 'symbols', 'pros', 'cons',
  'series', 'parameters', 'curves', 'presets', 'data', 'frames'
])
const unreadableCard = '卡片内容不完整，无法显示。请重新生成。'

function fallbackText (text: string) {
  // The result is persisted as Markdown and parsed again for note capture.
  // Preserve inline citation markers without opening new fences or ledgers.
  return text.trim().replace(/^([ \t]*)(`{3,}|~{3,}|@cite\b)/gim, '$1\\$2').replace(/\]\(/g, '] (')
}

function readableParts (value: unknown, depth = 0): string {
  if (depth > 12) return ''
  if (typeof value === 'string') return fallbackText(value)
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (!value || typeof value !== 'object') return ''
  if (Array.isArray(value)) {
    if (value.length && value.every(v => typeof v === 'number' || v === null)) {
      return '[' + value.map(v => v ?? '—').join(', ') + ']'
    }
    return value.map(v => readableParts(v, depth + 1)).filter(Boolean).join('\n\n')
  }
  const parts: string[] = []
  const headings: string[] = []
  for (const [key, val] of Object.entries(value)) {
    if (!readableFields.has(key)) continue
    // A quiz answer is a zero-based index, not an answer in its own right.
    if (key === 'answer' && typeof val === 'number') continue
    const text = readableParts(val, depth + 1)
    if (!text) continue
    if (key === 'title' || key === 'label' || key === 'dimension') headings.push(text)
    else parts.push(text)
  }
  if (!depth && !parts.length && headings.length) parts.push(unreadableCard)
  if (headings.length) parts.unshift('**' + headings.join(' · ') + '**')
  return parts.join(depth ? '\n' : '\n\n')
}

function readableFallback (body: string) {
  const trimmed = body.trim()
  if (!trimmed) return unreadableCard
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return fallbackText(trimmed)
  const data = tryJsonParse(trimmed)
  if (data) return readableParts(data) || unreadableCard

  // A stopped or malformed response may still contain complete field values.
  // Read them independently without guessing missing values or array states.
  const parts: string[] = []
  for (const [, key, token] of trimmed.matchAll(/"(\w+)"\s*:\s*("(?:[^"\\]|\\.)*"|\[[\d.,+\-\s]+\])/g)) {
    if (!readableFields.has(key)) continue
    const part = readableParts(tryJsonParse(token))
    if (part) parts.push(part)
  }
  return parts.length ? ['卡片内容不完整，以下为可读取的部分。', ...parts].join('\n\n') : unreadableCard
}

function allowed (spec: IntelligentUiBlock, policy: CardPolicy, contentCount: number, promptFormCount: number) {
  if (!policy.types.includes(spec.type) || policy.limit <= 0) return false
  if (spec.type === 'prompt-form') return promptFormCount < 1
  return contentCount < policy.limit
}

function pushMarkdown (segments: MessageSegment[], text: string) {
  if (!text.trim()) return
  const prev = segments.at(-1)
  if (prev?.kind === 'markdown') {
    prev.content = `${prev.content}\n\n${text.trim()}`
  } else {
    segments.push({ kind: 'markdown', content: text.trim() })
  }
}

/** Splits an assistant message into alternating Markdown, code, and Intelligent UI segments. */
export function parseMessageSegments (raw: string, isStreaming = false, policy?: CardPolicy): MessageSegment[] {
  if (!raw.trim()) return []
  const lines = raw.split(/\r?\n/)
  const fences = scanFences(lines)
  if (fences.length === 0) return [{ kind: 'markdown', content: raw }]

  const segments: MessageSegment[] = []
  let contentCount = 0
  let promptFormCount = 0
  let cursor = 0

  for (const block of fences) {
    if (block.startLine > cursor) {
      pushMarkdown(segments, lines.slice(cursor, block.startLine).join('\n'))
    }
    const langToken = block.info.split(/\s+/)[0] ?? ''
    if (UI_FENCE_LANG.test(langToken)) {
      if (!block.closed && isStreaming) {
        const uiType = detectPendingUiType(block.body)
        const pendingAllowed = !policy || (
          policy.limit > 0 &&
          (!uiType || policy.types.includes(uiType)) &&
          (uiType === 'prompt-form' ? promptFormCount < 1 : contentCount < policy.limit || (!uiType && promptFormCount < 1))
        )
        if (pendingAllowed) {
          segments.push({ kind: 'ui-pending', uiType })
        }
      } else {
        const spec = parseIntelligentUiBlock(block.body)
        if (spec) {
          if (policy && !allowed(spec, policy, contentCount, promptFormCount)) pushMarkdown(segments, intelligentUiToMarkdown(spec))
          else {
            if (spec.type === 'prompt-form') promptFormCount++
            else contentCount++
            segments.push({ kind: 'ui', spec })
          }
        } else {
          pushMarkdown(segments, readableFallback(block.body))
        }
      }
    } else {
      segments.push({
        kind: 'code',
        language: langToken,
        code: block.body,
        closed: block.closed
      })
    }
    cursor = block.endLine + 1
  }

  if (cursor < lines.length) {
    pushMarkdown(segments, lines.slice(cursor).join('\n'))
  }

  return segments
}

/**
 * Replaces valid `carrel-ui` fenced blocks with clean Markdown while keeping
 * ordinary prose, `@cite` lines, and regular code blocks untouched.
 */
export function flattenMessageUiToMarkdown (
  raw: string,
  progress?: LearningProgress,
  keep?: CardPolicy,
  opts?: { omitPromptForm?: boolean }
): string {
  if (!raw || !/(?:carrel[-_]?ui|\bui\b)/i.test(raw)) return raw
  const lines = raw.split(/\r?\n/)
  const fences = scanFences(lines)
  const uiBlocks = fences.filter((block) => UI_FENCE_LANG.test(block.info.split(/\s+/)[0] ?? ''))
  if (uiBlocks.length === 0) return raw

  const out: string[] = []
  let cursor = 0
  let ordinal = 0
  let contentCount = 0
  let promptFormCount = 0
  for (const block of uiBlocks) {
    if (block.startLine > cursor) {
      out.push(lines.slice(cursor, block.startLine).join('\n'))
    }
    const spec = parseIntelligentUiBlock(block.body)
    if (spec) {
      if (keep && allowed(spec, keep, contentCount, promptFormCount)) {
        out.push(block.raw)
        if (spec.type === 'prompt-form') promptFormCount++
        else contentCount++
        ordinal++
      } else {
        const dropPromptForm = spec.type === 'prompt-form' && (opts?.omitPromptForm || (keep && keep.limit <= 0))
        if (!dropPromptForm) {
          out.push(intelligentUiToMarkdown(spec, progress?.[ordinal]))
        }
        if (!keep) ordinal++
      }
    } else {
      out.push(readableFallback(block.body))
    }
    cursor = block.endLine + 1
  }
  if (cursor < lines.length) {
    out.push(lines.slice(cursor).join('\n'))
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

const SKIP_TEXT_KEYS = new Set([
  'type', 'variant', 'kind', 'mode', 'view', 'origin', 'id', 'expression', 'latex', 'symbol', 'defaultExpanded', 'algorithm', 'order'
])

function mapCardStrings (value: unknown, transform: (text: string) => string, parentType?: string): unknown {
  if (typeof value === 'string') return transform(value)
  if (Array.isArray(value)) return value.map((item) => mapCardStrings(item, transform, parentType))
  if (!value || typeof value !== 'object') return value
  const record = value as Record<string, unknown>
  const currentType = typeof record.type === 'string' ? record.type : parentType
  const next: Record<string, unknown> = {}
  for (const [key, val] of Object.entries(record)) {
    if (SKIP_TEXT_KEYS.has(key)) {
      next[key] = val
    } else if (currentType === 'diagram' && (key === 'label' || key === 'from')) {
      next[key] = val
    } else {
      next[key] = mapCardStrings(val, transform, currentType)
    }
  }
  return next
}

/**
 * Prepares assistant content for note capture: keeps valid non-`prompt-form`
 * `carrel-ui` cards as fenced blocks, drops `prompt-form`, and applies
 * `transformText` to prose segments and card prose fields while leaving
 * ordinary code blocks untouched.
 */
export function transformMessageForNoteCapture (
  raw: string,
  transformText: (part: string) => string
): string {
  const lines = raw.split(/\r?\n/)
  const fences = scanFences(lines)
  if (fences.length === 0) return transformText(raw).trim()

  const out: string[] = []
  let cursor = 0
  for (const block of fences) {
    if (block.startLine > cursor) {
      out.push(transformText(lines.slice(cursor, block.startLine).join('\n')))
    }
    const langToken = block.info.split(/\s+/)[0] ?? ''
    if (UI_FENCE_LANG.test(langToken)) {
      const spec = parseIntelligentUiBlock(block.body)
      if (spec) {
        if (spec.type !== 'prompt-form') {
          const transformed = mapCardStrings(spec, transformText)
          const checked = intelligentUiBlockSchema.safeParse(transformed)
          if (checked.success) {
            out.push('```carrel-ui\n' + JSON.stringify(checked.data) + '\n```')
          } else if (spec.type === 'chart' && spec.origin === '资料') {
            const relaxed = intelligentUiBlockSchema.safeParse({
              ...(transformed as Record<string, unknown>),
              origin: '示例数据',
              source: undefined
            })
            out.push(relaxed.success
              ? '```carrel-ui\n' + JSON.stringify(relaxed.data) + '\n```'
              : transformText(intelligentUiToMarkdown(spec)))
          } else {
            out.push(transformText(intelligentUiToMarkdown(spec)))
          }
        }
      } else {
        const fallback = readableFallback(block.body)
        if (fallback) out.push(transformText(fallback))
      }
    } else {
      out.push(block.raw)
    }
    cursor = block.endLine + 1
  }
  if (cursor < lines.length) {
    out.push(transformText(lines.slice(cursor).join('\n')))
  }
  return out.filter((part) => part.trim().length > 0).join('\n\n').replace(/\n{3,}/g, '\n\n').trim()
}

export function prepareMessageUiForNote (raw: string): string {
  return transformMessageForNoteCapture(raw, (text) => text)
}
