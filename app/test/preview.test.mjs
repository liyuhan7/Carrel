import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs/promises'
import { effectivePdfPath, effectivePdfRevision, isOfficeDocument, isPagedFile, isPdfMode } from '../src/lib/office.ts'
import { markdownHeadingId, renderMarkdownDocument, renderMarkdownOpening } from '../src/lib/markdownDoc.ts'
import { locateQuote } from '../src/lib/domPreview.ts'
import { createContentIndex } from '../src/index/contentIndex.ts'
import { pageUnits } from '../src/index/units.ts'

const require = createRequire(import.meta.url)
const officeMain = require('../electron/office.cjs')
const officeRuntime = require('../electron/officeRuntime.cjs')

test('global Markdown result locates the actual words across formatted text nodes', () => {
  const raw = '# 标题\n\n' + '普通段落\n\n'.repeat(100) + '关于**进程**隔离的说明'
  const index = createContentIndex()
  index.replaceUnits('doc', '1', { kind: 'document', title: 'README.md' }, pageUnits('doc', '1', [raw]))
  const [hit] = index.search({ text: '进程隔离' })
  assert.equal(hit.locator.type, 'document-text')
  const quote = hit.locator.quote.exact
  assert.deepEqual(locateQuote(['标题', '普通段落'.repeat(100), '关于', '进程', '隔离的说明'], quote), {
    from: { index: 3, offset: 0 }, to: { index: 4, offset: 2 }
  })
  assert.deepEqual(locateQuote([raw], quote), {
    from: { index: 0, offset: raw.indexOf('进程') }, to: { index: 0, offset: raw.indexOf('隔离') + 2 }
  })
})

test('Markdown quote location matches search normalization and ignores missing targets', () => {
  assert.deepEqual(locateQuote(['原文Ａb ', 'C。'], 'a-bc'), {
    from: { index: 0, offset: 2 }, to: { index: 1, offset: 1 }
  })
  assert.equal(locateQuote(['无关内容'], '进程隔离'), null)
  assert.equal(locateQuote(['无关内容'], ''), null)
})

test('renderMarkdownDocument renders KaTeX, highlight.js, task lists, deduplicated TOC and local image tags', () => {
  const md = [
    '# 导论',
    '',
    '行内公式 $E = mc^2$ 与块公式：',
    '',
    '$$',
    '\\sum_{i=1}^n i = \\frac{n(n+1)}{2}',
    '$$',
    '',
    '## 导论',
    '',
    '```ts',
    'const x: number = 42',
    '```',
    '',
    '- [x] 已完成任务',
    '- [ ] 未完成任务',
    '',
    '| 列1 | 列2 |',
    '| --- | --- |',
    '| A | B |',
    '',
    '![示意图](./figs/arch.png)',
    '[官网](https://example.com)'
  ].join('\n')

  const { html, headings } = renderMarkdownDocument(md)
  assert.equal(headings.length, 2)
  assert.equal(headings[0].text, '导论')
  assert.equal(headings[1].text, '导论')
  assert.notEqual(headings[0].id, headings[1].id)
  assert.ok(html.includes('class="katex"'))
  assert.ok(html.includes('katex-display'))
  assert.ok(html.includes('hljs-keyword'))
  assert.ok(html.includes('task-list-item-checkbox'))
  assert.ok(html.includes('<div class="md-table-wrap"><table>'))
  assert.ok(html.includes('data-local-src="./figs/arch.png"'))
  assert.ok(html.includes('target="_blank"'))
})

test('Markdown thumbnails render the opening through the reader and limit long documents', () => {
  const opening = '# 第 1 章\n\n![封面](./assets/cover.png)\n\n**重点**\n\n- 项目一\n- 项目二'
  const html = renderMarkdownOpening(opening)
  assert.equal(html, renderMarkdownDocument(opening).html)
  assert.match(html, /data-local-src="\.\/assets\/cover\.png"/)
  assert.match(html, /<strong>重点<\/strong>/)
  assert.match(html, /<li>项目一<\/li>/)
  assert.equal(renderMarkdownOpening('  \n   '), '')
  assert.doesNotMatch(renderMarkdownOpening(opening + '\n正文'.repeat(100) + '\n## 尾页'), /尾页/)
  assert.doesNotMatch(renderMarkdownOpening('a'.repeat(10000) + '尾页'), /尾页/)
})

