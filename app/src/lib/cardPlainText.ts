// Bidirectional plain-text codec for editing Intelligent UI cards in notes.
import { algorithmNames, algorithmValuesSchema } from './algorithm.ts'
import {
  CALLOUT_VARIANT_LABEL,
  intelligentUiBlockSchema,
  type CalloutBlock,
  type IntelligentUiBlock,
  type IntelligentUiType
} from './intelligentUi.ts'

export type NoteCardBlock = Exclude<IntelligentUiBlock, { type: 'prompt-form' }>
export type NoteCardType = NoteCardBlock['type']

export const CARD_TYPE_LABEL: Record<NoteCardType, string> = {
  callout: '要点提示',
  comparison: '概念对比',
  steps: '分步推导',
  tabs: '多视角解析',
  timeline: '时间线',
  'pros-cons': '优劣权衡',
  checklist: '检查清单',
  flashcards: '记忆闪卡',
  quiz: '随堂测验',
  formula: '公式拆解',
  chart: '数据图表',
  simulator: '参数实验',
  algorithm: '算法演示',
  diagram: '关系结构图'
}

const CALLOUT_LABEL_TO_VARIANT = Object.fromEntries(
  Object.entries(CALLOUT_VARIANT_LABEL).map(([k, v]) => [v, k as CalloutBlock['variant']])
) as Record<string, CalloutBlock['variant']>

const CHART_KIND_LABEL = { bar: '柱状图', line: '折线图' } as const
const CHART_LABEL_TO_KIND: Record<string, 'bar' | 'line'> = {
  柱状图: 'bar', bar: 'bar', 折线图: 'line', line: 'line'
}

const SIM_MODE_LABEL = { curve: '曲线', softmax: 'Softmax', descent: '梯度下降' } as const
const SIM_LABEL_TO_MODE: Record<string, 'curve' | 'softmax' | 'descent'> = {
  曲线: 'curve', curve: 'curve', softmax: 'softmax', Softmax: 'softmax', 梯度下降: 'descent', descent: 'descent'
}

const FLASH_VIEW_LABEL = { flip: '翻卡', list: '列表' } as const
const FLASH_LABEL_TO_VIEW: Record<string, 'flip' | 'list'> = {
  翻卡: 'flip', flip: 'flip', 列表: 'list', list: 'list'
}

function kv (line: string): [string, string] | null {
  const m = line.match(/^([^：:\[\-|]{1,16})[：:]\s*(.*)$/)
  return m ? [m[1].trim(), m[2].trim()] : null
}

function splitPipeRow (line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '')
  const cells: string[] = []
  let cur = ''
  for (let i = 0; i < trimmed.length; i++) {
    if (trimmed[i] === '\\' && trimmed[i + 1] === '|') {
      cur += '|'
      i++
    } else if (trimmed[i] === '|') {
      cells.push(cur.trim())
      cur = ''
    } else {
      cur += trimmed[i]
    }
  }
  cells.push(cur.trim())
  return cells
}

function escapeCell (value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n+/g, ' ').trim()
}

function parsePipeTable (lines: string[]): string[][] {
  const rows: string[][] = []
  for (const raw of lines) {
    const line = raw.trim()
    if (!line.includes('|')) continue
    const cells = splitPipeRow(line)
    if (cells.every((c) => /^:?-{2,}:?$/.test(c))) continue
    rows.push(cells)
  }
  return rows
}

function parseSections (raw: string): { head: string[]; sections: Array<{ tag: string; title: string; body: string[] }> } {
  const lines = raw.replace(/\r\n/g, '\n').split('\n')
  const head: string[] = []
  const sections: Array<{ tag: string; title: string; body: string[] }> = []
  for (const line of lines) {
    const m = line.match(/^\[([^\]]+)\]\s*(.*)$/)
    if (m) {
      sections.push({ tag: m[1].trim(), title: m[2].trim(), body: [] })
    } else if (sections.length === 0) {
      head.push(line)
    } else {
      sections[sections.length - 1].body.push(line)
    }
  }
  return { head, sections }
}

