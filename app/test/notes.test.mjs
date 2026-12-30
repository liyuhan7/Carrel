import { renderNoteMarkdown } from '../src/lib/markdownDoc.ts'
import { answerSources } from '../src/notes/answerSources.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseBlocks, reconcileBlocks, revisionOf, blockAtOffset } from '../src/notes/blocks.ts'
import { computeInsertion, placementFromPosition, placementLabel, removeInsertion } from '../src/notes/placement.ts'
import { editorSelectionToMarkdownOffset } from '../src/notes/markdownCodec.ts'
import { createNoteInsertService } from '../src/notes/insertService.ts'
import { buildAnswerCaptureMarkdown, buildCaptureMarkdown, captureTargetNoteId, sourceGroups, citationMarkers, stripCiteMarkers } from '../src/notes/capture.ts'
import { createResourceRegistry } from '../src/shared/services/resources.ts'
import { createTransactionService, draftOf } from '../src/shared/services/transactions.ts'
import { sourceStatus } from '../src/notes/sourceStatus.ts'
import { createNoteSessionManager } from '../src/notes/session.ts'
import { matchesRewriteTarget, touchesSourceLink } from '../src/notes/rewrite.ts'
import { BLOCK_FORMATS, activeBlockFormat, applyBlockFormat, blockFormatOf } from '../src/notes/blockFormats.ts'
import { CODE_LANGUAGES, canonicalCodeLanguage, highlightCodeSpans } from '../src/lib/highlight.ts'

test('rewrite preview is bound to the note, editor mode, exact body and selected source text', () => {
  const note = { id: 'a', body: '111222333' }
  const target = { noteId: 'a', mode: 'source', bodySnapshot: note.body, start: 6, end: 9, original: '333' }
  assert.equal(matchesRewriteTarget(target, note, 'source'), true)
  assert.equal(matchesRewriteTarget(target, note, 'wysiwyg'), false)
  assert.equal(matchesRewriteTarget(target, { ...note, id: 'b' }, 'source'), false)
  for (const body of ['000111222333', '000222333', '111222333333', '111222']) {
    assert.equal(matchesRewriteTarget(target, { ...note, body }, 'source'), false)
  }
  assert.equal(matchesRewriteTarget({ ...target, start: 3 }, note, 'source'), false)
  assert.equal(matchesRewriteTarget({ ...target, end: 10 }, note, 'source'), false)
  const rich = { ...target, mode: 'wysiwyg', start: 7, end: 10 }
  assert.equal(matchesRewriteTarget(rich, note, 'wysiwyg'), true)
  assert.equal(matchesRewriteTarget(rich, { ...note, body: '000111222333' }, 'wysiwyg'), false)
})

test('rewrite rejects partial source chips without blocking adjacent text', () => {
  const body = '正文[来源](csref:ref1)末尾'
  assert.equal(touchesSourceLink(body, 0, 2), false)
  assert.equal(touchesSourceLink(body, 3, 5), true)
  assert.equal(touchesSourceLink(body, 14, 15), true)
  assert.equal(touchesSourceLink(body, body.length - 2, body.length), false)
})

let blockSeq = 0
const nextBlockId = () => `b${++blockSeq}`

const makeBlocks = (body, prev = [], forceNewRange) =>
  reconcileBlocks({
    noteId: 'n1',
    prev,
    body,
    docRevision: revisionOf(body),
    now: 1000,
    nextId: nextBlockId,
    forceNewRange
  })

test('parseBlocks groups structure and keeps fenced code intact', () => {
  const body = [
    '# 标题',
    '',
    '第一段',
    '仍属第一段',
    '',
    '- 项目一',
    '- 项目二',
    '',
    '> 引用一',
    '> 引用二',
    '',
    '```js',
    'const a = 1',
    '',
    'const b = 2',
    '```',
    '',
    '| a | b |',
    '| - | - |',
    '',
    '---'
  ].join('\n')
  const blocks = parseBlocks(body)
  const kinds = blocks.map((block) => block.kind)
  assert.deepEqual(kinds, [
    'heading', 'blank', 'paragraph', 'blank', 'list', 'blank', 'quote', 'blank',
    'code', 'blank', 'table', 'blank', 'hr'
  ])
  const code = blocks.find((block) => block.kind === 'code')
  assert.ok(code.text.startsWith('```js'))
  assert.ok(code.text.includes('const b = 2'))
  assert.ok(code.text.endsWith('```'))
  assert.equal(body.slice(code.from, code.to), code.text)
  const paragraph = blocks.find((block) => block.kind === 'paragraph')
  assert.equal(paragraph.text, '第一段\n仍属第一段')
})

test('blockAtOffset resolves the caret at a block end', () => {
  const body = '第一段\n\n第二段'
  const blocks = makeBlocks(body)
  const first = blocks.find((block) => block.text === '第一段')
  assert.equal(blockAtOffset(blocks, first.to)?.blockId, first.blockId)
  assert.equal(blockAtOffset(blocks, body.length)?.blockId, blocks.at(-1).blockId)
})

test('insertion after a middle paragraph stays between blocks, not at the end', () => {
  const body = '第一段内容\n\n第二段内容\n\n第三段内容'
  const blocks = makeBlocks(body)
  const first = blocks.find((block) => block.text === '第一段内容')
  const insertion = computeInsertion(body, blocks, { kind: 'after-block', blockId: first.blockId }, '> 摘录')
  assert.equal(insertion.fallback, false)
  assert.equal(insertion.body, '第一段内容\n\n> 摘录\n\n第二段内容\n\n第三段内容')
  assert.equal(insertion.body.slice(insertion.from, insertion.to), '> 摘录')
  assert.ok(!insertion.body.endsWith('> 摘录\n'))
})

