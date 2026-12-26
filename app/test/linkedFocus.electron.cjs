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
        '(' + check.toString() + ')(observeLinks, useStore, textCache, jumpCitation, jumpEvidence)'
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
    bundle: true
  })
  await win.webContents.executeJavaScript(outputFiles[0].text)
  console.log('Linked citation checks passed')
  app.quit()
}).catch(error => {
  console.error(error)
  app.exit(1)
})

async function check (observeLinks, store, cache, jumpCitation, jumpEvidence) {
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
  const original = { id: 'a', kind: 'pdf', hash: 'v1', pageCount: 1 }
  let opened = original
  const quote = '同页重复的摘录'
  const target = { page: 1, fileId: 'a', citation: { quote } }
  const message = { fileId: 'a', evidence: { hash: 'v1' } }
  store.setState({
    files: [original], notify: text => notices.push(text),
    openFile: async () => {
      cache.set('a', [quote + quote])
      store.setState({ view: 'workspace', files: [opened], workspace: { ...store.getState().workspace, activeTab: 'a' } })
    }, setPage: () => {}, setReaderPanel: () => {}
  })
  await jumpCitation(message, target)
  if (store.getState().focusQuote.quote || notices.length !== 1 || !notices.pop().includes('唯一')) throw Error('Unchecked cold citation')
  opened = { ...original, hash: 'v2' }
  await jumpCitation(message, target)
  if (notices.length !== 1 || !notices.pop().includes('版本')) throw Error('Expected one revision warning')
  opened = { ...original, kind: 'docx', pdfPreview: { sourceHash: 'v1', pdfHash: 'new', path: 'preview.pdf' } }
  const evidence = { hash: 'v1', region: true, regionDraft: { revision: 'v1:old', selector: { page: 1 } } }
  const rects = [[0.1, 0.1, 0.3, 0.2]]
  await jumpEvidence({ ...message, evidence }, 'a', 1, '', rects)
  if (store.getState().focusQuote.rects || notices.length !== 1) throw Error('Stale region highlighted')
  evidence.regionDraft.revision = 'v1:new'
  await jumpEvidence({ ...message, evidence }, 'a', 1, '', rects)
  if (!store.getState().focusQuote.rects || notices.length !== 1) throw Error('Valid region lost')
}
