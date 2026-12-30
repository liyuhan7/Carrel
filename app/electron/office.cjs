'use strict'
// Main-process Office conversion & safe relative document asset reader.
// Converter lookup order:
//   1. Windows Microsoft Office COM (only when genuine WINWORD/POWERPNT is installed)
//   2. Bundled LibreOffice (resources/libreoffice or app/vendor/libreoffice)
//   3. On-demand cached runtime (userData/runtime/libreoffice)
//   4. System LibreOffice (soffice)

const fs = require('node:fs')
const fsp = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const crypto = require('node:crypto')
const { execFile } = require('node:child_process')
const { pathToFileURL } = require('node:url')

const ASSET_MIME = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  svg: 'image/svg+xml'
}

const MAX_ASSET_BYTES = 25 * 1024 * 1024
const CONVERT_TIMEOUT_MS = 60_000

let cachedProbe = null
const inflight = new Map()

function execFileAsync (file, args, options = {}) {
  return new Promise((resolve, reject) => {
    execFile(file, args, options, (err, stdout, stderr) => {
      if (err) {
        err.stdout = stdout
        err.stderr = stderr
        reject(err)
      } else {
        resolve({ stdout, stderr })
      }
    })
  })
}

function hashFile (filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256')
    const stream = fs.createReadStream(filePath)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('error', reject)
    stream.on('end', () => resolve(hash.digest('hex')))
  })
}

function existingFile (candidates) {
  for (const item of candidates) {
    if (!item) continue
    try {
      if (fs.statSync(item).isFile()) return item
    } catch {
      // ignore missing path
    }
  }
  return null
}

function sofficeCandidatesIn (root) {
  if (!root) return []
  if (process.platform === 'win32') {
    return [
      path.join(root, 'program', 'soffice.com'),
      path.join(root, 'program', 'soffice.exe'),
      path.join(root, 'App', 'libreoffice', 'program', 'soffice.com'),
      path.join(root, 'App', 'libreoffice', 'program', 'soffice.exe'),
      path.join(root, 'soffice.com'),
      path.join(root, 'soffice.exe')
    ]
  }
  if (process.platform === 'darwin') {
    return [
      path.join(root, 'LibreOffice.app', 'Contents', 'MacOS', 'soffice'),
      path.join(root, 'Contents', 'MacOS', 'soffice'),
      path.join(root, 'MacOS', 'soffice'),
      path.join(root, 'soffice')
    ]
  }
  return [
    path.join(root, 'program', 'soffice'),
    path.join(root, 'soffice')
  ]
}

async function findSystemSoffice () {
  if (process.platform === 'win32') {
    const direct = existingFile([
      process.env.LIBREOFFICE_PATH,
      path.join(process.env.ProgramFiles || 'C:\\Program Files', 'LibreOffice', 'program', 'soffice.exe'),
      path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'LibreOffice', 'program', 'soffice.exe')
    ])
    if (direct) return direct
    try {
      const { stdout } = await execFileAsync('where.exe', ['soffice.exe'], { timeout: 3000, windowsHide: true })
      const hit = String(stdout).split(/\r?\n/).map((s) => s.trim()).find(Boolean)
      if (hit && fs.existsSync(hit)) return hit
    } catch {
      // not on PATH
    }
    return null
  }
  if (process.platform === 'darwin') {
    const direct = existingFile([
      process.env.LIBREOFFICE_PATH,
      '/Applications/LibreOffice.app/Contents/MacOS/soffice',
      path.join(os.homedir(), 'Applications', 'LibreOffice.app', 'Contents', 'MacOS', 'soffice'),
      '/opt/homebrew/bin/soffice',
      '/usr/local/bin/soffice'
    ])
    if (direct) return direct
  } else {
    const direct = existingFile([
      process.env.LIBREOFFICE_PATH,
      '/usr/bin/soffice',
      '/usr/local/bin/soffice',
      '/snap/bin/libreoffice'
    ])
    if (direct) return direct
  }
  try {
    const { stdout } = await execFileAsync('which', ['soffice'], { timeout: 3000 })
    const hit = String(stdout).trim()
    if (hit && fs.existsSync(hit)) return hit
  } catch {
    // not on PATH
  }
  return null
}

async function detectWindowsOfficeApps () {
  if (process.platform !== 'win32') return { word: false, ppt: false }
  const check = async (exeName) => {
    const keys = [
      `HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\${exeName}`,
      `HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\App Paths\\${exeName}`,
      `HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\${exeName}`
    ]
    for (const key of keys) {
      try {
        const { stdout } = await execFileAsync('reg.exe', ['query', key, '/ve'], { timeout: 3000, windowsHide: true })
        const match = String(stdout).match(/REG_(?:EXPAND_)?SZ\s+(.+)/i)
        if (!match) continue
        const target = match[1].trim().replace(/^"|"$/g, '')
        // Guard against WPS hijacking Office app paths.
        if (/kingsoft|wps/i.test(target)) continue
        if (target && fs.existsSync(target)) return true
      } catch {
        // key absent
      }
    }
    return false
  }
  const [word, ppt] = await Promise.all([check('WINWORD.EXE'), check('POWERPNT.EXE')])
  return { word, ppt }
}

