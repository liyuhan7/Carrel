'use strict'
// Main-process note import/export & isolated PDF printing.

const { BrowserWindow, dialog, ipcMain } = require('electron')
const fs = require('node:fs')
const fsp = require('node:fs/promises')
const path = require('node:path')
const crypto = require('node:crypto')
const store = require('./store.cjs')
const office = require('./office.cjs')

const MAX_IMPORT_BYTES = 10 * 1024 * 1024
const PRINT_TIMEOUT_MS = 25_000
const WINDOWS_RESERVED = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i
const SUPPORTED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif'])

const printWindows = new Set()
let activePdfJob = null

function sanitizeSegment (name, fallback = '未命名笔记', maxLen = 72) {
  let clean = String(name || '')
    .replace(/[\u0000-\u001f<>:"/\\|?*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\s]+|[.\s]+$/g, '')
  if (!clean) clean = fallback
  if (WINDOWS_RESERVED.test(clean)) clean = `${clean}_note`
  if (clean.length > maxLen) {
    clean = clean.slice(0, maxLen).replace(/[.\s]+$/g, '') || fallback
  }
  return clean
}

function uniqueExportPath (dirPath, baseName, ext, usedLower, checkAssetsDir = false) {
  const safeBase = sanitizeSegment(baseName, '未命名笔记')
  const normalizedExt = ext.startsWith('.') ? ext : `.${ext}`
  for (let i = 1; i < 10_000; i++) {
    const candidateBase = i === 1 ? safeBase : `${safeBase} (${i})`
    const filePath = path.join(dirPath, `${candidateBase}${normalizedExt}`)
    const key = filePath.toLowerCase()
    const assetsDir = path.join(dirPath, `${candidateBase}.assets`)
    const assetsKey = assetsDir.toLowerCase()
    if (usedLower.has(key) || (checkAssetsDir && usedLower.has(assetsKey))) continue
    if (fs.existsSync(filePath)) continue
    if (checkAssetsDir && fs.existsSync(assetsDir)) continue
    usedLower.add(key)
    if (checkAssetsDir) usedLower.add(assetsKey)
    return { filePath, finalBaseName: candidateBase }
  }
  const fallbackBase = `${safeBase}-${Date.now()}`
  return { filePath: path.join(dirPath, `${fallbackBase}${normalizedExt}`), finalBaseName: fallbackBase }
}

async function writeFileAtomic (filePath, data) {
  const dir = path.dirname(filePath)
  await fsp.mkdir(dir, { recursive: true })
  const tmp = `${filePath}.${crypto.randomBytes(4).toString('hex')}.tmp`
  try {
    await fsp.writeFile(tmp, data)
    await fsp.rename(tmp, filePath)
  } catch (err) {
    await fsp.unlink(tmp).catch(() => {})
    throw err
  }
}

async function pickImportFiles (win) {
  const result = await dialog.showOpenDialog(win, {
    title: '导入 Markdown 笔记',
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: 'Markdown 笔记', extensions: ['md', 'markdown'] }
    ]
  })
  return result.canceled ? [] : result.filePaths
}

async function readImportFile (filePath) {
  if (!filePath || typeof filePath !== 'string') throw new Error('文件路径无效')
  const resolved = path.resolve(filePath)
  const ext = path.extname(resolved).toLowerCase()
  if (ext !== '.md' && ext !== '.markdown') {
    throw new Error('仅支持导入 .md 或 .markdown 文件')
  }
  const stat = await fsp.stat(resolved)
  if (!stat.isFile()) throw new Error('目标不是文件')
  if (stat.size > MAX_IMPORT_BYTES) {
    throw new Error('单个 Markdown 文件不能超过 10 MB')
  }
  const raw = await fsp.readFile(resolved, 'utf8')
  const content = raw.replace(/^\uFEFF/, '')
  return {
    filePath: resolved,
    fileName: path.basename(resolved),
    content
  }
}

