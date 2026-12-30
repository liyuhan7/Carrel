// Pure, DOM-free context assembly engine for Carrel AI sessions and Study Studio.
// Handles model-aware token budgeting, prefix-stable full vs BM25 retrieval,
// lightweight turn compaction, and structured rolling summaries.

import type {
  AIMessage,
  ContextReceipt,
  ContextScope,
  DocManifestEntry
} from '../types'
import { cardPolicy, cardPrompt, type CardPolicy } from './cardPolicy.ts'
import type { LearningProgress } from './learningCards.ts'
import { flattenMessageUiToMarkdown } from './intelligentUi.ts'
import { extractTrailingPromptForm } from './learningCards.ts'
import { hasAnswerBody, stripCiteLines, stripInlineMarkers } from './verify.ts'

export interface SourceDocInput {
  id: string
  name: string
  pages: string[]
}

/** The composer, screenshot, annotations and outgoing message share one page. */
export function questionTarget<T extends { fileId: string; page: number; pageContext?: string; sessionId?: string | null }> (
  workspace: { activeTab: string | null; activeSessionId?: string | null; pages: Record<string, number>; contextScope: ContextScope },
  selected: T | null
) {
  const fileId = workspace.activeTab
  const sameSession = selected?.sessionId === undefined || selected.sessionId === workspace.activeSessionId
  const selection = sameSession && selected?.fileId === fileId &&
    (workspace.contextScope !== 'page' || selected.pageContext) ? selected : null
  const page = selection?.page ?? (fileId ? workspace.pages[fileId] ?? 1 : 1)
  return { selection, page }
}

export interface SourceNoteInput {
  id: string
  title: string
  body: string
}

export interface PageAnnotationInput {
  kind: string
  quote?: string
  body?: string
}

export interface HistoryTurnInput {
  id: string
  role: 'user' | 'assistant'
  content: string
  status?: string
  questionMessageId?: string
  cardProgress?: LearningProgress
}

export interface BudgetAllocation {
  contextWindow: number
  outputReserve: number
  systemReserve: number
  available: number
  sourceBudget: number
  historyBudget: number
  studioMaxChars: number
}

export interface ContextAssemblyInput {
  activeFile: SourceDocInput
  page: number
  scope: ContextScope
  selection?: { text: string } | null
  /** All scoped files in deterministic session order (may include activeFile). */
  scopedFiles: SourceDocInput[]
  /** Personal notes explicitly attached to this session. */
  scopedNotes?: SourceNoteInput[]
  /** Reader annotations on the active page (only passed when includeAnnotations is enabled). */
  pageAnnotations?: PageAnnotationInput[]
  /** Session messages before the new user turn. */
  history: HistoryTurnInput[]
  question: string
  contextWindow?: number
  summary?: string
  summaryUpToId?: string
  contextResetAfterId?: string
  toolsCapable?: boolean
  enableStudyTools?: boolean
  webSearchCapable?: boolean
  enableWebSearch?: boolean
  enableSmartUi?: boolean
  isDemo?: boolean
  hasImage?: boolean
  region?: boolean
}

export interface ContextAssemblyResult {
  cards: CardPolicy
  system: string
  cacheSystem: boolean
  messages: AIMessage[]
  label: string
  receipt: ContextReceipt
  evidence: Omit<NonNullable<import('../types').ChatMessage['evidence']>, 'hash'>
  docRegistry: DocManifestEntry[]
  toolsEnabled: boolean
  toolsRecommended: boolean
  webSearchEnabled: boolean
  compactCandidateCount: number
  shouldAutoCompact: boolean
}

const DEFAULT_CONTEXT_WINDOW = 32000
const MIN_CONTEXT_WINDOW = 8000
const MAX_INJECT_WINDOW = 200000
const CJK_RE = /[\u3400-\u9fff\uf900-\ufaff\u3000-\u303f\uff00-\uffef]/g

/** Mixed Chinese/English token estimator (fast, deterministic, slightly conservative). */
export function estimateTokens (text: string): number {
  if (!text) return 0
  const cjkMatches = text.match(CJK_RE)
  const cjk = cjkMatches ? cjkMatches.length : 0
  const other = Math.max(0, text.length - cjk)
  return Math.ceil(cjk * 0.78 + other * 0.3)
}