test('insertion at an empty paragraph replaces the blank run', () => {
  const body = 'A\n\nB'
  const blocks = makeBlocks(body)
  const blank = blocks.find((block) => block.text.trim() === '')
  const insertion = computeInsertion(body, blocks, { kind: 'at-empty-block', blockId: blank.blockId }, '> X')
  assert.equal(insertion.fallback, false)
  assert.equal(insertion.body, 'A\n\n> X\n\nB')
})

test('insertion after a code block never enters the fence', () => {
  const body = '```js\nconst a = 1\n```\n\n尾段'
  const blocks = makeBlocks(body)
  const code = blocks.find((block) => block.text.startsWith('```js'))
  const insertion = computeInsertion(body, blocks, { kind: 'after-block', blockId: code.blockId }, '> 摘录')
  assert.equal(insertion.body, '```js\nconst a = 1\n```\n\n> 摘录\n\n尾段')
  assert.ok(insertion.body.indexOf('> 摘录') > insertion.body.indexOf('```', 3))
})

test('append is the only path that reaches the end of the document', () => {
  const body = 'A\n\nB'
  const blocks = makeBlocks(body)
  const insertion = computeInsertion(body, blocks, { kind: 'append' }, '> 摘录')
  assert.ok(insertion.body.startsWith('A\n\nB\n\n> 摘录'))
  assert.equal(insertion.fallback, false)
})

test('a stale block id falls back to the end and reports it', () => {
  const body = 'A\n\nB'
  const blocks = makeBlocks(body)
  const insertion = computeInsertion(body, blocks, { kind: 'after-block', blockId: 'gone' }, '> 摘录')
  assert.equal(insertion.fallback, true)
  assert.ok(insertion.body.endsWith('> 摘录\n'))
})

test('placementFromPosition prefers an empty block, else after the block', () => {
  const body = 'A\n\n\n\nB'
  const blocks = makeBlocks(body)
  const blank = blocks.find((block) => block.text.trim() === '')
  assert.deepEqual(placementFromPosition({ blockId: blank.blockId }, blocks), {
    kind: 'at-empty-block',
    blockId: blank.blockId
  })
  const first = blocks.find((block) => block.text === 'A')
  assert.deepEqual(placementFromPosition({ blockId: first.blockId }, blocks), {
    kind: 'after-block',
    blockId: first.blockId
  })
  assert.deepEqual(placementFromPosition(undefined, blocks), { kind: 'append' })
})

test('reconcile keeps block ids across an in-place edit', () => {
  const body = '标题\n\n第一段内容\n\n第二段内容\n'
  const first = makeBlocks(body)
  const edited = body.replace('第一段内容', '第一段内容补充')
  const second = makeBlocks(edited, first)
  assert.equal(second.length, first.length)
  second.forEach((block, index) => {
    assert.equal(block.blockId, first[index].blockId)
  })
  assert.equal(second[2].text, '第一段内容补充')
  assert.equal(second[2].docRevision, revisionOf(edited))
})

test('reconcile keeps surrounding ids when a new block is inserted', () => {
  const body = '标题\n\n第一段\n\n第二段\n'
  const first = makeBlocks(body)
  const next = '标题\n\n第一段\n\n新插入\n\n第二段\n'
  const from = next.indexOf('新插入')
  const second = makeBlocks(next, first, { from, to: from + '新插入'.length })
  const oldIds = new Set(first.map((block) => block.blockId))
  const inserted = second.find((block) => block.text === '新插入')
  assert.ok(inserted)
  assert.ok(!oldIds.has(inserted.blockId))
  const kept = second.filter((block) => oldIds.has(block.blockId)).map((block) => block.text)
  assert.ok(kept.includes('标题'))
  assert.ok(kept.includes('第一段'))
  assert.ok(kept.includes('第二段'))
})

test('a newly inserted duplicate never steals an existing block id', () => {
  const body = '> 引用\n\n正文'
  const first = makeBlocks(body)
  const next = '> 引用\n\n正文\n\n> 引用'
  const from = next.lastIndexOf('> 引用')
  const second = makeBlocks(next, first, { from, to: from + '> 引用'.length })
  const last = second.at(-1)
  assert.equal(last.text, '> 引用')
  assert.notEqual(last.blockId, first[0].blockId)
})

test('revisionOf changes with the body and is stable otherwise', () => {
  assert.equal(revisionOf('abc'), revisionOf('abc'))
  assert.notEqual(revisionOf('abc'), revisionOf('abd'))
  assert.notEqual(revisionOf('abc'), revisionOf('abc '))
})

const fakeInsertDeps = () => {
  const note = { id: 'n1', title: '笔记', body: '第一段\n\n第二段\n\n第三段\n' }
  const anchors = new Map()
  const links = new Map()
  const anchorKeys = new Map()
  let staged = null
  let position = {
    noteId: 'n1',
    blockId: undefined,
    blockOffset: 0,
    selection: { from: 0, to: 0 },
    docRevision: revisionOf(note.body),
    scrollTop: 0,
    updatedAt: 1
  }
  let blocks = reconcileBlocks({
    noteId: 'n1',
    prev: [],
    body: note.body,
    docRevision: revisionOf(note.body),
    now: 1,
    nextId: nextBlockId
  })
  const anchorService = {
    createOrReuse (input) {
      const key = `${input.resourceId}:${JSON.stringify(input.selector)}`
      if (anchorKeys.has(key)) return anchors.get(anchorKeys.get(key))
      const anchor = {
        id: input.id,
        resourceId: input.resourceId,
        origin: { revision: input.revision, selector: input.selector },
        accepted: { revision: input.revision, selector: input.selector },
        snapshot: input.snapshot,
        createdAt: 1,
        updatedAt: 1
      }
      anchors.set(anchor.id, anchor)
      anchorKeys.set(key, anchor.id)
      return anchor
    },
    getAnchor (id) {
      return anchors.get(id)
    },
    removeIfUnused (id) {
      const used = [...links.values()].some((link) => link.fromAnchorId === id || link.toAnchorId === id)
      if (!used) anchors.delete(id)
    }
  }
  const linkService = {
    createLink (link) {
      if (!anchors.has(link.fromAnchorId)) throw new Error('link source anchor not found')
      if (!anchors.has(link.toAnchorId)) throw new Error('link target anchor not found')
      links.set(link.id, link)
      return link
    },
    removeLink (id) {
      links.delete(id)
    },
    getLink (id) {
      return links.get(id)
    },
    getLinks () {
      return [...links.values()]
    }
  }
  let counter = 100
  const deps = {
    readNote: () => note,
    readBlocks: () => blocks,
    readPosition: () => position,
    readResource: (id) => ({ id, kind: 'document', sourceId: 'f1', availability: 'available', revision: '0' }),
    readNoteResourceId: () => 'r-note',
    stageNoteDocument: (doc) => { staged = doc },
    anchorService,
    linkService,
    now: () => 1000,
    nextId: () => `x${++counter}`
  }
  const apply = (doc) => {
    note.body = doc.body
    blocks = doc.blocks
    position = doc.position
    staged = null
  }
  return {
    deps,
    note,
    anchors,
    links,
    getBlocks: () => blocks,
    takeStaged: () => staged,
    applyStaged: () => { if (staged) apply(staged) }
  }
}

