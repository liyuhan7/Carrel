// Run after npm run build with node test/navigation.electron.cjs.
// Exercise the production renderer with a temporary profile and in-memory files.
if (!require('./electronProfile.cjs')(__filename)) return
const assert = require('node:assert/strict')
const path = require('node:path')
const root = path.resolve(__dirname, '..')
const { app, BrowserWindow, ipcMain, session } = require('electron')
const profile = app.getPath('userData')
app.disableHardwareAcceleration()

const stamp = Date.now()
const more = Array.from({ length: 16 }, (_, i) => 'C提纲' + i + '.md')
const files = ['Reading.pdf', 'A提纲.md', 'B提纲.md', ...more].map((name, i) => ({
  id: 'file0000' + i, name, path: path.join(profile, name), pageCount: 1, courseId: null,
  kind: i ? 'md' : 'pdf', ext: path.extname(name).slice(1), size: 98, mtime: stamp,
  addedAt: stamp, lastOpenedAt: stamp - i, hash: name, favorite: false
}))
const file = files[0]
const notes = ['笔记一', '笔记二'].map((title, i) => ({
  id: 'note0000' + i, title, body: '## ' + title + '\n\n正文', courseId: null, refs: [], createdAt: stamp, updatedAt: stamp
}))
const location = { kind: 'page', page: 1, scrollRatio: 0.68, scrollLeftRatio: 0.32, fitsViewport: false }
let saved = {
  files, courses: [], messages: [], notes, sessions: [],
  workspace: { tabs: [file.id], activeTab: file.id, pages: { [file.id]: 1 },
    noteTabs: notes.map(note => note.id), activeNoteId: notes[1].id },
  resources: { doc: { id: 'doc', kind: 'document', sourceId: file.id, title: file.name,
    createdAt: stamp, updatedAt: stamp, revision: 'd:1', availability: 'available' } },
  readingStates: { doc: { resourceId: 'doc', location, zoom: 1, layout: 'continuous',
    showAnnotations: true, lastOpenedAt: stamp, updatedAt: stamp } }
}

app.whenReady().then(async () => {
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['https://*/*', 'http://*/*'] }, (_, cb) => cb({ cancel: true }))
  const win = new BrowserWindow({ show: false, width: 1300, height: 800, webPreferences: {
    preload: path.join(root, 'electron/preload.cjs'), sandbox: true, backgroundThrottling: false
  } })
  const wc = win.webContents
  await win.loadURL('data:text/html,<p>Reading notes</p>')
  const pdf = await wc.printToPDF({})
  const recovery = []
  let testingRecovery = false
  for (const [key, handler] of Object.entries({
    'app:state': () => ({ state: saved, auth: {}, version: '1' }),
    'app:save': (_, state) => { saved = state; return true },
    'auth:state': () => ({}), 'catalog:get': () => null, 'files:exists': () => ({}),
    'files:getText': (_, id) => id === files[2].id
      ? ['本章主要讨论人机交互的基本概念。\n\n可用性测试应当观察用户能否独立完成任务。'] : ['Reading notes'],
    'files:readBytes': () => pdf,
    'files:readText': () => '# 阅读提纲\n\n观察用户完成任务的过程，记录遇到的问题。', 'files:saveText': () => true,
    'files:probe': (_, p) => files.find(f => f.path === p),
    'ai:start': (event, reqId, request) => {
      assert.ok(request.demoText)
      if (testingRecovery) {
        recovery.push(request.messages)
        const send = (channel, data) => setTimeout(() => event.sender.send(channel, { reqId, ...data }), 80)
        if (recovery.length === 1) send('ai:error', { message: '模拟连接中断' })
        if (recovery.length === 2) send('ai:done', { reasoning: '只有思考', text: '' })
        // The third request stays pending until Stop is clicked.
        if (recovery.length === 4) send('ai:done', { text: '已恢复回答' })
        return true
      }
      setTimeout(() => event.sender.send('ai:done', { reqId, text: request.demoText }), 1800)
      return true
    },
    'ai:cancel': (event, reqId) => event.sender.send('ai:done', { reqId, stopped: true, text: '' }),
    'office:converters': () => ({ available: false, engines: [] })
  })) ipcMain.handle(key, handler)
  await win.loadFile(path.join(root, 'dist/index.html'))
  await wc.executeJavaScript('(' + check.toString() + ')()')
  assert.deepEqual(saved.readingStates.doc.location, location)
  assert.deepEqual(saved.workspace.noteTabs, [])
  assert.equal('library' in saved, false)
  assert.equal(saved.workspace.activeNoteId, null)
  assert.equal(saved.notes.length, 2)
  assert.deepEqual(saved.messages.map(message => message.role), ['user', 'assistant'])
  assert.equal(saved.messages[1].status, 'done')
  assert.equal(saved.messages[1].citations[0].quote, '可用性测试应当观察用户能否独立完成任务。')
  await wc.executeJavaScript('(' + checkNoteFilters.toString() + ')()')
  assert.equal('noteFilter' in saved, false)
  await wc.executeJavaScript('(' + checkCapture.toString() + ')()')
  assert.equal(saved.notes.length, 3)
  assert.match(saved.notes.find(n => n.title === '课堂摘录').body, /演示模式/)
  assert.match(saved.notes.find(n => n.title === '课堂摘录').body, /可用性测试应当观察用户能否独立完成任务。/)
  assert.ok(saved.notes.filter(n => n.title !== '课堂摘录').every(n => !n.body.includes('演示模式')))
  testingRecovery = true
  await wc.executeJavaScript('(' + checkChatRecovery.toString() + ')()')
  assert.equal(recovery.length, 4)
  assert.deepEqual(recovery[3].map(m => m.role), ['user', 'assistant', 'user'])
  assert.doesNotMatch(JSON.stringify(recovery[3]), /断网问题|空回复问题|主动停止问题/)
  assert.match(recovery[3].at(-1).content, /恢复后的提问/)
  assert.deepEqual(saved.messages.filter(m => m.role === 'assistant').map(m => m.status), ['done', 'error', 'error', 'stopped', 'done'])
  assert.equal(new Set(saved.messages.map(m => m.sessionId)).size, 1)
  assert.equal(saved.messages.at(-1).questionMessageId, saved.messages.at(-2).id)
  console.log('Navigation checks passed')
  app.quit()
}).catch(error => { console.error(error); app.exit(1) })

