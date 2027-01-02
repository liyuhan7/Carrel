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
const course = { id: 'course0001', name: '人机交互', color: '#4f6858', createdAt: stamp }
const lecture = { ...file, id: 'filepages', name: '课件.pdf', path: path.join(profile, '课件.pdf'),
  hash: 'multi', lastOpenedAt: stamp - 100, pageCount: 2, courseId: course.id }
files.push(lecture)
const notes = ['笔记一', '笔记二'].map((title, i) => ({
  id: 'note0000' + i, title, body: '## ' + title + '\n\n正文', courseId: null, refs: [], createdAt: stamp, updatedAt: stamp
}))
notes[0].refs.push({ id: 'ref-to-b', fileId: files[2].id, page: 1, quote: '人机交互的基本概念', label: 'B提纲.md', createdAt: stamp })
const location = { kind: 'page', page: 1, scrollRatio: 0.68, scrollLeftRatio: 0.32, fitsViewport: false }
let saved = {
  files, courses: [course], messages: [], notes, sessions: [],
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
  await wc.loadURL('data:text/html,<p>Page 1 Page one</p><p style="break-before:page">Page 2</p>')
  const multi = await wc.printToPDF({})
  const recovery = []
  let testingRecovery = false
  for (const [key, handler] of Object.entries({
    'app:state': () => ({ state: saved, auth: {}, version: '1' }),
    'app:save': (_, state) => { saved = state; return true },
    'auth:state': () => ({}), 'catalog:get': () => null, 'files:exists': () => ({}),
    'files:getText': (_, id) => id === lecture.id ? ['Page 1 Page one', 'Page 2'] : id === files[1].id ? ['[查看第二份提纲](./B提纲.md)'] : id === files[2].id
      ? ['本章主要讨论人机交互的基本概念。\n\n可用性测试应当观察用户能否独立完成任务。'] : ['Reading notes'],
    'files:readBytes': (_, p) => p === lecture.path ? multi : pdf,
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
  assert.deepEqual(saved.workspace.tabs, [])
  assert.equal(saved.workspace.activeTab, null)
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

  // Reload with a mixed history longer than the home preview and the popover.
  saved.workspace.pages[lecture.id] = 1
  saved.readingStates = {}
  saved.messages = [{
    id: 'page-reference', role: 'assistant', sessionId: 'session-1', fileId: lecture.id, page: 1,
    content: '缺少来源 [[c77]]，页码越界 [[p99]]，可查看下一页 [[p2]]。', citations: [], status: 'done', createdAt: stamp
  }]
  saved.workspace.activeSessionId = null
  saved.sessions = Array.from({ length: 13 }, (_, i) => ({
    id: 'session-' + i, title: '会话' + i, courseId: i % 2 ? course.id : null,
    scopeFileIds: [i % 2 ? lecture.id : file.id], lastFileId: null,
    createdAt: stamp, updatedAt: stamp + i, archivedAt: i === 12 ? stamp + 13 : undefined
  }))
  saved.notes[0].title = '人机交互与可用性测试'.repeat(6)
  saved.notes[0].body = '记录用户在学习空间中的操作与反馈。'.repeat(8)
  await win.loadFile(path.join(root, 'dist/index.html'))
  const layout = await wc.executeJavaScript('(' + checkHomeNotes.toString() + ')(2)')
  console.log('Home note heights:', layout.heights, 'Column difference:', layout.delta)
  win.setContentSize(1100, 800)
  await wc.executeJavaScript('(' + checkHomeNotes.toString() + ')(2, true)')
  win.setContentSize(1300, 800)
  saved.notes = saved.notes.slice(1)
  await win.loadFile(path.join(root, 'dist/index.html'))
  await wc.executeJavaScript('(' + checkHomeNotes.toString() + ')(2)')
  await wc.executeJavaScript('(' + checkHomeSessions.toString() + ')()')
  let imports = 0
  ipcMain.handle('files:pick', () => { imports++; return [] })
  saved = null
  await win.loadFile(path.join(root, 'dist/index.html'))
  await wc.executeJavaScript('(' + checkGuide.toString() + ')()')
  assert.equal(imports, 1)
  console.log('Navigation checks passed')
  app.quit()
}).catch(error => { console.error(error); app.exit(1) })

async function checkGuide () {
  const el = selector => document.querySelector(selector)
  const wait = () => new Promise(resolve => setTimeout(resolve, 60))
  const click = async selector => { el(selector).click(); await wait() }
  for (let i = 0; i < 50 && !el('.quick-start'); i++) await wait()
  if (!el('dialog.quick-start:modal') || el('dialog .btn-primary') !== document.activeElement) throw Error('First launch guide')
  await click('dialog footer .link')
  await click('.nav button:nth-child(2)')
  await click('.brand-emblem')
  if (el('dialog') || !el('.home')) throw Error('Skipped guide reopened on home')
  await click('.home-head button[aria-haspopup="dialog"]')
  const next = 'dialog .btn-primary'
  await click(next)
  await click('dialog footer .btn:not(.btn-primary)')
  if (!el('.home')) throw Error('Guide back')
  for (const selector of ['.home', '.courses-page', '.library', '.reader-pane .tab-add', '.composer-box',
    '.note-tab-add', '.notes-page', '.topbar-search-btn']) {
    if (selector !== '.home') await click(next)
    const target = selector === '.home' ? el('.home-import') : el(selector + (selector.endsWith('page') || selector === '.library'
      ? ' .page-head .btn-primary' : ''))
    const ring = el('.tour-ring').getBoundingClientRect()
    const card = el('.tour-card').getBoundingClientRect()
    if (!target || Math.abs(target.getBoundingClientRect().left - ring.left - 5) > 2 ||
        card.top < 0 || card.bottom > innerHeight || card.left < 0 || card.right > innerWidth ||
        (card.bottom > ring.top && card.top < ring.bottom)) throw Error('Tour positioning: ' + selector +
          JSON.stringify({ target: target?.getBoundingClientRect(), ring, card }))
  }
  if (el(next).textContent !== '导入资料') throw Error('Missing import shortcut')
  await click(next)
  if (el('dialog')) throw Error('Guide did not close')
}

async function checkHomeNotes (count, stacked = false) {
  const find = selector => document.querySelector(selector)
  for (let i = 0; i < 60 && (!find('.note-previews') || (innerWidth <= 1240) !== stacked); i++) {
    await new Promise(resolve => setTimeout(resolve, 30))
  }
  await document.fonts.ready
  const previews = Array.from(document.querySelectorAll('.note-previews .note-preview'))
  const cards = previews.map(card => card.getBoundingClientRect())
  const side = find('.home-side').getBoundingClientRect()
  if (cards.length !== count) throw Error('Incorrect home note count')
  if (cards.some(c => c.right > side.left) || cards[0].top < find('.home-courses').getBoundingClientRect().bottom)
    throw Error('Home notes must stay under courses and to the left of activity')
  if (count === 2) {
    if (cards.some(c => Math.abs(c.height - cards[0].height) > 1)) {
      throw Error('Uneven note heights: ' + cards.map(c => c.height))
    }
    if (!(cards[1].left > cards[0].left && cards[1].top === cards[0].top)) {
      throw Error('Expected two-column home note row')
    }
    const lines = Array.from(document.querySelectorAll('.note-previews .note-preview-body'),
      body => body.getBoundingClientRect().height / parseFloat(getComputedStyle(body).lineHeight))
    if (Math.max(...lines) > 2.05 || Math.min(...lines) < 0.95) throw Error('Expected a two-line excerpt')
    for (const card of previews) {
      const title = card.querySelector('.note-preview-title')
      const meta = card.querySelector('.note-preview-meta')
      if (title.clientHeight > parseFloat(getComputedStyle(title).lineHeight) + 1 ||
          meta.getBoundingClientRect().bottom > card.getBoundingClientRect().bottom ||
          card.getBoundingClientRect().right > innerWidth) throw Error('Home note content overflow')
    }
    return { heights: cards.map(c => c.height), delta: 0 }
  }
}

async function checkHomeSessions () {
  const el = selector => document.querySelector(selector)
  const until = async (ready, label) => {
    for (let i = 0; i < 80; i++) {
      if (ready()) return
      await new Promise(resolve => setTimeout(resolve, 40))
    }
    throw Error(label)
  }
  const trigger = '.home-side .popover-trigger'
  const back = '.trail button:first-child'
  async function openMenu () {
    await until(() => el(trigger)?.textContent === '全部会话', 'Missing home session menu')
    el(trigger).scrollIntoView({ block: 'center' })
    el(trigger).click()
    await until(() => el('.home-session-menu')?.clientHeight, 'Missing session list')
  }
  await openMenu()
  const titles = selector => Array.from(document.querySelectorAll(selector), e => e.textContent)
  const expected = Array.from({ length: 12 }, (_, i) => '会话' + (11 - i))
  if (titles('.home-side .note-row-title').join() !== expected.slice(0, 2).join() ||
      titles('.home-session-menu .menu-item > .menu-name').join() !== expected.join()) throw Error('Incorrect session order or archive filter')
  const list = el('.home-session-menu')
  if (list.children.length !== expected.length) throw Error('Session menu should only contain conversations')
  if (!list.firstChild.textContent.includes('人机交互') || !list.lastChild.textContent.includes('未归类')) throw Error('Missing session course')
  list.scrollTop = list.scrollHeight
  if (!list.scrollTop) throw Error('Long session menu should scroll')
  const older = el('.home-session-menu button:nth-last-child(2)')
  older.scrollIntoView({ block: 'nearest' })
  older.click()
  await until(() => el('.session-chip-title')?.textContent === '会话1' && el('.reader-pane .tab.is-active')?.ariaLabel === '课件.pdf',
    'Open selected conversation with its document')
  // A citation without a verified excerpt can still navigate to a valid page.
  const atPage = n => el('[aria-label="页码"]')?.value === String(n)
  const forward = '.trail button:last-child'
  const cite = '.msg-assistant .cite.is-page-ref'
  await until(() => atPage(1) && el('.pdf-stage [data-pdf-page]') && el(cite + '[data-page="2"]'), 'Page references')
  if (el('[aria-label="阅读区视图"] button:last-child').textContent.trim() !== '标注') throw Error('Unexpected annotation caption')
  if (el('.ws-rel-count') || !el('.evidence-toggle svg')) throw Error('Workspace icons')
  el('.evidence-toggle').click()
  await until(() => el('.evidence-toggle[aria-expanded="true"] svg'), 'Expand evidence')
  el('.evidence-toggle').click()
  await until(() => !el('.evidence-body'), 'Collapse evidence')
  el(cite + '[data-page="2"]').click()
  await until(() => atPage(2), 'Page-only citation should open page 2')
  el(back).click()
  await until(() => atPage(1) && !el(forward).disabled, 'Back from a page-only citation should restore page 1')
  if (el('.msg-assistant .cite:not([data-page])')) throw Error('Bare unverified marker should stay hidden from prose')
  el(cite + '[data-page="99"]').click()
  await new Promise(resolve => setTimeout(resolve, 80))
  if (el(forward).disabled || !atPage(1)) throw Error('An invalid citation changed navigation')
  el(forward).click()
  await until(() => atPage(2), 'Forward should reopen the cited page')
  el(back).click()
  await until(() => atPage(1), 'Back should restore the original page again')
  el(back).click()
  await until(() => el(trigger) && !el('.home-session-menu') && el(back).disabled, 'One Back should return to Home')
  await openMenu()
  el('.home-session-menu button:last-child').click()
  await until(() => el('.session-chip-title')?.textContent === '会话0' && el('.reader-pane .tab.is-active')?.ariaLabel === 'Reading.pdf',
    'Open an unfiled conversation with its document')
  el('.reader-pane .tab[aria-label="课件.pdf"]').click()
  await until(() => el('.reader-pane .tab.is-active')?.ariaLabel === '课件.pdf' &&
    atPage(1) && el('.pdf-stage [data-pdf-page="2"]'), 'Open multipage PDF')
  el('[aria-label="收起课件区"]').click()
  await until(() => el('[title="展开课件阅读"]'), 'Collapse PDF')
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, cancelable: true, bubbles: true }))
  await until(() => el('.reader-search input') === document.activeElement, 'Find should expand reader')
  const input = el('.reader-search input')
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'Page 2')
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await until(() => atPage(2) && el('.reader-search .muted').textContent.includes('1 / 1'), 'Find first matching PDF page')
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'page')
  input.dispatchEvent(new Event('input', { bubbles: true }))
  const hit = n => el('.reader-search .muted').textContent === n + ' / 3'
  const first = '[data-pdf-page="1"] .search-rect'
  await until(() => atPage(1) && hit(1) && el(first + ':first-child.is-current'), 'Highlight first match')
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  await until(() => atPage(1) && hit(2) && el(first + ':nth-child(2).is-current'), 'Second match on same page')
  el('[aria-label="下一处"]').click()
  await until(() => atPage(2) && hit(3) && el('[data-pdf-page="2"] .is-current'), 'Third match on next page')
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true }))
  await until(() => atPage(1) && hit(2) && el(first + ':nth-child(2).is-current'), 'Backward within results')
  // Same PDF, different granularity: two matching sentences, three occurrences.
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, shiftKey: true, cancelable: true, bubbles: true }))
  await until(() => el('.search-panel input') === document.activeElement, 'Search globally alongside PDF search')
  const globalField = el('.search-panel input')
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(globalField, 'page')
  globalField.dispatchEvent(new Event('input', { bubbles: true }))
  const pager = '.search-pages[aria-label="课件.pdf匹配位置"]'
  await until(() => el(pager + ' span')?.textContent === '1/2', 'Group PDF matches by sentence')
  el(pager + ' [aria-label="下一处匹配"]').click()
  await until(() => el(pager + ' span')?.textContent === '2/2', 'Browse next sentence')
  globalField.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  await until(() => !el('.search-panel') && hit(2), 'Keep current document match after global search')
}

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
  el('.name-cell [title="B提纲.md"]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
  await wait(100)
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
  await click('.notes-detail .note-more')
  if (el('.note-menu-panel button:first-child').textContent !== '查看Markdown源码') throw Error('Markdown source menu label')
  await click('.note-menu-panel button:first-child')
  if (!el('.notes-detail [aria-label="Markdown 源码"]')) throw Error('Source mode from note menu')
  await click('.notes-detail .note-more')
  await click('.note-menu-panel button:first-child')
  if (!el('.notes-detail .wysiwyg-host')) throw Error('Return to direct editing')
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
  await click('.home-notes-section .section-head button:last-child')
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
  if (el('.quick-start')) throw Error('Existing users should not see the guide')
  await click('.top-actions button:last-child')
  const left = el('.provider-scroll')
  const right = el('.provider-form')
  const body = el('.settings-body')
  // Simulate long lists even when the offline profile has only one model.
  for (const pane of [left, right]) {
    const spacer = document.createElement('div')
    spacer.style.minHeight = '1200px'
    pane.append(spacer)
    if (getComputedStyle(pane).overflowY !== 'auto' || getComputedStyle(pane).overscrollBehaviorY !== 'contain') {
      throw Error('Missing isolated scroll container')
    }
  }
  left.scrollTop = 105
  if (!left.scrollTop || right.scrollTop) throw Error('Left provider scroll moved the form')
  const before = left.scrollTop
  right.scrollTop = 180
  if (!right.scrollTop || left.scrollTop !== before || body.scrollHeight > body.clientHeight + 1) {
    throw Error('Model settings scroll leaked to the list or parent')
  }
  await click('.settings-foot .btn-primary')
  const find = (shiftKey = false) => document.dispatchEvent(new KeyboardEvent('keydown',
    { key: 'f', ctrlKey: true, shiftKey, cancelable: true, bubbles: true }))
  find()
  await until(() => el('.search-panel input') === document.activeElement, 'Ctrl+F should search all content on home')
  const globalField = el('.search-panel input')
  const searchFor = value => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(globalField, value)
    globalField.dispatchEvent(new Event('input', { bubbles: true }))
  }
  const emptyTitle = () => el('.search-empty-state h3')?.textContent
  await until(() => emptyTitle() === '输入关键词开始检索' && el('.search-empty-state img')?.naturalWidth, 'Search welcome')
  const emptyHeight = el('.search-results').clientHeight
  if (emptyHeight < 200 || el('.search-results').scrollHeight > emptyHeight + 1) throw Error('Search welcome height')
  searchFor('no-matching-resource-94270')
  await until(() => emptyTitle() === '没有匹配的内容' && el('.search-count').textContent === '0 条结果', 'No results')
  if (el('.search-results').clientHeight !== emptyHeight) throw Error('Empty search layout shifted')
  searchFor('reading.PDF')
  await until(() => el('.search-row-title')?.textContent === 'Reading.pdf', 'Case-insensitive document title search')
  searchFor('')
  await until(() => emptyTitle() === '输入关键词开始检索' && !el('.search-row'), 'Clear global search')
  await click('.search-head [aria-label="关闭检索"]')
  await until(() => !el('.search-panel'), 'Close global search with the close icon')
  await click('.home-side .popover-trigger')
  if (!el('.home-session-menu .menu-group:only-child')) throw Error('Empty session menu should only show a hint')
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  await until(() => !el('.home-session-menu'), 'Escape closes session menu')
  const noteActions = '.home-notes-section .section-head button'
  const labels = Array.from(document.querySelectorAll(noteActions), button => button.textContent.trim())
  if (labels.join() !== '新建笔记,全部笔记') throw Error('Unexpected home note actions: ' + labels)
  await click(noteActions + '[aria-haspopup="dialog"]')
  await until(() => el('dialog:modal [data-dialog-input]') && el('dialog:modal').innerText.includes('新建笔记'), 'New note dialog')
  await click('dialog:modal .modal-head button')
  await click(library)
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'o', ctrlKey: true, cancelable: true, bubbles: true }))
  await until(() => el('dialog:modal select')?.value === '' && el('dialog:modal option[value="course0001"]'),
    'Ctrl+O in the library should offer a course and default to unclassified')
  await click('dialog:modal .modal-head button')
  await click(back)
  await until(at68, 'Back must keep the offset within a single-page PDF')
  await click(forward)
  await click(back)
  await until(at68, 'Progress after revisiting home')

  const a = 'A提纲.md', b = 'B提纲.md', pdf = 'Reading.pdf'
  const docTabs = (names, active) => until(() =>
    !!el('.reader-pane') && Array.from(document.querySelectorAll('.reader-pane .tab'), tab => tab.ariaLabel).join() === names.join() &&
    el('.reader-pane .tab.is-active')?.ariaLabel === active, 'Expected tabs ' + names + ', active ' + active)
  await click('.home .file-list li:nth-child(2) button')
  await docTabs([pdf, a], a)
  const tabs = (count, title) => until(() =>
    document.querySelectorAll('.note-pane .note-tab').length === count &&
    (title ? el('.note-pane .note-title')?.value === title && el('.note-tab.is-active')?.ariaLabel === title
      : el('.note-pane .doc-empty') && !el('.note-pane .note-title')), 'Expected ' + count + ' note tabs')
  await tabs(2, '笔记二')
  await click('.note-tab[aria-label="笔记一"]')
  await tabs(2, '笔记一')
  await click('.note-tab[aria-label="笔记二"]')
  await tabs(2, '笔记二')
  await click('.note-tab.is-active .note-tab-close')
  await tabs(1, '笔记一')
  await click('.note-tab.is-active .note-tab-close')
  await tabs(0)
  await click(back)
  await until(() => el('.home .continue-main h2')?.title === a && el(back).disabled,
    'One Back from the empty note pane should reach Home and preserve the current document')
  await click(forward)
  await docTabs([pdf, a], a)
  await tabs(0)
  await click(back)
  await until(() => el('.page.home'), 'Return home')
  await click('.continue-card .btn-primary')
  await docTabs([pdf, a], a)
  await tabs(0)
  await click('.note-pane .doc-empty .btn-primary')
  await click('.note-switcher-item:first-child')
  await until(() => el('.note-tab.is-active'), 'Reopen a note')
  await click('.note-tab.is-active .note-tab-close')
  await click(back)
  await until(() => el('.page.home') && el(back).disabled, 'Note switcher should not create a history entry')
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
  await click('.note-tab-add')
  await keepDraft('.note-add-new', 'ArrowRight')
  navigate('ArrowRight')
  await until(() => el('.courses-page'), 'Forward after dismissing dialog')
  await click('.course-shelf-card')
  await until(() => el('.course-overview .course-material'), 'Course overview with material')
  await click('.course-page .page-tab[data-tab="files"]')
  await click('.course-table .name-cell')
  await until(() => el('[data-pdf-page="2"]'), 'Two-page course document')
  await click('.reader-tools [aria-label="下一页"]')
  await until(() => el('[aria-label="页码"]')?.value === '2', 'Go to page 2')
  await click('.reader-tools [aria-label="上一页"]')
  await until(() => el('[aria-label="页码"]')?.value === '1', 'Return to page 1')
  await click('.reader-tools [aria-label="下一页"]')
  await until(() => el('[aria-label="页码"]')?.value === '2', 'Read to page 2')
  navigate('ArrowLeft')
  await until(() => el('.course-page .course-table'), 'Page turns should not add visits')
  navigate('ArrowLeft')
  await until(() => el('.courses-page .course-shelf-card'), 'Course details back to list')
  navigate('ArrowRight')
  await until(() => el('.course-page .course-table'), 'Course list forward to details')
  navigate('ArrowRight')
  await until(() => el('[aria-label="页码"]')?.value === '2', 'Resume page 2 from course details')
  await click('.reader-pane .tab.is-active .tab-close')
  await docTabs([pdf, a], a)
  await click(back)
  await until(() => el('.course-page .course-table'), 'Closing the course document should not be undone')
  await click(forward)
  await docTabs([pdf, a], a)

  await click(library)
  await until(() => el('.lib-file .lib-title'), 'Default library grid')
  await click('.lib-file .lib-title[title="B提纲.md"]')
  await until(() => el('.detail-title')?.title === 'B提纲.md', 'Preview a grid item')
  await click('.library button[aria-label="列表视图"]')
  if (el('.detail-title')?.title !== 'B提纲.md') throw Error('Library view switch lost selection')
  const search = '.lib-toolbar input'
  const course = '.lib-select select[aria-label="按课程筛选"]'
  const sort = '.lib-select select[aria-label="排序方式"]'
  const markdown = '.lib-types select'
  input(el(search), '提纲')
  for (const [selector, value] of [[course, 'unfiled'], [sort, 'name'], [markdown, 'md']]) {
    el(selector).value = value
    el(selector).dispatchEvent(new Event('change', { bubbles: true }))
  }
  await until(() => el(markdown).value === 'md' && el('.library-table tbody tr'), 'Filter by Markdown')
  const libraryPage = el('.page.library')
  const libraryList = el('.library-list')
  const fixed = ['.library .page-head', '.lib-toolbar', '.lib-filters', '.library-table th', '.library-detail']
  const topOf = selector => el(selector).getBoundingClientRect().top
  const fixedTops = fixed.map(topOf)
  const firstTop = topOf('.library-table tbody tr')
  libraryList.scrollTop = libraryList.scrollHeight
  await wait(60)
  if (!libraryList.scrollTop || topOf('.library-table tbody tr') >= firstTop ||
    libraryPage.scrollHeight > libraryPage.clientHeight + 1 || libraryPage.scrollTop ||
    fixed.some((selector, i) => Math.abs(topOf(selector) - fixedTops[i]) > 1)) {
    throw Error('Only the library rows should move when scrolling to the last file')
  }
  // Keep the second result visible below the sticky header when opening it.
  const listOffset = el('.library-table tbody tr').getBoundingClientRect().height
  libraryList.scrollTop = listOffset
  await click('.name-cell [title="B提纲.md"]')
  await until(() => el('.page.library') && el('.detail-title')?.title === 'B提纲.md', 'Single click should focus library item')
  el('.name-cell [title="B提纲.md"]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
  await until(() => el('.reader-pane .md-page p'), 'Open the second result')
  await click(back)
  const restored = () => el(search)?.value === '提纲' && el(course).value === 'unfiled' &&
    el(sort).value === 'name' && el(markdown).value === 'md' &&
    el('.detail-title')?.title === 'B提纲.md' && Math.abs(el('.library-list').scrollTop - listOffset) < 2
  await until(restored, 'Restore library filters, sort and selected result')
  await click(forward)
  await click(back)
  await until(restored, 'Restore the same library entry twice')

  // Favorites narrow the current search instead of replacing file or course filters.
  el('.library-list').scrollTop = 0
  const favorites = '.library button.lib-favorites'
  const star = name => '.library-table tr:has(.name-cell [title="' + name + '"]) .row-actions button[aria-pressed]'
  const results = () => Array.from(document.querySelectorAll('.library-table .name-cell .name'), n => n.title).join()
  if (el(favorites).getAttribute('aria-pressed') !== 'false') throw Error('Favorites should start off')
  await click(star(a))
  await click(star(b))
  await click(favorites)
  await until(() => results() === [a, b].join(), 'Show only starred files in name order')
  if (el('.library-list').scrollHeight > el('.library-list').clientHeight + 1) throw Error('Short file list should fit')
  input(el(search), 'B提纲')
  const onlyB = () => el(favorites)?.getAttribute('aria-pressed') === 'true' && results() === b &&
    el(course).value === 'unfiled' && el(markdown).value === 'md'
  await until(onlyB, 'Combine favorites with name, course and file type')
  await click('.nav button:first-child')
  await click(back)
  await until(onlyB, 'Back restores favorites and other filters')
  await click(forward)
  await until(() => el('.home'), 'Forward from filtered library')
  await click(back)
  await until(onlyB, 'Keep favorites after returning twice')
  await click(star(b))
  const emptyLibrary = () => el('.library .empty-block [role="status"]')?.textContent
  await until(() => emptyLibrary() === '没有匹配的资料' && !el('.library-detail'), 'No favorites match this search')
  await click('.library .empty-block .btn')
  await until(() => el(favorites).getAttribute('aria-pressed') === 'false' && el(search).value === '' &&
    el(course).value === 'all' && el(star(pdf)) && el(star(a))?.getAttribute('aria-pressed') === 'true',
    'Clear filters without removing a star')
  await click(favorites)
  await until(() => results() === a && el('.detail-title')?.title === a, 'Only the remaining favorite is previewed')
  await click(star(a))
  await until(() => emptyLibrary() === '还没有收藏资料' && !el('.library-detail'), 'Remove the last favorite')
  await click(favorites)
  await until(() => el(star(a))?.getAttribute('aria-pressed') === 'false' && el(star(b)), 'Restore all files')
  await click('.nav button:first-child')
  await click(library)
  await until(() => el(search)?.value === '' && el(course).value === 'all' && el(sort).value === 'name',
    'Entering from the main menu starts with the full library')
  await click('.topbar-resume')
  await docTabs([pdf, a, b], b)
  await click('.reader-pane .tab[aria-label="A提纲.md"]')
  await docTabs([pdf, a, b], a)
  await until(() => el('.md-page'), 'Markdown rendered')
  const zoom = () => parseInt(el('.zoom-value').textContent)
  const initial = zoom()
  const wheel = (deltaY, ctrlKey = true) => el('.md-page').dispatchEvent(new WheelEvent('wheel',
    { bubbles: true, cancelable: true, ctrlKey, deltaY }))
  if (!wheel(-100, false) || wheel(-100)) throw Error('Only Ctrl+wheel should consume scrolling')
  await until(() => zoom() === initial + 15, 'Zoom in with Ctrl+wheel')
  wheel(100)
  await until(() => zoom() === initial, 'Zoom out with Ctrl+wheel')
  find()
  await until(() => el('.reader-search input') === document.activeElement && !el('.search-panel'), 'Document search')
  const field = el('.reader-search input')
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, '提纲')
  field.dispatchEvent(new Event('input', { bubbles: true }))
  await until(() => el('.reader-search .muted').textContent.includes('1 / 1'), 'Markdown hit')
  find()
  if (field.selectionStart !== 0 || field.selectionEnd !== 2) throw Error('Reselect query')
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  await until(() => !el('.reader-search'), 'Close reader search')
  find(true)
  await until(() => el('.search-panel input') === document.activeElement, 'Global shortcut in workspace')
  document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  await until(() => !el('.search-panel'), 'Close workspace global search')
  await click('.reader-pane .tab[aria-label="B提纲.md"]')
  await click('.reader-pane [aria-label="放大"]')
  await click('.reader-pane .tab.is-active .tab-close')
  await docTabs([pdf, a], a)
  await click(back)
  await until(() => el('.page.library'), 'Switch and close active document should go straight back to library')
  await click(forward)
  await docTabs([pdf, a], a)
  await click(library)
  await click('.name-cell [title="B提纲.md"]')
  el('.name-cell [title="B提纲.md"]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
  await docTabs([pdf, a, b], b)
  await click('.reader-pane .tab[aria-label="Reading.pdf"] .tab-close')
  await click(back)
  await until(() => el('.page.library'), 'Closing an inactive tab is not a visit')
  await click(forward)
  await docTabs([a, b], b)
  await click('.reader-pane .tab[aria-label="A提纲.md"]')
  await click('.note-pane .doc-empty .btn-primary')
  const firstNote = [...document.querySelectorAll('.note-switcher-item')].find(node => node.innerText.includes('笔记一'))
  if (!firstNote) throw Error('Missing original note')
  firstNote.click()
  await tabs(1, '笔记一')
  await click('.note-pane [data-ref="ref-to-b"]')
  await docTabs([a, b], b)
  await click(back)
  await docTabs([a, b], a)
  await click('.note-tab.is-active .note-tab-close')
  await tabs(0)
  await click(forward)
  await docTabs([a, b], b)
  await tabs(0)
  await click(back)
  await docTabs([a, b], a)
  await tabs(0)
  await click(back)
  await until(() => el('.page.library'), 'One citation creates exactly one navigation step')
  await click(forward)
  await docTabs([a, b], a)
  await click(forward)
  await docTabs([a, b], b)
  await click(back)
  await docTabs([a, b], a)
  await click('.reader-pane .tab[aria-label="B提纲.md"] .tab-close')
  await docTabs([a], a)
  await until(() => el(forward).disabled, 'A closed document must not be offered as a forward destination')
  await click('.md-page a')
  await docTabs([a, b], b)
  await click(back)
  await docTabs([a, b], a)
  const inert = document.createElement('a')
  inert.dataset.ref = 'ref-to-b'
  inert.setAttribute('aria-disabled', 'true')
  document.body.append(inert)
  inert.click()
  inert.remove()
  const unverified = document.createElement('button')
  unverified.className = 'cite is-unverified'
  document.body.append(unverified)
  unverified.click()
  unverified.remove()
  await wait(60)
  if (el(forward).disabled) throw Error('Inert or unverified citation clicks wiped Forward history')
  await click(forward)
  await docTabs([a, b], b)
  await click(library)
  await click('.topbar-resume')
  await until(() => el('.md-page p'), 'Markdown reader')
  await click('[aria-label="收起 AI 区"]')
  const rail = '[title="展开 AI 学习助手"]'
  await until(() => el(rail), 'AI pane collapsed')
  const paragraph = el('.md-page p:nth-of-type(2)')
  if (!paragraph) throw Error('Missing second paragraph of the selected document')
  window.getSelection().selectAllChildren(paragraph)
  paragraph.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 120, clientY: 220 }))
  const ask = () => [...document.querySelectorAll('.selection-pop button')].find(btn => btn.textContent.includes('向 AI 提问'))
  await until(ask, 'Selection menu')
  ask().click()
  await until(() => el('.composer .ctx-chip')?.title === paragraph.textContent, 'Pass selected text to composer')
  if (el('.msg-assistant')) throw Error('Selection must not send automatically')
  const composer = el('.composer textarea')
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(composer, '请解释这段话')
  composer.dispatchEvent(new Event('input', { bubbles: true }))
  await click('.composer [aria-label="发送"]')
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
  await click('.reader-pane .tab[aria-label="A提纲.md"]')
  await until(() => !el('.msg-assistant'), 'Switch away from a completed conversation')
  await click('.reader-pane .tab[aria-label="B提纲.md"]')
  await until(() => el('.msg-assistant'), 'Restore the previous conversation on tab change')
  for (const name of [a, b]) await click('.reader-pane .tab[aria-label="' + name + '"] .tab-close')
  await docTabs([], undefined)
  await click(back)
  await until(() => el('.page.library') && !el('.topbar-resume'), 'Empty workspace should stay empty on Back')
  await click(forward)
  await docTabs([], undefined)
  await wait(500)
}