const captureCommand = (blocks, operationId = 'op-1') => ({
  targetNoteId: 'n1',
  placement: { kind: 'after-block', blockId: blocks[0].blockId },
  contentMarkdown: '> 摘录\n\n[来源：课件.pdf · 第 8 页](csref:NEW)',
  sourceCandidates: [{
    resourceId: 'r-doc',
    selector: { type: 'document-text', page: 8, quote: { exact: '摘录' } },
    relation: 'quotes',
    selected: true
  }],
  operationId
})

test('insertCapture stages body, block map and source link together', async () => {
  const harness = fakeInsertDeps()
  const service = createNoteInsertService(harness.deps)
  const result = await service.insertCapture(captureCommand(harness.getBlocks()), {})

  const staged = harness.takeStaged()
  assert.ok(staged, 'a note document should be staged')
  assert.equal(staged.noteId, 'n1')
  assert.ok(staged.body.startsWith('第一段\n\n> 摘录'))
  assert.ok(staged.body.includes('第二段'))
  assert.equal(result.createdLinkIds.length, 1)
  assert.equal(harness.links.size, 1)
  assert.ok(staged.body.includes(`csref:${result.createdLinkIds[0]}`))
  assert.equal(staged.body.slice(result.insertedRange.from, result.insertedRange.to).startsWith('> 摘录'), true)

  const insertedBlock = staged.blocks.find((block) => block.blockId === result.insertedBlockId)
  assert.ok(insertedBlock)
  assert.equal(insertedBlock.from, result.insertedRange.from)
  // The caret lands on the empty line after the inserted block, not inside it.
  assert.ok(staged.position.selection.from >= result.insertedRange.to)
  const caretBlock = staged.blocks.find((block) => block.blockId === staged.position.blockId)
  assert.ok(caretBlock, 'the writing position must point at the block that holds the caret')
  assert.ok(
    staged.position.selection.from >= caretBlock.from &&
      staged.position.selection.from <= caretBlock.to
  )
  assert.equal(result.placementFallback, false)
})

test('a studio capture commits the new note and resource together, and a failed retry cannot leave a blank note', async () => {
  const harness = fakeInsertDeps()
  let slices = { resources: {}, links: {}, anchors: {} }
  let writes = 0
  const port = {
    read: () => slices,
    write: next => { slices = next; writes++ },
    now: () => 42,
    nextId: () => 'r-new'
  }
  const registry = createResourceRegistry(port)
  const transactions = createTransactionService(port)
  const service = createNoteInsertService({
    ...harness.deps,
    readNote: () => undefined,
    readBlocks: () => [],
    readPosition: () => undefined,
    readNoteResourceId: (id, tx) => Object.values(draftOf(tx, port).resources).find(r => r.sourceId === id)?.id
  })
  const save = (title) => transactions.run('op-new', async tx => {
    await registry.ensureResource({ kind: 'note', sourceId: 'new', title }, tx)
    assert.deepEqual(slices.resources, {})
    return service.insertCapture({
      ...captureCommand(harness.getBlocks(), 'op-new'),
      targetNoteId: 'new', newNote: { title, courseId: 'math' }, placement: { kind: 'append' }
    }, tx)
  })
  await assert.rejects(save('   '), /笔记标题/)
  assert.equal(writes, 0)
  assert.equal(harness.takeStaged(), null)
  assert.equal(service.appliedResult('op-new'), undefined)
  const result = await save('本周复盘')
  assert.equal(writes, 1)
  assert.equal(slices.resources['r-new'].title, '本周复盘')
  assert.deepEqual(harness.takeStaged().newNote, { title: '本周复盘', courseId: 'math' })
  assert.equal(harness.takeStaged().noteId, 'new')
  assert.match(harness.takeStaged().body, /^> 摘录/)
  assert.equal(result.createdLinkIds.length, 1)
  assert.equal(await service.insertCapture({ operationId: 'op-new' }, {}), result)
  assert.equal(harness.links.size, 1)
})

test('permanent deletion forgets capture undo and retry state only for the targeted note', async () => {
  const harness = fakeInsertDeps()
  const service = createNoteInsertService(harness.deps)
  const result = await service.insertCapture(captureCommand(harness.getBlocks()), {})
  harness.applyStaged()
  service.forgetNotes(new Set(['n2']))
  assert.equal(service.appliedResult('op-1'), result)
  service.forgetNotes(new Set(['n1']))
  assert.equal(service.appliedResult('op-1'), undefined)
  assert.equal(await service.undo('op-1', {}), null)
})

