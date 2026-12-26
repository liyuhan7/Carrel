import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Trail} from '../src/navigation/trail.ts'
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
