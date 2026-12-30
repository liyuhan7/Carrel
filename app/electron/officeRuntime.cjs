'use strict'
// On-demand LibreOffice private runtime installer for DOCX/PPTX preview.
// Downloads an architecture-matched upstream package (mirror-first with official
// fallback), verifies its SHA-256 digest, and extracts it into
// `<userData>/runtime/libreoffice` without requiring admin privileges.

const crypto = require('node:crypto')
const fs = require('node:fs')
const fsp = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { appFetch } = require('./http.cjs')

const LIBREOFFICE_VERSION = '26.8.4'
const LIBREOFFICE_RELEASE = '26.8.4.1'

const ARCHIVES = {
  'win32-x64': {
    subdir: 'win/x86_64',
    suffix: 'Win_x86-64.msi',
    sha256: 'ee44cbdb322e78eb730ccc4f6a3363443f71918b8ac7970dd3297a44da4588db',
    approxSizeMB: 359
  },
  'darwin-arm64': {
    subdir: 'mac/aarch64',
    suffix: 'MacOS_aarch64.dmg',
    sha256: '1629464ee5531ffc20f22a9136ec0161931de99d79ca0013e5cab547117dcf5d',
    approxSizeMB: 288
  },
  'darwin-x64': {
    subdir: 'mac/x86_64',
    suffix: 'MacOS_x86-64.dmg',
    sha256: '3d441e6f88cbbd2117343617172c48c1b0c5804346c078ec1934fbb73fbe401d',
    approxSizeMB: 296
  }
}

const CONNECT_TIMEOUT_MS = 25_000
const IDLE_TIMEOUT_MS = 45_000
const PROGRESS_INTERVAL_MS = 140

function getPlatformSpec (platform = process.platform, arch = process.arch) {
  return ARCHIVES[`${platform}-${arch}`] || null
}

function buildCandidateSources (spec) {
  const filename = `LibreOffice_${LIBREOFFICE_VERSION}_${spec.suffix}`
  const archiveFilename = `LibreOffice_${LIBREOFFICE_RELEASE}_${spec.suffix}`
  return [
    {
      label: '清华镜像',
      url: `https://mirrors.tuna.tsinghua.edu.cn/libreoffice/libreoffice/stable/${LIBREOFFICE_VERSION}/${spec.subdir}/${filename}`
    },
    {
      label: '中科大镜像',
      url: `https://mirrors.ustc.edu.cn/tdf/libreoffice/stable/${LIBREOFFICE_VERSION}/${spec.subdir}/${filename}`
    },
    {
      label: '阿里云镜像',
      url: `https://mirrors.aliyun.com/tdf/libreoffice/stable/${LIBREOFFICE_VERSION}/${spec.subdir}/${filename}`
    },
    {
      label: '官方源',
      url: `https://download.documentfoundation.org/libreoffice/stable/${LIBREOFFICE_VERSION}/${spec.subdir}/${filename}`
    },
    {
      label: '官方归档源',
      url: `https://downloadarchive.documentfoundation.org/libreoffice/old/${LIBREOFFICE_RELEASE}/${spec.subdir}/${archiveFilename}`
    }
  ]
}

function makeAbortError () {
  const err = new Error('安装已取消')
  err.name = 'AbortError'
  return err
}

function isAbortError (err) {
  return Boolean(err && (err.name === 'AbortError' || err.code === 'ABORT_ERR'))
}

function spawnCancellable (command, args, { signal, windowsVerbatimArguments = false, okCodes = [0] } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(makeAbortError())
      return
    }
    const child = spawn(command, args, {
      stdio: ['ignore', 'ignore', 'pipe'],
      windowsHide: true,
      windowsVerbatimArguments
    })
    let stderr = ''
    child.stderr?.on('data', (chunk) => {
      if (stderr.length < 4000) stderr += String(chunk)
    })

    const onAbort = () => {
      try {
        if (process.platform === 'win32' && child.pid) {
          spawn('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
        } else {
          child.kill('SIGTERM')
        }
      } catch {
        // ignore termination failure
      }
      reject(makeAbortError())
    }

    signal?.addEventListener('abort', onAbort, { once: true })

    child.on('error', (err) => {
      signal?.removeEventListener('abort', onAbort)
      reject(err)
    })

    child.on('close', (code) => {
      signal?.removeEventListener('abort', onAbort)
      if (signal?.aborted) {
        reject(makeAbortError())
        return
      }
      if (code !== null && okCodes.includes(code)) {
        resolve(code)
      } else {
        const detail = stderr.trim()
        reject(new Error(`${command} 执行失败（退出码 ${code ?? 'unknown'}）${detail ? `：${detail}` : ''}`))
      }
    })
  })
}

