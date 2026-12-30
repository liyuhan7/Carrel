import { z } from 'zod'
import { algorithmMarkdown, algorithmSchema } from './algorithm.ts'
import { chartSchema, simulatorSchema, displayValue, evaluateExperiment, experimentValues } from './experiment.ts'

const text = z.string().trim().min(1).max(2400)
const point = z.object({ title: text, detail: text.optional() })
const timeline = z.object({
  type: z.literal('timeline'), title: text,
  events: z.array(z.object({ date: text, title: text, detail: text, impact: text.optional() })).min(2).max(20)
})
const side = z.array(point).min(1).max(8)
const tradeoffs = z.object({
  type: z.literal('pros-cons'), title: text, pros: side, cons: side,
  proLabel: text.optional(), conLabel: text.optional(), takeaway: text.optional()
})
const checklist = z.object({ type: z.literal('checklist'), title: text, items: z.array(point).min(1).max(30) })
const flashcards = z.object({
  type: z.literal('flashcards'), title: text, view: z.enum(['list', 'flip']).optional(),
  cards: z.array(z.object({ front: text, back: text })).min(1).max(20)
})

// Recognize complete numbered Q&A only. Keep the stored Markdown untouched.
export function questionDeck (markdown: string) {
  const raw = markdown.trim()
  if (/^\s*(?:`{3,}|~{3,})/m.test(raw)) return
  const headings = [...raw.matchAll(/^(?:#{1,6}[ \t]+)?(?:\*\*)?(?:Q|问题?)[ \t]*(\d+)[ \t]*[：:.、][ \t]*(.+)$/gim)]
  if (headings.length < 2 || headings.length > 20) return
  const prefix = raw.slice(0, headings[0].index).trim()
  const title = prefix.replace(/^#{1,6}\s+/, '').replace(/^\*\*(.+)\*\*$/, '$1')
  if (title && (!/问答|问题汇总|常见问题|FAQ|Q\s*&\s*A/i.test(title) || title.length > 60 || title.includes('\n'))) return
  const cards = []
  for (const [i, h] of headings.entries()) {
    if (Number(h[1]) !== i + 1) return
    const front = h[2].trim().replace(/^\*\*(.+)\*\*$/, '$1').replace(/\*\*$/, '').trim()
    const answer = raw.slice(h.index + h[0].length, headings[i + 1]?.index).trim()
    const label = answer.match(/^(?:\*\*)?(?:A|答|答案)[ \t]*(\d*)[ \t]*[：:](?:\*\*)?\s*/i)
    if (!title && !label && !/[?？]$/.test(front)) return
    if (label?.[1] && Number(label[1]) !== i + 1) return
    cards.push({ front, back: answer.slice(label?.[0].length ?? 0) })
  }
  return flashcards.safeParse({ type: 'flashcards', title: title || '问答整理', view: 'list', cards }).data
}
const quiz = z.object({
  type: z.literal('quiz'), title: text, questions: z.array(z.object({
    question: text, options: z.array(text).min(2).max(6), answer: z.number().int().nonnegative(),
    explanation: text, feedback: z.array(z.string().max(600)).max(6).optional()
  }).refine(q => q.answer < q.options.length && new Set(q.options).size === q.options.length)).min(1).max(8)
})
const formula = z.object({
  type: z.literal('formula'), title: text, latex: text.max(600),
  symbols: z.array(z.object({ symbol: text.max(48), name: text, meaning: text, unit: text.optional(),
    range: text.optional(), intuition: text.optional() })).min(1).max(12),
  boundary: text.optional(), source: text.optional()
})
const plain = text.regex(/^[^\r\n]+$/).refine(s => !s.includes('[['))
const nodeLabel = plain.max(18)
const diagram = z.object({
  type: z.literal('diagram'), title: text,
  layers: z.array(z.array(z.object({
    label: nodeLabel, detail: text, source: text.optional(),
    from: z.array(nodeLabel).max(4).default([])
  })).min(1).max(3)).min(2).max(8)
}).refine(({ layers }) => {
  // Array length errors do not stop Zod from running this refinement.
  if (layers.length < 2) return false
  const nodes = layers.flat()
  if (new Set(nodes.map(n => n.label)).size !== nodes.length) return false
  const earlierLabels = (layerIndex: number) => {
    const set = new Set<string>()
    for (let k = 0; k < layerIndex; k++) {
      for (const n of layers[k]) set.add(n.label)
    }
    return set
  }
  return layers.every((row, i) => {
    if (i === 0) {
      return row.every(({ from, label }) =>
        !from.length && layers.slice(1).some(later => later.some(n => n.from.includes(label)))
      )
    }
    const prev = earlierLabels(i)
    return row.every(({ from }) =>
      from.length > 0 &&
      new Set(from).size === from.length &&
      from.every(parent => prev.has(parent))
    )
  })
})
const promptForm = z.object({
  type: z.literal('prompt-form'), title: text,
  options: z.array(z.object({
    label: plain.max(60), result: text.optional(), question: plain.max(240).optional()
  }).refine(o => o.result || o.question)).min(2).max(5)
}).refine(s => new Set(s.options.map(o => o.label)).size === s.options.length)

const FOLLOWUP_HEADING = /^(?:(?:可|还可|你可以|想)?(?:继续|进一步|延伸|相关|推荐)(?:追问|深入|探索|了解|提问|方向|思考)|(?:追问|延伸|探索)方向|(?:下一步|接下来)(?:追问|方向|思考|探索|提问|想看|想了解|可以问|可以继续)?|还想了解|你可以继续问|想继续了解)(?:哪一块|哪部分|什么|哪些)?$/

// Recognize a trailing follow-up list as a prompt-form card. Keep stored Markdown untouched.
export function extractTrailingPromptForm (markdown: string): {
  body: string
  spec: z.infer<typeof promptForm>
} | undefined {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n')
  let end = lines.length - 1
  while (end >= 0 && !lines[end].trim()) end--
  if (end < 2) return

  const items: string[] = []
  let idx = end
  let cur: string[] = []
  while (idx >= 0) {
    const line = lines[idx]
    const trimmed = line.trim()
    if (!trimmed) {
      if (cur.length) break
      idx--
      continue
    }
    const bullet = line.match(/^[ \t]{0,3}(?:[-*+•]|\d+[.)、])[ \t]+(.+)$/)
    if (bullet) {
      const merged = [bullet[1].trim(), ...cur].join(' ').trim()
      items.unshift(merged)
      cur = []
      idx--
      continue
    }
    // Continuation line of a wrapped bullet item
    if ((items.length === 0 || cur.length > 0) && !/^(?:#{1,6}\s|\*\*|```|~~~|---+$|\*\*\*+$)/.test(trimmed)) {
      cur.unshift(trimmed)
      idx--
      continue
    }
    break
  }
  if (cur.length > 0 || items.length < 2 || items.length > 5) return

  while (idx >= 0 && !lines[idx].trim()) idx--
  if (idx < 0) return
  const headingLine = lines[idx].trim()
  const rawTitle = headingLine
    .replace(/^#{1,6}[ \t]+/, '')
    .replace(/^\*\*(.+?)\*\*$/, '$1')
    .replace(/[：:？?]+$/, '')
    .trim()
  if (!FOLLOWUP_HEADING.test(rawTitle)) return

  let cutLine = idx
  let probe = cutLine - 1
  while (probe >= 0 && !lines[probe].trim()) probe--
  if (probe >= 0 && /^(?:---+|\*\*\*+|___+)$/.test(lines[probe].trim())) {
    cutLine = probe
  }

  const options: Array<{ label: string; question: string }> = []
  for (const item of items) {
    if (item.includes('[[')) return
    const boldSplit = item.match(/^\*\*(.+?)\*\*[ \t]*[：:]?[ \t]*(.+)$/)
    let label = ''
    let question = ''
    if (boldSplit) {
      label = boldSplit[1].replace(/[：:]+$/, '').trim()
      question = boldSplit[2].replace(/^[：:][ \t]*/, '').trim()
    } else {
      const colonSplit = item.match(/^([^：:]{2,24})[：:][ \t]*(.+)$/)
      if (colonSplit && /[?？]$/.test(colonSplit[2].trim())) {
        label = colonSplit[1].trim()
        question = colonSplit[2].trim()
      } else if (/[?？]$/.test(item)) {
        question = item.trim()
        label = question.length <= 36 ? question : `${question.slice(0, 26).replace(/[，,、；;：:\s]+$/, '')}…`
      } else {
        return
      }
    }
    if (!label || !question) return
    options.push({ label, question })
  }

  const parsed = promptForm.safeParse({ type: 'prompt-form', title: rawTitle, options })
  if (!parsed.success) return
  const body = lines.slice(0, cutLine).join('\n').trimEnd()
  return { body, spec: parsed.data }
}