test('retrying the same operationId never inserts twice', async () => {
  const harness = fakeInsertDeps()
  const service = createNoteInsertService(harness.deps)
  const command = captureCommand(harness.getBlocks())
  const first = await service.insertCapture(command, {})
  harness.applyStaged()

  const second = await service.insertCapture(command, {})
  assert.equal(second, first)
  assert.equal(harness.takeStaged(), null, 'a retry must not stage another body change')
  assert.equal((harness.note.body.match(/> 摘录/g) ?? []).length, 1)
  assert.equal(harness.links.size, 1)
})

test('insertCapture stages nothing when a source resource is missing', async () => {
  const harness = fakeInsertDeps()
  const service = createNoteInsertService(harness.deps)
  const original = harness.note.body
  harness.deps.readResource = () => undefined
  await assert.rejects(
    () => service.insertCapture(captureCommand(harness.getBlocks(), 'op-bad'), {}),
    /来源资源不存在/
  )
  assert.equal(harness.takeStaged(), null)
  assert.equal(harness.links.size, 0)
  assert.equal(harness.note.body, original)
})

test('undo restores the body and drops links and anchors of that insert', async () => {
  const harness = fakeInsertDeps()
  const service = createNoteInsertService(harness.deps)
  const before = harness.note.body
  const result = await service.insertCapture(captureCommand(harness.getBlocks()), {})
  harness.applyStaged()
  assert.ok(harness.note.body !== before)
  assert.equal(harness.links.size, 1)

  const restored = await service.undo('op-1', {})
  assert.ok(restored)
  assert.equal(restored.body, before)
  assert.equal(harness.links.size, 0)
  assert.equal(harness.anchors.size, 0)
  assert.equal(result.createdLinkIds.length, 1)
})

test('undo after typing preserves both sides of a capture and updates the caret and block map', async () => {
  const h = fakeInsertDeps()
  const service = createNoteInsertService(h.deps)
  const before = h.note.body
  await service.insertCapture(captureCommand(h.getBlocks()), {})
  h.applyStaged()
  h.note.body = 'xyz' + h.note.body + '手写内容'
  const caret = h.note.body.length
  h.deps.readPosition = () => ({
    docRevision: revisionOf(h.note.body), selection: { from: caret, to: caret }, scrollTop: 73
  })
  const result = await service.undo('op-1', {})
  const expected = 'xyz' + before + '手写内容'
  assert.equal(result.body, expected)
  assert.equal(result.position.selection.from, expected.length)
  assert.equal(result.position.scrollTop, 73)
  assert.equal(result.position.docRevision, revisionOf(expected))
  for (const block of result.blocks) assert.equal(block.text, expected.slice(block.from, block.to))
  h.applyStaged()
  assert.equal(h.note.body, expected)
  assert.equal(h.links.size, 0)
  assert.equal(h.anchors.size, 0)
  assert.equal(await service.undo('op-1', {}), null)
})

test('undo an appended AI answer after the rich editor folds a soft break before its chip', async () => {
  const h = fakeInsertDeps()
  const service = createNoteInsertService(h.deps)
  h.note.body = '这是原始内容'
  await service.insertCapture({
    ...captureCommand(h.getBlocks()), placement: { kind: 'append' },
    contentMarkdown: '整理后的回答\n\n以上内容依据课件。\n[第 8 页](csref:NEW)'
  }, {})
  h.applyStaged()
  h.note.body = 'xyz' + h.note.body.trimEnd().replace('。\n[', '。 [')
  const result = await service.undo('op-1', {})
  assert.equal(result.body, 'xyz这是原始内容')
  assert.equal(h.links.size, 0)
})

test('undo refuses modified, missing or ambiguous captures without removing sources', async () => {
  const h = fakeInsertDeps()
  const service = createNoteInsertService(h.deps)
  const original = h.note.body
  const { createdLinkIds } = await service.insertCapture(captureCommand(h.getBlocks()), {})
  h.applyStaged()
  const after = h.note.body
  for (const changed of [
    after.replace('摘录', '已修改'), original, after + after, after + `[复用](csref:${createdLinkIds[0]})`
  ]) {
    h.note.body = changed
    assert.equal(await service.undo('op-1', {}), null)
    assert.equal(h.note.body, changed)
    assert.equal(h.takeStaged(), null)
    assert.equal(h.links.size, 1)
    assert.equal(h.anchors.size, 2)
  }
  h.deps.readNote = () => undefined
  assert.equal(await service.undo('op-1', {}), null)
  assert.equal(h.links.size, 1)
})

test('undo replaces only the separators introduced into an empty paragraph', () => {
  const body = '开头\n\n\n结尾'
  const blocks = makeBlocks(body)
  const blank = blocks.find((block) => !block.text.trim())
  const insertion = computeInsertion(body, blocks, { kind: 'at-empty-block', blockId: blank.blockId }, '插入')
  assert.equal(removeInsertion('xyz' + insertion.body, insertion).body, 'xyz' + body)
  assert.equal(removeInsertion(insertion.body + '\n\n插入', insertion), null)
})

test('note session skips redundant scroll and selection writes', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let persists = 0
  const manager = createNoteSessionManager({
    now: () => 1000,
    persist: () => { persists += 1 }
  })
  manager.ensure('n1', 'hello world')
  manager.setSelection('n1', 2, 5)
  t.mock.timers.tick(400)
  manager.setSelection('n1', 2, 5)
  t.mock.timers.tick(400)
  manager.setScroll('n1', 120)
  t.mock.timers.tick(400)
  manager.setScroll('n1', 120.4)
  t.mock.timers.tick(400)
  assert.equal(persists, 2)
  assert.equal(manager.positionOf('n1').scrollTop, 120)
})

