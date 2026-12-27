// Run with node test/linkedFocus.electron.cjs.
if (!require('./electronProfile.cjs')(__filename)) return
const { app, BrowserWindow } = require('electron')
const { build } = require('esbuild')
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true } })
  await win.loadURL('about:blank')
  const { outputFiles } = await build({
    stdin: {
      contents: [
        "import { observeLinks } from './src/navigation/linkedFocus.ts'",
        "import { useStore, textCache } from './src/store.ts'",
        "import { jumpCitation, jumpEvidence } from './src/evidence/jump.ts'",
        "import { createElement } from 'react'",
        "import { createRoot } from 'react-dom/client'",
        "import { NoteReader } from './src/notes/NoteReader.tsx'",
        "import { AnnotationSources } from './src/notes/AnnotationSource.tsx'",
        "import { SourceInsertButton } from './src/notes/SourceInsertButton.tsx'",
        "import { CitationPreview } from './src/evidence/CitationPreview.tsx'",
        "import { locateQuoteRects } from './src/lib/textLayer.ts'",
        "import { AnnotationPopover } from './src/reader/components/AnnotationPopover.tsx'",
        "import { annotationCapture, readerCapture } from './src/notes/readerCapture.ts'",
        'window.linkedFocusChecks = (' + check.toString() + ')({ observeLinks, useStore, textCache, jumpCitation, jumpEvidence, createElement, createRoot, NoteReader, AnnotationSources, SourceInsertButton, CitationPreview, locateQuoteRects, AnnotationPopover, annotationCapture, readerCapture })'
      ].join('\n'),
      resolveDir: process.cwd()
    },
    // Supply the URL import Vite normally resolves. This test never opens a PDF.
    plugins: [{
      name: 'asset-url',
      setup (builder) {
        builder.onLoad({ filter: /\.mjs$/ }, args =>
          args.suffix === '?url' ? { contents: args.path, loader: 'text' } : undefined)
      }
    }],
    write: false,
    loader: { '.css': 'empty' },
    jsx: 'automatic',
    bundle: true
  })
  // esbuild wraps the bundle in an IIFE. Return the checks' promise to Electron.
  await win.webContents.executeJavaScript(outputFiles[0].text + '\nwindow.linkedFocusChecks')
  console.log('Linked citation checks passed')
  app.quit()
}).catch(error => {
  console.error(error)
  app.exit(1)
})

