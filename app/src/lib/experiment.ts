import { z } from 'zod'

const functions = { exp: Math.exp, log: Math.log, log2: Math.log2, sqrt: Math.sqrt, abs: Math.abs,
  sin: Math.sin, cos: Math.cos, tan: Math.tan, min: Math.min, max: Math.max }
type Sample = (x: number, values: number[]) => number

// Only build arithmetic closures. No property lookup, assignments, scripts or model-defined functions.
export function compileCurve (source: string, ids: string[]): Sample {
  if (!source || source.length > 200) throw Error('表达式长度超出范围')
  const tokens = source.match(/(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|[A-Za-z][A-Za-z0-9_]*|[^\s]/g) ?? []
  if (tokens.length > 96) throw Error('表达式过长')
  let index = 0
  function take (token: string) {
    if (tokens[index] !== token) return false
    index++
    return true
  }
  function atom (): Sample {
    if (take('-')) {
      const inner = expression(3)
      return (x, v) => -inner(x, v)
    }
    if (take('(')) {
      const inner = expression()
      if (!take(')')) throw Error('缺少右括号')
      return inner
    }
    const name = tokens[index++]
    if (name === 'x') return x => x
    if (name === 'pi') return () => Math.PI
    if (name === 'e') return () => Math.E
    const slot = ids.indexOf(name)
    if (slot >= 0) return (_, v) => v[slot]
    const number = Number(name)
    if (Number.isFinite(number)) return () => number
    if (!Object.hasOwn(functions, name) || !take('(')) throw Error('无效的变量或函数')
    const fn: (...args: number[]) => number = functions[name as keyof typeof functions]
    const left = expression()
    const right = (name === 'min' || name === 'max') && take(',') ? expression() : null
    if (!take(')') || (!right && (name === 'min' || name === 'max'))) throw Error('函数参数不正确')
    return right ? (x, v) => fn(left(x, v), right(x, v)) : (x, v) => fn(left(x, v))
  }
  function expression (min = 1): Sample {
    let result = atom()
    while (index < tokens.length) {
      const op = tokens[index]
      const level = op === '^' ? 3 : op === '*' || op === '/' ? 2 : op === '+' || op === '-' ? 1 : 0
      if (level < min) break
      index++
      const left = result
      const right = expression(op === '^' ? level : level + 1)
      result = (x, v) => {
        const a = left(x, v)
        const b = right(x, v)
        if (!Number.isFinite(a) || !Number.isFinite(b)) return NaN
        return op === '+' ? a + b : op === '-' ? a - b : op === '*' ? a * b : op === '/' ? a / b : a ** b
      }
    }
    return result
  }
  const sample = expression()
  if (index !== tokens.length) throw Error('表达式不完整')
  return sample
}

const bound = z.number().min(-1e9).max(1e9)
const label = z.string().trim().min(1).max(60)
function onGrid (p: { min: number; max: number; step: number }, value: number) {
  const ticks = (value - p.min) / p.step
  return value >= p.min && value <= p.max && Math.abs(ticks - Math.round(ticks)) < 1e-6
}
const parameter = z.object({
  id: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,15}$/).refine(id => !['x','e','pi'].includes(id) && !Object.hasOwn(functions, id)),
  label, min: bound, max: bound, step: bound.positive(), value: bound
}).refine(p => p.min < p.max && p.step <= p.max - p.min && (p.max - p.min) / p.step <= 1000000 && onGrid(p, p.value))
const common = { title: label, source: z.string().optional(), latex: z.string().max(500).optional() }
export const simulatorSchema = z.object({
  ...common, type: z.literal('simulator'),
  mode: z.enum(['curve','softmax','descent']).default('curve'),
  parameters: z.array(parameter).min(1).max(3),
  domain: z.object({ min: bound, max: bound }).refine(d => d.min < d.max).optional(),
  curves: z.array(z.object({ label, expression: z.string().min(1).max(200) })).min(1).max(3).optional(),
  scores: z.array(bound).min(2).max(8).optional(),
  presets: z.array(z.object({ label, values: z.array(bound).max(3) })).max(4).optional()
}).refine(s => {
  const ids = s.parameters.map(p => p.id)
  if (new Set(ids).size !== ids.length || s.presets?.some(p => p.values.length !== ids.length ||
    p.values.some((v, i) => !onGrid(s.parameters[i], v)))) return false
  if (s.mode === 'softmax') return s.scores && ids.length === 1 && s.parameters[0].min >= 1e-6
  if (s.mode === 'descent') return ids.length === 2 && s.parameters[0].min >= 0 && s.parameters[0].max <= 3
  if (!s.curves || !s.domain) return false
  try {
    for (const c of s.curves) compileCurve(c.expression, ids)
    return true
  } catch { return false }
})
export type Experiment = z.infer<typeof simulatorSchema>
export const chartSchema = z.object({
  type: z.literal('chart'), title: label, kind: z.enum(['bar','line']),
  labels: z.array(label).min(2).max(60),
  series: z.array(z.object({ label, values: z.array(bound.nullable()).min(2).max(60) })).min(1).max(5),
  unit: label.optional(), axis: label.optional(),
  origin: z.enum(['资料','用户输入','计算结果','示例数据']).catch('示例数据'), source: z.string().optional()
}).refine(c => c.series.every(s => s.values.length === c.labels.length && s.values.some(v => v !== null)) &&
  (c.origin !== '资料' || /\[\[(?:c|(?:D\d+:)?p)\d+\]\]|\[[^\]]+\]\(csref:[^)\s]+\)/i.test(c.source ?? '')))
