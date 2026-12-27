import test from 'node:test'
import assert from 'node:assert/strict'
import { readerBacklinks, forAnnotation, annotationTurns, annotationNoteLinks, noteAnnotationSources } from '../src/reader/backlinks.ts'

test('annotation captures retain separate identities and can be found again after a block split', () => {
  const selector = { type: 'document-region', page: 2, annotationId: 'area1' }
  const anchor = { accepted: { selector } }
  const entries = [{ note: { id: 'n', title: '笔记' }, items: [{ linkId: 'L', blockId: 'old', page: 2 }] }]
  const rows = readerBacklinks(entries, { L: { toAnchorId: 'a' } }, { a: anchor },
    { n: [{ text: '[区域](csref:L)', blockId: 'fresh' }] })
  assert.equal(forAnnotation(rows, { id: 'area1' }, anchor)[0].blockId, 'fresh')
  assert.deepEqual(forAnnotation(rows, { id: 'area2' }, anchor), [])
})

test('old quotes alone cannot prove an annotation link, even for identical page and content', () => {
  const anchor = { accepted: { selector: { type: 'document-text', page: 1, quote: { exact: 'x > 0' } } } }
  const rows = [{ page: 1, quote: 'x > 0' }, { page: 2, quote: 'x > 0' }, { page: 1, quote: 'x < 0' }]
  assert.deepEqual(forAnnotation(rows, { id: 'A' }, anchor), [])
})

test('annotation turns pair explicit questions across sessions and exclude passive context and failed requests', () => {
  const prompt = { id: 'p', role: 'user', sessionId: 's', originAnnotationId: 'a', content: '问一', createdAt: 1 }
  const answer = { id: 'a1', role: 'assistant', sessionId: 's', originAnnotationId: 'a',
    questionMessageId: 'p', status: 'done', content: '回答', evidence: { annotations: 'a,b,c,d,e' } }
  const messages = [
    prompt, answer,
    { ...answer, id: 'busy', status: 'streaming' }, { ...answer, id: 'bad', status: 'error' },
    { ...answer, id: 'other', originAnnotationId: 'b' }, { ...answer, id: 'wrong', sessionId: 's2' },
    { ...prompt, id: 'p2', content: '问二', sessionId: 's2', createdAt: 2 },
    { ...answer, id: 'a2', questionMessageId: 'p2', sessionId: 's2' },
    { ...prompt, id: 'pending' }
  ]
  const turns = annotationTurns(messages, [{ id: 's' }, { id: 's2' }])
  assert.deepEqual([...turns.keys()], ['a'])
  assert.deepEqual(turns.get('a').map(t => [t.messageId, t.question]), [['a2', '问二'], ['a1', '问一']])
  assert.equal(annotationTurns(messages, [{ id: 's', archivedAt: 3 }]).size, 0)
})

test('one direct and two indirect passages survive deduplication and loss of a block id', () => {
  const anchor = (resourceId, selector, text) => ({ resourceId, accepted: { selector }, snapshot: { text } })
  const link = (id, fromAnchorId, toAnchorId, relation = 'derived_from') => ({ id, fromAnchorId, toAnchorId, relation })
  const turns = new Map([['annotation', [{ annotationId: 'annotation', sessionId: 'session', messageId: 'answer' }]]])
  const state = {
    notes: [{ id: 'n', title: '笔记', body: '[原文](csref:L1) [AI](csref:L2) [区域](csref:L3) [AI](csref:L4)' }],
    resources: { n: { kind: 'note', sourceId: 'n' }, c: { kind: 'conversation', sourceId: 'session' }, d: { kind: 'document' } },
    links: {
      L1: link('L1', 'direct', 'area', 'quotes'),
      L2: link('L2', 'indirect', 'answer'),
      L3: link('L3', 'indirect', 'area'),
      L4: link('L4', 'moved', 'answer'),
      stale: link('stale', 'stale', 'answer')
    },
    anchors: {
      direct: anchor('n', { type: 'note-block', blockId: 'b1' }),
      indirect: anchor('n', { type: 'note-block', blockId: 'b2' }),
      moved: anchor('n', { type: 'note-block', blockId: 'old' }),
      stale: anchor('n', { type: 'note-block', blockId: 'b4' }, '[AI](csref:stale)'),
      area: anchor('d', { type: 'document-region', annotationId: 'annotation', page: 1 }),
      answer: anchor('c', { type: 'message', messageId: 'answer' })
    }
  }
  const blocks = { n: [
    { blockId: 'b1', text: '直接' }, { blockId: 'b2', text: '间接' },
    { blockId: 'b3', text: '[AI](csref:L4)' }, { blockId: 'b4', text: '已移除来源' }
  ] }
  const rows = annotationNoteLinks(state, turns, blocks)
  assert.deepEqual(forAnnotation(rows, { id: 'annotation' }).map(r => [r.blockId, r.viaAnswer]),
    [['b1', false], ['b2', true], ['b3', true]])
  assert.deepEqual(forAnnotation(rows, { id: 'other' }), [])
  const annotation = { id: 'annotation', resourceId: 'd' }
  const sources = (items, body = state.notes[0].body) =>
    noteAnnotationSources(rows, items, state.links, state.anchors, body)
  assert.deepEqual([...sources([annotation]).keys()], ['L1', 'L2', 'L4'])
  assert.deepEqual([...sources([annotation], '[区域](csref:L3)').keys()], ['L3'])
  assert.equal(sources([]).size, 0)
  assert.equal(sources([{ ...annotation, resourceId: 'different' }]).has('L1'), false)
  state.links = {}
  assert.deepEqual(annotationNoteLinks(state, turns, blocks), [])
})

test('two overlapping text annotations open only their own retained note sources', () => {
  const annotations = ['first', 'second'].map(id => ({ id, resourceId: 'doc', kind: 'note' }))
  const links = {}
  const anchors = { origin: { resourceId: 'n', accepted: { selector: { type: 'note-block', blockId: 'b' } } } }
  for (const id of ['first', 'second', 'plain']) {
    links[id] = { id, fromAnchorId: 'origin', toAnchorId: id }
    anchors[id] = { resourceId: 'doc', accepted: { selector: {
      type: 'document-text', page: 1, quote: { exact: '相同选区' }, annotationId: id === 'plain' ? undefined : id
    } } }
  }
  const body = '[原文](csref:first) [原文](csref:second) [原文](csref:plain)'
  const resources = { n: { kind: 'note', sourceId: 'n' }, doc: { kind: 'document' } }
  const rows = annotationNoteLinks({ links, anchors, resources, notes: [{ id: 'n', body }] },
    new Map(), { n: [{ blockId: 'b', text: body, from: 0 }] })
  const sources = noteAnnotationSources(rows, annotations, links, anchors, body)
  assert.deepEqual([...sources], [['first', annotations[0]], ['second', annotations[1]]])
})
