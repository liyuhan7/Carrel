// Run after npm run build with node test/interrupted.electron.cjs.
// Only the production renderer and close guard are real. Storage and AI stay in memory.
if (!require('./electronProfile.cjs')(__filename)) return
const assert = require('node:assert/strict')
const path = require('node:path')
const { app, BrowserWindow, ipcMain, session } = require('electron')
const { installCloseGuard } = require('../electron/closeGuard.cjs')
const root = path.resolve(__dirname, '..')
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
async function until (check, label) {
  for (let attempt = 0; attempt < 120; attempt++) {
    if (await check()) return
    await wait(50)
  }
  throw Error('Timed out: ' + label)
}

app.disableHardwareAcceleration()
app.on('window-all-closed', () => {}) // Assert the final save before exiting.
app.whenReady().then(async () => {
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['https://*/*', 'http://*/*'] }, (_, cb) => cb({ cancel: true }))
  const win = new BrowserWindow({ show: false, width: 1300, height: 800, webPreferences: {
    preload: path.join(root, 'electron/preload.cjs'), sandbox: true, backgroundThrottling: false
  } })
  const wc = win.webContents
  await win.loadURL('data:text/html,<p>Reading notes</p>')
  const pdf = await wc.printToPDF({})
  const now = Date.now()
  const file = { id: 'file00001', name: '课件.pdf', path: path.join(app.getPath('userData'), '课件.pdf'),
    kind: 'pdf', ext: 'pdf', pageCount: 1, size: pdf.length, mtime: now, hash: 'v1', courseId: null,
    addedAt: now, lastOpenedAt: now, favorite: false }
  const thread = { id: 'session1', title: '课堂提问', courseId: null, scopeFileIds: [file.id],
    lastFileId: file.id, createdAt: now, updatedAt: now }
  const turn = { sessionId: thread.id, fileId: file.id, page: 1, createdAt: now }
  const question = { ...turn, id: 'q', role: 'user', content: '回答这个问题' }
  const regionDraft = { kind: 'region', resourceId: 'doc', revision: file.hash, previewImageId: 'first.jpg',
    selector: { type: 'document-region', page: 1, geometry: { type: 'rect', rect: [.05, .05, .6, .2] } } }
  const modelId = 'test-vision'
  const auth = { deepseek: { hasKey: true } }
  let saved = {
    files: [file], courses: [], notes: [], sessions: [thread],
    messages: [question, { ...turn, id: 'answer', role: 'assistant', questionMessageId: question.id,
      status: 'streaming', content: '', withImage: true, evidence: { region: true, regionDraft, hash: file.hash } }],
    workspace: { tabs: [file.id], activeTab: file.id, pages: { [file.id]: 1 }, activeSessionId: thread.id },
    connections: [{ id: 'deepseek', presetId: 'deepseek', authMethod: 'api-key', enabledModelIds: [modelId],
      models: [{ modelId, input: ['text', 'image'] }] }],
    activeModel: { connectionId: 'deepseek', modelId }
  }
  const requests = []
  const running = new Set()
  let writes = 0
  let nativeDialogs = 0
  for (const [channel, handle] of Object.entries({
    'app:state': () => ({ state: saved, auth, version: '1' }),
    'app:save': (_, state) => { saved = state; writes++; return true },
    'auth:state': () => auth, 'catalog:get': () => null, 'models:list': () => ({ ok: false }),
    'files:exists': () => ({}), 'files:getText': () => ['Reading notes'], 'files:readBytes': () => pdf,
    'files:probe': () => file, 'notes:saveImage': () => ({ assetId: 'retry.jpg' }),
    'office:converters': () => ({ available: false, engines: [] }),
    'ai:start': (_, reqId, payload) => { requests.push(payload); running.add(reqId); return true },
    'ai:cancel': (_, reqId) => running.delete(reqId)
  })) ipcMain.handle(channel, handle)
  installCloseGuard(win, ipcMain, { showMessageBox: async () => { nativeDialogs++; return { response: 1 } } },
    () => [...running])
  const run = fn => wc.executeJavaScript('(' + fn.toString() + ')()')
  const visible = (selector, text = '') => until(() => wc.executeJavaScript(
    'document.querySelector(' + JSON.stringify(selector) + ')?.textContent.includes(' + JSON.stringify(text) + ')'
  ), selector + ' ' + text)
  await win.loadFile(path.join(root, 'dist/index.html'))
  await visible('.topbar-resume')
  await run(() => document.querySelector('.topbar-resume').click())
  await visible('.msg-assistant .msg-error', '生成已中断')
  await until(() => saved.messages[1].status === 'error', 'persist the interruption')
  assert.deepEqual(saved.messages[1].evidence.regionDraft, regionDraft)
  assert.equal(await run(() => document.querySelector('.msg-thinking') === null), true)
  await visible('.msg-assistant .msg-foot button', '重新尝试')
  await run(() => document.querySelector('.msg-assistant .msg-foot button').click())
  await visible('.composer .ctx-chip', '区域截图')
  assert.equal(await run(() => document.querySelector('.composer textarea').value), question.content)
  assert.equal(requests.length, 0, 'No automatic resend on launch or retry')
  await run(() => document.querySelector('.composer [aria-label="发送"]').click())
  await visible('.composer [aria-label="停止生成"]')
  await until(() => running.size === 1, 'start the confirmed request')
  assert.equal(requests.length, 1)
  const parts = requests[0].messages.at(-1).content
  assert.ok(parts.some(part => part.type === 'text' && part.text.includes(question.content)))
  assert.ok(parts.some(part => part.type === 'image' && part.mediaType === 'image/jpeg' && part.data))
  const [reqId] = running

  const confirm = () => visible('dialog.action-dialog[open] h2', '要中断生成并退出吗？')
  win.close()
  await confirm()
  assert.equal(await run(() => document.activeElement.textContent), '继续等待')
  await run(() => document.activeElement.click())
  await until(() => run(() => !document.querySelector('dialog.action-dialog[open]')), 'cancel close')
  assert.deepEqual([...running], [reqId])
  wc.send('ai:delta', { reqId, delta: '已收到部分回答' })
  await visible('.chat', '已收到部分回答')

  win.close()
  await confirm()
  const beforeClose = writes
  await run(() => {
    const exit = [...document.querySelectorAll('dialog.action-dialog[open] button')].find(b => b.textContent === '中断并退出')
    if (!exit) throw Error('Missing confirm button')
    setTimeout(() => exit.click(), 0)
  })
  await until(() => win.isDestroyed(), 'close after confirmation')
  assert.equal(nativeDialogs, 0)
  assert.ok(writes > beforeClose, 'Flush before closing')
  assert.equal(saved.messages.at(-1).content, '已收到部分回答')
  assert.deepEqual(saved.messages.at(-1).evidence.regionDraft.selector, regionDraft.selector)
  console.log('Interrupted answer, region retry and AI close confirmation passed')
  app.exit(0)
}).catch(error => { console.error(error); app.exit(1) })