test('undo and redo of later typing cannot resurrect a capture after banner undo', () => {
  const manager = createNoteSessionManager({ now: () => 1000 })
  const before = '正文'
  const insertion = computeInsertion(before, makeBlocks(before), { kind: 'append' }, '摘录')
  manager.ensure('n', before)
  manager.acceptExternalChange('n', before, insertion.body, undefined, undefined, 'capture')
  manager.syncBody('n', 'xyz' + insertion.body)
  manager.forceBody('n', 'xyz' + before)
  manager.forgetOperation('n', 'capture', insertion)
  assert.equal(manager.undo('n').body, before)
  assert.equal(manager.redo('n').body, 'xyz' + before)
})

test('buildCaptureMarkdown keeps the quote block and optional source line', () => {
  const withSource = buildCaptureMarkdown({
    quote: 'Self-Attention allows each token to attend.\nSecond line.',
    label: 'Transformer.pdf · 第 8 页',
    withSource: true
  })
  assert.ok(withSource.startsWith('> Self-Attention'))
  assert.ok(withSource.includes('> Second line.'))
  assert.ok(withSource.endsWith('[来源：Transformer.pdf · 第 8 页](csref:NEW)'))

  const plain = buildCaptureMarkdown({ quote: '只有原文', withSource: false })
  assert.equal(plain, '> 只有原文')
})

test('source groups use resource identity and keep candidate indices stable', () => {
  const page = (resourceId, page) => ({ resourceId, selector: { type: 'document-text', page } })
  assert.deepEqual(sourceGroups([
    { selector: { type: 'message' } }, page('a', 1), page('b', 1), page('a', 1),
    page('a', 2), { resourceId: 'a', selector: { type: 'document-region', page: 1 } }
  ]), [[0], [1, 3], [2], [4], [5]])
})

test('unchecked and ambiguous same-page markers never pick up a different excerpt', () => {
  const candidates = ['A', 'B'].map((exact, i) => ({
    resourceId: 'r-doc', selector: { type: 'document-text', page: 12, quote: { exact } },
    relation: 'derived_from', selected: i === 1, markers: ['[[c' + (i + 1) + ']]'], citationNumber: i + 1
  }))
  const content = '一 [[c1]]，二 [[c2]]，旧回答 [[p12]]。'
  const build = () => buildAnswerCaptureMarkdown({ content, candidates })
  assert.equal(build().split('\n')[0], '一，二 [〔2〕](csref:NEW1)，旧回答。')
  candidates.forEach(item => { delete item.markers })
  assert.equal(build().split('\n')[0], '一，二，旧回答。')
  candidates[1].selected = false
  assert.equal(build(), '一，二，旧回答。')
})

test('buildAnswerCaptureMarkdown keeps every selected source in a compact footer when content has no [[pN]]', () => {
  const candidates = [
    { resourceId: 'r-conv', selector: { type: 'message', messageId: 'm1', quote: { exact: '回答' } }, relation: 'derived_from', selected: true },
    { resourceId: 'r-doc', selector: { type: 'document-text', page: 12, quote: { exact: '摘录一' } }, relation: 'derived_from', selected: true },
    { resourceId: 'r-doc', selector: { type: 'document-text', page: 12, quote: { exact: '摘录二' } }, relation: 'derived_from', selected: true },
    { resourceId: 'r-doc', selector: { type: 'document-text', page: 44, quote: { exact: '摘录三' } }, relation: 'derived_from', selected: true }
  ]
  const md = buildAnswerCaptureMarkdown({
    content: '用户手动拖选的一段正文',
    candidates,
    resourceTitles: { 'r-doc': '3 交互设计原则与目标.pdf' }
  })
  assert.equal(
    md,
    '用户手动拖选的一段正文\n\n[AI 回答](csref:NEW1)  [3 交互设计原则与目标.pdf · 第 12 页〔1〕](csref:NEW2) [〔2〕](csref:NEW3)  [3 交互设计原则与目标.pdf · 第 44 页](csref:NEW4)'
  )

  const msgOnly = buildAnswerCaptureMarkdown({
    content: '无页码引用的回答',
    candidates: [candidates[0]]
  })
  assert.equal(msgOnly, '无页码引用的回答\n\n[AI 回答](csref:NEW1)')
})

test('insertCapture resolves repeated inline csref placeholders to real created link ids', async () => {
  const harness = fakeInsertDeps()
  const service = createNoteInsertService(harness.deps)
  const candidates = [
    { resourceId: 'r-doc', selector: { type: 'document-text', page: 12, quote: { exact: '摘录一' } }, relation: 'derived_from', selected: true },
    { resourceId: 'r-doc', selector: { type: 'document-text', page: 44, quote: { exact: '摘录二' } }, relation: 'derived_from', selected: true }
  ]
  const contentMarkdown = buildAnswerCaptureMarkdown({
    content: '第一句 [[p12]]，第二句 [[p44]]，第三句 [[p12]]。',
    candidates,
    resourceTitles: { 'r-doc': '讲义.pdf' }
  })
  const result = await service.insertCapture({
    targetNoteId: 'note-1',
    placement: { kind: 'append' },
    contentMarkdown,
    sourceCandidates: candidates,
    operationId: 'op-inline-cite'
  }, {})
  harness.applyStaged()
  assert.equal(result.createdLinkIds.length, 2)
  const [link12, link44] = result.createdLinkIds
  assert.ok(harness.note.body.includes(`第一句 [第 12 页](csref:${link12})，第二句 [第 44 页](csref:${link44})，第三句 [第 12 页](csref:${link12})。`))
  assert.ok(!harness.note.body.includes('csref:NEW'))
})

test('captures follow the current tab and never silently choose a closed or missing note', () => {
  const notes = [{ id: 'a' }, { id: 'b' }]
  assert.equal(captureTargetNoteId(notes, 'a'), 'a')
  assert.equal(captureTargetNoteId(notes, 'b'), 'b')
  assert.equal(captureTargetNoteId(notes, 'deleted'), null)
  assert.equal(captureTargetNoteId(notes, null), null)
  assert.equal(captureTargetNoteId([], null), null)
})