export type Series = { label: string; values: (number | null)[] }
export const displayValue = (v: number | null) => v == null || !Number.isFinite(v) ? '—' : String(+v.toPrecision(5))

export function experimentValues (spec: Experiment, saved?: number[]) {
  return spec.parameters.map(({ value, min, max }, i) => {
    const v = saved?.[i]
    return v != null && Number.isFinite(v) && v >= min && v <= max ? v : value
  })
}

export function evaluateExperiment (spec: Experiment, values: number[]) {
  if (spec.mode === 'softmax') {
    const scores = spec.scores!
    const max = Math.max(...scores)
    const exp = scores.map(n => Math.exp((n - max) / values[0]))
    const total = exp.reduce((sum, n) => sum + n, 0)
    return { labels: scores.map((_, i) => String.fromCharCode(65 + i)), unit: '%', axis: '类别',
      equation: 'Softmax · 输入分数 ' + scores.join('，'), series: [{ label: '概率', values: exp.map(n => n / total * 100) }] }
  }
  if (spec.mode === 'descent') {
    const steps = Array.from({ length: 21 }, (_, i) => i)
    return { labels: steps.map(String), axis: '迭代次数', unit: '', equation: 'f(x) = x² / 2，xₙ₊₁ = (1 − η)xₙ',
      series: [{ label: 'x', values: steps.map(i => values[1] * (1 - values[0]) ** i) }] }
  }
  const { min, max } = spec.domain!
  const points = Array.from({ length: 121 }, (_, i) => min + (max - min) * i / 120)
  const series = spec.curves!.map(c => {
    const fn = compileCurve(c.expression, spec.parameters.map(p => p.id))
    const at = (x: number) => {
      const y = fn(x, values)
      return Number.isFinite(y) && Math.abs(y) < 1e14 ? y : null
    }
    return { label: c.label, values: points.map((x, i) => {
      const y = at(x)
      if (i && y != null) {
        const prev = at(points[i - 1])
        const mid = at((points[i - 1] + x) / 2)
        if (prev != null && (mid == null || (prev * y < 0 && Math.abs(mid) > Math.max(Math.abs(prev), Math.abs(y))))) return null
      }
      return y
    }) }
  })
  return { labels: points.map(displayValue), axis: 'x', unit: '', series,
    equation: spec.curves!.map(c => c.label + ' = ' + c.expression).join('，') }
}
