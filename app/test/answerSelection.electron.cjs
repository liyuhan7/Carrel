// Run with node test/answerSelection.electron.cjs. Chromium Range semantics
// are needed for partial text, math trees and selections spanning adjacent blocks.
if (!require('./electronProfile.cjs')(__filename)) return
const { app, BrowserWindow } = require('electron')
const { buildSync } = require('esbuild')
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true } })
  await win.loadURL('about:blank')
  const script = buildSync({
    stdin: {
      contents: [
        "import { renderAnswer } from './src/lib/markdown.ts'",
        "import { selectedAnswerMarkdown } from './src/notes/answerSelection.ts'",
        '(' + check.toString() + ')(renderAnswer, selectedAnswerMarkdown)'
      ].join('\n'),
      resolveDir: process.cwd()
    },
    write: false,
    bundle: true
  }).outputFiles[0].text
  await win.webContents.executeJavaScript(script)
  console.log('Answer selection checks passed')
  app.quit()
}).catch(error => {
  console.error(error)
  app.exit(1)
})

function check (render, selected) {
  const root = document.body
  const range = document.createRange()
  const code = '\x60'.repeat(3)
  const table = '| 甲 | 乙 |\n| --- | --- |\n| 丙 | 丁 |'
  root.innerHTML = render([
    '## 示例标题', '**加粗文本** *斜体* \x60a != b\x60 $x^2$ [[c2]]',
    code + 'c\nint a;\nint b;\n' + code,
    '1. 第一\n2. 第二\n3. 第三', table, '> 引用文字', '$$y^2$$'
  ].join('\n\n'), [{ citeId: 'c2', verified: true, corrected: false, page: 1, quote: '示例' }])
  function expect (text) {
    const actual = selected(root, range)
    if (actual !== text) throw Error(JSON.stringify({ expected: text, actual }))
  }
  const first = selector => root.querySelector(selector).firstChild
  range.setStart(first('strong'), 1)
  range.setEnd(first('strong'), 3)
  expect('**粗文**')
  range.setStart(first('h2'), 2)
  // Syntax highlighting splits the first line across multiple nodes.
  range.setEnd(root.querySelector('pre code'), 2)
  expect('## 标题\n\n**加粗文本** *斜体* \x60a != b\x60 $x^2$ [[c2]]\n\n' + code + 'c\nint a;\n' + code)
  range.setStart(first('li:nth-child(2)'), 1)
  range.setEnd(first('li:nth-child(3)'), 1)
  expect('2. 二\n3. 第')
  range.selectNodeContents(root.querySelector('table'))
  expect(table)
  range.selectNodeContents(root.querySelector('td:last-child'))
  expect('|  |  |\n| --- | --- |\n|  | 丁 |')
  range.selectNodeContents(root.querySelector('blockquote'))
  expect('> 引用文字')
  range.selectNodeContents(root.querySelector('eqn'))
  expect('$$\ny^2\n$$')
  root.innerHTML = '<span class="learn-math" data-latex="y=x">highlighted formula</span>'
  range.selectNodeContents(root.firstChild)
  expect('$$\ny=x\n$$')
}
