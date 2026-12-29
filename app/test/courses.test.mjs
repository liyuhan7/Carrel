import test from 'node:test'
import assert from 'node:assert/strict'
import { migrateCourseState } from '../src/courses/migrate.ts'
import { courseForImport } from '../src/courses/import.ts'
import { restoreTrashedFile, trashFile } from '../src/courses/fileTrash.ts'
import { planResourceSync } from '../src/index/resources.ts'
import { closeDocumentTab, questionBlockReason, sessionForFile } from '../src/courses/documentTabs.ts'
import { clearSentDraft, currentDraft, editDraft } from '../src/courses/questionDrafts.ts'
import { homeCourseCards } from '../src/courses/homeCourses.ts'
import { SESSION_TITLE_MAX_LENGTH, normalizeSessionTitle } from '../src/courses/sessionTitle.ts'
import { compareFileNames, displayFileName, stripFileTermSuffix } from '../src/lib/format.ts'

test('home shows every active course in shelf order and counts only its current content', () => {
  const active = Array.from({ length: 7 }, (_, i) => ({ id: 'c' + i }))
  const archived = { id: 'old', archivedAt: 1 }
  const courses = [active[0], archived, ...active.slice(1)]
  const cards = homeCourseCards(courses,
    [{ courseId: 'c6' }, { courseId: 'old' }, { courseId: null }],
    [{ courseId: 'c0', archivedAt: 3 }, { courseId: 'c6' }, { courseId: 'c6' }],
    [{ courseId: 'c0' }, { courseId: 'unknown' }, {}])
  assert.deepEqual(cards.map(card => card.course), active)
  assert.deepEqual(cards[0], { course: active[0], files: 0, sessions: 0, notes: 1 })
  assert.deepEqual(cards[6], { course: active[6], files: 1, sessions: 2, notes: 0 })
  assert.deepEqual(homeCourseCards([archived], [], [], []), [])
})

test('only a deliberately new session or a matching active session can send a question', () => {
  const session = { id: 's', scopeFileIds: ['b'] }
  assert.equal(questionBlockReason(null, undefined, 'a'), null)
  assert.equal(questionBlockReason('s', session, 'b'), null)
  assert.match(questionBlockReason('s', session, 'a'), /关联资料/)
  assert.match(questionBlockReason('s', undefined, 'a'), /新建会话/)
  assert.match(questionBlockReason('s', { ...session, archivedAt: 1 }, 'b'), /归档/)
})

const workspace = {
  tabs: [],
  activeTab: null,
  pages: {},
  zoom: 1,
  activeNoteId: null,
  contextScope: 'selection',
  readerPanel: 'doc',
  attachPageImage: false,
  activeSessionId: null
}

const file = (id, name) => ({
  id,
  name,
  path: `/tmp/${name}`,
  kind: 'pdf',
  ext: 'pdf',
  size: 1,
  mtime: 1,
  hash: `h-${id}`,
  addedAt: 1,
  lastOpenedAt: 1,
  pageCount: 1,
  favorite: false
})

const message = (id, fileId, createdAt) => ({ id, role: 'user', content: id, createdAt, fileId })

test('file recovery keeps annotation targets and restores only automatically archived sessions', () => {
  const a = file('a', 'a.pdf')
  const b = file('b', 'b.pdf')
  let state = {
    files: [a, b], fileTrash: [], notes: [], messages: [], resources: {},
    sessions: [
      { id: 'both', scopeFileIds: ['a', 'b'] },
      { id: 'manual', scopeFileIds: ['a'], archivedAt: 2 },
      { id: 'second', scopeFileIds: ['b'] }
    ],
    workspace: { ...workspace, tabs: ['a', 'b'], activeTab: 'a', activeSessionId: 'both' }
  }
  const first = planResourceSync(state)
  const resourceId = first.bySource.document.get('a')
  state.resources = first.resources
  state.annotations = [{ id: 'highlight', resourceId }]
  state = { ...state, ...trashFile(state, a, {}, 10) }
  assert.equal(state.workspace.activeTab, 'b')
  assert.equal(state.workspace.activeSessionId, 'second')
  assert.equal(state.sessions[0].archivedAt, 10)
  assert.equal(state.sessions[1].archivedAt, 2)
  state.resources = planResourceSync(state).resources
  assert.equal(state.resources[resourceId].availability, 'deleted')
  state = { ...state, ...trashFile(state, b, {}, 11) }
  state = JSON.parse(JSON.stringify(state))
  state = { ...state, ...restoreTrashedFile(state, 'a') }
  assert.equal(state.sessions[0].archivedAt, 10)
  assert.deepEqual(state.files[0], { ...a, missing: false })
  assert.equal(restoreTrashedFile(state, 'a'), null)
  state = { ...state, ...restoreTrashedFile(state, 'b') }
  assert.equal(state.sessions[0].archivedAt, undefined)
  assert.equal(state.sessions[1].archivedAt, 2)
  assert.equal(state.sessions[2].archivedAt, undefined)
  assert.deepEqual(state.fileTrash, [])
  const recovered = planResourceSync(state)
  assert.equal(recovered.bySource.document.get('a'), state.annotations[0].resourceId)
  assert.equal(recovered.resources[resourceId].availability, 'available')
})