test('sourceStatus reports ok, deleted note and missing file without re-pointing', () => {
  const base = {
    resources: {
      'r-doc': { id: 'r-doc', kind: 'document', sourceId: 'f1', title: '第五讲.pdf', revision: '0', availability: 'available' },
      'r-note': { id: 'r-note', kind: 'note', sourceId: 'note-1', title: '笔记', revision: '0', availability: 'available' }
    },
    anchors: {
      'a-note': {
        id: 'a-note', resourceId: 'r-note',
        origin: { revision: 'r1', selector: { type: 'note-block', blockId: 'b1' } },
        accepted: { revision: 'r1', selector: { type: 'note-block', blockId: 'b1' } }
      },
      'a-doc': {
        id: 'a-doc', resourceId: 'r-doc',
        origin: { revision: '0', selector: { type: 'document-text', page: 8, quote: { exact: '原文' } } },
        accepted: { revision: '0', selector: { type: 'document-text', page: 8, quote: { exact: '原文' } } }
      }
    },
    links: {
      'link-1': { id: 'link-1', fromAnchorId: 'a-note', toAnchorId: 'a-doc', relation: 'quotes', createdBy: 'user', verification: 'user_confirmed', createdAt: 1 }
    },
    notes: [{ id: 'note-1' }],
    files: [{ id: 'f1' }],
    refs: []
  }
  assert.equal(sourceStatus('link-1', base).status, 'ok')
  assert.equal(sourceStatus('link-1', base).label, '第五讲.pdf · 第 8 页')

  const relocated = structuredClone(base)
  relocated.anchors['a-doc'].accepted.revision = '0-new'
  assert.equal(sourceStatus('link-1', relocated).status, 'relocated')

  const deletedNote = structuredClone(base)
  deletedNote.notes = []
  deletedNote.links['link-1'].toAnchorId = 'a-note'
  assert.equal(sourceStatus('link-1', deletedNote).status, 'deleted')

  const missing = structuredClone(base)
  missing.files = []
  missing.resources['r-doc'].availability = 'missing'
  assert.equal(sourceStatus('link-1', missing).status, 'missing')

  assert.equal(sourceStatus('gone', base).status, 'orphaned')
})

test('session undo restores the body from a checkpoint', () => {
  let now = 0
  const manager = createNoteSessionManager({ now: () => now, nextId: nextBlockId })
  manager.ensure('n1', 'A')
  now = 1000
  manager.syncBody('n1', 'A\n\nB')
  const entry = manager.undo('n1')
  assert.equal(entry.body, 'A')
  assert.equal(manager.get('n1').body, 'A')
})

test('a stale writing position falls back to its block, not the old offset', () => {
  const body = '第一段\n\n第二段\n\n第三段'
  const blocks = reconcileBlocks({
    noteId: 'n1', prev: [], body, docRevision: revisionOf(body), now: 1, nextId: nextBlockId
  })
  const second = blocks.find((block) => block.text === '第二段')
  const stale = {
    noteId: 'n1',
    blockId: second.blockId,
    blockOffset: 99,
    selection: { from: 99, to: 99 },
    docRevision: revisionOf('旧正文'),
    scrollTop: 0,
    updatedAt: 1
  }
  const manager = createNoteSessionManager({ readPosition: () => stale, now: () => 1, nextId: nextBlockId })
  manager.ensure('n1', body, blocks)
  const restored = manager.restore('n1', body)
  assert.equal(restored.selection.from, second.from + second.text.length)
  assert.equal(restored.selection.to, second.from + second.text.length)
})

test('session keeps a position per note and tracks the block at the caret', () => {
  const manager = createNoteSessionManager({ now: () => 1, nextId: nextBlockId })
  const body = '第一段\n\n第二段'
  manager.ensure('n1', body)
  manager.setSelection('n1', 1, 1)
  const first = manager.positionOf('n1')
  assert.equal(first.docRevision, revisionOf(body))
  assert.ok(first.blockId)
  manager.setSelection('n1', body.length, body.length)
  const last = manager.positionOf('n1')
  assert.notEqual(last.blockId, first.blockId)
})

test('answer capture uses the session title and never overwrites an existing title with a placeholder', async () => {
  const message = { id: 'answer', sessionId: 's', content: '答复' }
  const resource = { id: 'conversation', title: '上次的标题' }
  const ensure = async ref => {
    if (ref.title) resource.title = ref.title
    return resource
  }
  await answerSources(message, message.content, false, [], ensure)
  assert.equal(resource.title, '上次的标题')
  await answerSources(message, message.content, false, [], ensure, '我的提问')
  assert.equal(resource.title, '我的提问')
})

test('answer candidates resolve original markers before selecting a passage or removing a file', async () => {
  const message = {
    id: 'm1', sessionId: 's1', fileId: 'a', content: 'A[[c1]] B[[c2]] C[[c3]] A[[c1]]',
    citations: [3, 2, 1].map(i => ({
      page: 1, fileId: i === 3 ? 'b' : 'a', citeId: 'c' + i, quote: '原文' + i, verified: true
    }))
  }
  const files = ['a', 'b'].map(id => ({ id, name: '同名.pdf' }))
  const ensure = async ref => ({ id: ref.sourceId })
  const { candidates } = await answerSources(message, 'B[[c2]]', true, files, ensure)
  assert.deepEqual(candidates.map(c => c.selected), [true, false, true, false])
  assert.deepEqual(candidates.slice(1).map(c => c.selector.quote.exact), ['原文1', '原文2', '原文3'])
  const missing = await answerSources(message, message.content, false, [files[0]], ensure)
  assert.deepEqual(missing.candidates.map(c => c.resourceId), ['s1', 'a', 'a'])
})

