import test, { beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { useStore } from './helpers/store.mjs'
import { draftKey, isSendShortcut } from '../src/courses/conversation.ts'

const state = useStore.getState
const draft = () => state().questionDrafts[draftKey(state().workspace)] ?? ''
const session = (id, file, updatedAt) => ({ id, scopeFileIds: [file], lastFileId: file, updatedAt })

beforeEach(() => {
  globalThis.window = { cs: { startAI: async () => true, getText: async () => ['样例'] } }
  const initial = useStore.getInitialState()
  useStore.setState({
    ...initial,
    view: 'workspace',
    files: ['a', 'b'].map((id) => ({ id, name: id, kind: 'md' })),
    workspace: { ...initial.workspace, tabs: ['a', 'b'], activeTab: 'b', activeSessionId: 'b1' },
    sessions: [session('a1', 'a', 1), session('b1', 'b', 2), session('a2', 'a', 3), { ...session('old', 'a', 4), archivedAt: 5 }],
    ensureFileResource: async () => {},
    notify: () => {}
  }, true)
})

test('Enter sends only outside IME composition and Shift+Enter remains a line break', () => {
  const enter = { key: 'Enter' }
  assert.equal(isSendShortcut(enter), true)
  for (const modifier of [{ isComposing: true }, { keyCode: 229 }, { shiftKey: true }]) {
    assert.equal(isSendShortcut({ ...enter, ...modifier }), false)
  }
})

test('closing the active tab restores only the remaining file’s latest active session', () => {
  state().setSelection({ fileId: 'b', page: 1, text: '选区' })
  state().closeTab('b')
  assert.equal(state().workspace.activeTab, 'a')
  assert.equal(state().workspace.activeSessionId, 'a2')
  assert.equal(state().selection, null)
  state().closeTab('a')
  assert.equal(state().workspace.activeSessionId, null)
  assert.equal(state().view, 'library')
})

test('closing a background tab preserves the active draft session and removal uses the same fallback', async () => {
  state().newSession()
  state().closeTab('a')
  assert.equal(state().workspace.activeSessionId, null)
  await state().openFile('a')
  state().removeFile('a')
  assert.equal(state().workspace.activeSessionId, 'b1')
})

test('a question follows its session across navigation, not another file or a fresh chat', async () => {
  state().setQuestionDraft('问题 B')
  state().setView('notes')
  state().setView('workspace')
  assert.equal(draft(), '问题 B')
  await state().selectSession('a1')
  assert.equal(draft(), '')
  state().setQuestionDraft('问题 A')
  state().newSession()
  assert.equal(draft(), '')
  await state().selectSession('b1')
  assert.equal(draft(), '问题 B')
  await state().selectSession('a1')
  assert.equal(draft(), '问题 A')
})

test('returning to a file resumes its unsent new chat even with existing history', async () => {
  state().newSession()
  state().setQuestionDraft('还没发送')
  await state().openFile('a')
  assert.equal(draft(), '')
  state().closeTab('a')
  assert.equal(state().workspace.activeSessionId, null)
  assert.equal(draft(), '还没发送')
})

test('a missing model, rejected start and asynchronous failure all preserve the question', async () => {
  const model = state().activeModel
  state().setQuestionDraft('  请解释  ')
  useStore.setState({ activeModel: null })
  await state().sendQuestion()
  assert.equal(draft(), '  请解释  ')
  assert.equal(state().messages.length, 0)
  useStore.setState({ activeModel: model })
  state().newSession()
  state().setQuestionDraft('第一问')
  window.cs.startAI = async () => { throw new Error('服务不可用') }
  await state().sendQuestion()
  assert.equal(state().streaming, null)
  assert.equal(draft(), '第一问')
  window.cs.startAI = async () => true
  await state().sendQuestion()
  assert.equal(draft(), '')
  const { reqId } = state().streaming
  state().closeTab('b')
  state().handleAIEvent({ type: 'error', reqId })
  assert.equal(draft(), '')
  await state().openFile('b')
  assert.equal(draft(), '第一问')
})

test('suggestions and late errors never replace a follow-up or dispatch during streaming', async () => {
  state().newSession()
  state().setQuestionDraft('原草稿')
  await state().sendQuestion('建议问题')
  assert.equal(draft(), '原草稿')
  state().handleAIEvent({ type: 'done', reqId: state().streaming.reqId, text: '回答' })
  await state().sendQuestion()
  assert.equal(draft(), '')
  state().setQuestionDraft('追加提问')
  await state().sendQuestion()
  assert.equal(state().messages.length, 4)
  assert.equal(draft(), '追加提问')
  state().handleAIEvent({ type: 'error', reqId: state().streaming.reqId })
  assert.equal(draft(), '追加提问')
})