async function importLocalImage (docPath, relPath) {
  const asset = await office.readDocAsset(docPath, relPath)
  if (!asset || !SUPPORTED_IMAGE_MIMES.has(String(asset.mime || '').toLowerCase())) {
    return null
  }
  return store.saveNoteImage(asset.bytes, asset.mime)
}

async function pickExportFile (win, { defaultName, format }) {
  const isPdf = format === 'pdf'
  const ext = isPdf ? 'pdf' : 'md'
  const safe = sanitizeSegment(defaultName, '未命名笔记')
  const result = await dialog.showSaveDialog(win, {
    title: isPdf ? '导出为 PDF' : '导出为 Markdown',
    defaultPath: `${safe}.${ext}`,
    filters: isPdf
      ? [{ name: 'PDF 文档', extensions: ['pdf'] }]
      : [{ name: 'Markdown 文档', extensions: ['md'] }]
  })
  if (result.canceled || !result.filePath) return null
  return result.filePath
}

async function pickExportDir (win) {
  const result = await dialog.showOpenDialog(win, {
    title: '选择笔记导出目录',
    properties: ['openDirectory', 'createDirectory']
  })
  if (result.canceled || !result.filePaths[0]) return null
  return result.filePaths[0]
}

function encodeMarkdownPathSegment (name) {
  return String(name).replace(/[% ()#?[\]]/g, (ch) =>
    '%' + ch.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')
  )
}

async function writeMarkdownEntry (filePath, finalBaseName, entry) {
  const dir = path.dirname(filePath)
  const assetDirName = `${finalBaseName}.assets`
  const assetDirPath = path.join(dir, assetDirName)
  const assets = Array.isArray(entry.assets) ? entry.assets : []
  let missingAssets = 0
  let writtenAssets = 0

  if (assets.length > 0) {
    for (const item of assets) {
      const read = await store.readNoteImage(item.assetId)
      if (!read?.bytes) {
        missingAssets++
        continue
      }
      if (writtenAssets === 0) {
        await fsp.mkdir(assetDirPath, { recursive: true })
      }
      const safeAssetFile = sanitizeSegment(item.fileName, item.assetId, 96)
      await writeFileAtomic(path.join(assetDirPath, safeAssetFile), Buffer.from(read.bytes))
      writtenAssets++
    }
  }

  let markdown = String(entry.markdown ?? '')
  if (entry.assetPlaceholder) {
    const encodedDir = encodeMarkdownPathSegment(assetDirName)
    markdown = markdown.split(entry.assetPlaceholder).join(encodedDir)
  }

  await writeFileAtomic(filePath, Buffer.from(markdown, 'utf8'))
  return { filePath, missingAssets, writtenAssets }
}

async function exportMarkdown (request) {
  if (request.mode === 'single') {
    const targetPath = path.resolve(request.filePath)
    const finalBaseName = path.basename(targetPath, path.extname(targetPath)) || '未命名笔记'
    const res = await writeMarkdownEntry(targetPath, finalBaseName, request.entry)
    return {
      ok: true,
      count: 1,
      targetPath: res.filePath,
      files: [res.filePath],
      missingAssets: res.missingAssets
    }
  }

  const rootDir = path.resolve(request.dirPath)
  await fsp.mkdir(rootDir, { recursive: true })
  const usedLower = new Set()
  const files = []
  let missingAssets = 0

  for (const entry of request.entries) {
    const targetDir = entry.subdir
      ? path.join(rootDir, sanitizeSegment(entry.subdir, '未归类', 60))
      : rootDir
    await fsp.mkdir(targetDir, { recursive: true })
    const hasAssets = Array.isArray(entry.assets) && entry.assets.length > 0
    const { filePath, finalBaseName } = uniqueExportPath(targetDir, entry.baseName, '.md', usedLower, hasAssets)
    const res = await writeMarkdownEntry(filePath, finalBaseName, entry)
    files.push(res.filePath)
    missingAssets += res.missingAssets
  }

  return {
    ok: true,
    count: files.length,
    targetPath: files.length === 1 ? files[0] : rootDir,
    files,
    missingAssets
  }
}

async function inlineNoteAssetsInHtml (html) {
  const source = String(html || '')
  const ids = new Set()
  for (const match of source.matchAll(/data-note-asset="([a-z0-9._-]+)"/gi)) {
    ids.add(match[1])
  }
  if (ids.size === 0) return { html: source, missingAssets: 0 }

  const resolved = new Map()
  let missingAssets = 0
  for (const id of ids) {
    const img = await store.readNoteImage(id)
    if (img?.bytes) {
      const b64 = Buffer.from(img.bytes).toString('base64')
      resolved.set(id, `data:${img.mime};base64,${b64}`)
    } else {
      missingAssets++
    }
  }

  const replaced = source.replace(
    /<img\b([^>]*?)data-note-asset="([a-z0-9._-]+)"([^>]*?)>/gi,
    (full, before, assetId, after) => {
      const dataUrl = resolved.get(assetId)
      if (!dataUrl) {
        return '<span class="print-img-missing">图片缺失或无法读取</span>'
      }
      const attrs = `${before}${after}`.replace(/\bsrc="[^"]*"/i, '').trim()
      return `<img src="${dataUrl}" ${attrs}>`
    }
  )
  return { html: replaced, missingAssets }
}

function createPrintWindow (baseUrl) {
  const win = new BrowserWindow({
    width: 900,
    height: 1200,
    show: false,
    backgroundColor: '#ffffff',
    webPreferences: {
      preload: path.join(__dirname, 'printPreload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: false
    }
  })

  printWindows.add(win)
  win.on('closed', () => { printWindows.delete(win) })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))

  const targetUrl = `${baseUrl}${baseUrl.includes('?') ? '&' : '?'}print=1`
  win.webContents.on('will-navigate', (event, url) => {
    if (url !== targetUrl) event.preventDefault()
  })

  return new Promise((resolve, reject) => {
    let settled = false
    const onBooted = (event) => {
      if (event.sender !== win.webContents) return
      done(resolve, win)
    }
    const done = (fn, val) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      ipcMain.removeListener('notes:print-booted', onBooted)
      fn(val)
    }
    const timer = setTimeout(() => {
      if (!win.isDestroyed()) win.destroy()
      done(reject, new Error('PDF 渲染视图加载超时'))
    }, PRINT_TIMEOUT_MS)

    ipcMain.on('notes:print-booted', onBooted)
    win.webContents.once('did-fail-load', (_e, code, desc) => {
      if (!win.isDestroyed()) win.destroy()
      done(reject, new Error(`PDF 渲染视图加载失败 (${code}): ${desc}`))
    })
    win.once('closed', () => done(reject, new Error('PDF 渲染窗口已关闭')))
    win.loadURL(targetUrl).catch((err) => {
      if (!win.isDestroyed()) win.destroy()
      done(reject, err)
    })
  })
}