/** Allocates token budgets proportionally to the active model's context window. */
export function allocateBudget (contextWindow?: number, cardTokens = 0): BudgetAllocation {
  const raw = typeof contextWindow === 'number' && Number.isFinite(contextWindow) && contextWindow > 0
    ? Math.round(contextWindow)
    : DEFAULT_CONTEXT_WINDOW
  const clamped = Math.max(MIN_CONTEXT_WINDOW, Math.min(MAX_INJECT_WINDOW, raw))
  const outputReserve = Math.min(4096, Math.floor(clamped * 0.15))
  const systemReserve = 900 + cardTokens
  const available = Math.max(2400, clamped - outputReserve - systemReserve)
  const sourceBudget = Math.floor(available * 0.65)
  const historyBudget = Math.max(800, available - sourceBudget)
  // Study Studio serializes raw characters; ~1.45 chars per mixed token keeps plenty of room for JSON output.
  const studioMaxChars = Math.min(96000, Math.max(14000, Math.floor(sourceBudget * 1.45)))
  return {
    contextWindow: clamped,
    outputReserve,
    systemReserve,
    available,
    sourceBudget,
    historyBudget,
    studioMaxChars
  }
}

/** Formats token counts cleanly for compact UI badges (e.g. `12.4k`, `850`). */
export function formatTokenCount (tokens: number): string {
  if (!Number.isFinite(tokens) || tokens <= 0) return '0'
  if (tokens < 1000) return String(Math.round(tokens))
  const k = tokens / 1000
  return k >= 100 ? `${Math.round(k)}k` : `${k.toFixed(1).replace(/\.0$/, '')}k`
}

// ─── Tokenization & Local BM25 + CJK Bigram Retrieval ──────────────────────

export function tokenizeForSearch (text: string): string[] {
  const norm = text.normalize('NFKC').toLowerCase()
  const tokens: string[] = []
  const latin = norm.match(/[a-z0-9]{2,}/g)
  if (latin) tokens.push(...latin)

  const cjkRuns = norm.match(/[\u3400-\u9fff]+/g)
  if (cjkRuns) {
    for (const run of cjkRuns) {
      if (run.length === 1) {
        tokens.push(run)
      } else {
        for (let i = 0; i < run.length - 1; i++) {
          tokens.push(run.slice(i, i + 2))
        }
        if (run.length <= 4) tokens.push(run)
      }
    }
  }
  return tokens
}

export interface RetrievalUnit {
  id: string
  kind: 'page' | 'note'
  docKey?: string
  fileId?: string
  fileName: string
  page?: number
  docOrder: number
  text: string
  tokens: number
}

export interface ScoredUnit {
  unit: RetrievalUnit
  score: number
}

/** Zero-dependency BM25 scorer supporting English terms and Chinese bigrams. */
export function rankUnitsBM25 (query: string, units: RetrievalUnit[]): ScoredUnit[] {
  const qTokens = tokenizeForSearch(query)
  if (qTokens.length === 0 || units.length === 0) {
    return units.map((unit) => ({ unit, score: 0 }))
  }
  const uniqueQ = Array.from(new Set(qTokens))
  const docTermFreqs: Array<{ tf: Map<string, number>; len: number; titleNorm: string }> = []
  const df = new Map<string, number>()
  let totalLen = 0

  for (const unit of units) {
    const terms = tokenizeForSearch(unit.text)
    const tf = new Map<string, number>()
    for (const t of terms) tf.set(t, (tf.get(t) ?? 0) + 1)
    for (const t of tf.keys()) df.set(t, (df.get(t) ?? 0) + 1)
    totalLen += terms.length
    docTermFreqs.push({ tf, len: Math.max(1, terms.length), titleNorm: unit.fileName.normalize('NFKC').toLowerCase() })
  }

  const N = units.length
  const avgLen = Math.max(1, totalLen / N)
  const k1 = 1.5
  const b = 0.75

  return units.map((unit, idx) => {
    const { tf, len, titleNorm } = docTermFreqs[idx]
    let score = 0
    for (const term of uniqueQ) {
      const freq = tf.get(term) ?? 0
      if (freq > 0) {
        const docFreq = df.get(term) ?? 0
        const idf = Math.log(1 + (N - docFreq + 0.5) / (docFreq + 0.5))
        const denom = freq + k1 * (1 - b + b * (len / avgLen))
        score += idf * ((freq * (k1 + 1)) / denom)
      }
      if (titleNorm.includes(term)) score += 0.35
    }
    return { unit, score }
  }).sort((a, b) => b.score - a.score || a.unit.docOrder - b.unit.docOrder || (a.unit.page ?? 0) - (b.unit.page ?? 0))
}

// ─── Microcompaction & History Windowing ───────────────────────────────────

/**
 * Lightweight per-turn compaction: strips raw `@cite` ledger lines from past
 * assistant turns and trims unusually huge individual turns while preserving
 * both head and tail context.
 */
