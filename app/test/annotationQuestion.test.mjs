import test from 'node:test'
import assert from 'node:assert/strict'
import { questionTarget } from '../src/lib/contextEngine.ts'
import { annotationQuestion, pageMarker } from '../src/reader/annotationQuestion.ts'

const annotation = { id: 'a1', resourceId: 'doc', kind: 'note' }
const anchor = selector => ({ accepted: { selector, revision: 'v1' } })
const region = { type: 'document-region', page: 2, geometry: { type: 'rect', rect: [.1, .2, .3, .4] } }

test('page markers and legacy edge clicks skip cropping but an intentional small crop survives', () => {
  const click = { ...region, geometry: { type: 'rect', rect: [.99, .1, .01, .024] } }
  assert.equal(pageMarker(region, { ...annotation, wholePage: true }), 'whole')
  assert.equal(pageMarker(click, annotation), 'point')
  assert.equal(pageMarker({ ...click, point: false }, annotation), undefined)
  assert.equal(pageMarker({ ...region, point: true }), 'point')
  assert.equal(pageMarker(region, annotation), undefined)
})

test('a comment becomes editable text, retaining an explicit region or text origin', () => {
  for (const selector of [region, { type: 'document-text', page: 2, quote: { exact: '摘录' } }]) {
    const { selection, question } = annotationQuestion({ ...annotation, body: '为什么？' }, anchor(selector), 2)
    assert.equal(question, '为什么？')
    assert.equal(selection.pageContext, undefined)
    assert.deepEqual(selection.draft.selector, { ...selector, annotationId: 'a1' })
  }
})

test('a point carries no invented question or crop and never leaks into another session', () => {
  const workspace = { activeTab: 'f', activeSessionId: 's1', pages: { f: 4 }, contextScope: 'page' }
  const { selection, question } = annotationQuestion(annotation, anchor({ ...region, point: true }), 2)
  assert.equal(question, '')
  assert.equal(selection.pageContext, 'point')
  const selected = { ...selection, fileId: 'f', sessionId: 's1' }
  assert.equal(questionTarget(workspace, selected).page, 2)
  assert.equal(questionTarget({ ...workspace, activeSessionId: 's2' }, selected).selection, null)
  const whole = annotationQuestion({ ...annotation, wholePage: true, doubt: 'open' }, anchor(region), 2)
  assert.equal(whole.selection.pageContext, 'whole')
  assert.match(whole.question, /这一页/)
})