function renderJobInWindow (win, payload) {
  return new Promise((resolve, reject) => {
    const jobId = crypto.randomBytes(6).toString('hex')
    let settled = false

    const cleanup = () => {
      clearTimeout(timer)
      ipcMain.removeListener('notes:print-ready', onReady)
      ipcMain.removeListener('notes:print-error', onError)
      win.removeListener('closed', onClosed)
    }
    const finish = (fn, val) => {
      if (settled) return
      settled = true
      cleanup()
      fn(val)
    }
    const onReady = (event, id) => {
      if (event.sender !== win.webContents || id !== jobId) return
      finish(resolve)
    }
    const onError = (event, id, message) => {
      if (event.sender !== win.webContents || id !== jobId) return
      finish(reject, new Error(message || 'PDF 页面渲染失败'))
    }
    const onClosed = () => finish(reject, new Error('导出已取消'))

    const timer = setTimeout(() => finish(reject, new Error('等待笔记内容排版超时')), PRINT_TIMEOUT_MS)

    ipcMain.on('notes:print-ready', onReady)
    ipcMain.on('notes:print-error', onError)
    win.once('closed', onClosed)

    if (win.isDestroyed()) {
      finish(reject, new Error('PDF 渲染窗口不可用'))
      return
    }
    win.webContents.send('notes:print-render', { ...payload, jobId })
  })
}