export const learningSchemas = [timeline, tradeoffs, checklist, flashcards, quiz, formula, chartSchema, simulatorSchema, diagram, promptForm, algorithmSchema] as const
export type LearningCard = z.infer<typeof learningSchemas[number]>
export interface CardProgress {
  checked?: number[]
  marks?: ('known' | 'again' | null)[]
  review?: boolean
  page?: number
  answers?: (number | null)[]
  values?: number[]
  choice?: number
  submitted?: boolean
}
export type LearningProgress = Record<number, CardProgress>

const lines = (...items: (string | undefined)[]) => items.filter(Boolean).join('\n\n')
const list = (points: z.infer<typeof side>) => points.map(p => '- ' + [p.title, p.detail].filter(Boolean).join('：')).join('\n')
const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\n/g, ' ')
export function learningMarkdown (s: LearningCard, state: CardProgress = {}) {
  const heading = '**' + s.title + '**'
  switch (s.type) {
    case 'algorithm': return algorithmMarkdown(s, state.page)
    case 'diagram': return lines(heading, ...s.layers.flat().map(n =>
      lines('**' + (n.from.length ? n.from.join('、') + ' → ' : '') + n.label + '**', n.detail, n.source)))
    case 'prompt-form': return lines(heading, ...s.options.map((o, i) =>
      lines('**' + (state.choice === i ? '✓ ' : '') + o.label + '**', o.result, o.question)))
    case 'timeline': return lines(heading, ...s.events.map(e => lines('**' + e.date + ' · ' + e.title + '**', e.detail, e.impact)))
    case 'pros-cons': return lines(heading, '**' + (s.proLabel || '支持') + '**', list(s.pros),
      '**' + (s.conLabel || '反对') + '**', list(s.cons), s.takeaway)
    case 'checklist': return lines(heading, s.items.map((p, i) => '- [' + (state.checked?.includes(i) ? 'x' : ' ') + '] ' +
      [p.title, p.detail].filter(Boolean).join('：').replace(/\n/g, ' ')).join('\n'))
    case 'flashcards': return lines('### ' + s.title, ...s.cards.map(c =>
      '**问题** ' + c.front.replace(/\n+/g, ' ') + '\n\n**答案** ' + c.back))
    case 'quiz': return lines(heading, ...s.questions.map((q, i) => {
      const chosen = state.answers?.[i]
      return lines('**问题** ' + q.question, q.options.map((o, n) => '- ' + String.fromCharCode(65 + n) + '. ' + o + (q.feedback?.[n] ? '（' + q.feedback[n] + '）' : '')).join('\n'),
        chosen != null ? '我的选择：' + String.fromCharCode(65 + chosen) + (chosen === q.answer ? '（正确）' : '（错误）') : undefined,
        '**答案** ' + String.fromCharCode(65 + q.answer) + '。' + q.explanation)
    }))
    case 'formula': return lines(heading, '$$\n' + s.latex + '\n$$', ...s.symbols.map(v =>
      '- $' + v.symbol + '$ ' + [v.name, v.meaning, v.unit, v.range, v.intuition].filter(Boolean).join(' · ')), s.boundary, s.source)
    case 'chart': {
      const row = (cells: string[]) => '| ' + cells.map(cell).join(' | ') + ' |'
      const keys = [s.axis || '项目', ...s.series.map(v => v.label + (s.unit ? ' (' + s.unit + ')' : ''))]
      return lines(heading, [row(keys), row(keys.map(() => '---')), ...s.labels.map((l, i) =>
        row([l, ...s.series.map(v => v.values[i]?.toString() ?? '—')]))].join('\n'), s.origin, s.source)
    }
    case 'simulator': {
      const values = experimentValues(s, state.values)
      const data = evaluateExperiment(s, values)
      const samples = s.mode === 'softmax' ? data.labels.map((_, i) => i) : [0, (data.labels.length - 1) / 2, data.labels.length - 1]
      return lines(heading, s.latex && '$$\n' + s.latex + '\n$$', data.equation,
        s.parameters.map((p, i) => p.label + ' = ' + values[i]).join('，'),
        ...data.series.map(v => v.label + '：' + samples.map(i => data.labels[i] + ' → ' +
          displayValue(v.values[i]) + data.unit).join('，')), s.source)
    }
  }
}