export function microCompactTurn (
  turn: HistoryTurnInput,
  maxTurnTokens = 1600,
  opts?: { stripFollowUp?: boolean }
): string {
  const omitPromptForm = Boolean(opts?.stripFollowUp)
  let cleaned = turn.role === 'assistant'
    ? stripCiteLines(flattenMessageUiToMarkdown(turn.content, turn.cardProgress, undefined, { omitPromptForm })).trim()
    : turn.content.trim()
  if (turn.role === 'assistant' && cleaned) {
    if (omitPromptForm) {
      const trailing = extractTrailingPromptForm(cleaned)
      if (trailing && trailing.body.trim()) cleaned = trailing.body.trim()
    }
    cleaned = stripInlineMarkers(cleaned).trim()
  }
  if (!cleaned) return ''
  const est = estimateTokens(cleaned)
  if (est <= maxTurnTokens) return cleaned
  const ratio = maxTurnTokens / Math.max(1, est)
  const keepChars = Math.max(240, Math.floor(cleaned.length * ratio))
  const headChars = Math.floor(keepChars * 0.72)
  const tailChars = Math.max(80, keepChars - headChars)
  return `${cleaned.slice(0, headChars).trimEnd()}\n…（早期长内容已精简）…\n${cleaned.slice(-tailChars).trimStart()}`
}

export interface HistoryWindowResult {
  messages: AIMessage[]
  usedTokens: number
  includedCount: number
  droppedCount: number
  hasSummary: boolean
  /** Number of raw messages eligible for compaction (everything before the last 4 preserved turns). */
  compactCandidateCount: number
  /** True when auto-compact threshold is met. */
  shouldAutoCompact: boolean
}

// Filter pairs together. A failed answer must never leave an orphaned prompt
// in the next request, retrieval query or rolling summary.
export function completedHistory<T extends HistoryTurnInput> (history: T[], resetAfterId?: string): T[] {
  const start = resetAfterId ? history.findIndex(m => m.id === resetAfterId) + 1 : 0
  const pairs: T[] = []
  for (let i = start; i + 1 < history.length; i++) {
    const question = history[i]
    const answer = history[i + 1]
    if (question.role !== 'user' || answer.role !== 'assistant') continue
    if (answer.questionMessageId && answer.questionMessageId !== question.id) continue
    if ((question.status && question.status !== 'done') || (answer.status && answer.status !== 'done')) continue
    if (question.content.trim() && hasAnswerBody(answer.content)) pairs.push(question, answer)
  }
  return pairs
}

export function selectHistoryWindow (input: {
  history: HistoryTurnInput[]
  historyBudget: number
  summary?: string
  summaryUpToId?: string
  contextResetAfterId?: string
  omitFollowUpPrompts?: boolean
}): HistoryWindowResult {
  const activePool = completedHistory(input.history, input.contextResetAfterId)

  // Apply rolling summary only if it covers messages after the reset divider.
  let summaryActive = false
  let rawPool = activePool
  if (input.summary?.trim()) {
    if (input.summaryUpToId) {
      const upToIdx = activePool.findIndex((m) => m.id === input.summaryUpToId)
      if (upToIdx >= 0) {
        summaryActive = true
        rawPool = activePool.slice(upToIdx + 1)
      }
    } else {
      summaryActive = true
    }
  }

  const preserveTail = 4
  const compactCandidateCount = Math.max(0, rawPool.length - preserveTail)

  const out: AIMessage[] = []
  let usedTokens = 0

  if (summaryActive && input.summary?.trim()) {
    const summaryText = `【早期对话结构化摘要】\n${input.summary.trim()}`
    const ackText = '已了解早期对话摘要，接下来会在此基础上继续回答。'
    usedTokens += estimateTokens(summaryText) + estimateTokens(ackText) + 12
    out.push({ role: 'user', content: summaryText })
    out.push({ role: 'assistant', content: ackText })
  }

  const remainingBudget = Math.max(400, input.historyBudget - usedTokens)
  const picked: AIMessage[] = []
  let pickedTokens = 0
  let droppedCount = 0

  for (let i = rawPool.length - 1; i >= 0; i--) {
    const turn = rawPool[i]
    const perTurnCap = Math.min(1800, Math.floor(remainingBudget * 0.45))
    const stripFollowUp = Boolean(input.omitFollowUpPrompts) || i < rawPool.length - 1
    const text = microCompactTurn(turn, Math.max(400, perTurnCap), { stripFollowUp })
    if (!text) continue
    const t = estimateTokens(text) + 8
    // Always keep at least the latest 2 turns even under tight budgets.
    if (picked.length >= 2 && pickedTokens + t > remainingBudget) {
      droppedCount += i + 1
      break
    }
    picked.unshift({ role: turn.role, content: text })
    pickedTokens += t
  }

  // Ensure the history starts cleanly on a user turn when possible (Anthropic/Gemini friendly).
  while (picked.length > 0 && picked[0].role === 'assistant') {
    picked.shift()
    droppedCount += 1
  }

  usedTokens += pickedTokens
  const shouldAutoCompact =
    (compactCandidateCount >= 6 && usedTokens >= input.historyBudget * 0.85) ||
    (droppedCount > 0 && compactCandidateCount >= 4)

  return {
    messages: [...out, ...picked],
    usedTokens,
    includedCount: picked.length,
    droppedCount,
    hasSummary: summaryActive,
    compactCandidateCount,
    shouldAutoCompact
  }
}