test('restoring a trashed file never replaces another item at the same path', () => {
  const old = file('old', 'a.pdf')
  const current = file('new', 'a.pdf')
  const state = { files: [current], fileTrash: [old], sessions: [], workspace }
  assert.equal(restoreTrashedFile(state, 'old'), null)
  assert.deepEqual(state.files, [current])
  assert.deepEqual(state.fileTrash, [old])
})

test('Ctrl+O and drop follow the displayed course, including the default overview', () => {
  const courses = [{ id: 'algorithms' }, { id: 'history' }]
  assert.equal(courseForImport({ view: 'course', courseId: 'algorithms', courses }), 'algorithms')
  assert.equal(courseForImport({ view: 'course', courseId: null, courses }), null)
  assert.equal(courseForImport({ view: 'courses', courseId: null, courses }), 'algorithms')
  assert.equal(courseForImport({ view: 'courses', courseId: 'history', courses }), 'history')
  assert.equal(courseForImport({ view: 'courses', courseId: 'deleted', courses: [] }), null)
  for (const view of ['home', 'library', 'workspace', 'notes']) {
    assert.equal(courseForImport({ view, courseId: 'previous', courses }), null)
  }
})

test('question drafts are separate by document and session, including shared and new chats', () => {
  const a = { activeTab: 'A', activeSessionId: 'shared' }
  const b = { activeTab: 'B', activeSessionId: 'shared' }
  const fresh = { activeTab: 'B', activeSessionId: null }
  const question = '为什么完全背包允许重复选择同一件物品？'
  let drafts = editDraft({}, b, question)
  assert.equal(currentDraft(drafts, a), undefined)
  assert.equal(currentDraft(drafts, fresh), undefined)
  drafts = editDraft(drafts, a, '第一行\n第二行')
  drafts = editDraft(drafts, fresh, '另一个问题')
  assert.equal(currentDraft(drafts, b).text, question)
  assert.equal(currentDraft(drafts, a).text, '第一行\n第二行')
  assert.equal(currentDraft(drafts, fresh).text, '另一个问题')
  assert.equal(currentDraft(drafts, workspace), undefined)
  drafts = editDraft(drafts, fresh, '')
  assert.equal(currentDraft(drafts, fresh), undefined)
  assert.equal(currentDraft(drafts, b).text, question)
})

test('returning to a document resumes the draft even before the first question is sent', () => {
  const sessions = [
    { id: 'older', scopeFileIds: ['B'], updatedAt: 1 },
    { id: 'recent', scopeFileIds: ['B'], updatedAt: 2 }
  ]
  const fresh = { activeTab: 'B', activeSessionId: null }
  const current = { ...workspace, tabs: ['B', 'A'], activeTab: 'A', activeSessionId: 'a' }
  let drafts = editDraft({}, { ...fresh, activeSessionId: 'older' }, '草稿')
  assert.equal(sessionForFile(sessions, 'a', 'B', drafts), 'older')
  assert.equal(sessionForFile(sessions.slice(1), 'a', 'B', drafts), 'recent')
  drafts = editDraft(drafts, fresh, '新提问')
  assert.equal(sessionForFile(sessions, 'a', 'B', drafts), null)
  assert.equal(closeDocumentTab(current, sessions, 'A', drafts).activeSessionId, null)
  assert.equal(sessionForFile(sessions, 'recent', 'B', drafts), 'recent')
})

test('late send acknowledgement cannot clear a later edit or a different conversation', () => {
  const first = { activeTab: 'A', activeSessionId: 'first' }
  const other = { activeTab: 'A', activeSessionId: 'other' }
  const original = editDraft({}, first, '你好')
  const sent = currentDraft(original, first)
  const drafts = editDraft(original, other, '另一个草稿')
  const retyped = editDraft(editDraft(drafts, first, ''), first, '你好')
  assert.equal(clearSentDraft(retyped, sent), retyped)
  const cleared = clearSentDraft(drafts, sent)
  assert.equal(currentDraft(cleared, first), undefined)
  assert.equal(currentDraft(cleared, other).text, '另一个草稿')
})

test('closing the active document restores the same conversation as opening the next tab', () => {
  const sessions = [
    { id: 'a', scopeFileIds: ['A'], updatedAt: 8 },
    { id: 'old', scopeFileIds: ['B'], updatedAt: 1 },
    { id: 'recent', scopeFileIds: ['B'], updatedAt: 2 },
    { id: 'hidden', scopeFileIds: ['B'], updatedAt: 3, archivedAt: 4 }
  ]
  const current = { ...workspace, tabs: ['A', 'B'], activeTab: 'A', activeSessionId: 'a' }
  const next = closeDocumentTab(current, sessions, 'A')
  assert.equal(next.activeTab, 'B')
  assert.equal(next.activeSessionId, 'recent')
  assert.equal(next.activeSessionId, sessionForFile(sessions, 'a', 'B'))
  assert.equal(closeDocumentTab(next, sessions, 'B').activeSessionId, null)
  assert.equal(closeDocumentTab(current, [sessions[0]], 'A').activeSessionId, null)
  assert.equal(closeDocumentTab(current, sessions, 'B').activeSessionId, 'a')
  assert.equal(closeDocumentTab({ ...current, activeSessionId: null }, sessions, 'B').activeSessionId, null)
})

