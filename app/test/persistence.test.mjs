import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { setImmediate as nextTurn } from 'node:timers/promises'
import { createStateSaver } from '../src/lib/stateSaver.ts'
import { createNoteSessionManager } from '../src/notes/session.ts'
import { installCloseGuard } from '../electron/closeGuard.cjs'
import { activeRequests, cancel, start } from '../electron/ai.cjs'

const require = createRequire(import.meta.url)

function isolatedStore (t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'carrel-state-'))
  const electron = require.resolve('electron')
  const previous = require.cache[electron]
  require.cache[electron] = { exports: { app: { getPath: () => dir } } }
  t.after(() => {
    delete require.cache[require.resolve('../electron/store.cjs')]
    if (previous) require.cache[electron] = previous
    else delete require.cache[electron]
    fs.rmSync(dir, { recursive: true, force: true })
  })
  return {
    ...require('../electron/store.cjs'), dir,
    primary: path.join(dir, 'state.json'), backup: path.join(dir, 'state.json.bak'),
    errors: t.mock.method(console, 'error', () => {})
  }
}

const example = (id) => ({ id, workspace: {}, files: [], notes: [{ id: 'n', title: '', body: String(id), refs: [] }] })

test('purging a file only evicts its own text cache after a successful save', async (t) => {
  const store = isolatedStore(t)
  const original = path.join(store.dir, 'original.md')
  fs.writeFileSync(original, 'original content')
  const file = { id: 'document-1', name: 'original.md', path: original }
  const other = { ...file, id: 'document-2' }
  const active = { ...file, id: 'document-3' }
  const before = { ...example(1), files: [active], fileTrash: [file, other] }
  const after = { ...before, fileTrash: [other] }
  fs.writeFileSync(store.primary, JSON.stringify(before))
  store.loadState()
  for (const entry of [file, other, active]) await store.saveText(entry.id, ['content'])
  const io = require('node:fs/promises')
  const fail = t.mock.method(io, 'rename', async () => { throw new Error('EACCES') })
  await assert.rejects(store.saveState(after, [file.id]), /EACCES/)
  assert.deepEqual(store.loadText(file.id), ['content'])
  fail.mock.restore()
  await store.saveState(after, [file.id, other.id, active.id, '../state', 'missing-id'])
  assert.deepEqual(store.loadState(), after)
  assert.deepEqual(JSON.parse(fs.readFileSync(store.backup, 'utf8')), before)
  assert.equal(store.loadText(file.id), null)
  assert.deepEqual(store.loadText(other.id), ['content'])
  assert.deepEqual(store.loadText(active.id), ['content'])
  assert.equal(fs.readFileSync(original, 'utf8'), 'original content')
})

test('state writes report disk and rename errors while keeping later writes in order', async (t) => {
  const { loadState, saveState, errors } = isolatedStore(t)
  assert.equal(loadState(), null)
  const fs = require('node:fs/promises')
  const writes = []
  t.mock.method(fs, 'writeFile', async (_path, data) => {
    writes.push(JSON.parse(data).id)
    if (writes.length === 1) throw new Error('ENOSPC')
  })
  t.mock.method(fs, 'rename', async () => {
    if (writes.length === 2) throw new Error('EACCES')
    writes.push('renamed')
  })
  const first = saveState(example(1))
  const second = saveState(example(2))
  const third = saveState(example(3))
  await assert.rejects(first, /ENOSPC/)
  await assert.rejects(second, /EACCES/)
  await third
  assert.deepEqual(writes, [1, 2, 3, 'renamed'])
  assert.equal(errors.mock.callCount(), 2)
})

test('a failed read blocks new writes even after a previous valid load', async (t) => {
  const { primary, loadState, saveState } = isolatedStore(t)
  assert.equal(loadState(), null)
  await saveState(example(1))
  assert.deepEqual(loadState(), example(1))
  const read = t.mock.method(fs, 'readFileSync', () => {
    throw Object.assign(new Error('access denied'), { code: 'EACCES' })
  })
  assert.throws(loadState, /access denied/)
  read.mock.restore()
  await assert.rejects(saveState(example(2)), /阻止写入/)
  assert.deepEqual(JSON.parse(fs.readFileSync(primary, 'utf8')), example(1))
  for (const raw of ['{broken', 'null', '{}', '{"workspace":{},"files":[],"notes":null}']) {
    fs.writeFileSync(primary, raw)
    assert.throws(loadState)
    await assert.rejects(saveState(example(3)), /阻止写入/)
    assert.equal(fs.readFileSync(primary, 'utf8'), raw)
  }
})

