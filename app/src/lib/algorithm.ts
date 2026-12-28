import { z } from 'zod'

export const algorithmNames = { bubble: '冒泡排序', selection: '选择排序', insertion: '插入排序' } as const
export const algorithmValuesSchema = z.array(z.number().int().min(-999).max(999)).min(2).max(12)
export const algorithmSchema = z.object({
  type: z.literal('algorithm'),
  title: z.string().trim().min(1).max(60),
  algorithm: z.enum(['bubble', 'selection', 'insertion']),
  values: algorithmValuesSchema,
  order: z.enum(['asc', 'desc']).optional(),
  source: z.string().trim().max(2400).optional()
})
export type AlgorithmCard = z.infer<typeof algorithmSchema>
export interface AlgorithmFrame {
  items: { id: number; value: number }[]
  compared: number[]
  sorted: number[]
  swapped: boolean
  pass: number
  description: string
  swaps: number
}

// Only the input is supplied by the model. Stable element IDs let equal values
// keep their identity when stepping in either direction through a swap.
export function algorithmFrames (spec: AlgorithmCard): AlgorithmFrame[] {
  const items = spec.values.map((value, id) => ({ id, value }))
  const positions = items.map(item => item.id)
  const frames: AlgorithmFrame[] = []
  const desc = spec.order === 'desc'
  const precedes = (a: number, b: number) => desc ? a > b : a < b
  let swaps = 0
  const record = (pass: number, compared: number[], sorted: number[], description: string, swapped = false) => {
    if (swapped) {
      const [a, b] = compared
      const temp = items[a]
      items[a] = items[b]
      items[b] = temp
      swaps++
    }
    frames.push({ items: [...items], compared, sorted, swapped, pass, description, swaps })
  }
  const adjacent = (pass: number, j: number, sorted: number[]) => {
    const a = items[j].value
    const b = items[j + 1].value
    const swap = precedes(b, a)
    const relation = a === b ? '=' : a < b ? '<' : '>'
    const action = swap ? '交换位置' : '保持原位'
    record(pass, [j, j + 1], sorted, `${a} ${relation} ${b}，${action}。`, swap)
    return swap
  }

  const intro = {
    bubble: '从左到右比较相邻的两个数。',
    selection: `从未就位的数中找出最${desc ? '大' : '小'}值，放到前面。`,
    insertion: '从第二个数开始，依次插入左侧的有序区。'
  }
  record(0, [], [], intro[spec.algorithm])
  const n = items.length
  switch (spec.algorithm) {
    case 'bubble':
      for (let end = n - 1; end > 0; end--) {
        const before = swaps
        for (let j = 0; j < end; j++) {
          adjacent(n - end, j, positions.slice(j + 1 === end ? end : end + 1))
        }
        if (swaps === before) {
          frames[frames.length - 1].description += '本轮无交换，提前结束。'
          break
        }
      }
      break
    case 'selection':
      for (let i = 0; i < n - 1; i++) {
        let best = i
        const settled = positions.slice(0, i)
        for (let j = i + 1; j < n; j++) {
          const prev = best
          const a = items[prev].value
          const b = items[j].value
          if (precedes(b, a)) best = j
          const description = `比较 ${a} 和 ${b}，当前最${desc ? '大' : '小'}值为 ${items[best].value}。`
          record(i + 1, [prev, j], j === n - 1 && best === i ? positions.slice(0, i + 1) : settled, description)
        }
        if (best !== i) {
          record(i + 1, [i, best], positions.slice(0, i + 1),
            `交换 ${items[i].value} 和 ${items[best].value}，第 ${i + 1} 位就位。`, true)
        }
      }
      break
    case 'insertion':
      for (let i = 1; i < n; i++) {
        for (let j = i - 1; j >= 0; j--) {
          if (!adjacent(i, j, [])) break
        }
        frames[frames.length - 1].description += `前 ${i + 1} 个数已有序。`
      }
  }
  frames[frames.length - 1].sorted = positions
  return frames
}

export function algorithmMarkdown (spec: AlgorithmCard, page = 0) {
  const frames = algorithmFrames(spec)
  const arrayAt = (i: number) => '[' + frames[i].items.map(v => v.value).join(', ') + ']'
  const last = frames.length - 1
  const title = algorithmNames[spec.algorithm]
  const order = spec.order === 'desc' ? '降序' : '升序'
  return [
    '**' + spec.title + '**',
    (spec.title === title ? order : title + '（' + order + '）') + '，初始数组 ' + arrayAt(0),
    Number.isInteger(page) && page > 0 && page < last ? `第 ${page} 步 ${arrayAt(page)}。${frames[page].description}` : '',
    `排序结果 ${arrayAt(last)}，共 ${last} 步，交换 ${frames[last].swaps} 次。`,
    spec.source
  ].filter(Boolean).join('\n\n')
}
