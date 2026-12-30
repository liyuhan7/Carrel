import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, createReadStream, existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const version = '26.8.4'
const release = '26.8.4.1'
const archives = {
  'win32-x64': ['win/x86_64', 'Win_x86-64.msi', 'ee44cbdb322e78eb730ccc4f6a3363443f71918b8ac7970dd3297a44da4588db'],
  'darwin-arm64': ['mac/aarch64', 'MacOS_aarch64.dmg', '1629464ee5531ffc20f22a9136ec0161931de99d79ca0013e5cab547117dcf5d'],
  'darwin-x64': ['mac/x86_64', 'MacOS_x86-64.dmg', '3d441e6f88cbbd2117343617172c48c1b0c5804346c078ec1934fbb73fbe401d']
}
const platform = archives[`${process.platform}-${process.arch}`]
if (!platform) throw new Error('当前平台没有 Carrel 安装包目标')

const [subdir, suffix, sha256] = platform
const stable = `https://download.documentfoundation.org/libreoffice/stable/${version}`
const archive = `https://downloadarchive.documentfoundation.org/libreoffice/old/${release}`
const filename = `LibreOffice_${version}_${suffix}`
const output = fileURLToPath(new URL('../local/packaging/', import.meta.url))
const downloads = join(output, 'downloads')
const packageFile = join(downloads, filename)
const runtime = join(output, 'libreoffice')

function run (command, args) {
  execFileSync(command, args, { stdio: 'inherit', windowsHide: true })
}

async function checkArchive (file) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  if (hash.digest('hex') !== sha256) throw new Error(`LibreOffice 下载校验失败：${file}`)
}

function findWindowsInstall (directory) {
  if (existsSync(join(directory, 'program', 'soffice.exe'))) return directory
  for (const item of readdirSync(directory, { withFileTypes: true })) {
    if (!item.isDirectory()) continue
    const found = findWindowsInstall(join(directory, item.name))
    if (found) return found
  }
}

function extractWindows () {
  // Windows Installer needs a short path for LibreOffice's deepest MSI entries.
  const extracted = mkdtempSync(join(tmpdir(), 'carrel-lo-'))
  try {
    execFileSync('msiexec.exe', ['/a', `"${packageFile}"`, '/qn', '/norestart', `TARGETDIR="${extracted}"`], {
      stdio: 'inherit',
      windowsHide: true,
      windowsVerbatimArguments: true
    })
    const install = findWindowsInstall(extracted)
    if (!install) throw new Error('LibreOffice MSI 未解出 program/soffice.exe')

    const system64 = join(extracted, 'System64')
    for (const dll of readdirSync(system64).filter((name) => name.endsWith('.dll'))) {
      copyFileSync(join(system64, dll), join(install, 'program', dll))
    }
    rmSync(runtime, { recursive: true, force: true })
    const copied = spawnSync('robocopy.exe', [
      install, runtime, '/E', '/R:1', '/W:1', '/XD', 'System', 'System64',
      '/XF', '*.msi', '/NFL', '/NDL', '/NJH', '/NJS', '/NP'
    ], { stdio: 'inherit', windowsHide: true })
    if (copied.error || copied.status === null || copied.status >= 8) {
      throw copied.error ?? new Error(`LibreOffice 运行时复制失败：robocopy ${copied.status}`)
    }
  } finally {
    rmSync(extracted, { recursive: true, force: true })
  }
}

mkdirSync(downloads, { recursive: true })
const stage = mkdtempSync(join(output, 'libreoffice-'))
try {
  if (!existsSync(packageFile)) {
    const partial = join(stage, filename)
    const curl = process.platform === 'win32' ? 'curl.exe' : 'curl'
    const args = ['--fail', '--location', '--retry', '2', '--proto', '=https', '--proto-redir', '=https', '--output', partial]
    try {
      run(curl, [...args, `${stable}/${subdir}/${filename}`])
    } catch {
      run(curl, [...args, `${archive}/${subdir}/LibreOffice_${release}_${suffix}`])
    }
    await checkArchive(partial)
    renameSync(partial, packageFile)
  } else {
    await checkArchive(packageFile)
  }

  if (process.platform === 'win32') {
    extractWindows()
  } else {
    const extracted = join(stage, 'extracted')
    const volume = join(stage, 'volume')
    mkdirSync(extracted)
    mkdirSync(volume)
    run('hdiutil', ['attach', packageFile, '-readonly', '-nobrowse', '-mountpoint', volume])
    try {
      const embedded = join(extracted, 'LibreOffice.app')
      run('ditto', [join(volume, 'LibreOffice.app'), embedded])
      run('codesign', ['--verify', '--deep', '--strict', embedded])
    } finally {
      run('hdiutil', ['detach', volume])
    }
    rmSync(runtime, { recursive: true, force: true })
    renameSync(extracted, runtime)
  }

  writeFileSync(join(runtime, 'LIBREOFFICE-NOTICE.txt'), [
    `LibreOffice ${version}, The Document Foundation`,
    'License and bundled third-party notices: see the LICENSE files in this distribution.',
    'Upstream license information: https://www.libreoffice.org/licenses/',
    `Corresponding upstream source archives: https://download.documentfoundation.org/libreoffice/src/${version}/`,
    `Source repository tag: https://github.com/LibreOffice/core/tree/libreoffice-${release}`,
    ''
  ].join('\n'))
} finally {
  rmSync(stage, { recursive: true, force: true })
}