async function checkChatRecovery () {
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
  const until = async (check, label) => {
    for (let i = 0; i < 60; i++) {
      if (check()) return
      await wait(50)
    }
    throw Error('Missing ' + label + ': ' + last()?.innerText)
  }
  const composer = () => document.querySelector('.composer textarea')
  const last = () => [...document.querySelectorAll('.msg-assistant')].at(-1)
  const send = () => document.querySelector('.composer [aria-label="发送"]')
  const stop = () => document.querySelector('.composer [aria-label="停止生成"]')
  const type = async value => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(composer(), value)
    composer().dispatchEvent(new Event('input', { bubbles: true }))
    await wait(60)
  }
  for (const [question, expected] of [
    ['断网问题', '模拟连接中断'], ['空回复问题', '未返回回答正文'],
    ['主动停止问题', '已停止生成'], ['恢复后的提问', '已恢复回答']
  ]) {
    await type(question)
    await until(() => send() && !send().disabled, 'enabled send')
    send().click()
    if (question === '主动停止问题') {
      await until(stop, 'stop before first token')
      stop().click()
    }
    await until(() => send() && last()?.innerText.includes(expected), expected)
    if (question === '恢复后的提问') break
    const retry = last().querySelector('.msg-foot button')
    if (!retry || retry.textContent !== '重新尝试' || last().innerText.includes('整理到笔记')) throw Error('Invalid failure actions')
    await type('新草稿')
    retry.click()
    await wait(60)
    if (composer().value !== '新草稿') throw Error('Retry overwrote a newer draft')
    await type('')
    retry.click()
    await until(() => composer().value === question && send() && !send().disabled, 'editable retry')
  }
  await wait(550)
}

async function checkCapture () {
  const el = selector => document.querySelector(selector)
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
  const click = async selector => {
    for (let i = 0; i < 50; i++) {
      const node = el(selector)
      if (node && !node.disabled) { node.click(); await wait(100); return }
      await wait(50)
    }
    throw Error('Missing capture control ' + selector)
  }
  await click('.nav button:nth-child(3)')
  await click('.name-cell [title="B提纲.md"]')
  const draft = '.msg-assistant .msg-foot button:first-child'
  await click(draft)
  if (el('#draft-target')?.value !== 'note00001') throw Error('Expected current note')
  await click('.note-draft-foot .btn-primary')
  await click('.capture-feedback-bar button:nth-of-type(2)')
  await click('.note-tab.is-active .note-tab-close')
  for (const confirm of [false, true]) {
    await click(draft)
    if (el('#draft-target')?.value || !el('.note-draft-foot .btn-primary')?.disabled) throw Error('Implicit closed note')
    await click('.note-draft-row [aria-label="新建目标笔记"]')
    const field = el('dialog [data-dialog-input]')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, '课堂摘录')
    field.dispatchEvent(new Event('input', { bubbles: true }))
    await click('dialog .btn-primary')
    await click(confirm ? '.note-draft-foot .btn-primary' : '.note-draft-foot button:first-child')
    if (!confirm && el('.note-tab')) throw Error('Cancelled capture created a note')
  }
  await wait(550)
  if (!el('.capture-feedback-bar')?.innerText.includes('课堂摘录')) throw Error('Missing named feedback')
}