async function check ({ observeLinks, useStore: store, textCache: cache, jumpCitation, jumpEvidence, createElement: h,
  createRoot, NoteReader: Reader, AnnotationSources: Sources, SourceInsertButton: Insert, CitationPreview, locateQuoteRects,
  AnnotationPopover, annotationCapture, readerCapture }) {
  const text = (resourceId, page) => ({ resourceId, accepted: { selector: {
    type: 'document-text', page, quote: { exact: '摘录' }
  } } })
  const anchors = {
    ai: { accepted: { selector: { type: 'message', messageId: 'm' } } },
    match: text('a', 1), otherPage: text('a', 2), otherFile: text('b', 1)
  }
  store.setState({
    messages: [{ id: 'm', fileId: 'a' }, { id: 'n', fileId: 'a' }],
    resources: { a: { sourceId: 'a' }, b: { sourceId: 'b' } },
    anchors, links: Object.fromEntries(Object.keys(anchors).map(id => [id, { toAnchorId: id }]))
  })
  document.body.innerHTML = `
    <div id="answer" data-message-id="m">
      <button id="cite" class="cite" data-page="1" data-quote="摘录">②</button>
      <button id="region" class="evidence-jump" data-page="1">框选截图</button>
    </div>
    <div data-message-id="n"><button id="repeat" class="cite" data-page="1" data-quote="摘录">③</button></div>
    <a id="source" data-ref="ai">AI 回答</a><a id="exact" data-ref="match">原文</a>
    <a id="page" data-ref="otherPage">另一页</a><a id="file" data-ref="otherFile">另一份资料</a>`
  const stop = observeLinks()
  function expect (id, expected) {
    document.getElementById(id).dispatchEvent(new PointerEvent('pointerover', { bubbles: true }))
    const actual = Array.from(document.querySelectorAll('.source-glow'), el => el.id).join(',')
    if (actual !== expected) throw Error(id + ' expected ' + expected + ', got ' + actual)
  }
  expect('cite', 'cite,repeat,exact')
  expect('region', 'region')
  expect('source', 'answer,source')
  stop()

  const notices = []
  const original = { id: 'a', kind: 'pdf', path: 'a.pdf', hash: 'v1', pageCount: 1 }
  let disk = 'v1'
  window.cs = { probe: async path => ({ hash: path === 'preview.pdf' ? 'new' : disk }) }
  let opened = original
  const quote = '同页重复的摘录'
  let content = quote + quote
  const target = { page: 1, fileId: 'a', citation: { quote } }
  const message = { fileId: 'a', evidence: { hash: 'v1' } }

  // Use the real file opener and finish the first document after the second jump.
  const before = store.getState()
  const slow = { ...original, id: 'slow', lastOpenedAt: 1 }
  const fast = { ...original, id: 'fast', pageCount: 2 }
  const visits = []
  const record = () => visits.push(store.getState().workspace.activeTab)
  window.addEventListener('carrel:follow-document', record)
  cache.set(fast.id, ['first page', quote])
  store.setState({
    view: 'workspace', files: [slow, fast], notify: text => notices.push(text),
    workspace: { ...before.workspace, tabs: [fast.id], activeTab: fast.id, pages: { fast: 1 } }
  })
  for (const fail of [false, true]) {
    let finish
    window.cs.getText = () => new Promise((resolve, reject) => {
      finish = () => fail ? reject(new Error('superseded')) : resolve([quote])
    })
    cache.delete(slow.id)
    const pending = jumpCitation(message, { ...target, fileId: slow.id })
    await jumpCitation(message, { ...target, fileId: fast.id, page: 2 })
    finish()
    await pending
    const { workspace, files, focusQuote } = store.getState()
    if (workspace.activeTab !== fast.id || workspace.pages.fast !== 2 || workspace.tabs.includes(slow.id) ||
        files.find(f => f.id === slow.id).lastOpenedAt !== 1 || focusQuote?.fileId !== fast.id || focusQuote.quote !== quote) {
      throw Error('A superseded citation changed the active document, tabs, recents or highlight')
    }
    if (visits.length !== 1 || notices.length) throw Error('A superseded citation left a history entry or error')
    visits.length = 0
  }
  window.removeEventListener('carrel:follow-document', record)
  store.setState(before)

  store.setState({
    files: [original], notify: text => notices.push(text),
    openFile: async () => {
      cache.set('a', [content])
      store.setState({ view: 'workspace', files: [opened], workspace: { ...store.getState().workspace, activeTab: 'a' } })
    }, setPage: () => {}, setReaderPanel: () => {}
  })
  await jumpCitation(message, target)
  if (store.getState().focusQuote.quote || notices.length !== 1 || !notices.pop().includes('唯一')) throw Error('Unchecked cold citation')
  opened = { ...original, hash: 'v2' }
  await jumpCitation(message, target)
  if (notices.length !== 1 || !notices.pop().includes('版本')) throw Error('Expected one revision warning')
  content = quote
  disk = 'v2'
  opened = { ...opened, changed: true }
  const fresh = { fileId: 'a', evidence: { hash: 'v2' } }
  await jumpCitation(fresh, target)
  if (notices.length || store.getState().focusQuote.quote !== quote) throw Error('Lost citation from updated file')
  await jumpCitation({ fileId: 'b', docRegistry: [{ fileId: 'a', hash: 'v2' }] }, target)
  if (notices.length || store.getState().focusQuote.quote !== quote) throw Error('Lost secondary document citation')
  for (const old of [message, { fileId: 'a' }]) {
    await jumpCitation(old, target)
    if (store.getState().focusQuote.quote || !notices.pop()?.includes('版本')) throw Error('Old revision highlighted')
  }
  disk = 'v3'
  await jumpCitation(fresh, target)
  if (store.getState().focusQuote.quote || !notices.pop()?.includes('外部修改')) throw Error('Stale cached text highlighted')
  disk = 'v1'
  opened = { ...original, kind: 'docx', pdfPreview: { sourceHash: 'v1', pdfHash: 'new', path: 'preview.pdf' } }
  const evidence = { hash: 'v1', region: true, regionDraft: { revision: 'v1:old', selector: { page: 1 } } }
  const rects = [[0.1, 0.1, 0.3, 0.2]]
  await jumpEvidence({ ...message, evidence }, 'a', 1, '', rects)
  if (store.getState().focusQuote.rects || notices.length !== 1) throw Error('Stale region highlighted')
  evidence.regionDraft.revision = 'v1:new'
  await jumpEvidence({ ...message, evidence }, 'a', 1, '', rects)
  if (!store.getState().focusQuote.rects || notices.length !== 1) throw Error('Valid region lost')

  const root = createRoot(document.body.appendChild(document.createElement('div')))
  const render = async element => {
    root.render(element)
    await new Promise(resolve => setTimeout(resolve, 80))
  }
  const items = ['A', 'B'].map(id => ({
    status: 'ok', page: 1, annotation: { id, body: '批注' + id, kind: 'note', style: {}, resourceId: 'a' }
  }))
  const popover = index => h(AnnotationPopover, { items, index, x: 0, y: 0, relatedContent: () => null })
  await render(popover(0))
  await render(popover(1))
  document.querySelector('.anno-popover-actions button:nth-child(2)').click()
  await new Promise(resolve => setTimeout(resolve, 50))
  if (document.querySelector('.anno-popover textarea')?.value !== '批注B') throw Error('Wrong annotation draft')
  await render(popover(0))
  if (document.querySelector('.anno-popover textarea') || document.querySelector('.anno-popover-body')?.textContent !== '批注A') {
    throw Error('Editing a different annotation retained the previous draft')
  }
  for (const kind of ['pdf', 'md']) {
    for (const wholePage of [true, false]) {
      const size = wholePage ? 0.04 : 0.024
      const selector = { type: 'document-region', page: 1, annotationId: 'A', geometry: { type: 'rect', rect: [0, 0, size, size] } }
      const draft = annotationCapture(selector, { ...items[0].annotation, body: '', wholePage }, 'v1', 1, false)
      if (!draft.region.selector.point || !draft.text.includes(wholePage ? '整页疑问' : '点批注')) throw Error('Missing marker label')
      const text = await readerCapture({ name: '原文.' + kind, kind }, 'a', selector, undefined, 1, '疑问内容', true,
        [{ ...items[0].annotation, wholePage }])
      if (!text.includes('疑问内容') || !text.includes('csref:NEW') || text.includes('![')) throw Error('Unexpected crop')
    }
  }
  const statusInput = {
    links: { ref1: { toAnchorId: 'match' }, ref2: { toAnchorId: 'match' } },
    anchors, resources: {}, notes: [], files: [], refs: []
  }
  const annotations = new Map(['ref1', 'ref2'].map(id => [id, { id, kind: 'note' }]))
  await render(h(Sources.Provider, { value: annotations }, h(Reader, {
    noteId: 'n', statusInput, body: '[资料 · 第 1 页〔1〕](csref:ref1) [〔2〕](csref:ref2)'
  })))
  const toggle = document.querySelector('.source-fold')
  const actions = document.querySelectorAll('.note-annotation-source')
  if (!toggle || actions.length !== 2) throw Error('Annotations broke same-page folding')
  toggle.click()
  if (!actions[1].hidden || actions[0].hidden) throw Error('Fold did not hide its annotation action')
  toggle.click()
  if (actions[1].hidden) throw Error('Missing expanded annotation')
  await render(h(Insert, { openSignal: 0 }))
  await render(h(Insert, { openSignal: 1 }))
  if (!document.querySelector('.popover-wrap [role=menu]')) throw Error('Source command did not open')
  await render(null)
  await render(h(Insert, { openSignal: 1 }))
  if (document.querySelector('.popover-wrap [role=menu]')) throw Error('Old command reopened on remount')
  store.setState({ messages: [{ id: 'm', fileId: 'a', content: '[[p0]]' }], files: [{ id: 'a', name: '课件' }] })
  await render(h(CitationPreview))
  const cite = document.querySelector('#cite')
  cite.dataset.marker = '[[p0]]'
  const hover = async () => {
    cite.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }))
    await new Promise(resolve => setTimeout(resolve, 50))
    return document.querySelector('.citation-preview')
  }
  const preview = await hover()
  if (!preview || preview.textContent.includes('0') || preview.querySelector('button')) throw Error('Invalid page number')
  const modal = document.body.appendChild(document.createElement('div'))
  modal.setAttribute('aria-modal', 'true')
  if (await hover()) throw Error('Citation preview appeared above a dialog')
  modal.remove()
  root.unmount()

  const page = document.body.appendChild(document.createElement('div'))
  page.innerHTML = '<div class="textLayer"><span>oﬃce tail</span></div>'
  const tail = locateQuoteRects(page, 'tail', true)[0]
  const range = document.createRange()
  const textNode = page.querySelector('span').firstChild
  range.setStart(textNode, 5)
  range.setEnd(textNode, 9)
  const box = page.getBoundingClientRect()
  const expected = range.getBoundingClientRect()
  if (!tail || Math.abs(box.left + box.width * tail[0] - expected.left) > 1 ||
    Math.abs(tail[2] * box.width - expected.width) > 1) throw Error('Ligature shifted the highlight')

  // Expiring a prior highlight timer during probe must not cancel a new citation jump.
  let probeResolved = false
  window.cs = {
    ...window.cs,
    probe: async () => {
      store.setState({ focusQuote: null })
      probeResolved = true
      return { hash: 'v2' }
    }
  }
  opened = { ...original, hash: 'v2', changed: false }
  content = quote
  store.setState({ focusQuote: { fileId: 'a', page: 1, quote: '旧高亮', nonce: 1 } })
  await jumpCitation(fresh, target)
  if (!probeResolved || store.getState().focusQuote?.quote !== quote) throw Error('Prior focus timeout aborted new citation jump')

  // Archiving, deleting, or trashing the file of a streaming session releases streaming and cancels IPC.
  const cancelledReqs = []
  window.cs = { ...window.cs, cancelAI: async reqId => { cancelledReqs.push(reqId) } }
  const makeSession = (id, fileId) => ({
    id, title: id, courseId: null, scopeFileIds: [fileId], lastFileId: fileId, createdAt: 1, updatedAt: 1
  })
  const makeMsg = (id, sessionId, role = 'assistant') => ({
    id, role, sessionId, content: role === 'user' ? '原问题' : '部分回答', status: role === 'assistant' ? 'streaming' : undefined,
    fileId: 'a', page: 1, createdAt: 1
  })
  store.setState({
    files: [opened], sessions: [makeSession('s1', 'a')], messages: [makeMsg('m1', 's1')],
    streaming: { reqId: 'req-archive', messageId: 'm1', sessionId: 's1' },
    workspace: { ...store.getState().workspace, tabs: ['a'], activeTab: 'a', activeSessionId: 's1' }
  })
  store.getState().archiveSession('s1')
  if (store.getState().streaming !== null || store.getState().messages[0].status !== 'stopped' || cancelledReqs.at(-1) !== 'req-archive') {
    throw Error('Archiving a streaming session left streaming active')
  }
  store.setState({
    sessions: [makeSession('s2', 'a')], messages: [makeMsg('m2', 's2')],
    streaming: { reqId: 'req-delete', messageId: 'm2', sessionId: 's2' },
    workspace: { ...store.getState().workspace, activeSessionId: 's2' }
  })
  store.getState().deleteSession('s2')
  if (store.getState().streaming !== null || cancelledReqs.at(-1) !== 'req-delete') {
    throw Error('Deleting a streaming session left streaming active')
  }
  store.setState({
    files: [opened], fileTrash: [], sessions: [makeSession('s3', 'a')], messages: [makeMsg('m3', 's3')],
    streaming: { reqId: 'req-trash', messageId: 'm3', sessionId: 's3' },
    workspace: { ...store.getState().workspace, tabs: ['a'], activeTab: 'a', activeSessionId: 's3' }
  })
  store.getState().removeFile('a')
  if (store.getState().streaming !== null || store.getState().messages[0].status !== 'stopped' || cancelledReqs.at(-1) !== 'req-trash') {
    throw Error('Trashing a streaming session file left streaming active')
  }

  // Retrying a failed answer twice after reload should not falsely flag its own restored selection.
  notices.length = 0
  const retryQ = makeMsg('q-reload', 's-reload', 'user')
  const retryA = {
    id: 'a-reload', role: 'assistant', sessionId: 's-reload', questionMessageId: 'q-reload',
    content: '', status: 'error', fileId: 'a', page: 1, createdAt: 2,
    evidence: { hash: 'v2', text: '重启后保留的摘录' }
  }
  store.setState({
    files: [opened], sessions: [makeSession('s-reload', 'a')], messages: [retryQ, retryA],
    streaming: null, selection: null, questionDrafts: {},
    workspace: { ...store.getState().workspace, tabs: ['a'], activeTab: 'a', activeSessionId: 's-reload', pages: { a: 1 } }
  })
  store.getState().retryQuestion('a-reload')
  store.getState().retryQuestion('a-reload')
  if (notices.some(n => n.includes('已保留当前草稿和选区'))) throw Error('Repeated retry after reload falsely blocked itself')
}
