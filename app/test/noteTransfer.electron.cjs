'use strict'
// End-to-end Electron test for note import, Markdown export (.assets & dedup),
// and isolated PDF printing over the production `app://` protocol and strict CSP.

const runInProfile = require('./electronProfile.cjs')
if (!runInProfile(__filename)) process.exit(0)

const assert = require('node:assert/strict')
const fs = require('node:fs')
const fsp = require('node:fs/promises')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { app, BrowserWindow, protocol, net, session } = require('electron')
const store = require('../electron/store.cjs')
const noteTransfer = require('../electron/noteTransfer.cjs')

const DIST = path.join(__dirname, '..', 'dist')
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
)

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true }
  }
])

async function main () {
  store.ensureDirs()

  protocol.handle('app', (request) => {
    const { pathname } = new URL(request.url)
    const rel = decodeURIComponent(pathname === '/' ? '/index.html' : pathname)
    const filePath = path.join(DIST, rel)
    if (!filePath.startsWith(DIST)) return new Response('Forbidden', { status: 403 })
    return net.fetch(pathToFileURL(filePath).toString())
  })

  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [
          "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; script-src 'self'; worker-src 'self' blob:; connect-src 'self'"
        ]
      }
    })
  })

  const workDir = path.join(app.getPath('userData'), 'transfer-e2e')
  const importDir = path.join(workDir, 'import')
  const exportDir = path.join(workDir, 'export')
  await fsp.mkdir(path.join(importDir, 'figs'), { recursive: true })
  await fsp.mkdir(exportDir, { recursive: true })

  // 1. Test reading Markdown file and migrating local relative image with content-hash dedup
  const imgSrc = path.join(importDir, 'figs', 'sample.png')
  const mdSrc = path.join(importDir, 'sample.md')
  await fsp.writeFile(imgSrc, PNG_1X1)
  await fsp.writeFile(mdSrc, '# 端到端测试笔记\n\n![示例图](./figs/sample.png)\n', 'utf8')

  const importedFile = await noteTransfer.readImportFile(mdSrc)
  assert.equal(importedFile.fileName, 'sample.md')
  assert.match(importedFile.content, /端到端测试笔记/)

  const savedA = await noteTransfer.importLocalImage(mdSrc, './figs/sample.png')
  const savedB = await noteTransfer.importLocalImage(mdSrc, './figs/sample.png')
  assert.ok(savedA && savedB)
  assert.equal(savedA.assetId, savedB.assetId, 'identical image bytes must deduplicate to same assetId')
  assert.equal(savedA.url, `note-asset:${savedA.assetId}`)

  // Path traversal outside document directory must be blocked
  const blocked = await noteTransfer.importLocalImage(mdSrc, '../../outside.png')
  assert.equal(blocked, null)

  // 2. Test batch Markdown export: course subdirs, duplicate filename disambiguation, .assets creation
  const mdBatch = await noteTransfer.exportMarkdown({
    mode: 'batch',
    dirPath: path.join(exportDir, 'md-batch'),
    entries: [
      {
        baseName: '注意力机制',
        subdir: '深度学习',
        markdown: `# 注意力机制\n\n![示例](./__CARREL_EXPORT_ASSETS__/${savedA.assetId})\n`,
        assetPlaceholder: '__CARREL_EXPORT_ASSETS__',
        assets: [{ assetId: savedA.assetId, fileName: savedA.assetId }]
      },
      {
        baseName: '注意力机制',
        subdir: '深度学习',
        markdown: `# 注意力机制（二）\n\n![示例](./__CARREL_EXPORT_ASSETS__/${savedA.assetId})\n`,
        assetPlaceholder: '__CARREL_EXPORT_ASSETS__',
        assets: [{ assetId: savedA.assetId, fileName: savedA.assetId }]
      },
      {
        baseName: '纯文字笔记',
        subdir: '未归类',
        markdown: '# 纯文字笔记\n\n没有图片。\n',
        assetPlaceholder: '__CARREL_EXPORT_ASSETS__',
        assets: []
      }
    ]
  })
  assert.equal(mdBatch.ok, true)
  assert.equal(mdBatch.count, 3)
  assert.equal(mdBatch.missingAssets, 0)

  const firstMd = path.join(exportDir, 'md-batch', '深度学习', '注意力机制.md')
  const secondMd = path.join(exportDir, 'md-batch', '深度学习', '注意力机制 (2).md')
  const secondAsset = path.join(exportDir, 'md-batch', '深度学习', '注意力机制 (2).assets', savedA.assetId)
  const plainAssetsDir = path.join(exportDir, 'md-batch', '未归类', '纯文字笔记.assets')
  assert.ok(fs.existsSync(firstMd))
  assert.ok(fs.existsSync(secondMd))
  assert.ok(fs.existsSync(secondAsset))
  assert.equal(fs.existsSync(plainAssetsDir), false, 'notes without images must not create empty .assets dir')
  const secondText = await fsp.readFile(secondMd, 'utf8')
  assert.ok(secondText.includes('./注意力机制%20%282%29.assets/'), `unexpected asset link: ${secondText}`)
  const firstText = await fsp.readFile(firstMd, 'utf8')
  assert.ok(firstText.includes('./注意力机制.assets/'), `expected readable CJK folder name: ${firstText}`)

  // 3. Test isolated PDF export via production app:// protocol + printPreload.cjs + PrintNoteView (with visual cards)
  const pdfPath = path.join(exportDir, 'single.pdf')
  const progressEvents = []
  const sampleHtml = [
    '<h2>1. 公式与高亮</h2>',
    '<p>保留 <mark>关键结论</mark> 与行内公式 <span class="katex"><span class="katex-html">E = mc^2</span></span>。</p>',
    `<p><img data-note-asset="${savedA.assetId}" alt="示例图" /></p>`,
    '<pre class="hljs"><code>const score = q * k / Math.sqrt(dk)</code></pre>'
  ].join('\n')

  const pdfRes = await noteTransfer.exportPdf(
    {
      mode: 'single',
      filePath: pdfPath,
      entry: {
        baseName: 'single',
        title: '注意力机制笔记',
        courseName: '深度学习',
        dateLabel: '2026年12月31日',
        segments: [
          { kind: 'html', html: sampleHtml },
          {
            kind: 'card',
            spec: {
              type: 'callout',
              variant: 'concept',
              title: '缩放点积注意力',
              body: '通过除以根号维度稳定梯度。'
            }
          },
          {
            kind: 'card',
            spec: {
              type: 'flashcards',
              title: '核心术语',
              cards: [{ front: '什么是 LayerNorm？', back: '沿特征维度做均值方差归一化。' }]
            },
            progress: { marks: ['known'] }
          },
          {
            kind: 'card',
            spec: {
              type: 'quiz',
              title: '自测题',
              questions: [{
                question: '为什么除以 sqrt(d_k)？',
                options: ['降低复杂度', '稳定点积方差'],
                answer: 1,
                explanation: '避免 softmax 进入饱和区。'
              }]
            },
            progress: { answers: [1] }
          }
        ]
      }
    },
    {
      getBaseUrl: () => 'app://carrel/index.html',
      onProgress: (p) => progressEvents.push(p)
    }
  )

  assert.equal(pdfRes.ok, true)
  assert.equal(pdfRes.count, 1)
  assert.equal(pdfRes.missingAssets, 0)
  assert.equal(progressEvents.length, 1)

  const pdfBytes = await fsp.readFile(pdfPath)
  assert.equal(pdfBytes.subarray(0, 5).toString('ascii'), '%PDF-')
  assert.ok(pdfBytes.byteLength > 2000, `unexpectedly small PDF: ${pdfBytes.byteLength} bytes`)

  // Verify hidden print window was immediately destroyed (no zombie windows left behind)
  assert.equal(BrowserWindow.getAllWindows().length, 0, 'print window must be destroyed after export')

  // Verify printPreload does NOT expose privileged window.cs
  const probeWin = new BrowserWindow({
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '..', 'electron', 'printPreload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })
  await probeWin.loadURL('app://carrel/index.html?print=1')
  const surface = await probeWin.webContents.executeJavaScript(
    '({ hasCs: typeof window.cs !== "undefined", hasPrint: typeof window.csPrint === "object" })'
  )
  probeWin.destroy()
  assert.equal(surface.hasCs, false, 'print window must never receive privileged window.cs bridge')
  assert.equal(surface.hasPrint, true, 'print window must expose minimal window.csPrint bridge')

  console.log('[noteTransfer.electron] PASS (PDF bytes:', pdfBytes.byteLength, ')')
}

app.whenReady()
  .then(main)
  .then(() => app.exit(0))
  .catch((err) => {
    console.error(err)
    app.exit(1)
  })