// ─── System Prompt Builder (Prefix-Stable) ─────────────────────────────────

export function buildSystemPrompt (opts: {
  multiDoc: boolean
  toolsEnabled: boolean
  webSearchEnabled?: boolean
  cards?: CardPolicy
}): string {
  const citeRules = [
    '2. 正文和卡片中的引用编号仅用于可逐字摘录的课件文本。每条文字依据用独立编号，在对应句末标 [[c1]]、[[c2]] 等；仅标注本轮给出 @cite 原文行的编号，不要沿用上一轮回答的旧编号。同页不同摘录分配不同编号，重复引用相同摘录复用编号，一句可标 [[c1]][[c2]]。个人笔记只写标题。',
    '3. 正文结束后，为每个编号另起一行写原文，不加代码围栏。编号须与正文一一对应，页码必须真实。',
    opts.multiDoc
      ? '   格式为 @cite c1 D2:p12 | 原文摘录（D2 是资料清单中的课件编号，p12 是该课件第 12 页）。'
      : '   格式为 @cite c1 p8 | 原文摘录（p8 是第 8 页）。',
    '   原文摘录必须是该页连续、逐字存在的 10 到 40 个字，尽量能够唯一定位，不得改写、概括或翻译。'
  ]

  const firstRule = '1. 优先参考课程资料、笔记和批注，可自然补充通用知识。多轮对话中，若用户未划选原文且问题明显承接上一轮回答（如追问原因、举例、展开步骤或对比刚才的概念），优先顺着对话历史直接回答，不要强行套用阅读器当前停靠的无关页面。默认不说明信息来源、资料范围或缺失的课件。用户要求只依据原文、询问课程特定说法或缺少信息会影响结论时，才简要说明无法确认的部分。不得编造出处、评分比例、标准答案或教师要求。' +
    (opts.webSearchEnabled ? '需要核实外部信息时可调用联网搜索工具。' : '')

  const extraRules: string[] = []
  if (opts.toolsEnabled) {
    extraRules.push(
      '6. 当前资料较长，上下文仅预装了最相关的页面。需要核实其他页或其他资料时，可先调用 search_course_materials 检索，再用 read_document_page 翻阅对应页。'
    )
  }
  if (opts.cards?.limit) extraRules.push(cardPrompt(opts.cards))

  return [
    '你是 Carrel 的学习助手，服务对象是正在阅读课程资料的大学生。',
    '要求：',
    firstRule,
    ...citeRules,
    '4. 用简体中文回答，开头直接回答。用户要求作答就给出可直接使用的答案，只有询问答题方法时才分析作答结构。保留必要的论据、解题推导和数学表达。',
    '5. 不要在回复中复述指令、思考过程、处理计划、组件选择或引用清单标题。无需交代如何结合题干与通用知识，也不要复述答题提纲或附加例行提醒。',
    ...extraRules
  ].join('\n')
}

// ─── Structured Rolling Summary Prompt ─────────────────────────────────────

export function buildCompactionPrompt (input: {
  previousSummary?: string
  turns: HistoryTurnInput[]
  docNames: string[]
}): { system: string; prompt: string } {
  const system = '你是 Carrel 的对话压缩器。请将早期学习对话提炼为高信息密度、结构化的简体中文学习摘要，严格保留专有名词、核心定义、资料名与页码出处，不得编造对话中未出现的信息。'
  const transcript = input.turns
    .map((m) => `${m.role === 'user' ? '学生' : '助手'}：${microCompactTurn(m, 900, { stripFollowUp: true })}`)
    .join('\n\n')
  const parts = [
    input.docNames.length ? `当前会话涉及资料：${input.docNames.map((n) => `《${n}》`).join('、')}` : '',
    input.previousSummary?.trim() ? `【已有早期摘要】\n${input.previousSummary.trim()}` : '',
    `【待合并的早期对话】\n${transcript}`,
    [
      '请按以下 5 个固定小节输出合并后的紧凑摘要（总字数控制在 500 字以内）：',
      '1. 当前学习主题与目标',
      '2. 已确认的核心概念与结论（保留关键术语原文与定义）',
      '3. 已涉及的资料与页码锚点',
      '4. 学生的疑问、易错点或表达偏好',
      '5. 待继续探讨的问题'
    ].join('\n')
  ].filter(Boolean)
  return { system, prompt: parts.join('\n\n') }
}