async function readChunkWithIdleTimeout (reader, timeoutMs, signal) {
  let timer = null
  let timedOut = false
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      if (timer) clearTimeout(timer)
      reader.cancel().catch(() => undefined)
      reject(makeAbortError())
    }
    if (signal?.aborted) {
      onAbort()
      return
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    timer = setTimeout(() => {
      timedOut = true
      reader.cancel().catch(() => undefined)
      reject(new Error('下载超时'))
    }, timeoutMs)

    reader.read().then(
      (result) => {
        if (timer) clearTimeout(timer)
        signal?.removeEventListener('abort', onAbort)
        if (!timedOut) resolve(result)
      },
      (err) => {
        if (timer) clearTimeout(timer)
        signal?.removeEventListener('abort', onAbort)
        if (!timedOut) reject(err)
      }
    )
  })
}

async function downloadAndVerify ({
  sources,
  expectedSha256,
  approxBytes,
  destPath,
  signal,
  fetchImpl = appFetch,
  onProgress
}) {
  let lastError = null

  for (const source of sources) {
    if (signal?.aborted) throw makeAbortError()
    const connectController = new AbortController()
    const forwardAbort = () => connectController.abort()
    signal?.addEventListener('abort', forwardAbort, { once: true })
    const connectTimer = setTimeout(() => connectController.abort(), CONNECT_TIMEOUT_MS)

    let response
    try {
      response = await fetchImpl(source.url, {
        redirect: 'follow',
        signal: connectController.signal
      })
    } catch (err) {
      clearTimeout(connectTimer)
      signal?.removeEventListener('abort', forwardAbort)
      if (signal?.aborted) throw makeAbortError()
      lastError = new Error(`${source.label}连接失败：${err?.message || '网络异常'}`)
      continue
    } finally {
      clearTimeout(connectTimer)
      signal?.removeEventListener('abort', forwardAbort)
    }

    if (!response || !response.ok || !response.body) {
      lastError = new Error(`${source.label}返回状态 ${response ? response.status : 'unknown'}`)
      continue
    }

    const headerLength = Number(response.headers?.get?.('content-length') || 0)
    const totalBytes = Number.isFinite(headerLength) && headerLength > 0 ? headerLength : approxBytes
    const hash = crypto.createHash('sha256')
    const out = fs.createWriteStream(destPath)
    let writeError = null
    out.on('error', (err) => { writeError = err })
    const reader = response.body.getReader()
    const samples = []
    let downloadedBytes = 0
    let lastEmit = 0

    const emitDownload = (force = false) => {
      const now = Date.now()
      if (!force && now - lastEmit < PROGRESS_INTERVAL_MS) return
      lastEmit = now
      samples.push({ time: now, bytes: downloadedBytes })
      while (samples.length > 2 && now - samples[0].time > 1800) samples.shift()
      const first = samples[0]
      const elapsedSec = Math.max((now - first.time) / 1000, 0.25)
      const speedBytesPerSec = Math.max(0, Math.round((downloadedBytes - first.bytes) / elapsedSec))
      const percent = totalBytes > 0
        ? Math.min(100, Math.round((downloadedBytes / totalBytes) * 100))
        : 0
      onProgress?.({
        phase: 'downloading',
        downloadedBytes,
        totalBytes,
        percent,
        speedBytesPerSec,
        sourceLabel: source.label
      })
    }

    emitDownload(true)

    try {
      while (true) {
        if (writeError) throw writeError
        const { done, value } = await readChunkWithIdleTimeout(reader, IDLE_TIMEOUT_MS, signal)
        if (done) break
        const buf = Buffer.isBuffer(value) ? value : Buffer.from(value)
        hash.update(buf)
        if (!out.write(buf)) {
          await new Promise((resolve, reject) => {
            if (writeError) { reject(writeError); return }
            out.once('drain', resolve)
            out.once('error', reject)
          })
        }
        downloadedBytes += buf.length
        emitDownload(false)
      }
      if (writeError) throw writeError
      await new Promise((resolve, reject) => {
        out.end((err) => (err ? reject(err) : resolve()))
      })
    } catch (err) {
      out.destroy()
      await fsp.rm(destPath, { force: true }).catch(() => undefined)
      if (signal?.aborted || isAbortError(err)) throw makeAbortError()
      lastError = new Error(`${source.label}下载中断：${err?.message || '网络异常'}`)
      continue
    }

    emitDownload(true)
    onProgress?.({
      phase: 'verifying',
      downloadedBytes,
      totalBytes: downloadedBytes || totalBytes,
      percent: 100,
      sourceLabel: source.label
    })

    const actualSha256 = hash.digest('hex').toLowerCase()
    if (expectedSha256 && actualSha256 !== expectedSha256.toLowerCase()) {
      await fsp.rm(destPath, { force: true }).catch(() => undefined)
      lastError = new Error(`${source.label}文件校验未通过，正在尝试备用源`)
      continue
    }

    return { sourceLabel: source.label, downloadedBytes, sha256: actualSha256 }
  }

  throw lastError || new Error('所有下载源均不可用，请检查网络连接或稍后重试')
}

