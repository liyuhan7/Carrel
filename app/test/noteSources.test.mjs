import test from 'node:test'
import assert from 'node:assert/strict'
import { sourceGroups } from '../src/notes/sourceLayout.ts'

test('adjacent note citations share a margin slot, keeping document order and repeat links', () => {
  const points = [{ id: 'a', top: 10 }, { id: 'b', top: 10 }, { id: 'a', top: 209 }, { id: 'c', top: 210 }]
  const groups = sourceGroups(points, 200)
  assert.deepEqual(groups.map(item => item.top), [10, 210])
  assert.deepEqual(groups[0].entries.map(item => item.number), [1, 2, 3])
  assert.deepEqual(groups[1].entries.map(item => item.number), [4])
  assert.deepEqual(sourceGroups(points, 0).map(group => group.entries[0].id), ['a', 'b', 'a', 'c'])
  assert.deepEqual(sourceGroups([], 200), [])
})