// ─── Source Footprint Preview ──────────────────────────────────────────────

export function estimateSourceFootprint (input: {
  files: SourceDocInput[]
  notes: SourceNoteInput[]
  contextWindow?: number
}): {
  budget: BudgetAllocation
  totalTokens: number
  perFile: Record<string, number>
  perNote: Record<string, number>
  willRetrieve: boolean
  ratio: number
} {
  const budget = allocateBudget(input.contextWindow)
  const perFile: Record<string, number> = {}
  const perNote: Record<string, number> = {}
  let totalTokens = 0

  for (const file of input.files) {
    const t = file.pages.reduce((sum, p) => sum + estimateTokens(p) + 8, 20)
    perFile[file.id] = t
    totalTokens += t
  }
  for (const note of input.notes) {
    const t = estimateTokens(note.title) + estimateTokens(note.body) + 16
    perNote[note.id] = t
    totalTokens += t
  }

  return {
    budget,
    totalTokens,
    perFile,
    perNote,
    willRetrieve: totalTokens > budget.sourceBudget,
    ratio: Math.min(1, totalTokens / Math.max(1, budget.sourceBudget))
  }
}

// ─── Full Context Assembly Pipeline ────────────────────────────────────────

function trimToTokenBudget (text: string, maxTokens: number): string {
  if (estimateTokens(text) <= maxTokens) return text
  const est = Math.max(1, estimateTokens(text))
  const approxChars = Math.max(120, Math.floor(text.length * (maxTokens / est) * 0.92))
  return `${text.slice(0, approxChars).trimEnd()}…`
}

function formatAnnotations (page: number, annotations: PageAnnotationInput[]): string {
  if (!annotations.length) return ''
  const lines = annotations.slice(0, 12).map((ann, idx) => {
    const tag = ann.kind === 'note' ? '批注' : '高亮'
    const parts = [ann.quote?.trim() ? `“${ann.quote.trim().slice(0, 120)}”` : '', ann.body?.trim() ? `说明：${ann.body.trim().slice(0, 200)}` : ''].filter(Boolean)
    return `${idx + 1}. [${tag}] ${parts.join(' — ')}`
  }).filter((line) => line.length > 10)
  return lines.length ? `【当前第 ${page} 页的个人标注与批注】\n${lines.join('\n')}` : ''
}