test('Markdown section links resolve Chinese, encoded and repeated headings without leaving the viewer', () => {
  const { headings } = renderMarkdownDocument('## 实机界面\n\n## API 说明\n\n## 实机界面')
  assert.equal(markdownHeadingId('#实机界面', headings), headings[0].id)
  assert.equal(markdownHeadingId('#' + encodeURIComponent('API 说明'), headings), headings[1].id)
  assert.equal(markdownHeadingId('#实机界面-1', headings), headings[2].id)
  assert.equal(markdownHeadingId('#' + headings[0].id, headings), headings[0].id)
  for (const href of ['#', '#%FF', '#其他章节', 'other.md#实机界面']) {
    assert.equal(markdownHeadingId(href, headings), undefined)
  }
})

test('raw document HTML remains escaped when a DOM sanitizer is unavailable', () => {
  const { html } = renderMarkdownDocument('<p align="center"><img src="photo.png"></p>\n\nText <b>bold</b>')
  assert.ok(!html.includes('<img'))
  assert.ok(html.includes('&lt;b&gt;bold&lt;/b&gt;'))
})

test('office PDF preview helpers check cache readiness and sourceHash validity', () => {
  const base = {
    id: 'f1',
    name: 'lecture.pptx',
    path: '/tmp/lecture.pptx',
    kind: 'pptx',
    ext: 'pptx',
    size: 100,
    mtime: 1,
    hash: 'aaa111',
    addedAt: 1,
    lastOpenedAt: 1,
    pageCount: 0,
    favorite: false,
    courseId: null
  }
  assert.equal(isOfficeDocument(base), true)
  assert.equal(isPdfMode(base), false)
  assert.equal(isPagedFile(base), false)

  const ready = {
    ...base,
    pageCount: 10,
    pdfPreview: {
      path: '/cache/aaa111-libreoffice-system.pdf',
      sourceHash: 'aaa111',
      pdfHash: 'bbb222',
      engine: 'libreoffice-system',
      pageCount: 10,
      generatedAt: 2
    }
  }
  assert.equal(isPdfMode(ready), true)
  assert.equal(isPagedFile(ready), true)
  assert.equal(effectivePdfPath(ready), '/cache/aaa111-libreoffice-system.pdf')
  assert.equal(effectivePdfRevision(ready), 'aaa111:bbb222')

  // If the original file changes, cached preview with old sourceHash is invalidated.
  const stale = { ...ready, hash: 'ccc333' }
  assert.equal(isPdfMode(stale), false)
})

test('resolveSafeDocAssetPath blocks traversal, URLs, and non-image extensions while allowing relative images', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'carrel-asset-'))
  try {
    const docPath = path.join(dir, 'notes.md')
    const imgDir = path.join(dir, '图片')
    await fs.mkdir(imgDir, { recursive: true })
    const imgPath = path.join(imgDir, '示例.png')
    await fs.writeFile(imgPath, Buffer.from([0x89, 0x50, 0x4e, 0x47]))

    const ok = officeMain.resolveSafeDocAssetPath(docPath, './%E5%9B%BE%E7%89%87/%E7%A4%BA%E4%BE%8B.png')
    assert.ok(ok)
    assert.equal(ok.mime, 'image/png')
    assert.equal(ok.target, imgPath)

    const loaded = await officeMain.readDocAsset(docPath, './图片/示例.png')
    assert.ok(loaded)
    assert.equal(loaded.mime, 'image/png')
    assert.equal(loaded.bytes.length, 4)

    assert.equal(officeMain.resolveSafeDocAssetPath(docPath, '../secret.png'), null)
    assert.equal(officeMain.resolveSafeDocAssetPath(docPath, '/etc/passwd.png'), null)
    assert.equal(officeMain.resolveSafeDocAssetPath(docPath, 'https://example.com/a.png'), null)
    assert.equal(officeMain.resolveSafeDocAssetPath(docPath, './script.js'), null)
  } finally {
    await fs.rm(dir, { recursive: true, force: true })
  }
})

test('convertToPdf validates extension, hash, and file existence before invoking external converters', async () => {
  const badExt = await officeMain.convertToPdf({
    filePath: '/tmp/a.md',
    sourceHash: 'a'.repeat(64),
    previewsDir: os.tmpdir()
  })
  assert.equal(badExt.ok, false)

  const badHash = await officeMain.convertToPdf({
    filePath: '/tmp/a.docx',
    sourceHash: '../bad',
    previewsDir: os.tmpdir()
  })
  assert.equal(badHash.ok, false)

  const missing = await officeMain.convertToPdf({
    filePath: path.join(os.tmpdir(), 'definitely-missing-carrel-file.pptx'),
    sourceHash: 'a'.repeat(64),
    previewsDir: os.tmpdir()
  })
  assert.equal(missing.ok, false)
})