test('incomplete records cannot be opened, saved over or restored as a backup', async (t) => {
  const { primary, backup, loadState, saveState, restoreBackup } = isolatedStore(t)
  const note = example(1).notes[0]
  for (const invalid of [
    { notes: [{ ...note, refs: undefined }] },
    { notes: [{ ...note, refs: [null] }] },
    { noteTrash: [{ ...note, body: null }] },
    { files: [null] },
    { fileTrash: [{ id: 'f' }] },
    { sessions: [{ id: 's', scopeFileIds: null }] }
  ]) {
    const raw = JSON.stringify({ ...example(1), ...invalid })
    fs.writeFileSync(primary, raw)
    assert.throws(loadState, /格式异常/)
    await assert.rejects(saveState(example(2)), /阻止写入/)
    assert.equal(fs.readFileSync(primary, 'utf8'), raw)
    fs.writeFileSync(primary, '{damaged')
    fs.writeFileSync(backup, raw)
    await assert.rejects(restoreBackup(), /格式异常/)
    assert.equal(fs.readFileSync(primary, 'utf8'), '{damaged')
  }
})

test('recovery uses a validated pre-edit backup, keeps damaged bytes and never replaces a good primary', async (t) => {
  const { dir, primary, backup, loadState, saveState, restoreBackup } = isolatedStore(t)
  fs.writeFileSync(primary, JSON.stringify(example(1)))
  loadState()
  await saveState(example(2))
  await saveState(example(3))
  assert.deepEqual(JSON.parse(fs.readFileSync(backup, 'utf8')), example(1))
  const damaged = Buffer.from([0xff, 0xfe, 0x7b])
  fs.writeFileSync(primary, damaged)
  assert.throws(loadState)
  await restoreBackup()
  const copy = fs.readdirSync(dir).find((name) => name.startsWith('state.damaged-'))
  assert.deepEqual(fs.readFileSync(path.join(dir, copy)), damaged)
  await assert.rejects(restoreBackup(), /可读取/)
  assert.deepEqual(loadState(), example(1))
  await assert.rejects(restoreBackup(), /已打开/)
})

test('missing primary with backup is never treated as a fresh install', async (t) => {
  const { primary, backup, loadState, saveState, restoreBackup } = isolatedStore(t)
  fs.writeFileSync(backup, 'null')
  assert.throws(loadState, /主存档缺失/)
  await assert.rejects(saveState(example(2)), /阻止写入/)
  await assert.rejects(restoreBackup(), /必要数据/)
  assert.equal(fs.existsSync(primary), false)
  fs.writeFileSync(backup, JSON.stringify(example(1)))
  await restoreBackup()
  assert.deepEqual(loadState(), example(1))
})

function setupSaver (t) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const writes = []
  const statuses = []
  const positions = {}
  const sessions = createNoteSessionManager({
    persist: (id, position) => {
      positions[id] = position.selection.from
      saver.persist()
    }
  })
  const saver = createStateSaver({
    write: () => new Promise((resolve, reject) => writes.push({ resolve, reject, positions: { ...positions } })),
    status: (status) => statuses.push(status),
    collectPending: () => sessions.flushPending()
  })
  return { ...saver, writes, statuses, sessions }
}

test('an older success cannot mask a failed autosave and manual retry can recover', async (t) => {
  const { persist, flush, writes, statuses } = setupSaver(t)
  persist()
  t.mock.timers.tick(350)
  persist(true)
  writes[0].resolve()
  await nextTurn()
  assert.deepEqual(statuses, ['saving'])
  t.mock.timers.tick(350)
  writes[1].reject(new Error('ENOSPC'))
  await nextTurn()
  assert.equal(statuses.at(-1), 'error')
  const retry = flush()
  writes[2].resolve()
  assert.equal(await retry, true)
  assert.equal(statuses.at(-1), 'saved')
})

test('close waits for edits and pending positions from all notes, including edits during a save', async (t) => {
  const { sessions, persist, flush, writes, statuses } = setupSaver(t)
  for (const id of ['a', 'b']) {
    sessions.ensure(id, 'hello')
    sessions.setSelection(id, 1, 1)
  }
  persist()
  const closing = flush()
  assert.equal(closing, flush())
  assert.deepEqual(writes[0].positions, { a: 1, b: 1 })
  sessions.setSelection('b', 4, 4)
  writes[0].resolve()
  await nextTurn()
  assert.deepEqual(writes[1].positions, { a: 1, b: 4 })
  assert.ok(!statuses.includes('saved'))
  persist()
  writes[1].resolve()
  await nextTurn()
  writes[2].reject(new Error('ENOSPC'))
  assert.equal(await closing, false)
  assert.equal(statuses.at(-1), 'error')
  t.mock.timers.tick(2000)
  assert.equal(writes.length, 3)
})

