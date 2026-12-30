'use strict'

const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve, sep } = require('node:path')
const { pathToFileURL } = require('node:url')
const { convertWithLibreOffice, detectConverters } = require('../electron/office.cjs')

const namespaces = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0"'
const documents = [
  {
    format: 'docx',
    source: 'test.fodt',
    type: 'text',
    body: '<office:text><text:p>Carrel Word preview</text:p></office:text>'
  },
  {
    format: 'pptx',
    source: 'test.fodp',
    type: 'presentation',
    body: '<office:presentation><draw:page draw:name="Slide 1"><draw:frame svg:x="1cm" svg:y="1cm" svg:width="10cm" svg:height="2cm"><draw:text-box><text:p>Carrel slide preview</text:p></draw:text-box></draw:frame></draw:page></office:presentation>'
  }
]

module.exports = async function verifyPackagedOffice ({ appOutDir, electronPlatformName, packager }) {
  const resourcesPath = electronPlatformName === 'darwin'
    ? join(appOutDir, `${packager.appInfo.productFilename}.app`, 'Contents', 'Resources')
    : join(appOutDir, 'resources')
  const bundledRoot = resolve(resourcesPath, 'libreoffice')
  const scratch = mkdtempSync(join(tmpdir(), 'carrel-packaged-office-'))
  try {
    const probe = await detectConverters({ resourcesPath, userDataDir: scratch })
    const executable = probe.paths['libreoffice-bundled']
    assert.ok(executable && resolve(executable).startsWith(bundledRoot + sep), 'The package must provide its own LibreOffice')
    if (electronPlatformName === 'darwin') {
      execFileSync('codesign', ['--verify', '--deep', '--strict', join(bundledRoot, 'LibreOffice.app')])
    }

    for (const { format, source, type, body } of documents) {
      const input = join(scratch, source)
      writeFileSync(input, `<?xml version="1.0"?><office:document ${namespaces} office:version="1.3" office:mimetype="application/vnd.oasis.opendocument.${type}"><office:body>${body}</office:body></office:document>`)
      const profile = pathToFileURL(join(scratch, 'fixture-profile')).href
      execFileSync(executable, [`-env:UserInstallation=${profile}`, '--headless', '--convert-to', format, '--outdir', scratch, input], {
        timeout: 120_000,
        windowsHide: true
      })
      const filePath = join(scratch, `test.${format}`)
      const pdfPath = join(scratch, `test-${format}.pdf`)
      await convertWithLibreOffice(executable, filePath, pdfPath)
      assert.equal(readFileSync(pdfPath).subarray(0, 5).toString(), '%PDF-')
      console.log(`[preview] ${format} converted via bundled LibreOffice`)
    }
  } finally {
    try {
      rmSync(scratch, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 })
    } catch (error) {
      console.warn(`[preview] Temporary files could not be removed: ${error.message}`)
    }
  }
}
