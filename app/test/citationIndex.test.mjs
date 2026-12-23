import { previewPosition } from '../src/evidence/previewPosition.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { parseAnswerMulti, parseAnswer } from '../src/lib/verify.ts'
import { citationGroups, citationIndex } from '../src/lib/citations.ts'
import { renderAnswer } from '../src/lib/markdown.ts'
import { locateQuote } from '../src/lib/domPreview.ts'

const docs = [
  { docKey: 'D1', fileId: 'one', fileName: '讲义.pdf', pages: ['第一条依据 第二条依据 第三条依据 a == b'] },
  { docKey: 'D2', fileId: 'two', fileName: '讲义.pdf', pages: ['另一份讲义 a != b'] }
]

test('shuffled explicit evidence binds exact quotes independent of page and file name', () => {
  const raw = [
    '甲[[c4]]乙[[c9]]丙[[c2]]丁[[c4]]外[[c6]]假[[c7]]缺[[c8]]',
    '@cite c2 D1:p1 | 第三条依据',
    '@cite c6 D2:p1 | 另一份讲义',
    '@cite c9 D1:p1 | 第二条依据',
    '@cite c7 D1:p1 | a != b',
    '@cite c4 D1:p1 | 第一条依据'
  ].join('\n')
  const { content, citations } = parseAnswerMulti(raw, docs)
  const { resolve, unverified } = citationIndex(content, citations, docs)
  assert.equal(resolve('[[c9]]').citation.quote, '第二条依据')
  assert.equal(resolve('[[c2]]').citation.quote, '第三条依据')
  assert.equal(resolve('[[c6]]').fileId, 'two')
  assert.equal(resolve('[[c7]]').citation, undefined)
  assert.equal(unverified, 2)
  assert.match(renderAnswer(content, citations, docs), /data-marker="\[\[c9\]\]"[^>]*data-quote="第二条依据"/)
  assert.equal(locateQuote(['a == b', 'a != b'], 'a != b').from.index, 1)
})

test('legacy markers, repeated quotes and conflicting ids never choose a first match', () => {
  const raw = '旧[[p1]]冲突[[c1]]\n@cite c1 p1 | 第一条依据\n@cite c1 p1 | 第二条依据'
  const { content, citations } = parseAnswer(raw, docs[0].pages)
  const index = citationIndex(content, citations)
  assert.equal(index.resolve('[[p1]]').citation, undefined)
  assert.equal(index.resolve('[[p1]]').ambiguous, true)
  assert.equal(index.resolve('[[c1]]').citation, undefined)
  assert.equal(parseAnswer('@cite c1 p1 | 重复摘录', ['重复摘录 重复摘录']).citations[0].ambiguous, true)
  assert.equal(locateQuote(['重复摘录 重复摘录'], '重复摘录'), null)
  assert.doesNotMatch(renderAnswer(content, citations), /data-quote=/)
  assert.doesNotMatch(renderAnswer('`[[c1]]`\n\n```\n[[c1]]\n```'), /button/)
})

test('details group per file identity and page, retaining every original excerpt', () => {
  const items = Array.from({ length: 6 }, (_, i) => ({ fileId: 'one', page: 1, quote: String(i) }))
  const groups = citationGroups([...items, { ...items[0], fileId: 'two' }, { ...items[1], page: 2 }], docs)
  assert.equal(groups.length, 3)
  assert.notEqual(groups[0].title, groups[1].title)
  assert.deepEqual(groups[0].rows.map(row => row.citation), items)
  assert.equal(groups[1].rows[0].number, 7)
})

test('numbering follows first use and merges adjacent duplicate markers, preserving distinct ones', () => {
  const raw = [
    '`[[c2]]` 甲[[c8]][[c8]] 乙[[c2]][[c5]] 丙[[c1]]',
    '@cite c2 p1 | 第二条依据',
    '@cite c5 p1 | 第三条依据',
    '@cite c8 p1 | 第一条依据',
    '@cite c1 p1 | 第一条依据'
  ].join('\n')
  const { content, citations } = parseAnswer(raw, docs[0].pages)
  const { ordered } = citationIndex(content, citations)
  assert.deepEqual(ordered.map(c => c.quote), ['第一条依据', '第二条依据', '第三条依据'])
  const html = renderAnswer(content, citations)
  assert.deepEqual([...html.matchAll(/>(\d+)<\/button>/g)].map(m => m[1]), ['1', '2', '3', '1'])
  assert.doesNotMatch(html, />第 1 页</)
})

test('preview stays in the viewport near edges and caps height above a low anchor', () => {
  const nearBottom = previewPosition({ left: 370, width: 16, top: 320, bottom: 336 }, 320, 900, 400, 350)
  assert.equal(nearBottom.left, 70)
  assert.equal(nearBottom.top, 10)
  assert.equal(nearBottom.maxHeight, 304)
  const nearTop = previewPosition({ left: 1, width: 16, top: 8, bottom: 24 }, 240, 130, 260, 350)
  assert.equal(nearTop.left, 10)
  assert.equal(nearTop.top, 30)
})

test('legacy page preview cannot take its sole match from another document', () => {
  const index = citationIndex('甲[[p1]]', [
    { verified: true, page: 1, quote: '另一份讲义', fileId: 'two', docKey: 'D2' }
  ], docs, 'one')
  assert.equal(index.resolve('[[p1]]').citation, undefined)
  assert.equal(index.resolve('[[p1]]').ambiguous, true)
  assert.equal(index.resolve('[[D2:p1]]').citation.quote, '另一份讲义')
})

test('a legacy document key without a file id cannot silently inherit the active file', () => {
  const row = { verified: true, page: 1, quote: '另一份讲义', docKey: 'D2', citeId: 'c1' }
  const index = citationIndex('甲[[p1]]', [row], docs, 'one')
  assert.equal(index.resolve('[[p1]]').citation, undefined)
  assert.equal(index.resolve('[[D2:p1]]').fileId, 'two')
  assert.equal(citationIndex('', [row], [], 'one').resolve('[[c1]]').fileId, undefined)
  assert.equal(citationGroups([row], [], 'one')[0].fileId, undefined)
})