test('officeRuntime builds mirror-first candidate sources for supported desktop architectures', () => {
  for (const [platform, arch] of [['win32', 'x64'], ['darwin', 'arm64'], ['darwin', 'x64']]) {
    const spec = officeRuntime.getPlatformSpec(platform, arch)
    assert.ok(spec, `spec missing for ${platform}-${arch}`)
    assert.match(spec.sha256, /^[0-9a-f]{64}$/)
    assert.ok(spec.approxSizeMB > 100)
    const sources = officeRuntime.buildCandidateSources(spec)
    assert.ok(sources.length >= 4)
    assert.ok(sources[0].url.includes('mirrors.tuna.tsinghua.edu.cn'))
    assert.ok(sources.some((s) => s.url.includes('download.documentfoundation.org')))
  }
  assert.equal(officeRuntime.getPlatformSpec('linux', 'x64'), null)
})

test('officeRuntime falls back across mirrors, verifies SHA-256, extracts cleanly, and supports cancellation', async () => {
  const http = await import('node:http')
  const crypto = await import('node:crypto')
  const payload = Buffer.from('carrel-mock-libreoffice-archive-payload-'.repeat(256))
  const expectedSha256 = crypto.createHash('sha256').update(payload).digest('hex')

  const server = http.createServer((req, res) => {
    if (req.url === '/broken') {
      res.writeHead(502)
      res.end('bad gateway')
      return
    }
    if (req.url === '/corrupt') {
      res.writeHead(200, { 'Content-Length': '10' })
      res.end('0123456789')
      return
    }
    if (req.url === '/slow') {
      res.writeHead(200, { 'Content-Length': String(10 * 1024 * 1024) })
      res.write(Buffer.alloc(16 * 1024, 0x41))
      const timer = setInterval(() => {
        if (res.writableEnded || res.destroyed) { clearInterval(timer); return }
        res.write(Buffer.alloc(4 * 1024, 0x42))
      }, 150)
      req.on('close', () => clearInterval(timer))
      return
    }
    res.writeHead(200, { 'Content-Length': String(payload.length) })
    res.end(payload)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  const base = `http://127.0.0.1:${port}`
  const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'carrel-rt-test-'))

  try {
    const phases = []
    let installedDir = null
    const installer = officeRuntime.createRuntimeInstaller({
      platform: 'win32',
      arch: 'x64',
      fetchImpl: globalThis.fetch,
      extractImpl: async (archivePath, targetDir) => {
        const bytes = await fs.readFile(archivePath)
        assert.equal(bytes.length, payload.length)
        await fs.mkdir(path.join(targetDir, 'program'), { recursive: true })
        await fs.writeFile(path.join(targetDir, 'program', 'soffice.exe'), 'mock')
      },
      onInstalled: async (dir) => { installedDir = dir }
    })

    const finalState = await installer.install({
      userDataDir,
      expectedSha256,
      sources: [
        { label: '镜像1', url: `${base}/broken` },
        { label: '镜像2', url: `${base}/corrupt` },
        { label: '镜像3', url: `${base}/valid` }
      ],
      onProgress: (p) => phases.push(p.phase)
    })

    assert.equal(finalState.phase, 'ready')
    assert.equal(finalState.sourceLabel, '镜像3')
    assert.ok(phases.includes('downloading'))
    assert.ok(phases.includes('verifying'))
    assert.ok(phases.includes('extracting'))
    assert.equal(phases[phases.length - 1], 'ready')
    assert.equal(installedDir, path.join(userDataDir, 'runtime', 'libreoffice'))
    const notice = await fs.readFile(path.join(installedDir, 'LIBREOFFICE-NOTICE.txt'), 'utf8')
    assert.match(notice, /LibreOffice/)
    const leftover = (await fs.readdir(path.join(userDataDir, 'runtime'))).filter((n) => n.startsWith('.staging-'))
    assert.equal(leftover.length, 0)

    // Cancellation stops an active stream and cleans staging files.
    const cancelInstaller = officeRuntime.createRuntimeInstaller({
      platform: 'win32',
      arch: 'x64',
      fetchImpl: globalThis.fetch,
      extractImpl: async () => { throw new Error('should not extract after cancel') }
    })
    const cancelPromise = cancelInstaller.install({
      userDataDir,
      expectedSha256,
      sources: [{ label: '慢速源', url: `${base}/slow` }],
      onProgress: (p) => {
        if (p.phase === 'downloading' && (p.downloadedBytes || 0) > 0) {
          cancelInstaller.cancel()
        }
      }
    })
    const cancelled = await cancelPromise
    assert.equal(cancelled.phase, 'cancelled')
    const leftoverAfterCancel = (await fs.readdir(path.join(userDataDir, 'runtime'))).filter((n) => n.startsWith('.staging-'))
    assert.equal(leftoverAfterCancel.length, 0)
  } finally {
    server.close()
    await fs.rm(userDataDir, { recursive: true, force: true })
  }
})