async function detectConverters ({ resourcesPath = process.resourcesPath, userDataDir = '' } = {}) {
  if (cachedProbe) return cachedProbe

  const bundledRoot = existingFile([
    ...sofficeCandidatesIn(resourcesPath ? path.join(resourcesPath, 'libreoffice') : ''),
    ...sofficeCandidatesIn(path.join(__dirname, '..', 'vendor', 'libreoffice'))
  ])
  const runtimeRoot = existingFile(
    sofficeCandidatesIn(userDataDir ? path.join(userDataDir, 'runtime', 'libreoffice') : '')
  )
  const systemSoffice = await findSystemSoffice()
  const officeApps = await detectWindowsOfficeApps()

  const engines = []
  const paths = {}
  if (officeApps.word || officeApps.ppt) {
    engines.push('office-com')
  }
  if (bundledRoot) {
    engines.push('libreoffice-bundled')
    paths['libreoffice-bundled'] = bundledRoot
  }
  if (runtimeRoot) {
    engines.push('libreoffice-runtime')
    paths['libreoffice-runtime'] = runtimeRoot
  }
  if (systemSoffice) {
    engines.push('libreoffice-system')
    paths['libreoffice-system'] = systemSoffice
  }

  cachedProbe = {
    available: engines.length > 0,
    engines,
    preferred: engines[0],
    paths,
    officeApps
  }
  return cachedProbe
}

function resetConverterCache () {
  cachedProbe = null
}

function enginesForExt (probe, ext) {
  return probe.engines.filter((engine) => {
    if (engine !== 'office-com') return true
    if (ext === 'docx') return Boolean(probe.officeApps.word)
    if (ext === 'pptx') return Boolean(probe.officeApps.ppt)
    return false
  })
}

async function convertWithLibreOffice (sofficePath, inputPath, outPdfPath) {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'carrel-lo-'))
  const profileDir = path.join(tmpDir, 'profile')
  const outDir = path.join(tmpDir, 'out')
  await fsp.mkdir(profileDir, { recursive: true })
  await fsp.mkdir(outDir, { recursive: true })
  try {
    const profileUrl = pathToFileURL(profileDir).href
    await execFileAsync(
      sofficePath,
      [
        `-env:UserInstallation=${profileUrl}`,
        '--headless',
        '--norestore',
        '--nolockcheck',
        '--nodefault',
        '--nofirststartwizard',
        '--convert-to',
        'pdf',
        '--outdir',
        outDir,
        inputPath
      ],
      { timeout: CONVERT_TIMEOUT_MS, windowsHide: true }
    )
    const files = await fsp.readdir(outDir)
    const produced = files.find((name) => name.toLowerCase().endsWith('.pdf'))
    if (!produced) throw new Error('LibreOffice 未输出 PDF 文件')
    const producedPath = path.join(outDir, produced)
    const tmpTarget = `${outPdfPath}.${process.pid}.tmp`
    await fsp.copyFile(producedPath, tmpTarget)
    await fsp.rename(tmpTarget, outPdfPath)
  } finally {
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined)
  }
}

async function convertWithOfficeCom (ext, inputPath, outPdfPath) {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'carrel-com-'))
  const tmpPdf = path.join(tmpDir, 'out.pdf')
  const script =
    ext === 'docx'
      ? [
          '$ErrorActionPreference = "Stop"',
          '$inPath = $env:CARREL_IN',
          '$outPath = $env:CARREL_OUT',
          '$word = $null; $doc = $null',
          'try {',
          '  $word = New-Object -ComObject Word.Application',
          '  $word.Visible = $false',
          '  $word.DisplayAlerts = 0',
          '  $doc = $word.Documents.Open($inPath, $false, $true, $false)',
          '  $doc.SaveAs([ref]$outPath, [ref]17)',
          '} finally {',
          '  if ($doc) { try { $doc.Close($false) } catch {} }',
          '  if ($word) { try { $word.Quit() } catch {} }',
          '}'
        ].join('\n')
      : [
          '$ErrorActionPreference = "Stop"',
          '$inPath = $env:CARREL_IN',
          '$outPath = $env:CARREL_OUT',
          '$ppt = $null; $pres = $null',
          'try {',
          '  $ppt = New-Object -ComObject PowerPoint.Application',
          '  $pres = $ppt.Presentations.Open($inPath, -1, 0, 0)',
          '  $pres.SaveAs($outPath, 32)',
          '} finally {',
          '  if ($pres) { try { $pres.Close() } catch {} }',
          '  if ($ppt) { try { $ppt.Quit() } catch {} }',
          '}'
        ].join('\n')

  try {
    await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      {
        timeout: CONVERT_TIMEOUT_MS,
        windowsHide: true,
        env: { ...process.env, CARREL_IN: inputPath, CARREL_OUT: tmpPdf }
      }
    )
    if (!fs.existsSync(tmpPdf)) throw new Error('Microsoft Office 未输出 PDF 文件')
    const staging = `${outPdfPath}.${process.pid}.tmp`
    await fsp.copyFile(tmpPdf, staging)
    await fsp.rename(staging, outPdfPath)
  } finally {
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined)
  }
}

