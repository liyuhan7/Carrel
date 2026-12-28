import { test } from 'node:test'
import assert from 'node:assert/strict'
import { algorithmFrames, algorithmNames } from '../src/lib/algorithm.ts'
import { withSortingDemo } from '../src/lib/algorithmRequest.ts'
import { cardPolicy, cardPrompt } from '../src/lib/cardPolicy.ts'
import { parseIntelligentUiBlock, parseMessageSegments, flattenMessageUiToMarkdown } from '../src/lib/intelligentUi.ts'

const spec = { type: 'algorithm', title: '冒泡排序', algorithm: 'bubble', values: [5, 2, 9, 1], order: 'asc' }
const parse = s => parseIntelligentUiBlock(JSON.stringify(s))
const fence = card => ['~~~carrel-ui', JSON.stringify(card), '~~~'].join('\n')
const valuesAt = frame => frame.items.map(x => x.value)

test('sort protocol accepts bounded integers only, and ignores invented steps', () => {
  assert.deepEqual(parse({ ...spec, steps: ['invented'] }), spec)
  assert.ok(parse({ ...spec, values: [-999, 999] }))
  for (const values of [[], [4], [1, 1.5], [1, -1000], [1, '2'], Array(13).fill(0)]) {
    assert.equal(parse({ ...spec, values }), null)
  }
  assert.equal(parse({ ...spec, algorithm: 'custom' }), null)
  assert.equal(parse({ ...spec, order: 'rand' }), null)
  assert.equal(parseMessageSegments(fence(spec).slice(0,-4), true)[0].uiType, 'algorithm')
  const prompt = cardPrompt(cardPolicy('排序演示', true))
  assert.ok(prompt.includes(JSON.stringify(spec)))
  assert.match(prompt, /tabs 仅 2–6/)
  assert.match(prompt, /steps（2–10/)
})

test('bubble sort preserves every comparison, including no-ops, and stops on an ordered pass', () => {
  const frames = algorithmFrames(spec)
  assert.deepEqual(frames.map(valuesAt), [
    [5,2,9,1], [2,5,9,1], [2,5,9,1], [2,5,1,9], [2,5,1,9], [2,1,5,9], [1,2,5,9]
  ])
  assert.deepEqual(frames.map(f => f.swaps), [0,1,1,2,2,3,4])
  assert.deepEqual(frames.map(f => f.pass), [0,1,1,1,2,2,3])
  assert.deepEqual(frames[3].sorted, [3])
  assert.deepEqual(frames.at(-1).sorted, [0,1,2,3])
  assert.deepEqual(frames[2].compared, [1,2])
  assert.match(frames[2].description, /保持原位/)
  const sorted = algorithmFrames({ ...spec, values: [0,0,1,2] })
  assert.equal(sorted.length, 4)
  assert.equal(sorted.at(-1).swaps, 0)
  assert.deepEqual(sorted.at(-1).sorted, [0,1,2,3])
})

test('all three sorts preserve identity, direction, swaps and settled positions with ties and negative values', () => {
  for (const algorithm of Object.keys(algorithmNames)) {
    for (const order of ['asc', 'desc']) {
      for (const values of [[1,1], [-999,999], Array(12).fill(-10), [0,0,-1,0,-999,999], ...Array.from({length:11},
        (_, i) => Array.from({length:i+2}, (_, j) => (j * 17 + i) % 7 - 3))]) {
        const expected = values.map((value,id) => ({value,id})).sort((a,b) => (a.value-b.value)*(order === 'asc' ? 1 : -1))
        const frames = algorithmFrames({ ...spec, values, algorithm, order })
        assert.deepEqual(valuesAt(frames[0]), values)
        assert.deepEqual(valuesAt(frames.at(-1)), expected.map(x => x.value))
        if (algorithm !== 'selection') assert.deepEqual(frames.at(-1).items, expected)
        for (const [i, frame] of frames.entries()) {
          for (const idx of frame.sorted) assert.equal(frame.items[idx].value, expected[idx].value)
          if (!i) continue
          const ids = frames[i-1].items.map(x => x.id)
          const [a,b] = frame.compared
          assert.ok(a >= 0 && b > a && b < ids.length)
          if (frame.swapped) [ids[a],ids[b]] = [ids[b],ids[a]]
          assert.deepEqual(frame.items.map(x => x.id), ids)
          assert.equal(frame.swaps, frames[i-1].swaps + Number(frame.swapped))
        }
      }
    }
  }
})

const question = '做一个冒泡排序的算法可视化'
const followup = '我希望是那种我可以一个一个点下一步，然后每一步展示数组对应状态的那种'
const answer = '下面用一组标签页展示每一步。以 [5, 2, 9, 1] 为例。'
const complete = (q, text, history = [], policy = cardPolicy(q,true)) =>
  withSortingDemo(text, q, policy, () => history.map(content => ({content})))
const last = text => parseMessageSegments(text).at(-1).spec

test('a missing demo is supplied once, using the request or the preceding exchange and preserving the text', () => {
  const text = complete(followup, answer, [question,'比较相邻元素。'])
  assert.ok(text.startsWith(answer))
  assert.deepEqual(last(text), { ...spec, title:'冒泡排序 · 本地演示' })
  assert.equal(complete(question, text), text)
  const prior = fence({ ...spec, algorithm:'insertion', order:'desc', values:[1,1,2] })
  assert.deepEqual(last(complete(followup, '比较。', ['用插入排序', prior])).values, [1,1,2])
  assert.equal(last(complete(followup, '比较。', ['用插入排序', prior])).order, 'desc')
  const desc = complete('用选择排序降序演示 [1，0，-5，2]', '说明 [[c1]]')
  assert.equal(last(desc).algorithm, 'selection')
  assert.match(flattenMessageUiToMarkdown(desc), /说明 \[\[c1\]\][\s\S]*排序结果 \[2, 1, 0, -5\]/)
  const long = fence({type:'tabs',tabs:Array.from({length:7},(_,i)=>({label:'状态'+i,content:'例子'+i}))})
  const recovered = complete(question,flattenMessageUiToMarkdown(long))
  assert.match(recovered,/例子6/)
  assert.equal(last(recovered).type, 'algorithm')
})

test('no replacement of user data, plain requests, disabled cards, capped answers or ambiguous intent', () => {
  for (const q of [followup,'解释冒泡排序','插入排序和冒泡排序对比演示','快速排序可视化',
    '只用文字逐步说明冒泡排序','编写冒泡排序演示代码','不要演示冒泡排序',question+' [1,2.5]',
    question+' [1,1000]',question+' [1,2,3,4,5,6,7,8,9,10,11,12,13]',question+' [1,2] 和 [3,4]']) {
    assert.equal(complete(q,answer), answer, q)
  }
  assert.equal(complete(question,answer,[],cardPolicy(question,false)), answer)
  const other = fence({type:'callout',title:'示例',body:'说明'})
  assert.equal(complete(question+'用一张卡片',other), other)
  assert.equal(complete(question,''), '')
})