async function checkNoteFilters () {
  const el = selector => document.querySelector(selector)
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
  const click = async selector => { el(selector).click(); await wait(100) }
  const notes = '.nav button:nth-child(4)'
  const query = '.notes-list input'
  const course = '.notes-list select[aria-label="按课程筛选"]'
  const back = '.trail button:first-child'
  const forward = '.trail button:last-child'
  await click(notes)
  el(course).value = 'unfiled'
  el(course).dispatchEvent(new Event('change', { bubbles: true }))
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el(query), '笔记二')
  el(query).dispatchEvent(new Event('input', { bubbles: true }))
  await wait(60)
  await click('.notes-list-item')
  function verify () {
    if (el(course)?.value !== 'unfiled' || el(query)?.value !== '笔记二' ||
        document.querySelectorAll('.notes-list-item').length !== 1 ||
        el('.notes-list-item.is-active .item-title')?.textContent !== '笔记二' ||
        el('.notes-detail .note-title')?.value !== '笔记二') throw Error('Lost note filters or selection')
  }
  verify()
  await click('.nav button:nth-child(3)')
  await click(back)
  verify()
  await click(forward)
  await click(back)
  verify()
  await click('.nav button:first-child')
  await click(notes)
  if (el(query)?.value !== '' || el(course)?.value !== 'all') throw Error('Stale filters on fresh navigation')
  await wait(500)
}

