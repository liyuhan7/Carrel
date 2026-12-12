import test, { afterEach, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { getIndexRuntime, openSearchResult, textCache, useStore } from './helpers/store.mjs'
import { migratedRefLinkId } from '../src/index/migrate.ts'
import { useNoteUi } from '../src/notes/ui.ts'
import { noteSessions } from '../src/notes/session.ts'
import { noteExcerpt, sourceCount } from '../src/notes/summary.ts'

const state = useStore.getState
const pages = { a: ['目录', '连续函数的性质', '介值定理的证明'], b: ['排序算法'] }
const session = (id, fileId, updatedAt) => ({
  id, title: id, scopeFileIds: [fileId], lastFileId: fileId, courseId: null, createdAt: 1, updatedAt
})
const note = (id, fileId, page) => ({
  id, title: '复习笔记 ' + id, body: '复习内容 ' + id + ' [出处](csref:' + id + '-ref)',
  refs: [{ id: id + '-ref', fileId, page, quote: pages[fileId][page - 1], label: fileId, createdAt: 1 }],
  courseId: null, createdAt: 1, updatedAt: 1
})

async function reload () {
  textCache.clear()
  useNoteUi.getState().showUndo(null)
  useStore.setState({ ...useStore.getInitialState(), notify: () => {} }, true)
  await state().hydrate()
  await getIndexRuntime().sync()
}

beforeEach(async () => {
  // Only the Electron bridge is simulated. Persist a JSON copy so no mutable
  // references can survive the reset and mask a missing snapshot field.
  let saved = JSON.stringify({
    files: Object.entries(pages).map(([id, text]) => ({
      id, name: id + '.pdf', kind: 'pdf', path: '/' + id + '.pdf', hash: 'hash-' + id, pageCount: text.length
    })),
    courses: [{ id: 'math', name: '数学' }],
    notes: [note('n1', 'a', 2), note('n2', 'b', 1)],
    sessions: [session('a-old', 'a', 1), session('a-new', 'a', 2), session('b1', 'b', 3)],
    messages: [
      { id: 'm1', role: 'user', content: '导数有什么意义', fileId: 'a', sessionId: 'a-old', createdAt: 1 },
      { id: 'm2', role: 'assistant', content: '切线斜率', fileId: 'a', sessionId: 'a-old', createdAt: 2, status: 'streaming' }
    ],
    workspace: {
      tabs: ['a', 'b'], activeTab: 'b', activeSessionId: 'b1', readerPanel: 'ann',
      pages: { a: 1, b: 1 }, activeNoteId: 'n1', noteTabs: ['n1', 'n2']
    }
  })
  globalThis.window = { cs: {
    getState: async () => ({ state: JSON.parse(saved), auth: {} }),
    saveState: async (snapshot) => { saved = JSON.stringify(snapshot) },
    getText: async (id) => pages[id],
    missing: async () => ({})
  } }
  await reload()
})

afterEach(async () => {
  useNoteUi.getState().showUndo(null)
  assert.equal(await state().flush(), true)
  delete globalThis.window
})

function assertReading (page, quote) {
  const { view, workspace, focusQuote } = state()
  assert.equal(view, 'workspace')
  assert.deepEqual(workspace.tabs, ['a', 'b'])
  assert.equal(workspace.activeTab, 'a')
  assert.equal(workspace.activeSessionId, 'a-new')
  assert.equal(workspace.readerPanel, 'doc')
  assert.equal(workspace.pages.a, page)
  assert.equal(focusQuote.fileId, 'a')
  assert.equal(focusQuote.page, page)
  assert.equal(focusQuote.quote, quote)
}

async function openHit (text, kind) {
  const hits = await getIndexRuntime().search.search({ text, resourceKinds: [kind] })
  assert.equal(hits.length, 1)
  await openSearchResult(hits[0])
}

test('a note source opens the background tab at the quoted passage', async () => {
  state().setView('notes')
  await state().navigation.navigateToLink(migratedRefLinkId('n1', 'n1-ref'))
  assertReading(2, '连续函数的性质')
})

test('a document search hit reactivates its open tab and focuses the matching words', async () => {
  state().setView('library')
  await openHit('介值定理', 'document')
  assertReading(3, '介值定理')
})

test('a message hit selects its original session even when a more recent one exists', async () => {
  state().setView('home')
  await openHit('切线斜率', 'conversation')
  assert.equal(state().view, 'workspace')
  assert.equal(state().workspace.activeTab, 'a')
  assert.equal(state().workspace.activeSessionId, 'a-old')
  assert.equal(state().messageFocus.messageId, 'm2')
  assert.equal(state().messages.find((message) => message.id === 'm2').status, 'stopped')
  await state().openFile('b')
  assert.equal(state().messageFocus, null)
})

test('an old capture undo preserves typing, then sequential undo removes just the capture and its link', async (t) => {
  const body = () => state().notes.find((item) => item.id === 'n1').body
  const original = body()
  const linkIds = Object.keys(state().links).sort()
  noteSessions.ensure('n1', original, [])
  t.after(() => noteSessions.drop('n1'))
  const resource = await state().ensureResource({ kind: 'document', sourceId: 'a', title: 'a.pdf' })
  await state().insertCapture({
    targetNoteId: 'n1', operationId: 'capture-proof', placement: { kind: 'append' },
    contentMarkdown: '> 介值定理的证明\n\n[来源](csref:NEW)',
    sourceCandidates: [{
      resourceId: resource.id, selected: true, relation: 'quotes',
      selector: { type: 'document-text', page: 3, quote: { exact: '介值定理的证明' } }
    }]
  })
  const inserted = body()
  assert.match(inserted, /介值定理的证明/)
  const edited = inserted + '\n\n自己的理解'
  noteSessions.syncBody('n1', edited)
  state().updateNote('n1', { body: edited })
  assert.equal(await state().undoInsert('capture-proof'), false)
  assert.equal(body(), edited)
  assert.equal(Object.keys(state().links).length, linkIds.length + 1)
  await state().undoNoteEdit('n1')
  assert.equal(body(), inserted)
  await state().undoNoteEdit('n1')
  assert.equal(body(), original)
  assert.deepEqual(Object.keys(state().links).sort(), linkIds)
})

test('rewrite rejects an obsolete selection, then applies a fresh one and undoes it intact', async (t) => {
  const body = () => state().notes.find((item) => item.id === 'n2').body
  const original = body()
  noteSessions.ensure('n2', original, [])
  t.after(() => noteSessions.drop('n2'))
  const rewrite = { noteId: 'n2', sourceBody: original, original: '复习内容', start: 0, end: 4, status: 'done', text: '重点' }
  const edited = '新段\n' + original
  noteSessions.syncBody('n2', edited)
  state().updateNote('n2', { body: edited })
  useStore.setState({ rewrite })
  assert.equal(state().applyRewrite(), false)
  assert.equal(body(), edited)
  assert.equal(state().rewrite.text, '重点')
  useStore.setState({ rewrite: { ...rewrite, sourceBody: edited, start: 3, end: 7 } })
  assert.equal(state().applyRewrite(), true)
  assert.equal(body(), edited.replace('复习内容', '重点'))
  await state().undoNoteEdit('n2')
  assert.equal(body(), edited)
  await state().undoNoteEdit('n2')
  assert.equal(body(), original)
})

test('note summaries hide link IDs and count new and legacy references once', () => {
  const entry = note('n1', 'a', 2)
  entry.body += ' [第二讲](csref:another) [同一处](csref:another)'
  assert.equal(sourceCount(entry), 2)
  assert.equal(noteExcerpt(entry.body), '复习内容 n1 出处 第二讲 同一处')
})

test('a missing source leaves the current document and page intact', async () => {
  const files = state().files.map((file) => file.id === 'a' ? { ...file, missing: true } : file)
  useStore.setState({ files })
  await assert.rejects(state().navigation.navigateToLink(migratedRefLinkId('n1', 'n1-ref')), /不可访问|缺失/)
  await assert.rejects(state().openDocument('a', { page: 2 }), /不可访问/)
  assert.equal(state().workspace.activeTab, 'b')
  assert.equal(state().workspace.pages.a, 1)
})

test('message navigation never focuses another session if the target file cannot open', async () => {
  const [result] = await getIndexRuntime().search.search({ text: '切线斜率', resourceKinds: ['conversation'] })
  const files = state().files.map((file) => file.id === 'a' ? { ...file, missing: true } : file)
  useStore.setState({ files })
  await assert.rejects(openSearchResult(result), /来源会话/)
  assert.equal(state().workspace.activeSessionId, 'b1')
  assert.equal(state().messageFocus, null)
})

test('importDialog without an argument remembers the course before the file picker opens', async () => {
  state().openCourse('math')
  Object.assign(window.cs, {
    pickFiles: async () => {
      state().setView('library')
      return ['/exercise.md']
    },
    probe: async () => ({ name: 'exercise.md', ext: 'md', hash: 'exercise' }),
    readText: async () => '# 练习',
    saveText: async () => {}
  })
  await state().importDialog()
  const imported = state().files.find((file) => file.path === '/exercise.md')
  assert.equal(imported.courseId, 'math')
  assert.equal(state().workspace.activeTab, imported.id)
})

test('two deleted notes survive reload and restore independently with their text and links', async () => {
  const originals = structuredClone(state().notes)
  const links = structuredClone(state().links)
  assert.equal(Object.keys(links).length, 2)
  state().deleteNote('n1')
  state().deleteNote('n2')
  await getIndexRuntime().sync()
  assert.equal(await state().flush(), true)
  await reload()
  assert.deepEqual(state().notes, [])
  assert.deepEqual(state().noteTrash.map((item) => item.id), ['n2', 'n1'])
  assert.equal(useNoteUi.getState().undoBanner, null)

  state().restoreNote('n1')
  assert.deepEqual(state().notes, [originals[0]])
  assert.deepEqual(state().noteTrash.map((item) => item.id), ['n2'])
  state().restoreNote('n2')
  assert.equal(state().workspace.activeNoteId, 'n2')
  assert.equal(await state().flush(), true)
  await reload()
  assert.deepEqual(state().noteTrash, [])
  assert.deepEqual(state().notes, [originals[1], originals[0]])
  assert.deepEqual(state().links, links)
  await state().navigation.navigateToLink(migratedRefLinkId('n1', 'n1-ref'))
  assertReading(2, '连续函数的性质')
})
