import test from 'node:test'
import assert from 'node:assert/strict'
import { Schema } from '@tiptap/pm/model'
import { EditorState, TextSelection } from '@tiptap/pm/state'
import { activeBlockFormat, buildBlockFormatTransaction } from '../src/notes/blockFormats.ts'

// Mirror the real TipTap StarterKit + TaskList + TaskItem schema closely.
const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { content: 'inline*', group: 'block' },
    heading: { attrs: { level: { default: 1 } }, content: 'inline*', group: 'block' },
    blockquote: { content: 'block+', group: 'block' },
    codeBlock: { content: 'text*', group: 'block', code: true, marks: '' },
    bulletList: { content: 'listItem+', group: 'block' },
    orderedList: { attrs: { start: { default: 1 } }, content: 'listItem+', group: 'block' },
    listItem: { content: 'paragraph block*' },
    taskList: { content: 'taskItem+', group: 'block' },
    taskItem: { attrs: { checked: { default: false } }, content: 'paragraph block*' },
    text: { group: 'inline' },
    hardBreak: { inline: true, group: 'inline', selectable: false }
  },
  marks: {
    bold: {}
  }
})

const n = schema.nodes
const p = (...children) => n.paragraph.create(null, children.map(c => typeof c === 'string' ? schema.text(c) : c))
const h = (level, text) => n.heading.create({ level }, schema.text(text))
const br = () => n.hardBreak.create()
const li = (...blocks) => n.listItem.create(null, blocks)
const ul = (...items) => n.bulletList.create(null, items)
const ol = (...items) => n.orderedList.create(null, items)
const bq = (...blocks) => n.blockquote.create(null, blocks)

function findTextRange (doc, startNeedle, endNeedle = startNeedle) {
  let from = -1
  let to = -1
  doc.descendants((node, pos) => {
    if (!node.isText) return
    const text = node.text || ''
    if (from === -1) {
      const idx = text.indexOf(startNeedle)
      if (idx !== -1) from = pos + idx
    }
    const endIdx = text.indexOf(endNeedle)
    if (endIdx !== -1) to = pos + endIdx + endNeedle.length
  })
  assert.ok(from !== -1 && to !== -1, `Could not find "${startNeedle}".."${endNeedle}"`)
  return { from, to }
}

function runFormat (doc, startNeedle, endNeedle, format) {
  const { from, to } = findTextRange(doc, startNeedle, endNeedle)
  const state = EditorState.create({
    doc,
    selection: TextSelection.create(doc, from, to)
  })
  const tr = buildBlockFormatTransaction(state, format)
  assert.ok(tr, `Expected transaction for format=${format}`)
  return state.apply(tr)
}

function raftDoc () {
  return n.doc.create(null, [
    ol(
      li(p('一句话总结：老大管写入')),
      li(
        p('三大机制：'),
        ul(
          li(p('领导者选举：保证唯一权威')),
          li(p('日志复制：超过半数即提交')),
          li(p('安全性：数据不丢失'))
        )
      )
    )
  ])
}

test('parent list item with nested bullets converts cleanly to heading/paragraph/bullet without breaking siblings', () => {
  const s1 = runFormat(raftDoc(), '三大机制', '三大机制：', 'h2')
  assert.deepEqual(
    s1.doc.content.content.map(c => c.type.name),
    ['orderedList', 'heading', 'bulletList']
  )
  assert.equal(s1.doc.child(0).textContent, '一句话总结：老大管写入')
  assert.equal(s1.doc.child(1).attrs.level, 2)
  assert.equal(s1.doc.child(1).textContent, '三大机制：')
  assert.equal(s1.doc.child(2).childCount, 3)

  const s2 = runFormat(raftDoc(), '三大机制', '三大机制：', 'paragraph')
  assert.deepEqual(s2.doc.content.content.map(c => c.type.name), ['orderedList', 'paragraph', 'bulletList'])

  const s3 = runFormat(raftDoc(), '三大机制', '三大机制：', 'bulletList')
  // Item 1 MUST remain orderedList; only item 2 switches to bulletList!
  assert.deepEqual(s3.doc.content.content.map(c => c.type.name), ['orderedList', 'bulletList'])
  assert.equal(s3.doc.child(0).childCount, 1)
  assert.equal(s3.doc.child(1).childCount, 1)
})