async function check () {
  const el = selector => document.querySelector(selector)
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
  async function until (predicate, label) {
    for (let i = 0; i < 100; i++) {
      if (predicate()) return
      await wait(40)
    }
    throw Error(label + ' — ' + document.body.innerText.slice(0, 240))
  }
  async function click (selector) {
    await until(() => el(selector) && !el(selector).disabled, selector)
    el(selector).click()
    await wait(60)
  }
  const back = '.trail button:first-child'
  const forward = '.trail button:last-child'
  const library = '.nav button:nth-child(3)'
  const at68 = () => el('.progress')?.getAttribute('aria-valuenow') === '68'
  await until(at68, 'Initial progress')
  await click(library)
  await click(back)
  await until(at68, 'Back must keep the offset within a single-page PDF')
  await click(forward)
  await click(back)
  await until(at68, 'Progress after revisiting home')

  await click(library)
  await click('.name-cell [title="A提纲.md"]')
  const tabs = (count, title) => until(() =>
    document.querySelectorAll('.note-pane .note-tab').length === count &&
    (title ? el('.note-pane .note-title')?.value === title && el('.note-tab.is-active')?.ariaLabel === title
      : el('.note-pane .doc-empty') && !el('.note-pane .note-title')), 'Expected ' + count + ' note tabs')
  await tabs(2, '笔记二')
  await click('.note-tab.is-active .note-tab-close')
  await tabs(1, '笔记一')
  await click('.note-tab.is-active .note-tab-close')
  await tabs(0)
  await click(back)
  await tabs(1, '笔记一')
  await click(back)
  await tabs(2, '笔记二')
  await click(forward)
  await tabs(1, '笔记一')
  await click(forward)
  await tabs(0)

  function navigate (key) {
    document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key, altKey: true, bubbles: true, cancelable: true }))
  }
  function input (element, value) {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(element, value)
    element.dispatchEvent(new Event('input', { bubbles: true }))
  }
  async function keepDraft (selector, key) {
    await click(selector)
    const field = el('dialog:modal [data-dialog-input]')
    input(field, '尚未提交的标题')
    navigate(key)
    await wait(100)
    if (!field.closest('dialog:modal') || field.value !== '尚未提交的标题') throw Error('Lost draft on Alt+' + key)
    await click('dialog:modal .modal-head button')
  }
  await click('.nav button:nth-child(2)')
  await keepDraft('.courses-page header .btn-primary', 'ArrowLeft')
  navigate('ArrowLeft')
  await tabs(0)
  await keepDraft('.note-tab-add', 'ArrowRight')
  navigate('ArrowRight')
  await until(() => el('.courses-page'), 'Forward after dismissing dialog')

  await click(library)
  const search = '.lib-toolbar input'
  const course = '.lib-select select[aria-label="按课程筛选"]'
  const sort = '.lib-select select[aria-label="排序方式"]'
  const markdown = '.lib-types button:nth-child(5)'
  input(el(search), '提纲')
  for (const [selector, value] of [[course, 'unfiled'], [sort, 'name']]) {
    el(selector).value = value
    el(selector).dispatchEvent(new Event('change', { bubbles: true }))
  }
  await click(markdown)
  el('.page.library').scrollTop = 150
  await click('.name-cell [title="B提纲.md"]')
  await until(() => el('.md-page p'), 'Open the second result')
  await click(back)
  const restored = () => el(search)?.value === '提纲' && el(course).value === 'unfiled' &&
    el(sort).value === 'name' && el(markdown).getAttribute('aria-pressed') === 'true' &&
    el('.detail-title')?.title === 'B提纲.md' && Math.abs(el('.page.library').scrollTop - 150) < 2
  await until(restored, 'Restore library filters, sort and selected result')
  await click(forward)
  await click(back)
  await until(restored, 'Restore the same library entry twice')
  await click('.nav button:first-child')
  await click(library)
  await until(() => el(search)?.value === '' && el(course).value === 'all' && el(sort).value === 'opened',
    'Entering from the main menu starts with the full library')
  await click('.topbar-resume')
  const docTabs = (names, active) => until(() =>
    Array.from(document.querySelectorAll('.reader-pane .tab'), tab => tab.ariaLabel).join() === names.join() &&
    el('.reader-pane .tab.is-active')?.ariaLabel === active, 'Expected tabs ' + names + ', active ' + active)
  const a = 'A提纲.md', b = 'B提纲.md', pdf = 'Reading.pdf'
  await docTabs([pdf, a], a)
  await click(library)
  await click('.name-cell [title="B提纲.md"]')
  await docTabs([pdf, a, b], b)
  await click('.reader-pane .tab.is-active .tab-close')
  await docTabs([pdf, a], a)
  await click(back)
  await docTabs([pdf, a, b], b)
  await click(forward)
  await docTabs([pdf, a], a)
  await click(back)
  await click('.reader-pane .tab[aria-label="A提纲.md"] .tab-close')
  await docTabs([pdf, b], b)
  await click(back)
  await docTabs([pdf, a, b], b)
  await click(forward)
  await docTabs([pdf, b], b)
  await click(back)
  await docTabs([pdf, a, b], b)
  await until(() => el('.md-page p'), 'Markdown reader')
  await click('[aria-label="收起 AI 区"]')
  const rail = '[title="展开 AI 学习助手"]'
  await until(() => el(rail), 'AI pane collapsed')
  const paragraph = el('.md-page p:nth-of-type(2)')
  if (!paragraph) throw Error('Missing second paragraph of the selected document')
  window.getSelection().selectAllChildren(paragraph)
  paragraph.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 120, clientY: 220 }))
  const explain = () => [...document.querySelectorAll('.selection-pop button')].find(btn => btn.textContent.includes('AI 解释'))
  await until(explain, 'Selection menu')
  explain().click()
  await until(() => el(back).disabled && el(forward).disabled && el('.msg-assistant'), 'Lock history while answering')
  navigate('ArrowLeft')
  const stop = '[aria-label="停止生成"]'
  await until(() => el(stop), 'The originating conversation can stop the answer')
  await click('.reader-pane .tab[aria-label="A提纲.md"]')
  await until(() => !el(stop) && !el('.msg-assistant') && el('[aria-label="发送"]')?.disabled &&
    !el('.composer textarea').disabled && el('.composer [role="status"]')?.innerText.includes('其他会话'),
    'Another conversation can draft but cannot cancel the pending answer')
  await click('.reader-pane .tab[aria-label="B提纲.md"]')
  await until(() => el(stop), 'Switching back restores the stop control')
  await until(() => !el(rail) && el('.msg-assistant')?.innerText.includes('演示模式'), 'Show the explanation in the expanded AI pane')
  await until(() => !el(back).disabled && el('.md-page p'), 'Unlock history after generation')
  await until(() => el('.msg-assistant .cite.is-verified')?.dataset.quote === paragraph.textContent.trim(),
    'The verified demo citation matches the selected second paragraph')
  for (const name of [pdf, a, b]) await click('.reader-pane .tab[aria-label="' + name + '"] .tab-close')
  await docTabs([], undefined)
  await click(back)
  await docTabs([b], b)
  await click(forward)
  await docTabs([], undefined)
  await wait(500)
}