test('middle and final inserts keep independent footers, with no links for deselected sources', async () => {
  const h = fakeInsertDeps()
  const service = createNoteInsertService(h.deps)
  async function insert (content, placement, keep) {
    const candidates = [
      { resourceId: 's', selector: { type: 'message', messageId: 'm1' } },
      { resourceId: 'd', selector: { type: 'document-text', page: 1, quote: { exact: 'B' } }, markers: ['[[c2]]'] }
    ].map((c, i) => ({ ...c, selected: i === keep, relation: 'derived_from' }))
    const contentMarkdown = buildAnswerCaptureMarkdown({ content, candidates })
    const result = await service.insertCapture({
      targetNoteId: 'n1', placement, sourceCandidates: candidates, contentMarkdown
    }, {})
    h.applyStaged()
    return result.createdLinkIds
  }
  const [ai] = await insert('问答 [[c2]]', { kind: 'after-block', blockId: h.getBlocks()[0].blockId }, 0)
  const [doc] = await insert('摘录 [[c2]]', { kind: 'append' }, 1)
  assert.deepEqual(await insert('纯正文 [[c2]] [冒充来源](csref:NEW)', { kind: 'append' }, -1), [])
  assert.ok(h.note.body.includes('问答\n\n[AI 回答](csref:' + ai + ')\n\n第二段'))
  assert.ok(h.note.body.trim().endsWith('摘录 [第 1 页](csref:' + doc + ')\n\n[资料 · 第 1 页](csref:' + doc + ')\n\n纯正文 冒充来源'))
  assert.equal(h.links.size, 2)
  assert.equal(h.anchors.get(h.links.get(ai).toAnchorId).accepted.selector.messageId, 'm1')
  assert.equal(h.anchors.get(h.links.get(doc).toAnchorId).accepted.selector.quote.exact, 'B')
})

test('literal code in an excerpt cannot select citations or lose its markers', () => {
  const code = '\x60[[c1]]\x60\n\n~~~c\nx = arr[[p1]];\n~~~'
  const content = code + '\n\n\\(x^2\\) [[c2]]'
  assert.deepEqual(citationMarkers(content), ['[[c2]]'])
  assert.equal(stripCiteMarkers(content), code + '\n\n\\(x^2\\)')
  assert.equal(buildAnswerCaptureMarkdown({ content, candidates: [] }), code + '\n\n$x^2$')
})

test('draft uses note rendering for formulas, tables, quotes, local assets and only selected chips', () => {
  const content = [
    '## 要点', '> **结论** $x^2$', '| 甲 | 乙 |\n| --- | --- |\n| A | B |',
    '![截图](note-asset:img-abc.jpg "csref:NEW1")', '正文 [[c1]]'
  ].join('\n\n')
  const markdown = buildAnswerCaptureMarkdown({ content, candidates: [
    { selected: true, resourceId: 'doc', selector: { type: 'document-region', page: 1 } },
    { selected: false, resourceId: 'doc', selector: { type: 'document-text', page: 1 }, markers: ['[[c1]]'] }
  ] })
  const html = renderNoteMarkdown(markdown).blocks.map(block => block.html).join('')
  for (const expected of ['<h2', '<blockquote>', '<strong>结论', 'class="katex"', '<table>', 'data-local-src="note-asset:img-abc.jpg"', 'data-ref="NEW1"']) {
    assert.ok(html.includes(expected), expected)
  }
  assert.doesNotMatch(html, /NEW2|\[\[c1\]\]/)
})

test('disambiguates two sources with the same filename in the draft and the footer', async () => {
  const { answerSources } = await import('../src/notes/answerSources.ts')
  const files = ['a', 'b'].map(id => ({ id, name: '同名.pdf' }))
  const docRegistry = files.map((f, i) => ({ docKey: 'D' + (i + 1), fileName: f.name, fileId: f.id }))
  const citations = docRegistry.map(d => ({ ...d, verified: true, page: 1, quote: '原文' + d.docKey }))
  const message = { id: 'm', sessionId: 's', content: '原文', docRegistry, citations }
  const sources = await answerSources(message, message.content, false, files, async ref => ({ id: ref.sourceId }))
  const body = buildAnswerCaptureMarkdown({ content: '原文', ...sources })
  assert.match(body, /D1 · 同名.pdf · 第 1 页/)
  assert.match(body, /D2 · 同名.pdf · 第 1 页/)
})

test('block format helpers detect active block and run clearNodes before switching format', () => {
  assert.equal(BLOCK_FORMATS.length, 9)
  assert.equal(blockFormatOf('h2').shortLabel, 'H2')
  assert.equal(activeBlockFormat(null), 'paragraph')
  assert.equal(activeBlockFormat({ isActive: (name, attrs) => name === 'heading' && attrs?.level === 2 }), 'h2')
  assert.equal(activeBlockFormat({ isActive: (name) => name === 'codeBlock' }), 'codeBlock')
  assert.equal(activeBlockFormat({ isActive: (name) => name === 'taskList' }), 'taskList')

  const calls = []
  const chain = {
    focus: () => (calls.push('focus'), chain),
    clearNodes: () => (calls.push('clearNodes'), chain),
    setParagraph: () => (calls.push('setParagraph'), chain),
    setHeading: (attrs) => (calls.push(`setHeading:${attrs.level}`), chain),
    toggleBulletList: () => (calls.push('toggleBulletList'), chain),
    toggleOrderedList: () => (calls.push('toggleOrderedList'), chain),
    toggleTaskList: () => (calls.push('toggleTaskList'), chain),
    setBlockquote: () => (calls.push('setBlockquote'), chain),
    setCodeBlock: () => (calls.push('setCodeBlock'), chain),
    run: () => (calls.push('run'), true)
  }
  const editor = { chain: () => chain }

  assert.equal(applyBlockFormat(editor, 'h1'), true)
  assert.deepEqual(calls.splice(0), ['focus', 'clearNodes', 'setHeading:1', 'run'])

  assert.equal(applyBlockFormat(editor, 'bulletList'), true)
  assert.deepEqual(calls.splice(0), ['focus', 'clearNodes', 'toggleBulletList', 'run'])

  assert.equal(applyBlockFormat(editor, 'paragraph'), true)
  assert.deepEqual(calls.splice(0), ['focus', 'clearNodes', 'setParagraph', 'run'])

  assert.equal(applyBlockFormat(editor, 'codeBlock'), true)
  assert.deepEqual(calls.splice(0), ['focus', 'clearNodes', 'setCodeBlock', 'run'])
})