test('selecting a subset of nested bullets only converts those items without detaching unselected siblings', () => {
  // Select ONLY first nested bullet -> H2; remaining 2 bullets stay nested under "三大机制："
  const s1 = runFormat(raftDoc(), '领导者选举', '唯一权威', 'h2')
  assert.equal(s1.doc.childCount, 1)
  const item2 = s1.doc.child(0).child(1)
  assert.deepEqual(item2.content.content.map(c => c.type.name), ['paragraph', 'heading', 'bulletList'])
  assert.equal(item2.child(1).textContent, '领导者选举：保证唯一权威')
  assert.equal(item2.child(2).childCount, 2)

  // Select all 3 nested bullets -> orderedList; stays nested inside "三大机制："
  const s2 = runFormat(raftDoc(), '领导者选举', '数据不丢失', 'orderedList')
  assert.equal(s2.doc.childCount, 1)
  const item2b = s2.doc.child(0).child(1)
  assert.deepEqual(item2b.content.content.map(c => c.type.name), ['paragraph', 'orderedList'])
  assert.equal(item2b.child(1).childCount, 3)

  // Selecting same format ("bulletList") inside nested bulletList is a safe no-op
  const { from, to } = findTextRange(raftDoc(), '领导者选举', '数据不丢失')
  const state = EditorState.create({ doc: raftDoc(), selection: TextSelection.create(raftDoc(), from, to) })
  assert.equal(activeBlockFormat({ isActive: () => false, state }), 'bulletList')
  assert.equal(buildBlockFormatTransaction(state, 'bulletList'), null)
})

test('hardBreak (<br>) lines split cleanly so unselected lines below never change format', () => {
  const doc = n.doc.create(null, [
    p('· 领导者选举', br(), '· 日志复制', br(), '· 安全性')
  ])

  // Select ONLY line 1 -> H2; lines 2 and 3 stay plain paragraph!
  const s1 = runFormat(doc, '领导者选举', '领导者选举', 'h2')
  assert.deepEqual(s1.doc.content.content.map(c => c.type.name), ['heading', 'paragraph'])
  assert.equal(s1.doc.child(0).textContent, '· 领导者选举')
  assert.equal(s1.doc.child(1).textContent, '· 日志复制· 安全性')

  // Select ONLY middle line 2 -> H2; line 1 and line 3 stay untouched!
  const s2 = runFormat(doc, '日志复制', '日志复制', 'h2')
  assert.deepEqual(s2.doc.content.content.map(c => c.type.name), ['paragraph', 'heading', 'paragraph'])
  assert.equal(s2.doc.child(0).textContent, '· 领导者选举')
  assert.equal(s2.doc.child(1).textContent, '· 日志复制')
  assert.equal(s2.doc.child(2).textContent, '· 安全性')

  // Select ALL 3 <br> lines -> bulletList splits into 3 separate list items!
  const s3 = runFormat(doc, '领导者选举', '安全性', 'bulletList')
  assert.deepEqual(s3.doc.content.content.map(c => c.type.name), ['bulletList'])
  assert.equal(s3.doc.child(0).childCount, 3)
})

test('multi-line selection converts to a single codeBlock and partial blockquote unwraps cleanly', () => {
  const doc = n.doc.create(null, [
    p('line 1'),
    p('line 2'),
    p('line 3')
  ])
  const s1 = runFormat(doc, 'line 1', 'line 3', 'codeBlock')
  assert.equal(s1.doc.childCount, 1)
  assert.equal(s1.doc.child(0).type.name, 'codeBlock')
  assert.equal(s1.doc.child(0).textContent, 'line 1\nline 2\nline 3')

  const qDoc = n.doc.create(null, [bq(p('quote 1'), p('quote 2'), p('quote 3'))])
  const s2 = runFormat(qDoc, 'quote 2', 'quote 2', 'h2')
  assert.deepEqual(s2.doc.content.content.map(c => c.type.name), ['blockquote', 'heading', 'blockquote'])
  assert.equal(s2.doc.child(1).textContent, 'quote 2')

  // Mixed selection across paragraph + list items converts ALL selected blocks cleanly
  const mixDoc = n.doc.create(null, [p('前导段'), ul(li(p('项一')), li(p('项二')), li(p('项三')))])
  const s3 = runFormat(mixDoc, '前导段', '项二', 'h2')
  assert.deepEqual(s3.doc.content.content.map(c => c.type.name), ['heading', 'heading', 'heading', 'bulletList'])
  assert.equal(s3.doc.child(3).childCount, 1)
  assert.equal(s3.doc.child(3).textContent, '项三')
})