async function convertToPdf ({ filePath, sourceHash, previewsDir, resourcesPath, userDataDir }) {
  const ext = path.extname(filePath).slice(1).toLowerCase()
  if (ext !== 'docx' && ext !== 'pptx') {
    return { ok: false, message: '仅支持将 .docx 和 .pptx 转换为 PDF' }
  }
  if (!/^[a-f0-9]{16,128}$/i.test(sourceHash || '')) {
    return { ok: false, message: '无效的文件哈希标识' }
  }
  if (!fs.existsSync(filePath)) {
    return { ok: false, message: '原始文件不存在，无法转换' }
  }

  const probe = await detectConverters({ resourcesPath, userDataDir })
  const candidates = enginesForExt(probe, ext)
  if (!candidates.length) {
    return {
      ok: false,
      code: 'NO_CONVERTER',
      message: '未检测到 Microsoft Office 或 LibreOffice，无法转换为 PDF 预览'
    }
  }

  await fsp.mkdir(previewsDir, { recursive: true })
  for (const engine of candidates) {
    const cachedPath = path.join(previewsDir, `${sourceHash}-${engine}.pdf`)
    if (fs.existsSync(cachedPath)) {
      const stat = await fsp.stat(cachedPath)
      if (stat.size > 0) {
        return {
          ok: true,
          pdfPath: cachedPath,
          pdfHash: await hashFile(cachedPath),
          engine,
          cached: true
        }
      }
    }
  }

  if (inflight.has(sourceHash)) return inflight.get(sourceHash)

  const job = (async () => {
    let lastError = null
    try {
      for (const engine of candidates) {
        const outPdfPath = path.join(previewsDir, `${sourceHash}-${engine}.pdf`)
        try {
          if (engine === 'office-com') {
            await convertWithOfficeCom(ext, filePath, outPdfPath)
          } else {
            await convertWithLibreOffice(probe.paths[engine], filePath, outPdfPath)
          }
          return {
            ok: true,
            pdfPath: outPdfPath,
            pdfHash: await hashFile(outPdfPath),
            engine,
            cached: false
          }
        } catch (err) {
          lastError = err
        }
      }
      return { ok: false, message: lastError?.message || 'PDF 转换失败' }
    } finally {
      inflight.delete(sourceHash)
    }
  })()

  inflight.set(sourceHash, job)
  return job
}

/**
 * Resolves a relative image reference from a Markdown document safely without
 * allowing traversal outside the document's parent directory.
 */
function resolveSafeDocAssetPath (docPath, relPath) {
  if (!docPath || !relPath || typeof docPath !== 'string' || typeof relPath !== 'string') return null
  const trimmed = relPath.trim().split('#')[0].split('?')[0]
  if (!trimmed) return null
  if (/^(https?:|file:|data:|blob:|mailto:)/i.test(trimmed)) return null
  if (path.isAbsolute(trimmed) || /^[a-zA-Z]:[\\/]/.test(trimmed)) return null

  let decoded = trimmed
  try {
    decoded = decodeURIComponent(trimmed)
  } catch {
    // Keep raw path if percent-encoding is malformed.
  }

  const baseDir = path.dirname(path.resolve(docPath))
  const target = path.resolve(baseDir, decoded)
  const rel = path.relative(baseDir, target)
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null

  const ext = path.extname(target).slice(1).toLowerCase()
  const mime = ASSET_MIME[ext]
  if (!mime) return null
  return { target, mime }
}

async function readDocAsset (docPath, relPath) {
  const resolved = resolveSafeDocAssetPath(docPath, relPath)
  if (!resolved) return null
  try {
    const stat = await fsp.stat(resolved.target)
    if (!stat.isFile() || stat.size > MAX_ASSET_BYTES) return null
    const bytes = await fsp.readFile(resolved.target)
    return { bytes, mime: resolved.mime }
  } catch {
    return null
  }
}

module.exports = {
  detectConverters,
  resetConverterCache,
  convertWithLibreOffice,
  convertToPdf,
  resolveSafeDocAssetPath,
  readDocAsset
}
