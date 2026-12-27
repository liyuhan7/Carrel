import test from 'node:test'
import assert from 'node:assert/strict'
import { listDoubts, pageDoubtSelection, doubtTitle } from '../src/reader/doubts.ts'
import { createAnnotationService } from '../src/reader/annotationService.ts'
import { resolveAnnotation } from '../src/reader/annotationResolve.ts'

test('page questions use a durable anchor and can be solved, reopened and undone', async () => {
  let list = []
  let next = 0
  const anchors = {}
  const service = createAnnotationService({
    port: { read: () => list, write: items => { list = items }, nextId: () => 'x' + next++, now: () => next },
    anchorService: { createOrReuse: input => (anchors[input.id] = { ...input, accepted: input }) },
    transactions: { run: (_id, prepare) => prepare({}) }
  })
  const selection = pageDoubtSelection('r', 'f:pdf', 7)
  assert.equal(selection.selector.point, true)
  const item = await service.create({ selection, kind: 'note', style: { color: '#966327' }, body: '这页的推导', doubt: 'open', wholePage: true })
  const files = [{ id: 'f' }]
  const resources = { r: { kind: 'document', sourceId: 'f' } }
  const rows = () => listDoubts(files, JSON.parse(JSON.stringify(list)), resources, anchors)
  assert.equal(rows()[0].page, 7)
  assert.equal(doubtTitle(rows()[0]), '这页的推导')
  assert.equal(rows()[0].annotation.wholePage, true)
  assert.equal(resolveAnnotation(item, {
    anchorFor: id => anchors[id], resourceAvailable: true, pageCount: 10, revision: 'f:pdf', rotationFor: () => 0
  }).status, 'ok')
  await service.update(item.id, { doubt: 'resolved' })
  assert.equal(rows()[0].annotation.doubt, 'resolved')
  await service.update(item.id, { doubt: 'open' })
  assert.equal(rows()[0].annotation.doubt, 'open')
  await service.undo('r')
  assert.equal(rows()[0].annotation.doubt, 'resolved')
  assert.equal(rows()[0].annotation.anchorId, item.anchorId)
  assert.deepEqual(listDoubts([], list, resources, anchors), [])
})

test('question lists respect course scope, skip ordinary annotations, and always include the selected text', () => {
  const files = [{ id: 'f' }]
  const resources = { r: { kind: 'document', sourceId: 'f' }, other: { kind: 'document', sourceId: 'g' } }
  const anchors = { a: { accepted: { selector: { type: 'document-text', page: 4, quote: { exact: 'x++' } } } } }
  const annotations = [{ resourceId: 'r', anchorId: 'a', doubt: 'open' }, { resourceId: 'r', anchorId: 'a' }, { resourceId: 'other', doubt: 'open' }]
  const rows = listDoubts(files, annotations, resources, anchors)
  assert.equal(rows.length, 1)
  assert.equal(doubtTitle(rows[0]), 'x++')
})
