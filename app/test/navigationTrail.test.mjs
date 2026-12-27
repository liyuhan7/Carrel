import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Trail, historyShortcut} from '../src/navigation/trail.ts'
test('preparing a valid destination does not consume it on failure or interruption', () => {
  const t = new Trail()
  t.visit('quiz')
  t.visit('removed')
  assert.equal(t.peek('back', name => name !== 'removed'), 'quiz')
  assert.deepEqual(t.forward, [])
  assert.equal(t.step('back', 'home', () => true), 'quiz')
  assert.deepEqual(t.forward, ['home'])
})
test('navigation skips deleted targets, supports forward and clears stale branches',()=>{
  const t = new Trail()
  t.visit(1); t.visit(2)
  assert.equal(t.step('back',3,n=>n!==2),1)
  assert.equal(t.step('forward',1,()=>true),3)
  assert.equal(t.step('back',3,()=>true),1)
  t.visit(4)
  assert.equal(t.forward.length,0)
  for(let n=0;n<80;n++) t.visit(n)
  assert.equal(t.back.length,50)
})

test('historyShortcut ignores extra modifiers and macOS editable word movement', () => {
  const base = { key: 'ArrowLeft', altKey: true, ctrlKey: false, metaKey: false, shiftKey: false, isComposing: false, defaultPrevented: false }
  assert.equal(historyShortcut(base, { isMac: false, editable: false }), 'back')
  assert.equal(historyShortcut({ ...base, key: 'ArrowRight' }, { isMac: true, editable: false }), 'forward')
  assert.equal(historyShortcut(base, { isMac: true, editable: true }), null)
  assert.equal(historyShortcut(base, { isMac: false, editable: true }), 'back')
  assert.equal(historyShortcut({ ...base, shiftKey: true }, { isMac: false, editable: false }), null)
  assert.equal(historyShortcut({ ...base, ctrlKey: true }, { isMac: false, editable: false }), null)
  assert.equal(historyShortcut({ ...base, metaKey: true }, { isMac: true, editable: false }), null)
})
