// Run with electron test/linkedFocus.electron.cjs.
const { app, BrowserWindow } = require('electron')
const { build } = require('esbuild')
const { mkdtempSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')

app.setPath('userData', mkdtempSync(join(tmpdir(), 'carrel-focus-')))
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true } })
  await win.loadURL('about:blank')
  const { outputFiles } = await build({
    stdin: {
      contents: [
        "import { observeLinks } from './src/navigation/linkedFocus.ts'",
        "import { useStore } from './src/store.ts'",
        '(' + check.toString() + ')(observeLinks, useStore)'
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

function check (observeLinks, store) {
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
}
