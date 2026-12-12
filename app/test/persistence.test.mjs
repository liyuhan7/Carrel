import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { createRequire } from 'node:module'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createPersistence } from '../src/lib/persistence.ts'
import { createNoteSessionManager } from '../src/notes/session.ts'
import { guardClose } from '../electron/closeGuard.cjs'

test('a rejected atomic write reaches the caller, then the next queued snapshot can load', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'carrel-save-test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const require = createRequire(import.meta.url)
  const electron = require.resolve('electron')
  const previous = require.cache[electron]
  let profile = path.join(dir, 'missing')
  require.cache[electron] = { loaded: true, exports: { app: { getPath: () => profile }, safeStorage: {} } }
  const store = require('../electron/store.cjs')
  if (previous) require.cache[electron] = previous
  else delete require.cache[electron]
  const logger = t.mock.method(console, 'error')
  const state = { workspace: {}, notes: [{ body: '最后输入的文字' }] }
  await assert.rejects(store.saveState(state), { code: 'ENOENT' })
  assert.equal(logger.mock.callCount(), 0)
  logger.mock.restore()
  profile = dir
  assert.equal(store.loadState(), null)
  await store.saveState(state)
  assert.deepEqual(store.loadState(), state)

  const file = path.join(dir, 'state.json')
  await writeFile(file, '{"workspace":')
  assert.throws(() => store.loadState(), SyntaxError)
  assert.equal(await readFile(file, 'utf8'), '{"workspace":')
})

test('edits during a slow save are included before the flush resolves', async () => {
  const writes = []
  const statuses = []
  const first = Promise.withResolvers()
  const last = Promise.withResolvers()
  const save = createPersistence(() => {
    writes.push(writes.length + 1)
    return writes.length === 1 ? first.promise : last.promise
  }, (status) => statuses.push(status))
  save.schedule()
  const done = save.flush()
  await Promise.resolve()
  save.schedule(true)
  assert.equal(save.flush(), done)
  first.resolve()
  await Promise.resolve()
  assert.deepEqual(writes, [1, 2])
  assert.deepEqual(statuses, ['saving'])
  last.resolve()
  assert.equal(await done, true)
  assert.deepEqual(statuses, ['saving', 'saved'])
})

test('a failed save stays visible until retry succeeds, including quiet saves', async () => {
  const statuses = []
  let broken = true
  const save = createPersistence(async () => {
    if (broken) throw new Error('disk full')
  }, (status) => statuses.push(status))
  save.schedule(true)
  assert.equal(await save.flush(), false)
  save.schedule()
  assert.deepEqual(statuses, ['error'])
  broken = false
  assert.equal(await save.flush(), true)
  assert.deepEqual(statuses, ['error', 'saved'])
})

test('flushPending drains selection changes without duplicating previous writes', () => {
  const saved = []
  const manager = createNoteSessionManager({ persist: (id, pos) => saved.push([id, pos.selection.from]) })
  for (const id of ['a', 'b']) {
    manager.ensure(id, '第一段')
    manager.setSelection(id, 2, 2)
  }
  manager.flushPending()
  manager.flushPending()
  assert.deepEqual(saved, [['a', 2], ['b', 2]])
})

function setupGuard (choice = 0) {
  const win = new EventEmitter()
  const ipc = new EventEmitter()
  const requests = []
  const prompts = []
  win.webContents = { send: (name, id) => requests.push(id), isCrashed: () => false }
  win.close = () => {
    let prevented = false
    win.emit('close', { preventDefault: () => { prevented = true } })
    if (!prevented) {
      win.closed = true
      win.emit('closed')
    }
  }
  guardClose(win, ipc, { showMessageBoxSync: (_win, options) => {
    prompts.push(options)
    return choice
  } })
  const respond = (id, ok) => ipc.emit('app:flushed', { sender: win.webContents }, id, ok)
  return { win, ipc, requests, prompts, respond }
}

test('closing waits for success, deduplicates repeated close and rejects stale acknowledgements', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { win, ipc, requests, prompts, respond } = setupGuard()
  win.close()
  win.close()
  t.mock.timers.tick(500)
  assert.deepEqual(requests, [1])
  assert.ok(!win.closed)
  respond(1, false)
  assert.equal(prompts[0].cancelId, 0)
  assert.ok(!win.closed)
  win.close()
  respond(1, true)
  assert.ok(!win.closed)
  respond(2, true)
  assert.equal(win.closed, true)
  assert.equal(ipc.listenerCount('app:flushed'), 0)
})

test('timeout keeps the window open by default and discard requires an explicit choice', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { win, prompts, respond } = setupGuard()
  win.close()
  t.mock.timers.tick(15000)
  respond(1, true)
  assert.ok(!win.closed)
  assert.equal(prompts[0].defaultId, 0)
  const discard = setupGuard(1)
  discard.win.close()
  discard.respond(1, false)
  assert.equal(discard.win.closed, true)
})