function setupWindow (t, running) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const ipc = new EventEmitter()
  const win = new EventEmitter()
  const requests = []
  const prompts = []
  let closed = false
  win.webContents = new EventEmitter()
  win.webContents.send = (channel, id) => requests.push({ channel, id })
  win.isDestroyed = () => closed
  win.close = () => {
    let prevented = false
    win.emit('close', { preventDefault: () => { prevented = true } })
    if (!prevented) {
      closed = true
      win.emit('closed')
    }
  }
  const reply = (id, saved, sender = win.webContents) => ipc.emit('app:flushed', { sender }, id, saved)
  const dialog = {
    showMessageBox: (_, options) => new Promise((resolve) => {
      prompts.push({ options, answer: (response) => resolve({ response }) })
    })
  }
  const settled = installCloseGuard(win, ipc, dialog, running)
  const chooseInterrupt = (id, choice, sender = win.webContents) => ipc.emit('app:interrupt-decision', { sender }, id, choice)
  return { win, reply, requests, prompts, ipc, settled, chooseInterrupt }
}

test('all running model requests count until stopped or finished', async () => {
  const demo = { route: { protocol: 'demo' }, demoText: '生成中'.repeat(10) }
  const first = start('a', demo, null, () => {})
  const second = start('b', demo, null, () => {})
  assert.deepEqual(activeRequests(), ['a', 'b'])
  cancel('a')
  assert.deepEqual(activeRequests(), ['b'])
  await Promise.all([first, second])
  assert.deepEqual(activeRequests(), [])
})

test('generation prompt waits without a timer, cancels safely and only closes after a successful save', (t) => {
  const { win, reply, requests, prompts, ipc, chooseInterrupt } = setupWindow(t, () => ['chat'])
  win.close()
  win.close()
  t.mock.timers.tick(60000)
  chooseInterrupt(1, 'exit', {})
  chooseInterrupt(1, 'invalid')
  chooseInterrupt(1, 'cancel')
  chooseInterrupt(1, 'exit')
  assert.deepEqual(requests, [{ channel: 'app:confirm-interrupt', id: 1 }])
  assert.equal(prompts.length, 0)
  assert.equal(win.isDestroyed(), false)
  win.close()
  chooseInterrupt(1, 'exit')
  assert.deepEqual(requests.at(-1), { channel: 'app:confirm-interrupt', id: 2 })
  chooseInterrupt(2, 'exit')
  assert.deepEqual(requests.at(-1), { channel: 'app:flush', id: 3 })
  reply(3, false)
  ipc.emit('app:save-decision', { sender: win.webContents }, 3, 'cancel')
  win.close()
  assert.deepEqual(requests.at(-1), { channel: 'app:confirm-interrupt', id: 4 })
  chooseInterrupt(4, 'exit')
  assert.equal(win.isDestroyed(), false)
  reply(5, true)
  assert.equal(win.isDestroyed(), true)
  assert.equal(ipc.listenerCount('app:interrupt-decision'), 0)
})

test('finishing the last request dismisses the prompt without unexpectedly quitting', (t) => {
  const running = ['chat', 'studio']
  const { win, reply, requests, settled, chooseInterrupt } = setupWindow(t, () => running)
  win.close()
  running.pop()
  settled()
  assert.equal(requests.length, 1)
  running.pop()
  settled()
  chooseInterrupt(1, 'exit')
  assert.deepEqual(requests.at(-1), { channel: 'app:confirm-interrupt', id: null })
  assert.equal(win.isDestroyed(), false)
  win.close()
  reply(2, true)
  assert.equal(win.isDestroyed(), true)
})

test('recheck new requests during save and never rely on a lost generation prompt', (t) => {
  const running = []
  const { win, reply, requests, chooseInterrupt } = setupWindow(t, () => running)
  win.close()
  running.push('rewrite')
  reply(1, true)
  assert.deepEqual(requests.at(-1), { channel: 'app:confirm-interrupt', id: 2 })
  win.webContents.emit('did-start-loading')
  chooseInterrupt(2, 'exit')
  assert.deepEqual(requests.at(-1), { channel: 'app:confirm-interrupt', id: null })
  win.close()
  chooseInterrupt(3, 'exit')
  running.push('chat')
  reply(4, true)
  assert.deepEqual(requests.at(-1), { channel: 'app:confirm-interrupt', id: 5 })
  assert.equal(win.isDestroyed(), false)
})

