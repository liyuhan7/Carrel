import { algorithmNames, algorithmValuesSchema, type AlgorithmCard } from './algorithm.ts'
import type { CardPolicy } from './cardPolicy.ts'
import { parseMessageSegments } from './intelligentUi.ts'

const sorts = {
  bubble: /冒泡排序|bubble\s*sort/i,
  selection: /选择排序|selection\s*sort/i,
  insertion: /插入排序|insertion\s*sort/i
}
const methods = Object.keys(sorts) as AlgorithmCard['algorithm'][]

function readInput (text: string, question = false) {
  const lists = [...text.matchAll(/[\[【［]([^\]】］\n]+)[\]】］]/g)]
  if (question && lists.length > 1) return null
  const list = lists.find(m => /[0-9]/.test(m[1]) && !m[1].startsWith('['))
  if (!list) return question && /[\d\[【［]/.test(text) ? null : undefined
  const parts = list[1].split(/[,，、]/).map(part => part.trim())
  if (!parts.every(part => /^[+-]?\d+$/.test(part))) return null
  return algorithmValuesSchema.safeParse(parts.map(Number)).data ?? null
}

function direction (text: string): AlgorithmCard['order'] {
  if (/降序|从大到小|由大到小|descending/i.test(text)) return 'desc'
  if (/升序|从小到大|由小到大|ascending/i.test(text)) return 'asc'
}

// Supplement a completed answer only for an explicit sorting visualization.
// Keep the model's explanation, citations and any other cards intact.
export function withSortingDemo (
  content: string, question: string, policy: CardPolicy, lastTurn: () => { content: string }[]
) {
  if (!policy.limit || !policy.types.includes('algorithm') || !content.trim() ||
      !/可视化|演示|交互|动画|下一步|分步|逐步|每一步|visualiz|step.by.step/i.test(question) ||
      /不要|不用|无需|不需要|别用|代码|网页|html|python|javascript|快速排序|归并排序|堆排序|希尔排序|折半插入/i.test(question)) return content
  const cards = parseMessageSegments(content).filter(s => s.kind === 'ui')
  if (cards.length >= policy.limit || cards.some(s => s.spec.type === 'algorithm')) return content

  const matches = methods.filter(key => sorts[key].test(question))
  let algorithm = matches[0]
  let values = readInput(question, true)
  let order = direction(question)
  if (!matches.length && /数组|排序|下一步/.test(question)) {
    const [previous, answer] = lastTurn()
    if (!previous || !answer) return content
    const prior = parseMessageSegments(answer.content).flatMap(s =>
      s.kind === 'ui' && s.spec.type === 'algorithm' ? [s.spec] : [])
    const candidates = methods.filter(key => sorts[key].test(previous.content))
    if (prior.length > 1 || (!prior.length && candidates.length !== 1)) return content
    algorithm = prior[0]?.algorithm ?? candidates[0]
    if (values === undefined) values = prior[0]?.values ?? readInput(previous.content, true)
    if (values === undefined) values = readInput(answer.content)
    order ??= prior[0]?.order ?? direction(previous.content)
  }
  if (!algorithm || matches.length > 1 || values === null) return content
  if (!values) values = readInput(content)
  if (values === null || (!values && /这组|该数组|这个数组|上述|课件|本页|图中|随机/.test(question))) return content
  const spec: AlgorithmCard = {
    type: 'algorithm', algorithm, title: algorithmNames[algorithm] + ' · 本地演示',
    values: values ?? [5, 2, 9, 1], order: order ?? direction(content) ?? 'asc'
  }
  return [content, '', '~~~carrel-ui', JSON.stringify(spec), '~~~'].join('\n')
}
