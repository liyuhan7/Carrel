import test from 'node:test'
import assert from 'node:assert/strict'
import {
  PANE_COLLAPSED_SIZE,
  PANE_DEFAULT_SIZES,
  PANE_MIN_SIZE,
  PANE_ORDER_DEFAULT,
  collapsePaneLayout,
  expandPaneLayout,
  isValidPaneOrder,
  movePaneOrder
} from '../src/lib/workspaceLayout.ts'

const sum = (t) => Math.round((t[0] + t[1] + t[2]) * 100) / 100

test('collapsing a pane only transfers width to expanded siblings', () => {
  const afterReader = collapsePaneLayout([46, 28, 26], { reader: false, ai: false, notes: false }, 'reader')
  assert.ok(afterReader)
  assert.equal(afterReader[0], PANE_COLLAPSED_SIZE)
  assert.ok(afterReader[1] > 28 && afterReader[2] > 26)
  assert.equal(sum(afterReader), 100)

  // With reader already collapsed, collapsing ai must keep reader collapsed.
  const afterAi = collapsePaneLayout(afterReader, { reader: true, ai: false, notes: false }, 'ai')
  assert.ok(afterAi)
  assert.equal(afterAi[0], PANE_COLLAPSED_SIZE)
  assert.equal(afterAi[1], PANE_COLLAPSED_SIZE)
  assert.equal(afterAi[2], 95.2)
  assert.equal(sum(afterAi), 100)

  // With notes collapsed, collapsing ai must keep notes collapsed.
  const afterAiNotesClosed = collapsePaneLayout([50, 47.6, PANE_COLLAPSED_SIZE], { reader: false, ai: false, notes: true }, 'ai')
  assert.ok(afterAiNotesClosed)
  assert.equal(afterAiNotesClosed[2], PANE_COLLAPSED_SIZE)
  assert.equal(afterAiNotesClosed[1], PANE_COLLAPSED_SIZE)
  assert.equal(afterAiNotesClosed[0], 95.2)

  // With ai collapsed, collapsing notes must keep ai collapsed.
  const afterNotesAiClosed = collapsePaneLayout([60, PANE_COLLAPSED_SIZE, 37.6], { reader: false, ai: true, notes: false }, 'notes')
  assert.ok(afterNotesAiClosed)
  assert.equal(afterNotesAiClosed[1], PANE_COLLAPSED_SIZE)
  assert.equal(afterNotesAiClosed[2], PANE_COLLAPSED_SIZE)
  assert.equal(afterNotesAiClosed[0], 95.2)
})

test('collapsing the last expanded pane is blocked', () => {
  assert.equal(
    collapsePaneLayout([PANE_COLLAPSED_SIZE, 95.2, PANE_COLLAPSED_SIZE], { reader: true, ai: false, notes: true }, 'ai'),
    null
  )
})

test('expanding a collapsed pane never expands another collapsed sibling', () => {
  const next = expandPaneLayout(
    [PANE_COLLAPSED_SIZE, PANE_COLLAPSED_SIZE, 95.2],
    { reader: true, ai: true, notes: false },
    PANE_DEFAULT_SIZES,
    'reader'
  )
  assert.ok(next)
  assert.equal(next[1], PANE_COLLAPSED_SIZE)
  assert.ok(next[0] >= PANE_MIN_SIZE)
  assert.ok(next[2] >= PANE_MIN_SIZE)
  assert.equal(sum(next), 100)
})

test('movePaneOrder supports all 6 left-to-right arrangements and validates persisted orders', () => {
  assert.deepEqual(movePaneOrder(PANE_ORDER_DEFAULT, 'notes', 0), ['notes', 'reader', 'ai'])
  assert.deepEqual(movePaneOrder(PANE_ORDER_DEFAULT, 'notes', 1), ['reader', 'notes', 'ai'])
  assert.deepEqual(movePaneOrder(PANE_ORDER_DEFAULT, 'reader', 2), ['ai', 'notes', 'reader'])
  assert.deepEqual(movePaneOrder(PANE_ORDER_DEFAULT, 'ai', 0), ['ai', 'reader', 'notes'])
  assert.deepEqual(movePaneOrder(PANE_ORDER_DEFAULT, 'ai', 2), ['reader', 'notes', 'ai'])
  assert.deepEqual(movePaneOrder(['notes', 'reader', 'ai'], 'reader', 2), ['notes', 'ai', 'reader'])
  assert.deepEqual(movePaneOrder(PANE_ORDER_DEFAULT, 'ai', 1), ['reader', 'ai', 'notes'])

  assert.equal(isValidPaneOrder(['notes', 'ai', 'reader']), true)
  assert.equal(isValidPaneOrder(['notes', 'notes', 'reader']), false)
  assert.equal(isValidPaneOrder(['notes', 'reader']), false)
  assert.equal(isValidPaneOrder('reader,ai,notes'), false)
})

test('collapsePaneLayout and expandPaneLayout honor reordered pane arrays', () => {
  const order = ['notes', 'reader', 'ai']
  const afterNotes = collapsePaneLayout([26, 46, 28], { reader: false, ai: false, notes: false }, 'notes', order)
  assert.ok(afterNotes)
  assert.equal(afterNotes[0], PANE_COLLAPSED_SIZE)
  assert.ok(afterNotes[1] > 46 && afterNotes[2] > 28)
  assert.equal(sum(afterNotes), 100)

  const expanded = expandPaneLayout(afterNotes, { reader: false, ai: false, notes: true }, PANE_DEFAULT_SIZES, 'notes', order)
  assert.ok(expanded)
  assert.ok(expanded[0] >= PANE_MIN_SIZE)
  assert.equal(sum(expanded), 100)
})