test('closing a tab keeps a shared conversation when it covers the remaining file', () => {
  const sessions = [
    { id: 'newer', scopeFileIds: ['B'], updatedAt: 2 },
    { id: 'shared', scopeFileIds: ['A', 'B'], updatedAt: 1 }
  ]
  const current = { ...workspace, tabs: ['B', 'A'], activeTab: 'A', activeSessionId: 'shared' }
  assert.equal(closeDocumentTab(current, sessions, 'A').activeSessionId, 'shared')
})

test('legacy messages group into one session per document', () => {
  const out = migrateCourseState({
    files: [file('f1', 'A.pdf'), file('f2', 'B.pdf')],
    notes: [{ id: 'n1', title: 'N', body: '', refs: [], createdAt: 1, updatedAt: 1 }],
    messages: [
      message('m1', 'f1', 10),
      message('m2', 'f2', 20),
      message('m3', 'f1', 30),
      message('m4', undefined, 40)
    ],
    workspace
  })

  assert.equal(out.courses.length, 0)
  assert.equal(out.sessions.length, 3)

  const first = out.sessions.find((session) => session.scopeFileIds[0] === 'f1')
  assert.equal(first.title, '历史对话 · A.pdf')
  assert.equal(first.lastFileId, 'f1')
  assert.equal(out.messages.filter((item) => item.sessionId === first.id).length, 2)
  assert.equal(out.messages.find((item) => item.id === 'm3').sessionId, first.id)

  const orphan = out.sessions.find((session) => session.scopeFileIds.length === 0)
  assert.equal(orphan.lastFileId, null)
  assert.equal(out.messages.find((item) => item.id === 'm4').sessionId, orphan.id)

  assert.ok(out.files.every((item) => item.courseId === null))
  assert.equal(out.notes[0].courseId, null)
  assert.equal(out.workspace.activeSessionId, null)
})

test('messages without a session are attached even when courses already exist', () => {
  const out = migrateCourseState({
    files: [file('f1', 'A.pdf')],
    notes: [],
    messages: [message('m1', 'f1', 1)],
    workspace,
    courses: [],
    sessions: []
  })
  assert.equal(out.sessions.length, 1)
  assert.equal(out.messages[0].sessionId, out.sessions[0].id)
})

test('migration leaves an already migrated state alone', () => {
  const first = migrateCourseState({ files: [file('f1', 'A.pdf')], notes: [], messages: [message('m1', 'f1', 1)], workspace })
  const again = migrateCourseState({
    files: first.files,
    notes: first.notes,
    messages: first.messages,
    workspace: first.workspace,
    courses: first.courses,
    sessions: first.sessions
  })
  assert.equal(again.sessions.length, first.sessions.length)
  assert.equal(again.sessions[0].id, first.sessions[0].id)
  assert.deepEqual(again.messages.map((item) => item.sessionId), first.messages.map((item) => item.sessionId))
})

test('normalizeSessionTitle trims, collapses whitespace, and caps length', () => {
  assert.equal(normalizeSessionTitle('   '), '')
  assert.equal(normalizeSessionTitle('  期中\n  复习\t提纲  '), '期中 复习 提纲')
  const long = '测'.repeat(SESSION_TITLE_MAX_LENGTH + 15)
  assert.equal(normalizeSessionTitle(long).length, SESSION_TITLE_MAX_LENGTH)
})

test('stripFileTermSuffix strips trailing academic term suffixes while preserving base names', () => {
  assert.equal(stripFileTermSuffix(displayFileName('2-云计算架构-2026秋.pdf')), '2-云计算架构')
  assert.equal(stripFileTermSuffix(displayFileName('1-导论_2025-2026春季学期.pptx')), '1-导论')
  assert.equal(stripFileTermSuffix(displayFileName('HCI课件（2026春）.pdf')), 'HCI课件')
  assert.equal(stripFileTermSuffix(displayFileName('Lecture 01 - 2026 Fall.pdf')), 'Lecture 01')
  assert.equal(stripFileTermSuffix(displayFileName('2026秋.pdf')), '2026秋')
  assert.equal(stripFileTermSuffix(displayFileName('ISO2024规范.pdf')), 'ISO2024规范')
})

test('compareFileNames sorts numbered chapters naturally before lexicographic ties', () => {
  const names = ['10-OpenStack.pdf', '2-云计算架构.pdf', '0-课程导入.pdf', '9-云数据中心.pdf', '1-云计算概念.pdf', '4-分布式计算.pdf', '复习.pdf']
  assert.deepEqual([...names].sort(compareFileNames), [
    '0-课程导入.pdf',
    '1-云计算概念.pdf',
    '2-云计算架构.pdf',
    '4-分布式计算.pdf',
    '9-云数据中心.pdf',
    '10-OpenStack.pdf',
    '复习.pdf'
  ])
})
