const { execFileSync } = require('node:child_process')
const { mkdtempSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')

// Windows locks Chromium's user data until the Electron process exits.
// Only the parent creates and removes the directory, even if the test fails.
module.exports = function runInProfile (script) {
  if (process.versions.electron && process.argv[2]) {
    require('electron').app.setPath('userData', process.argv[2])
    return true
  }
  const profile = mkdtempSync(join(tmpdir(), 'carrel-test-'))
  try {
    const executable = process.versions.electron ? process.execPath : require('electron')
    execFileSync(executable, [script, profile], { stdio: 'inherit', windowsHide: true, timeout: 60000 })
  } finally {
    rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
    if (process.versions.electron) require('electron').app.quit()
  }
  return false
}
