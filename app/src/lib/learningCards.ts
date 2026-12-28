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
const nodeLabel = plain.max(12)
const diagram = z.object({
  type: z.literal('diagram'), title: text,
  layers: z.array(z.array(z.object({
    label: nodeLabel, detail: text, source: text.optional(),
    from: z.array(nodeLabel).max(3).default([])
  })).min(1).max(3)).min(2).max(6)
}).refine(({ layers }) => {
  // Array length errors do not stop Zod from running this refinement.
  if (layers.length < 2) return false
  const nodes = layers.flat()
  return new Set(nodes.map(n => n.label)).size === nodes.length &&
    layers.every((row, i) => row.every(({ from, label }) => i === 0
      ? !from.length && layers[1].some(n => n.from.includes(label))
      : from.length > 0 && new Set(from).size === from.length &&
        from.every(parent => layers[i - 1].some(n => n.label === parent))))
})
const promptForm = z.object({
  type: z.literal('prompt-form'), title: text,
  options: z.array(z.object({
    label: plain.max(60), result: text.optional(), question: plain.max(240).optional()
  }).refine(o => o.result || o.question)).min(2).max(5)
}).refine(s => new Set(s.options.map(o => o.label)).size === s.options.length)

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