function findWindowsInstall (directory) {
  if (fs.existsSync(path.join(directory, 'program', 'soffice.exe'))) return directory
  for (const item of fs.readdirSync(directory, { withFileTypes: true })) {
    if (!item.isDirectory()) continue
    const found = findWindowsInstall(path.join(directory, item.name))
    if (found) return found
  }
  return null
}

async function extractWindowsMsi (msiPath, targetRuntimeDir, signal) {
  // Windows Installer requires a short root path for LibreOffice's deepest MSI entries.
  const extracted = await fsp.mkdtemp(path.join(os.tmpdir(), 'carrel-lo-'))
  try {
    await spawnCancellable(
      'msiexec.exe',
      ['/a', `"${msiPath}"`, '/qn', '/norestart', `TARGETDIR="${extracted}"`],
      { signal, windowsVerbatimArguments: true }
    )
    const install = findWindowsInstall(extracted)
    if (!install) throw new Error('安装包中未找到 LibreOffice 可执行文件')

    const system64 = path.join(extracted, 'System64')
    if (fs.existsSync(system64)) {
      const dlls = (await fsp.readdir(system64)).filter((name) => name.toLowerCase().endsWith('.dll'))
      for (const dll of dlls) {
        await fsp.copyFile(path.join(system64, dll), path.join(install, 'program', dll))
      }
    }

    await fsp.mkdir(targetRuntimeDir, { recursive: true })
    await spawnCancellable(
      'robocopy.exe',
      [install, targetRuntimeDir, '/E', '/R:1', '/W:1', '/XD', 'System', 'System64', '/XF', '*.msi', '/NFL', '/NDL', '/NJH', '/NJS', '/NP'],
      { signal, okCodes: [0, 1, 2, 3, 4, 5, 6, 7] }
    )
  } finally {
    await fsp.rm(extracted, { recursive: true, force: true, maxRetries: 6, retryDelay: 200 }).catch(() => undefined)
  }
}

async function extractMacDmg (dmgPath, targetRuntimeDir, signal) {
  const stage = await fsp.mkdtemp(path.join(os.tmpdir(), 'carrel-lo-mac-'))
  const volume = path.join(stage, 'volume')
  await fsp.mkdir(volume, { recursive: true })
  let mounted = false
  try {
    await spawnCancellable('hdiutil', ['attach', dmgPath, '-readonly', '-nobrowse', '-mountpoint', volume], { signal })
    mounted = true
    await fsp.mkdir(targetRuntimeDir, { recursive: true })
    const embedded = path.join(targetRuntimeDir, 'LibreOffice.app')
    await spawnCancellable('ditto', [path.join(volume, 'LibreOffice.app'), embedded], { signal })
    await spawnCancellable('codesign', ['--verify', '--deep', '--strict', embedded], { signal })
  } finally {
    if (mounted) {
      await spawnCancellable('hdiutil', ['detach', volume, '-force']).catch(() => undefined)
    }
    await fsp.rm(stage, { recursive: true, force: true }).catch(() => undefined)
  }
}

async function writeLibreOfficeNotice (runtimeDir) {
  const notice = [
    `LibreOffice ${LIBREOFFICE_VERSION}, The Document Foundation`,
    'License and bundled third-party notices: see the LICENSE files in this distribution.',
    'Upstream license information: https://www.libreoffice.org/licenses/',
    `Corresponding upstream source archives: https://download.documentfoundation.org/libreoffice/src/${LIBREOFFICE_VERSION}/`,
    `Source repository tag: https://github.com/LibreOffice/core/tree/libreoffice-${LIBREOFFICE_RELEASE}`,
    ''
  ].join('\n')
  await fsp.writeFile(path.join(runtimeDir, 'LIBREOFFICE-NOTICE.txt'), notice, 'utf8')
}

