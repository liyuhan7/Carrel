// node test/studio.electron.cjs — exercise the real quiz UI without model credentials.
if (!require('./electronProfile.cjs')(__filename)) return
const { app, BrowserWindow } = require('electron')
const { build } = require('esbuild')

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, backgroundThrottling: false } })
  await win.loadURL('about:blank')
  const { outputFiles } = await build({
    stdin: { contents: [
      "import { createElement } from 'react'",
      "import { createRoot } from 'react-dom/client'",
      "import { StudyStudio } from './src/studio/StudyStudio.tsx'",
      "import { useStore, textCache } from './src/store.ts'",
      '(' + check.toString() + ')(createRoot,createElement,StudyStudio,useStore,textCache)'
    ].join('\n'), resolveDir: process.cwd() },
    plugins: [{ name: 'asset-url', setup (builder) {
      builder.onLoad({ filter: /\.mjs$/ }, args => args.suffix === '?url' ? { contents: args.path, loader: 'text' } : undefined)
    } }],
    loader: { '.css': 'empty' }, jsx: 'automatic', bundle: true, write: false
  })
  await win.webContents.executeJavaScript(outputFiles[0].text)
  console.log('Studio checks passed')
  app.quit()
}).catch(error => { console.error(error); app.exit(1) })

async function check (createRoot, h, Studio, store, cache) {
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
  const el = selector => document.querySelector(selector)
  const button = label => [...document.querySelectorAll('button')].find(b => b.textContent.trim() === label)
  const expect = (ok, label) => { if (!ok) throw Error(label + ' — ' + document.body.innerText.slice(-240)) }
  const click = async node => { expect(node && !node.disabled, 'Missing or disabled action'); node.click(); await wait(50) }
  const quiz = {
    id: 'quiz', courseId: null, title: '测试题库', sourceFileIds: ['original'], sourceNoteIds: [],
    questions: [{ id: 'question', type: 'concept', prompt: '说明含义', keyPoints: ['目标'],
      draft: '任务目标', referenceAnswer: '任务目标', source: { kind: 'file', id: 'original', page: 1, title: '原文' } }]
  }
  cache.set('original', ['真正的原始资料'])
  cache.set('new', ['其他课程默认勾选的资料'])
  store.setState({
    quizzes: [quiz], files: [{ id: 'original', name: '旧课', courseId: 'other' }, { id: 'new', name: '新课' }],
    connections: [], activeModel: null
  })
  const root = createRoot(document.body.appendChild(document.createElement('div')))
  root.render(h(Studio, { courseId: null, onCourseChange () {} }))
  await wait(100)
  expect(button('提交并由 AI 批改')?.disabled && button('本地要点比对')?.classList.contains('btn-primary'), 'Local mode')
  await click(button('本地要点比对'))
  expect(button('生成类似题')?.disabled, 'AI variations in demo mode')

  const requests = []
  let cancelled = 0
  window.cs = {
    startAI: async (reqId, payload) => { requests.push({ reqId, ...payload }); return true },
    cancelAI: async () => { cancelled++ }
  }
  store.setState({
    connections: [{ id: 'mock', protocol: 'openai', enabledModelIds: ['mock'], authMethod: 'none', name: 'mock' }],
    activeModel: { connectionId: 'mock', modelId: 'mock' }
  })
  await wait(50)
  await click(button('向 AI 追问'))
  const input = el('.quiz-chat textarea')
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(input, '请解释一下')
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await wait(30)
  for (const event of [{ type: 'error', message: '测试失败' }, { type: 'done', text: '' }, { type: 'done', stopped: true }]) {
    await click(button('发送'))
    const request = requests.at(-1)
    expect(request?.messages.length === 1 && request.messages[0].role === 'user', 'Orphaned user turn')
    expect(request.system.includes('真正的原始资料') && !request.system.includes('其他课程默认'), 'Wrong course source')
    store.getState().handleAIEvent({ reqId: request.reqId, ...event })
    await wait(40)
    expect(input.value === '请解释一下' && !!el('.quiz-chat-error') === !event.stopped, 'Recover draft and error state')
  }
  await click(button('发送'))
  expect(el('[aria-label="切换学习工坊课程"]').disabled, 'Course unlocked during follow-up')
  await click(button('收起追问'))
  await click(button('停止追问'))
  expect(cancelled === 1 && !button('考试模式').disabled, 'Cannot stop a hidden chat')
  await click(button('向 AI 追问'))
  await click(button('发送'))
  store.getState().deleteQuiz(quiz.id)
  await wait(60)
  expect(cancelled === 2 && !el('[aria-label="切换学习工坊课程"]').disabled, 'Deleted quiz left a request running')
  root.unmount()
}
