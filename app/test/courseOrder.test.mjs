import test from 'node:test'
import assert from 'node:assert/strict'
import { findLiveDropIndex, reorderIds, sortFiles, sortNotes, sortSessions } from '../src/courses/order.ts'

const makeFile = (id, name, lastOpenedAt, addedAt = 1) => ({
  id,
  name,
  path: `/tmp/${name}`,
  kind: 'pdf',
  ext: 'pdf',
  size: 100,
  mtime: 1,
  hash: id,
  addedAt,
  lastOpenedAt,
  pageCount: 5,
  favorite: false,
  courseId: 'c1'
})

const makeSession = (id, title, updatedAt, pinned = false) => ({
  id,
  courseId: 'c1',
  scopeFileIds: [],
  lastFileId: null,
  title,
  pinned,
  createdAt: 1,
  updatedAt
})

const makeNote = (id, title, updatedAt, pinned = false) => ({
  id,
  title,
  body: '',
  refs: [],
  pinned,
  createdAt: 1,
  updatedAt,
  courseId: 'c1'
})

test('sortFiles supports name, opened, and manual ordering with untracked fallback', () => {
  const files = [
    makeFile('f1', '第10章.pdf', 100),
    makeFile('f2', '第2章.pdf', 300),
    makeFile('f3', '附录.pdf', 200)
  ]

  assert.deepEqual(sortFiles(files, 'name').map((f) => f.id), ['f2', 'f1', 'f3'])
  assert.deepEqual(sortFiles(files, 'opened').map((f) => f.id), ['f2', 'f3', 'f1'])
  assert.deepEqual(sortFiles(files, 'manual', ['f3', 'f1']).map((f) => f.id), ['f3', 'f1', 'f2'])
})

test('sortSessions and sortNotes support recent and manual ordering', () => {
  const sessions = [
    makeSession('s1', 'A', 100, false),
    makeSession('s2', 'B', 50, true),
    makeSession('s3', 'C', 200, false)
  ]
  assert.deepEqual(sortSessions(sessions, 'recent').map((s) => s.id), ['s2', 's3', 's1'])
  assert.deepEqual(sortSessions(sessions, 'manual', ['s1', 's3', 's2']).map((s) => s.id), ['s1', 's3', 's2'])

  const notes = [
    makeNote('n1', 'N1', 10, true),
    makeNote('n2', 'N2', 30, false),
    makeNote('n3', 'N3', 20, false)
  ]
  assert.deepEqual(sortNotes(notes, 'recent').map((n) => n.id), ['n1', 'n2', 'n3'])
  assert.deepEqual(sortNotes(notes, 'manual', ['n3', 'n1']).map((n) => n.id), ['n3', 'n1', 'n2'])
})

test('reorderIds moves items before/after cleanly and preserves hidden items when filtered', () => {
  const full = ['a', 'b', 'c', 'd', 'e']

  assert.deepEqual(reorderIds(full, full, 'a', 'b', 'after'), ['b', 'a', 'c', 'd', 'e'])
  assert.deepEqual(reorderIds(full, full, 'e', 'a', 'before'), ['e', 'a', 'b', 'c', 'd'])
  assert.equal(reorderIds(full, full, 'b', 'c', 'before'), full) // no-op keeps reference

  // Filtered view only sees ['a', 'c', 'e']; 'b' and 'd' stay anchored at indices 1 and 3
  const visible = ['a', 'c', 'e']
  assert.deepEqual(reorderIds(full, visible, 'e', 'a', 'before'), ['e', 'b', 'a', 'd', 'c'])
  assert.deepEqual(reorderIds(full, visible, 'a', 'e', 'after'), ['c', 'b', 'e', 'd', 'a'])
})

test('findLiveDropIndex supports list/grid hits and prevents tall-row oscillation', () => {
  const listRects = new Map([
    ['a', { left: 0, top: 0, width: 400, height: 50 }],
    ['b', { left: 0, top: 50, width: 400, height: 100 }],
    ['c', { left: 0, top: 150, width: 400, height: 50 }]
  ])

  // Inside placeholder stays put
  assert.equal(findLiveDropIndex({
    previewIds: ['a', 'b', 'c'],
    draggingId: 'a',
    rects: listRects,
    orientation: 'list',
    pointerX: 120,
    pointerY: 25,
    lastSwap: null
  }), null)

  // Moving down past 40% of tall row b triggers swap to index 1
  assert.deepEqual(findLiveDropIndex({
    previewIds: ['a', 'b', 'c'],
    draggingId: 'a',
    rects: listRects,
    orientation: 'list',
    pointerX: 120,
    pointerY: 95,
    lastSwap: null
  }), { targetId: 'b', targetIndex: 1 })

  // Immediately after swap (b is now at 0..100, a is at 100..150), pointer at y=96 must not bounce back
  const afterSwapRects = new Map([
    ['b', { left: 0, top: 0, width: 400, height: 100 }],
    ['a', { left: 0, top: 100, width: 400, height: 50 }],
    ['c', { left: 0, top: 150, width: 400, height: 50 }]
  ])
  assert.equal(findLiveDropIndex({
    previewIds: ['b', 'a', 'c'],
    draggingId: 'a',
    rects: afterSwapRects,
    orientation: 'list',
    pointerX: 120,
    pointerY: 96,
    lastSwap: { id: 'b', x: 120, y: 95 }
  }), null)

  // Grid hit wraps cleanly across rows
  const gridRects = new Map([
    ['a', { left: 0, top: 0, width: 200, height: 220 }],
    ['b', { left: 220, top: 0, width: 200, height: 220 }],
    ['c', { left: 0, top: 240, width: 200, height: 220 }]
  ])
  assert.deepEqual(findLiveDropIndex({
    previewIds: ['a', 'b', 'c'],
    draggingId: 'a',
    rects: gridRects,
    orientation: 'grid',
    pointerX: 80,
    pointerY: 300,
    lastSwap: null
  }), { targetId: 'c', targetIndex: 2 })
})