function createRuntimeInstaller ({
  platform = process.platform,
  arch = process.arch,
  fetchImpl = appFetch,
  extractImpl,
  onInstalled
} = {}) {
  const spec = getPlatformSpec(platform, arch)
  const baseInfo = {
    version: LIBREOFFICE_VERSION,
    approxSizeMB: spec ? spec.approxSizeMB : 0,
    supported: Boolean(spec)
  }

  let state = { phase: 'idle', ...baseInfo }
  let activeController = null
  let activePromise = null

  function getState () {
    return { ...state }
  }

  function updateState (next, notify) {
    state = { ...baseInfo, ...next }
    notify?.(getState())
  }

  function cancel () {
    if (activeController && !activeController.signal.aborted) {
      activeController.abort()
      return true
    }
    return false
  }

  async function install ({ userDataDir, sources, expectedSha256, onProgress } = {}) {
    if (activePromise) return activePromise
    if (!spec && !sources) {
      const unsupported = {
        ...baseInfo,
        phase: 'error',
        message: '当前系统架构暂不支持应用内自动安装，请手动安装 LibreOffice 后重试'
      }
      state = unsupported
      onProgress?.(getState())
      return getState()
    }
    if (!userDataDir) {
      throw new Error('缺少 userDataDir，无法安装文档转换组件')
    }

    const controller = new AbortController()
    activeController = controller
    const runtimeRoot = path.join(userDataDir, 'runtime')
    const targetDir = path.join(runtimeRoot, 'libreoffice')
    const stagingDir = path.join(runtimeRoot, `.staging-${Date.now()}-${process.pid}`)
    const archiveExt = platform === 'win32' ? 'msi' : 'dmg'
    const archivePath = path.join(stagingDir, `libreoffice.${archiveExt}`)
    const stagingExtracted = path.join(stagingDir, 'extracted')

    const run = (async () => {
      try {
        await fsp.mkdir(stagingDir, { recursive: true })
        const candidateSources = sources || buildCandidateSources(spec)
        const sha = expectedSha256 !== undefined ? expectedSha256 : spec?.sha256
        const approxBytes = (spec?.approxSizeMB || 320) * 1024 * 1024

        updateState({
          phase: 'downloading',
          downloadedBytes: 0,
          totalBytes: approxBytes,
          percent: 0,
          sourceLabel: candidateSources[0]?.label
        }, onProgress)

        const downloaded = await downloadAndVerify({
          sources: candidateSources,
          expectedSha256: sha,
          approxBytes,
          destPath: archivePath,
          signal: controller.signal,
          fetchImpl,
          onProgress: (p) => updateState(p, onProgress)
        })

        updateState({
          phase: 'extracting',
          downloadedBytes: downloaded.downloadedBytes,
          totalBytes: downloaded.downloadedBytes,
          percent: 100,
          sourceLabel: downloaded.sourceLabel
        }, onProgress)

        if (extractImpl) {
          await extractImpl(archivePath, stagingExtracted, controller.signal)
        } else if (platform === 'win32') {
          await extractWindowsMsi(archivePath, stagingExtracted, controller.signal)
        } else if (platform === 'darwin') {
          await extractMacDmg(archivePath, stagingExtracted, controller.signal)
        } else {
          throw new Error('当前平台暂不支持自动解压 LibreOffice')
        }

        await writeLibreOfficeNotice(stagingExtracted)

        const backupDir = `${targetDir}.old-${Date.now()}`
        let movedBackup = false
        if (fs.existsSync(targetDir)) {
          await fsp.rename(targetDir, backupDir)
          movedBackup = true
        }
        try {
          await fsp.rename(stagingExtracted, targetDir)
        } catch (swapErr) {
          if (movedBackup && fs.existsSync(backupDir) && !fs.existsSync(targetDir)) {
            await fsp.rename(backupDir, targetDir).catch(() => undefined)
          }
          throw swapErr
        }
        if (movedBackup) {
          await fsp.rm(backupDir, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 }).catch(() => undefined)
        }

        if (onInstalled) {
          await onInstalled(targetDir)
        }

        updateState({
          phase: 'ready',
          downloadedBytes: downloaded.downloadedBytes,
          totalBytes: downloaded.downloadedBytes,
          percent: 100,
          sourceLabel: downloaded.sourceLabel
        }, onProgress)
        return getState()
      } catch (err) {
        if (controller.signal.aborted || isAbortError(err)) {
          updateState({
            phase: 'cancelled',
            message: '已取消安装'
          }, onProgress)
        } else {
          updateState({
            phase: 'error',
            message: err?.message || '文档转换组件安装失败，请重试'
          }, onProgress)
        }
        return getState()
      } finally {
        await fsp.rm(stagingDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 200 }).catch(() => undefined)
        if (activeController === controller) activeController = null
        activePromise = null
      }
    })()

    activePromise = run
    return run
  }

  return {
    getState,
    install,
    cancel
  }
}

module.exports = {
  LIBREOFFICE_VERSION,
  LIBREOFFICE_RELEASE,
  ARCHIVES,
  getPlatformSpec,
  buildCandidateSources,
  createRuntimeInstaller
}