function trimLines (lines: string[]): string {
  let start = 0
  let end = lines.length
  while (start < end && !lines[start].trim()) start++
  while (end > start && !lines[end - 1].trim()) end--
  return lines.slice(start, end).join('\n').trim()
}

function readHeaderMap (lines: string[]): { fields: Record<string, string>; rest: string[] } {
  const fields: Record<string, string> = {}
  const rest: string[] = []
  let inRest = false
  for (const line of lines) {
    if (!inRest) {
      if (!line.trim()) {
        if (Object.keys(fields).length > 0) inRest = true
        continue
      }
      const pair = kv(line)
      if (pair) {
        fields[pair[0]] = pair[1]
        continue
      }
      inRest = true
    }
    rest.push(line)
  }
  return { fields, rest }
}

function parseNum (raw: string): number | null {
  const s = raw.trim()
  if (!s || s === '—' || s === '-' || s === 'null') return null
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

function parseRange (raw: string): [number, number] | null {
  const m = raw.trim().match(/^(-?\d+(?:\.\d+)?)\s*(?:~|～|到|\.\.)\s*(-?\d+(?:\.\d+)?)$/)
  if (!m) return null
  return [Number(m[1]), Number(m[2])]
}

export function cardToPlainText (spec: NoteCardBlock): string {
  switch (spec.type) {
    case 'callout': {
      const out = [`样式：${CALLOUT_VARIANT_LABEL[spec.variant]}`, `标题：${spec.title}`]
      if (spec.body) out.push('', spec.body)
      if (spec.bullets?.length) {
        out.push('', '要点：', ...spec.bullets.map((b) => `- ${b}`))
      }
      return out.join('\n')
    }

    case 'comparison': {
      const out: string[] = []
      if (spec.title) out.push(`标题：${spec.title}`)
      if (spec.takeaway) out.push(`结论：${spec.takeaway}`)
      if (out.length) out.push('')
      const header = ['维度', ...spec.subjects].map(escapeCell)
      out.push(`| ${header.join(' | ')} |`)
      out.push(`| ${header.map(() => '---').join(' | ')} |`)
      for (const row of spec.rows) {
        const dim = (row.highlight ? '*' : '') + row.dimension
        out.push(`| ${[dim, ...row.values].map(escapeCell).join(' | ')} |`)
      }
      return out.join('\n')
    }

    case 'steps': {
      const out: string[] = []
      if (spec.title) out.push(`标题：${spec.title}`)
      if (spec.defaultExpanded === 'all') out.push('默认展开：全部')
      for (const [i, step] of spec.steps.entries()) {
        if (out.length) out.push('')
        out.push(`[步骤 ${i + 1}] ${step.title}`)
        if (step.summary) out.push(`摘要：${step.summary}`)
        out.push(step.detail)
      }
      return out.join('\n')
    }

    case 'tabs': {
      const out: string[] = []
      if (spec.title) out.push(`标题：${spec.title}`)
      for (const tab of spec.tabs) {
        if (out.length) out.push('')
        out.push(`[标签] ${tab.label}`)
        out.push(tab.content)
      }
      return out.join('\n')
    }

    case 'timeline': {
      const out = [`标题：${spec.title}`]
      for (const ev of spec.events) {
        out.push('', `[节点] ${ev.date} | ${ev.title}`, ev.detail)
        if (ev.impact) out.push(`影响：${ev.impact}`)
      }
      return out.join('\n')
    }

    case 'pros-cons': {
      const out = [`标题：${spec.title}`]
      if (spec.proLabel) out.push(`正方名称：${spec.proLabel}`)
      if (spec.conLabel) out.push(`反方名称：${spec.conLabel}`)
      if (spec.takeaway) out.push(`结论：${spec.takeaway}`)
      for (const p of spec.pros) {
        out.push('', `[正方] ${p.title}`)
        if (p.detail) out.push(p.detail)
      }
      for (const c of spec.cons) {
        out.push('', `[反方] ${c.title}`)
        if (c.detail) out.push(c.detail)
      }
      return out.join('\n')
    }

    case 'checklist': {
      const out = [`标题：${spec.title}`, '']
      for (const item of spec.items) {
        out.push(`- ${item.title}`)
        if (item.detail) {
          for (const line of item.detail.split('\n')) {
            out.push(`  ${line}`)
          }
        }
      }
      return out.join('\n')
    }

    case 'flashcards': {
      const out = [`标题：${spec.title}`]
      if (spec.view) out.push(`视图：${FLASH_VIEW_LABEL[spec.view]}`)
      for (const [i, card] of spec.cards.entries()) {
        out.push('', `[卡片 ${i + 1}]`, `问：${card.front}`, `答：${card.back}`)
      }
      return out.join('\n')
    }

    case 'quiz': {
      const out = [`标题：${spec.title}`]
      for (const [i, q] of spec.questions.entries()) {
        out.push('', `[题目 ${i + 1}]`, `题干：${q.question}`, '选项：')
        q.options.forEach((opt, idx) => {
          const fb = q.feedback?.[idx]?.trim()
          out.push(fb ? `- ${opt} | 反馈：${fb}` : `- ${opt}`)
        })
        out.push(`答案：${String.fromCharCode(65 + q.answer)}`)
        out.push(`解析：${q.explanation}`)
      }
      return out.join('\n')
    }

    case 'formula': {
      const out = [`标题：${spec.title}`, `公式：${spec.latex}`]
      if (spec.boundary) out.push(`适用条件：${spec.boundary}`)
      if (spec.source) out.push(`来源：${spec.source}`)
      for (const s of spec.symbols) {
        out.push('', `[符号] ${s.symbol} | ${s.name}`, `含义：${s.meaning}`)
        if (s.unit) out.push(`单位：${s.unit}`)
        if (s.range) out.push(`范围：${s.range}`)
        if (s.intuition) out.push(`直觉：${s.intuition}`)
      }
      return out.join('\n')
    }

    case 'chart': {
      const out = [
        `标题：${spec.title}`,
        `图表：${CHART_KIND_LABEL[spec.kind]}`
      ]
      if (spec.unit) out.push(`单位：${spec.unit}`)
      if (spec.axis) out.push(`横轴：${spec.axis}`)
      out.push(`数据来源：${spec.origin}`)
      if (spec.source) out.push(`出处：${spec.source}`)
      out.push('')
      const header = [spec.axis || '项目', ...spec.series.map((s) => s.label)].map(escapeCell)
      out.push(`| ${header.join(' | ')} |`)
      out.push(`| ${header.map(() => '---').join(' | ')} |`)
      spec.labels.forEach((label, rowIdx) => {
        const vals = spec.series.map((s) => (s.values[rowIdx] == null ? '—' : String(s.values[rowIdx])))
        out.push(`| ${[label, ...vals].map(escapeCell).join(' | ')} |`)
      })
      return out.join('\n')
    }

    case 'algorithm': {
      const out = [
        `标题：${spec.title}`,
        `算法：${algorithmNames[spec.algorithm]}`,
        `数组：${spec.values.join(', ')}`,
        `顺序：${spec.order === 'desc' ? '降序' : spec.order === 'asc' ? '升序' : '升序（默认）'}`
      ]
      if (spec.source) out.push(`来源：${spec.source}`)
      return out.join('\n')
    }

    case 'simulator': {
      const out = [
        `标题：${spec.title}`,
        `模式：${SIM_MODE_LABEL[spec.mode]}`
      ]
      if (spec.latex) out.push(`公式：${spec.latex}`)
      if (spec.domain) out.push(`区间：${spec.domain.min} ~ ${spec.domain.max}`)
      if (spec.scores?.length) out.push(`分数：${spec.scores.join(', ')}`)
      if (spec.source) out.push(`来源：${spec.source}`)
      out.push('', '[参数]')
      for (const p of spec.parameters) {
        out.push(`- ${p.id} | ${p.label} | ${p.min} ~ ${p.max} | 步长 ${p.step} | 默认 ${p.value}`)
      }
      if (spec.curves?.length) {
        out.push('', '[曲线]')
        for (const c of spec.curves) {
          out.push(`- ${c.label} | ${c.expression}`)
        }
      }
      if (spec.presets?.length) {
        out.push('', '[预设]')
        for (const preset of spec.presets) {
          out.push(`- ${preset.label} | ${preset.values.join(', ')}`)
        }
      }
      return out.join('\n')
    }

    case 'diagram': {
      const out = [`标题：${spec.title}`]
      spec.layers.forEach((layer, idx) => {
        out.push('', `[第 ${idx + 1} 层]`)
        for (const node of layer) {
          out.push(node.from.length ? `- ${node.label} <- ${node.from.join('、')}` : `- ${node.label}`)
          out.push(`  说明：${node.detail}`)
          if (node.source) out.push(`  来源：${node.source}`)
        }
      })
      return out.join('\n')
    }
  }
}

function buildCandidate (type: NoteCardType, raw: string): { candidate?: Record<string, unknown>; error?: string } {
  const { head, sections } = parseSections(raw)
  const { fields, rest } = readHeaderMap(head)

  switch (type) {
    case 'callout': {
      const variant = CALLOUT_LABEL_TO_VARIANT[fields['样式']] ?? 'summary'
      const title = fields['标题']
      const bodyLines: string[] = []
      const bullets: string[] = []
      let inBullets = false
      for (const line of rest) {
        if (/^要点[：:]\s*$/.test(line.trim())) {
          inBullets = true
          continue
        }
        if (inBullets) {
          const m = line.match(/^\s*[-*•]\s+(.+)$/)
          if (m) bullets.push(m[1].trim())
          else if (line.trim() && bullets.length) bullets[bullets.length - 1] += '\n' + line.trim()
        } else {
          bodyLines.push(line)
        }
      }
      const body = trimLines(bodyLines) || undefined
      return {
        candidate: {
          type,
          variant,
          title,
          body,
          bullets: bullets.length ? bullets : undefined
        }
      }
    }

    case 'comparison': {
      const table = parsePipeTable(rest)
      if (table.length < 2 || table[0].length < 3) {
        return { error: '表格至少需要 1 行表头（维度 + 2 个对比对象）和 1 行数据。' }
      }
      const subjects = table[0].slice(1)
      const rows = table.slice(1).map((cells) => {
        const rawDim = cells[0] ?? ''
        const highlight = rawDim.startsWith('*')
        const dimension = highlight ? rawDim.slice(1).trim() : rawDim
        return {
          dimension,
          values: subjects.map((_, i) => cells[i + 1] ?? ''),
          highlight: highlight || undefined
        }
      })
      return {
        candidate: {
          type,
          title: fields['标题'] || undefined,
          subjects,
          rows,
          takeaway: fields['结论'] || undefined
        }
      }
    }

    case 'steps': {
      const steps = sections.map((sec) => {
        const body = [...sec.body]
        let summary: string | undefined
        while (body.length && !body[0].trim()) body.shift()
        if (body.length) {
          const first = kv(body[0])
          if (first && first[0] === '摘要') {
            summary = first[1] || undefined
            body.shift()
          }
        }
        return { title: sec.title, summary, detail: trimLines(body) }
      })
      return {
        candidate: {
          type,
          title: fields['标题'] || undefined,
          defaultExpanded: fields['默认展开'] === '全部' ? 'all' : undefined,
          steps
        }
      }
    }

    case 'tabs': {
      const tabs = sections.map((sec) => ({
        label: sec.title,
        content: trimLines(sec.body)
      }))
      return {
        candidate: {
          type,
          title: fields['标题'] || undefined,
          tabs
        }
      }
    }

    case 'timeline': {
      const events = sections.map((sec) => {
        const sep = sec.title.indexOf('|')
        const date = sep >= 0 ? sec.title.slice(0, sep).trim() : sec.tag
        const title = sep >= 0 ? sec.title.slice(sep + 1).trim() : sec.title
        const detailLines: string[] = []
        let impact: string | undefined
        for (const line of sec.body) {
          const pair = kv(line)
          if (pair && pair[0] === '影响') impact = pair[1] || undefined
          else detailLines.push(line)
        }
        return { date, title, detail: trimLines(detailLines), impact }
      })
      return {
        candidate: {
          type,
          title: fields['标题'],
          events
        }
      }
    }

    case 'pros-cons': {
      const pros: Array<{ title: string; detail?: string }> = []
      const cons: Array<{ title: string; detail?: string }> = []
      for (const sec of sections) {
        const item = { title: sec.title, detail: trimLines(sec.body) || undefined }
        if (/反|代价|缺|劣|局限|质疑/.test(sec.tag)) cons.push(item)
        else pros.push(item)
      }
      return {
        candidate: {
          type,
          title: fields['标题'],
          proLabel: fields['正方名称'] || undefined,
          conLabel: fields['反方名称'] || undefined,
          takeaway: fields['结论'] || undefined,
          pros,
          cons
        }
      }
    }

    case 'checklist': {
      const items: Array<{ title: string; detail?: string }> = []
      for (const line of rest) {
        const m = line.match(/^\s*[-*•]\s+(?:\[[ xX]\]\s+)?(.+)$/)
        if (m) {
          items.push({ title: m[1].trim() })
        } else if (line.trim() && items.length) {
          const cur = items[items.length - 1]
          cur.detail = cur.detail ? `${cur.detail}\n${line.trim()}` : line.trim()
        }
      }
      return {
        candidate: {
          type,
          title: fields['标题'],
          items
        }
      }
    }

    case 'flashcards': {
      const cards = sections.map((sec) => {
        let mode: 'front' | 'back' | null = null
        const front: string[] = []
        const back: string[] = []
        for (const line of sec.body) {
          const pair = kv(line)
          if (pair && (pair[0] === '问' || pair[0] === '问题')) {
            mode = 'front'
            if (pair[1]) front.push(pair[1])
          } else if (pair && (pair[0] === '答' || pair[0] === '答案')) {
            mode = 'back'
            if (pair[1]) back.push(pair[1])
          } else if (mode === 'front') {
            front.push(line)
          } else if (mode === 'back') {
            back.push(line)
          }
        }
        return { front: trimLines(front), back: trimLines(back) }
      })
      return {
        candidate: {
          type,
          title: fields['标题'],
          view: fields['视图'] ? FLASH_LABEL_TO_VIEW[fields['视图']] : undefined,
          cards
        }
      }
    }

    case 'quiz': {
      const questions = sections.map((sec) => {
        let question = ''
        const options: string[] = []
        const feedback: string[] = []
        let hasFeedback = false
        let answer = 0
        const expLines: string[] = []
        let mode: 'question' | 'options' | 'explanation' | null = null
        for (const line of sec.body) {
          const pair = kv(line)
          if (pair && pair[0] === '题干') {
            mode = 'question'
            question = pair[1]
            continue
          }
          if (pair && pair[0] === '选项') {
            mode = 'options'
            continue
          }
          if (pair && pair[0] === '答案') {
            mode = null
            const letter = pair[1].trim().toUpperCase().charCodeAt(0) - 65
            answer = Number.isFinite(letter) && letter >= 0 ? letter : Number(pair[1]) - 1
            continue
          }
          if (pair && pair[0] === '解析') {
            mode = 'explanation'
            if (pair[1]) expLines.push(pair[1])
            continue
          }
          if (mode === 'options') {
            const m = line.match(/^\s*[-*•]\s+(.+)$/)
            if (m) {
              const fbMatch = m[1].match(/^(.*?)\s*\|\s*反馈[：:]\s*(.*)$/)
              if (fbMatch) {
                options.push(fbMatch[1].trim())
                feedback.push(fbMatch[2].trim())
                hasFeedback = true
              } else {
                options.push(m[1].trim())
                feedback.push('')
              }
            }
          } else if (mode === 'question' && line.trim()) {
            question = question ? `${question}\n${line}` : line
          } else if (mode === 'explanation') {
            expLines.push(line)
          }
        }
        while (feedback.length && !feedback[feedback.length - 1]) feedback.pop()
        return {
          question: question.trim(),
          options,
          answer,
          explanation: trimLines(expLines),
          feedback: hasFeedback ? feedback : undefined
        }
      })
      return {
        candidate: {
          type,
          title: fields['标题'],
          questions
        }
      }
    }

    case 'formula': {
      const symbols = sections.map((sec) => {
        const sep = sec.title.indexOf('|')
        const symbol = sep >= 0 ? sec.title.slice(0, sep).trim() : sec.title
        const name = sep >= 0 ? sec.title.slice(sep + 1).trim() : ''
        const map = readHeaderMap(sec.body).fields
        return {
          symbol,
          name,
          meaning: map['含义'] || '',
          unit: map['单位'] || undefined,
          range: map['范围'] || undefined,
          intuition: map['直觉'] || undefined
        }
      })
      return {
        candidate: {
          type,
          title: fields['标题'],
          latex: fields['公式'],
          boundary: fields['适用条件'] || undefined,
          source: fields['来源'] || undefined,
          symbols
        }
      }
    }

    case 'chart': {
      const table = parsePipeTable(rest)
      if (table.length < 3 || table[0].length < 2) {
        return { error: '图表表格至少需要 1 行表头和 2 行数据。' }
      }
      const seriesLabels = table[0].slice(1)
      const labels = table.slice(1).map((r) => r[0] ?? '')
      const series = seriesLabels.map((label, col) => ({
        label,
        values: table.slice(1).map((r) => parseNum(r[col + 1] ?? ''))
      }))
      return {
        candidate: {
          type,
          title: fields['标题'],
          kind: CHART_LABEL_TO_KIND[fields['图表']] ?? 'bar',
          unit: fields['单位'] || undefined,
          axis: fields['横轴'] || undefined,
          origin: fields['数据来源'] || '示例数据',
          source: fields['出处'] || undefined,
          labels,
          series
        }
      }
    }

    case 'algorithm': {
      const algorithm = Object.entries(algorithmNames)
        .find(([key, name]) => fields['算法'] === name || fields['算法'] === key)?.[0]
      if (!algorithm) return { error: '算法可选冒泡排序、选择排序或插入排序。' }
      const direction = fields['顺序']
      const order = direction === '升序' || direction === 'asc' ? 'asc'
        : direction === '降序' || direction === 'desc' ? 'desc' : undefined
      if (direction && direction !== '升序（默认）' && !order) return { error: '顺序请填写升序或降序。' }
      const parts = (fields['数组'] ?? '').replace(/^\[(.*)\]$/, '$1').split(/[,，、]/).map(s => s.trim())
      const values = parts.map(Number)
      if (!parts.every(s => /^[+-]?\d+$/.test(s)) || !algorithmValuesSchema.safeParse(values).success) {
        return { error: '数组需要 2 到 12 个整数，用逗号分隔，每个数在 -999 到 999 之间。' }
      }
      return { candidate: { type, title: fields['标题'], algorithm, values, order, source: fields['来源'] || undefined } }
    }

    case 'simulator': {
      const mode = SIM_LABEL_TO_MODE[fields['模式']] ?? 'curve'
      const domainRange = fields['区间'] ? parseRange(fields['区间']) : null
      const scores = fields['分数']
        ? fields['分数'].split(/[,，]/).map((s) => Number(s.trim())).filter(Number.isFinite)
        : undefined
      const parameters: Array<Record<string, unknown>> = []
      const curves: Array<{ label: string; expression: string }> = []
      const presets: Array<{ label: string; values: number[] }> = []

      for (const sec of sections) {
        if (sec.tag === '参数') {
          for (const line of sec.body) {
            const m = line.match(/^\s*[-*•]\s+(.+)$/)
            if (!m) continue
            const parts = m[1].split('|').map((s) => s.trim())
            if (parts.length < 5) return { error: `参数格式不正确：${m[1]}` }
            const range = parseRange(parts[2])
            const step = Number(parts[3].replace(/^步长\s*/, ''))
            const value = Number(parts[4].replace(/^默认\s*/, ''))
            if (!range || !Number.isFinite(step) || !Number.isFinite(value)) {
              return { error: `参数数值无效：${m[1]}` }
            }
            parameters.push({ id: parts[0], label: parts[1], min: range[0], max: range[1], step, value })
          }
        } else if (sec.tag === '曲线') {
          for (const line of sec.body) {
            const m = line.match(/^\s*[-*•]\s+(.+)$/)
            if (!m) continue
            const sep = m[1].indexOf('|')
            if (sep < 0) return { error: `曲线格式应为“名称 | 表达式”：${m[1]}` }
            curves.push({ label: m[1].slice(0, sep).trim(), expression: m[1].slice(sep + 1).trim() })
          }
        } else if (sec.tag === '预设') {
          for (const line of sec.body) {
            const m = line.match(/^\s*[-*•]\s+(.+)$/)
            if (!m) continue
            const sep = m[1].indexOf('|')
            if (sep < 0) return { error: `预设格式应为“名称 | 数值1, 数值2”：${m[1]}` }
            const values = m[1].slice(sep + 1).split(/[,，]/).map((s) => Number(s.trim()))
            if (values.some((n) => !Number.isFinite(n))) return { error: `预设数值无效：${m[1]}` }
            presets.push({ label: m[1].slice(0, sep).trim(), values })
          }
        }
      }
      return {
        candidate: {
          type,
          title: fields['标题'],
          mode,
          latex: fields['公式'] || undefined,
          source: fields['来源'] || undefined,
          domain: domainRange ? { min: domainRange[0], max: domainRange[1] } : undefined,
          scores: scores?.length ? scores : undefined,
          parameters,
          curves: curves.length ? curves : undefined,
          presets: presets.length ? presets : undefined
        }
      }
    }

    case 'diagram': {
      const layers = sections.map((sec) => {
        const nodes: Array<{ label: string; from: string[]; detail: string; source?: string }> = []
        for (const line of sec.body) {
          const item = line.match(/^\s*[-*•]\s+(.+)$/)
          if (item) {
            const arrow = item[1].match(/^(.*?)\s*(?:<-|←)\s*(.+)$/)
            const label = arrow ? arrow[1].trim() : item[1].trim()
            const from = arrow
              ? arrow[2].split(/[、,，]/).map((s) => s.trim()).filter(Boolean)
              : []
            nodes.push({ label, from, detail: '' })
            continue
          }
          if (!nodes.length || !line.trim()) continue
          const cur = nodes[nodes.length - 1]
          const pair = kv(line.trim())
          if (pair && pair[0] === '说明') cur.detail = pair[1]
          else if (pair && pair[0] === '来源') cur.source = pair[1] || undefined
          else cur.detail = cur.detail ? `${cur.detail}\n${line.trim()}` : line.trim()
        }
        return nodes
      })
      return {
        candidate: {
          type,
          title: fields['标题'],
          layers
        }
      }
    }
  }
}

export function isNoteCard (spec: IntelligentUiBlock): spec is NoteCardBlock {
  return spec.type !== 'prompt-form'
}

export function isNoteCardType (type: IntelligentUiType): type is NoteCardType {
  return type !== 'prompt-form'
}

export function plainTextToCard (
  type: NoteCardType,
  text: string
): { ok: true; spec: NoteCardBlock } | { ok: false; error: string } {
  const { candidate, error } = buildCandidate(type, text)
  if (error || !candidate) return { ok: false, error: error || '卡片内容格式不完整，请检查必填项。' }
  const parsed = intelligentUiBlockSchema.safeParse(candidate)
  if (!parsed.success || !isNoteCard(parsed.data)) {
    const issue = parsed.success ? '该卡片类型不支持在笔记中编辑。' : parsed.error.issues[0]?.message
    return {
      ok: false,
      error: issue && /[\u4e00-\u9fa5]/.test(issue)
        ? issue
        : '内容不符合卡片结构（如缺少必填项、数量超限或表达式无效），请检查后重试。'
    }
  }
  return { ok: true, spec: JSON.parse(JSON.stringify(parsed.data)) as NoteCardBlock }
}