test('slow save skips the old 400 ms forced exit and accepts only the matching acknowledgement', (t) => {
  const { win, reply, requests, prompts, ipc } = setupWindow(t)
  reply(1, true)
  win.close()
  win.close()
  t.mock.timers.tick(1500)
  assert.deepEqual(requests, [{ channel: 'app:flush', id: 1 }])
  reply(1, true, {})
  reply(99, true)
  assert.equal(win.isDestroyed(), false)
  reply(1, true)
  assert.equal(win.isDestroyed(), true)
  assert.equal(ipc.listenerCount('app:flushed'), 0)
  t.mock.timers.tick(60000)
  assert.equal(prompts.length, 0)
})

test('failure offers retry or return to editing and ignores stale success on retry', async (t) => {
  const { win, reply, requests, prompts, ipc } = setupWindow(t)
  const choose = (id, choice, sender = win.webContents) => ipc.emit('app:save-decision', { sender }, id, choice)
  win.close()
  reply(1, false)
  win.close()
  assert.equal(prompts.length, 0)
  assert.deepEqual(requests, [{ channel: 'app:flush', id: 1 }, { channel: 'app:save-failed', id: 1 }])
  choose(1, 'discard', {})
  choose(0, 'discard')
  choose(1, 'cancel')
  await nextTurn()
  choose(1, 'discard')
  reply(1, true)
  assert.equal(win.isDestroyed(), false)
  win.close()
  reply(2, false)
  choose(2, 'retry')
  choose(2, 'discard')
  await nextTurn()
  assert.deepEqual(requests.at(-1), { channel: 'app:flush', id: 3 })
  reply(2, true)
  assert.equal(win.isDestroyed(), false)
  reply(3, true)
  assert.equal(win.isDestroyed(), true)
  assert.equal(ipc.listenerCount('app:save-decision'), 0)
})

test('only the matching explicit discard can bypass a failed save', (t) => {
  const { win, reply, ipc } = setupWindow(t)
  win.close()
  reply(1, false)
  ipc.emit('app:save-decision', { sender: win.webContents }, 1, 'unknown')
  assert.equal(win.isDestroyed(), false)
  ipc.emit('app:save-decision', { sender: win.webContents }, 1, 'discard')
  assert.equal(win.isDestroyed(), true)
})

test('a stalled or lost save dialog falls back once and invalidates the previous choice', async (t) => {
  const { win, reply, ipc, prompts, requests } = setupWindow(t)
  win.close()
  reply(1, false)
  win.emit('unresponsive')
  win.webContents.emit('render-process-gone')
  assert.deepEqual(requests.at(-1), { channel: 'app:save-failed', id: null })
  assert.equal(prompts.length, 1)
  ipc.emit('app:save-decision', { sender: win.webContents }, 1, 'discard')
  assert.equal(win.isDestroyed(), false)
  prompts[0].answer(1)
  await nextTurn()
  win.close()
  reply(2, false)
  win.webContents.emit('render-process-gone')
  assert.equal(prompts.length, 2)
  prompts[1].answer(0)
  await nextTurn()
  reply(3, true)
  assert.equal(win.isDestroyed(), true)
})

test('timeout never forces exit and discarding changes requires an explicit choice', async (t) => {
  const { win, reply, prompts } = setupWindow(t)
  win.close()
  t.mock.timers.tick(60000)
  reply(1, true)
  assert.equal(win.isDestroyed(), false)
  assert.match(prompts[0].options.message, /尚未收到/)
  assert.equal(prompts[0].options.buttons[2], '不保存并退出')
  prompts[0].answer(2)
  await nextTurn()
  assert.equal(win.isDestroyed(), true)
})

test('probe caches large file hashes across identical stats and invalidates on modification', async (t) => {
  const { probe, dir } = isolatedStore(t)
  const target = path.join(dir, 'deck.pdf')
  fs.writeFileSync(target, Buffer.alloc(70 * 1024, 1))
  const first = await probe(target)
  const second = await probe(target)
  assert.equal(second.hash, first.hash)

  fs.writeFileSync(target, Buffer.alloc(72 * 1024, 2))
  const modified = await probe(target)
  assert.notEqual(modified.hash, first.hash)
})