test('prepend placement inserts at the start of a note and editorSelectionToMarkdownOffset maps block indices', () => {
  const body = '# 标题\n\n第一段\n\n第二段'
  const blocks = makeBlocks(body)
  assert.equal(placementLabel({ kind: 'prepend' }, blocks), '插入到开头')
  const ins = computeInsertion(body, blocks, { kind: 'prepend' }, '![截图](note-asset:a.png)')
  assert.ok(ins.body.startsWith('![截图](note-asset:a.png)\n\n# 标题'))

  const doc = {
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: '标题' }] },
      { type: 'paragraph', content: [{ type: 'text', text: '第一段' }] },
      { type: 'paragraph' },
      { type: 'paragraph', content: [{ type: 'text', text: '第二段' }] }
    ]
  }
  const atHeading = editorSelectionToMarkdownOffset(doc, 0, body)
  assert.equal(blockAtOffset(blocks, atHeading)?.text, '# 标题')
  const atFirst = editorSelectionToMarkdownOffset(doc, 1, body)
  assert.equal(blockAtOffset(blocks, atFirst)?.text, '第一段')
  const atEmptyAfterFirst = editorSelectionToMarkdownOffset(doc, 2, body)
  assert.equal(blockAtOffset(blocks, atEmptyAfterFirst)?.text, '第一段')
  const atLast = editorSelectionToMarkdownOffset(doc, 3, body)
  assert.equal(blockAtOffset(blocks, atLast)?.text, '第二段')
})

test('highlightCodeSpans computes accurate UTF-16 token spans and normalizes aliases', () => {
  assert.equal(canonicalCodeLanguage('py'), 'python')
  assert.equal(canonicalCodeLanguage('JS'), 'javascript')
  assert.equal(canonicalCodeLanguage('c++'), 'cpp')
  assert.ok(CODE_LANGUAGES.some((item) => item.value === 'python'))

  const code = 'const x = a < b && "hi"\nreturn x'
  const spans = highlightCodeSpans(code, 'js')
  assert.ok(spans.length > 0)
  for (const span of spans) {
    assert.ok(span.from >= 0 && span.to <= code.length && span.to > span.from)
    assert.ok(span.className.includes('hljs-'))
  }
  const kw = spans.find((span) => code.slice(span.from, span.to) === 'const')
  assert.ok(kw && kw.className.includes('hljs-keyword'))
  const str = spans.find((span) => code.slice(span.from, span.to) === '"hi"')
  assert.ok(str && str.className.includes('hljs-string'))
  assert.deepEqual(highlightCodeSpans(code, ''), [])
})

test('note session isolates pane/page scroll offsets and jumps to selection after cross-surface edits', () => {
  const manager = createNoteSessionManager({ now: () => 1000 })
  const initial = '# 标题\n\n第一段\n\n第二段\n\n第三段'
  manager.ensure('n1', initial)

  // Reading in workspace pane at 420px; glancing on notes page at 110px does not overwrite pane scroll
  manager.setScroll('n1', 420, 'pane')
  manager.setScroll('n1', 110, 'page')
  const backToPane = manager.restore('n1', initial, 'pane')
  assert.equal(backToPane.scrollTop, 420)
  assert.equal(backToPane.preferSelection, false)

  // Actively editing on notes page signals pane to scroll to the edited block on return
  const edited = initial + '\n\n第四段新增内容'
  manager.syncBody('n1', edited, 'page')
  manager.setSelection('n1', edited.length, edited.length)
  const paneAfterPageEdit = manager.restore('n1', edited, 'pane')
  assert.equal(paneAfterPageEdit.preferSelection, true)
  assert.equal(paneAfterPageEdit.selection.from, edited.length)

  // Once pane updates its own scroll, returning to pane again uses pane scroll directly
  manager.setScroll('n1', 680, 'pane')
  const paneAgain = manager.restore('n1', edited, 'pane')
  assert.equal(paneAgain.scrollTop, 680)
  assert.equal(paneAgain.preferSelection, false)
})

test('note session persists per-surface scrollTop and scrollRatio across restarts', () => {
  const saved = {}
  const body = '# 标题\n\n' + Array.from({ length: 20 }, (_, i) => `第 ${i + 1} 段正文内容`).join('\n\n')
  const first = createNoteSessionManager({
    now: () => 2000,
    readPosition: (id) => saved[id],
    persist: (id, pos) => { saved[id] = pos }
  })
  first.ensure('n1', body)
  first.setScroll('n1', 540, 'pane', 0.45)
  first.setScroll('n1', 210, 'page', 0.25)
  first.flush('n1')

  // Fresh manager simulating app restart reads persisted per-surface scroll positions.
  const reopened = createNoteSessionManager({
    now: () => 3000,
    readPosition: (id) => saved[id]
  })
  const pane = reopened.restore('n1', body, 'pane')
  const page = reopened.restore('n1', body, 'page')
  assert.equal(pane.scrollTop, 540)
  assert.equal(pane.scrollRatio, 0.45)
  assert.equal(page.scrollTop, 210)
  assert.equal(page.scrollRatio, 0.25)
})