export function assembleContext (input: ContextAssemblyInput): ContextAssemblyResult {
  const cards = cardPolicy(input.question, input.enableSmartUi !== false && !input.isDemo)
  const budget = allocateBudget(input.contextWindow, estimateTokens(cardPrompt(cards)))
  // A saved association is not permission to include it in a page-only turn.
  const isFullScope = input.scope === 'file'
  const notes = isFullScope ? input.scopedNotes ?? [] : []
  const selection = input.scope === 'page' ? null : input.selection
  const annotations = input.pageAnnotations ?? []

  // Build deterministic doc registry in session order so docKeys stay stable across turns.
  const orderedDocs: SourceDocInput[] = []
  const seenIds = new Set<string>()
  for (const f of isFullScope ? input.scopedFiles : [input.activeFile]) {
    if (!seenIds.has(f.id)) {
      seenIds.add(f.id)
      orderedDocs.push(f)
    }
  }
  if (!seenIds.has(input.activeFile.id)) {
    orderedDocs.unshift(input.activeFile)
  }

  const multiDoc = orderedDocs.length > 1
  const docRegistry: DocManifestEntry[] = orderedDocs.map((doc, idx) => ({
    docKey: `D${idx + 1}`,
    fileId: doc.id,
    fileName: doc.name
  }))
  const keyByFileId = new Map(docRegistry.map((d) => [d.fileId, d.docKey]))
  const activeKey = keyByFileId.get(input.activeFile.id) ?? 'D1'

  const pagesTotal = orderedDocs.reduce((sum, d) => sum + Math.max(1, d.pages.length), 0)

  // Format volatile focus block (NEVER placed in the cached prefix).
  const focusParts: string[] = []
  const evidence: ContextAssemblyResult['evidence'] = {}
  const today = new Date().toISOString().slice(0, 10)
  const activeDocLabel = multiDoc ? `${activeKey}《${input.activeFile.name}》` : `《${input.activeFile.name}》`
  focusParts.push(`当前日期：${today}\n当前阅读位置：${activeDocLabel} · 第 ${input.page} 页`)
  if (input.region && input.hasImage) {
    // Keep the image-specific instruction in this turn, outside the cached prefix.
    focusParts.push([
      '【本次框选截图】' + (selection?.text.trim() || '请重点分析随附的区域截图。'),
      '系统会关联原始框选区域。仅从图中读出的数据及其推导结果，在正文和卡片中都不要标 [[cN]]、页码引用或写 @cite，也不要沿用历史回答中的编号。若另用课件文本，仍须按规则引用对应原文。',
      ...(cards.limit ? ['若将截图中的数据绘制为 chart，origin 填“用户输入”，source 填“框选截图”。'] : [])
    ].join('\n'))
  } else if (selection?.text?.trim()) {
    const text = trimToTokenBudget(selection.text.trim(), Math.min(2000, Math.floor(budget.sourceBudget * 0.25)))
    focusParts.push(`【当前划选内容】\n${text}`)
    evidence.text = text
    evidence.truncated = text !== selection.text.trim()
  }
  const annBlock = formatAnnotations(input.page, annotations)
  if (annBlock) {
    evidence.annotations = trimToTokenBudget(annBlock, 1200)
    focusParts.push(evidence.annotations)
  }

  let mode: ContextReceipt['mode'] = input.scope === 'selection' ? 'selection' : 'page'
  let prefixMessage: AIMessage | null = null
  let inlineSourceBlock = ''
  let sourceTokens = 0
  let pagesIncluded = 0
  let toolsRecommended = false
  let prefixCached = false

  if (!isFullScope) {
    // Focused single-page / selection mode: inject active page (+ brief neighbor context if room).
    const pageText = input.activeFile.pages[input.page - 1] ?? ''
    const pageCap = Math.min(budget.sourceBudget, 6000)
    const trimmedPage = trimToTokenBudget(pageText, pageCap)
    inlineSourceBlock = `主资料：《${input.activeFile.name}》\n\n【第 ${input.page} 页】\n${trimmedPage}`
    pagesIncluded = 1
    sourceTokens = estimateTokens(inlineSourceBlock) + estimateTokens(focusParts.join('\n\n'))
  } else {
    // Full-document / multi-file / notes mode: measure total footprint first.
    const manifestLines = docRegistry.map((d) => {
      const doc = orderedDocs.find((item) => item.id === d.fileId)!
      return `- ${d.docKey}: 《${d.fileName}》（共 ${Math.max(1, doc.pages.length)} 页）`
    })
    const manifestHeader = multiDoc
      ? `【会话资料清单】\n${manifestLines.join('\n')}`
      : `【课程资料】《${input.activeFile.name}》（共 ${Math.max(1, input.activeFile.pages.length)} 页）`

    const fullDocBlocks: string[] = [manifestHeader]
    for (let i = 0; i < orderedDocs.length; i++) {
      const doc = orderedDocs[i]
      const key = docRegistry[i].docKey
      const body = doc.pages
        .map((p, idx) => {
          const header = multiDoc ? `【${key} 第 ${idx + 1} 页】` : `【第 ${idx + 1} 页】`
          return `${header}\n${p}`
        })
        .join('\n\n')
      fullDocBlocks.push(multiDoc ? `=== ${key}：《${doc.name}》 ===\n${body}` : body)
    }
    for (const note of notes) {
      if (note.body.trim()) {
        fullDocBlocks.push(`=== 个人笔记：《${note.title || '未命名笔记'}》 ===\n${note.body.trim()}`)
      }
    }

    const fullPrefixText = fullDocBlocks.join('\n\n')
    const fullTokens = estimateTokens(fullPrefixText)
    const focusTokens = estimateTokens(focusParts.join('\n\n'))

    if (fullTokens + focusTokens <= budget.sourceBudget) {
      // Full-context mode with a prefix-stable message for prompt caching.
      mode = 'full'
      evidence.notes = notes.filter(n => n.body.trim()).map(n => n.title || '未命名笔记')
      prefixCached = true
      pagesIncluded = pagesTotal
      sourceTokens = fullTokens + focusTokens
      prefixMessage = {
        role: 'user',
        content: fullPrefixText,
        cacheControl: 'ephemeral'
      }
    } else {
      // AUTOMATIC RETRIEVED / RAG MODE.
      mode = 'retrieved'
      toolsRecommended = true

      // Combine current question + previous turn (user & assistant) so follow-ups resolve coreferences.
      const completed = completedHistory(input.history, input.contextResetAfterId)
      const prevUser = completed.at(-2)
      const prevAssistant = completed.at(-1)
      const retrievalQuery = [
        input.question,
        selection?.text?.slice(0, 160) ?? '',
        prevUser ? prevUser.content.slice(0, 160) : '',
        prevAssistant ? microCompactTurn(prevAssistant, 180).slice(0, 260) : ''
      ].filter(Boolean).join(' ')

      const units: RetrievalUnit[] = []
      orderedDocs.forEach((doc, docOrder) => {
        const key = docRegistry[docOrder].docKey
        doc.pages.forEach((p, idx) => {
          const pageNo = idx + 1
          if (!p.trim()) return
          units.push({
            id: `${doc.id}:p${pageNo}`,
            kind: 'page',
            docKey: key,
            fileId: doc.id,
            fileName: doc.name,
            page: pageNo,
            docOrder,
            text: p,
            tokens: estimateTokens(p) + 14
          })
        })
      })
      notes.forEach((note, idx) => {
        if (!note.body.trim()) return
        units.push({
          id: `note:${note.id}`,
          kind: 'note',
          fileName: note.title || '未命名笔记',
          docOrder: orderedDocs.length + idx,
          text: note.body.trim(),
          tokens: estimateTokens(note.body) + 18
        })
      })

      const retrievedBudget = Math.max(1200, budget.sourceBudget - focusTokens - estimateTokens(manifestHeader) - 60)
      const selectedUnits = new Map<string, RetrievalUnit>()
      let usedSourceTokens = 0

      // 1. Mandatory anchor set: active page ± 1.
      const anchorPages = [input.page, input.page - 1, input.page + 1]
      for (const anchorPage of anchorPages) {
        const unit = units.find((u) => u.kind === 'page' && u.fileId === input.activeFile.id && u.page === anchorPage)
        if (!unit) continue
        const cap = anchorPage === input.page ? Math.floor(retrievedBudget * 0.45) : Math.floor(retrievedBudget * 0.2)
        const text = trimToTokenBudget(unit.text, Math.max(300, cap))
        const tokens = estimateTokens(text) + 14
        if (usedSourceTokens + tokens <= retrievedBudget || selectedUnits.size === 0) {
          selectedUnits.set(unit.id, { ...unit, text, tokens })
          usedSourceTokens += tokens
        }
      }

      // 2. Fill remaining budget with top BM25 + CJK bigram hits.
      const ranked = rankUnitsBM25(retrievalQuery, units)
      for (const { unit } of ranked) {
        if (selectedUnits.has(unit.id)) continue
        const remain = retrievedBudget - usedSourceTokens
        if (remain < 180) break
        const cap = Math.min(remain, Math.max(450, Math.floor(retrievedBudget * 0.28)))
        const text = trimToTokenBudget(unit.text, cap)
        const tokens = estimateTokens(text) + 14
        if (usedSourceTokens + tokens > retrievedBudget) continue
        selectedUnits.set(unit.id, { ...unit, text, tokens })
        usedSourceTokens += tokens
      }

      // 3. Re-order ascending by document order then page number so reading order stays natural.
      const orderedPicked = Array.from(selectedUnits.values()).sort(
        (a, b) => a.docOrder - b.docOrder || (a.page ?? 0) - (b.page ?? 0)
      )

      const pickedBlocks: string[] = [
        manifestHeader,
        `（资料总长度超出单次预算，已按相关性自动召回 ${orderedPicked.filter((u) => u.kind === 'page').length}/${pagesTotal} 页${orderedPicked.some((u) => u.kind === 'note') ? '及关联笔记' : ''}）`
      ]
      for (const u of orderedPicked) {
        if (u.kind === 'page') {
          const header = multiDoc ? `【${u.docKey}《${u.fileName}》第 ${u.page} 页】` : `【第 ${u.page} 页】`
          pickedBlocks.push(`${header}\n${u.text}`)
        } else {
          pickedBlocks.push(`【个人笔记：《${u.fileName}》】\n${u.text}`)
        }
      }

      evidence.pages = orderedDocs.map(doc => ({
        fileId: doc.id, name: doc.name,
        pages: orderedPicked.filter(u => u.fileId === doc.id && u.page).map(u => u.page!)
      })).filter(entry => entry.pages.length)
      evidence.notes = orderedPicked.filter(u => u.kind === 'note').map(u => u.fileName)
      inlineSourceBlock = pickedBlocks.join('\n\n')
      pagesIncluded = orderedPicked.filter((u) => u.kind === 'page').length
      sourceTokens = estimateTokens(inlineSourceBlock) + focusTokens
    }
  }

  // Dynamic overflow sharing: unused source budget expands history budget (and vice versa).
  const sourceSurplus = Math.max(0, budget.sourceBudget - sourceTokens)
  const effectiveHistoryBudget = budget.historyBudget + Math.floor(sourceSurplus * 0.7)

  const historyWin = selectHistoryWindow({
    history: input.history,
    historyBudget: effectiveHistoryBudget,
    summary: input.summary,
    summaryUpToId: input.summaryUpToId,
    contextResetAfterId: input.contextResetAfterId,
    omitFollowUpPrompts: cards.limit === 0
  })

  const toolsEnabled = Boolean(
    toolsRecommended &&
    input.toolsCapable &&
    (input.enableStudyTools ?? true) &&
    !input.isDemo
  )
  const webSearchEnabled = Boolean(
    (input.enableWebSearch ?? true) &&
    input.webSearchCapable &&
    !input.isDemo
  )

  const system = buildSystemPrompt({ multiDoc, toolsEnabled, webSearchEnabled, cards })
  const systemTokens = estimateTokens(system)

  // Assemble final message list with strict prefix ordering:
  //   [static cached source prefix (full mode)] -> [summary + history] -> [volatile turn focus + retrieved sources + question]
  const messages: AIMessage[] = []
  if (prefixMessage) {
    messages.push(prefixMessage)
    messages.push({
      role: 'assistant',
      content: '已载入本会话的全部课程资料与笔记，请提出你的问题。'
    })
  }
  messages.push(...historyWin.messages)

  const conversationalFollowUp = (historyWin.includedCount > 0 || historyWin.hasSummary) &&
    !selection?.text?.trim() && !input.region && !input.hasImage
  const backgroundSections = [
    inlineSourceBlock,
    focusParts.join('\n\n')
  ].filter(Boolean)
  const turnSections = conversationalFollowUp && backgroundSections.length
    ? [
        `问题：${input.question.trim()}`,
        `---\n【阅读器当前停靠参考（非划选内容；若上方问题是在顺着上一轮对话追问，请优先承接对话历史作答，仅当问题确实指向当前页时再参考以下内容）】\n\n${backgroundSections.join('\n\n')}`
      ]
    : [
        inlineSourceBlock,
        focusParts.join('\n\n'),
        `问题：${input.question.trim()}`
      ].filter(Boolean)
  messages.push({ role: 'user', content: turnSections.join('\n\n') })

  const questionTokens = estimateTokens(input.question) + (input.hasImage ? 1200 : 0)
  const estimatedInputTokens = systemTokens + sourceTokens + historyWin.usedTokens + questionTokens + 40

  // Compact human-readable label for the message bubble header.
  const baseLabel = `${input.activeFile.name} · 第 ${input.page} 页`
  const extras: string[] = []
  if (selection?.text?.trim()) extras.push(input.region ? (input.hasImage ? '区域截图' : '区域文字') : '选中内容')
  else if (mode === 'full') extras.push(multiDoc ? `共 ${orderedDocs.length} 份资料` : '整份资料')
  else if (mode === 'retrieved') extras.push(`智能召回 ${pagesIncluded}/${pagesTotal} 页`)
  if (notes.length > 0) extras.push(`${notes.length} 篇笔记`)
  if (annotations.length > 0) extras.push(`${annotations.length} 条批注`)
  if (input.hasImage && !input.region) extras.push('含本页截图')
  const label = extras.length > 0 ? `${baseLabel} · ${extras.join(' · ')}` : baseLabel

  const receipt: ContextReceipt = {
    mode,
    contextWindow: budget.contextWindow,
    estimatedInputTokens,
    sourceTokens,
    historyTokens: historyWin.usedTokens,
    systemTokens,
    fileCount: orderedDocs.length,
    noteCount: notes.length,
    annotationCount: annotations.length,
    pagesIncluded,
    pagesTotal,
    historyMessages: historyWin.includedCount,
    historyDropped: historyWin.droppedCount,
    hasSummary: historyWin.hasSummary,
    prefixCached,
    toolsEnabled,
    toolsRecommended,
    webSearchEnabled,
    utilization: Math.min(1, estimatedInputTokens / Math.max(1, budget.contextWindow))
  }

  return {
    system,
    cards,
    cacheSystem: prefixCached,
    messages,
    label,
    receipt,
    evidence,
    docRegistry,
    toolsEnabled,
    toolsRecommended,
    webSearchEnabled,
    compactCandidateCount: historyWin.compactCandidateCount,
    shouldAutoCompact: historyWin.shouldAutoCompact
  }
}