function destroyPrintWindows () {
  if (activePdfJob) {
    activePdfJob.cancelled = true
  }
  for (const win of [...printWindows]) {
    if (!win.isDestroyed()) win.destroy()
  }
  printWindows.clear()
}

function cancelExportPdf () {
  if (!activePdfJob) return false
  activePdfJob.cancelled = true
  if (activePdfJob.win && !activePdfJob.win.isDestroyed()) {
    activePdfJob.win.destroy()
  }
  return true
}

async function exportPdf (request, { getBaseUrl, onProgress }) {
  if (activePdfJob) {
    throw new Error('已有正在进行的 PDF 导出任务')
  }

  const job = { cancelled: false, win: null }
  activePdfJob = job
  const files = []
  let missingAssets = 0

  try {
    const win = await createPrintWindow(getBaseUrl())
    job.win = win
    if (job.cancelled) return { ok: false, canceled: true, count: 0, files: [], missingAssets: 0 }

    const items = request.mode === 'single'
      ? [{ targetPath: path.resolve(request.filePath), entry: request.entry }]
      : (() => {
          const rootDir = path.resolve(request.dirPath)
          const usedLower = new Set()
          return request.entries.map((entry) => {
            const targetDir = entry.subdir
              ? path.join(rootDir, sanitizeSegment(entry.subdir, '未归类', 60))
              : rootDir
            const { filePath } = uniqueExportPath(targetDir, entry.baseName, '.pdf', usedLower, false)
            return { targetPath: filePath, entry }
          })
        })()

    const total = items.length
    for (let i = 0; i < total; i++) {
      if (job.cancelled || win.isDestroyed()) {
        return { ok: false, canceled: true, count: files.length, files, missingAssets }
      }
      const { targetPath, entry } = items[i]
      onProgress?.({ current: i + 1, total, title: entry.title || entry.baseName || '未命名笔记' })

      const resolvedSegments = []
      for (const seg of Array.isArray(entry.segments) ? entry.segments : []) {
        if (seg.kind === 'html') {
          const inlined = await inlineNoteAssetsInHtml(seg.html)
          missingAssets += inlined.missingAssets
          resolvedSegments.push({ kind: 'html', html: inlined.html })
        } else {
          resolvedSegments.push(seg)
        }
      }

      await renderJobInWindow(win, {
        title: entry.title || '未命名笔记',
        courseName: entry.courseName || '未归类',
        dateLabel: entry.dateLabel || '',
        segments: resolvedSegments
      })

      if (job.cancelled || win.isDestroyed()) {
        return { ok: false, canceled: true, count: files.length, files, missingAssets }
      }

      const pdfBytes = await win.webContents.printToPDF({
        printBackground: true,
        preferCSSPageSize: true,
        pageSize: 'A4',
        margins: { marginType: 'none' }
      })

      if (job.cancelled) {
        return { ok: false, canceled: true, count: files.length, files, missingAssets }
      }

      await writeFileAtomic(targetPath, pdfBytes)
      files.push(targetPath)
    }

    const targetPath = request.mode === 'single'
      ? files[0]
      : (files.length === 1 ? files[0] : path.resolve(request.dirPath))

    return { ok: true, canceled: false, count: files.length, targetPath, files, missingAssets }
  } catch (err) {
    if (job.cancelled) {
      return { ok: false, canceled: true, count: files.length, files, missingAssets }
    }
    throw err
  } finally {
    if (job.win && !job.win.isDestroyed()) {
      job.win.destroy()
    }
    if (activePdfJob === job) {
      activePdfJob = null
    }
  }
}

module.exports = {
  sanitizeSegment,
  pickImportFiles,
  readImportFile,
  importLocalImage,
  pickExportFile,
  pickExportDir,
  exportMarkdown,
  exportPdf,
  cancelExportPdf,
  destroyPrintWindows
}
