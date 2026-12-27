// Run with node test/cards.electron.cjs. The renderer uses only in-memory course data.
if (!require('./electronProfile.cjs')(__filename)) return
const { app, BrowserWindow } = require('electron')
const { build } = require('esbuild')
const assert = require('node:assert/strict')

app.disableHardwareAcceleration()
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 400, height: 880, useContentSize: true,
    webPreferences: { sandbox: true, backgroundThrottling: false } })
  const wc = win.webContents
  const page = require('node:path').join(app.getPath('userData'), 'test.html')
  require('node:fs').writeFileSync(page, '<!doctype html><body></body>')
  await win.loadFile(page)
  const { outputFiles } = await build({
    stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: [
      "import { createRoot } from 'react-dom/client'",
      "import { AiPane } from './src/components/AiPane'",
      "import { useStore, textCache } from './src/store'",
      "import { useNoteUi } from './src/notes/ui'",
      "import { cardPolicy } from './src/lib/cardPolicy.ts'",
      "import { cards } from './test/cards.fixture.mjs'",
      "import './src/styles.css'",
      "cards[0].events[0].detail += ' [[c2]]'",
      "cards[10].layers[1][0].source = '[[c3]]'",
      "document.body.className = 'app'",
      'window.store = useStore; window.notes = useNoteUi; window.cardPolicy = cardPolicy',
      'window.cs = { probe: async () => ({hash:"v1"}), saveState: async state => window.saved = JSON.parse(JSON.stringify(state)) }',
      "const messages = cards.map((card,i) => ({id:String(i),sessionId:'s',fileId:'a',role:'assistant',status:'done',providerName:'Carrel',createdAt:i,reasoning:'不可展示',content:'\x60\x60\x60carrel-ui\\n'+JSON.stringify(card)+'\\n\x60\x60\x60'}))",
      "const quote='两点之间的欧氏距离'; textCache.set('a',[quote+' 金属活字印刷 视线定位']); messages[2].citations=[{citeId:'c1',verified:true,page:1,fileId:'a',quote}]",
      "messages[0].citations=[{citeId:'c2',verified:true,page:1,fileId:'a',quote:'金属活字印刷'}]",
      "messages[10].citations=[{citeId:'c3',verified:true,page:1,fileId:'a',quote:'视线定位'}]",
      "useStore.setState(s=>({hydrated:true,view:'workspace',openFile:async()=>{},files:[{id:'a',name:'讲义.md',kind:'md',path:'a.md',hash:'v1'}],sessions:[{id:'s',title:'课堂研读',scopeFileIds:['a']}],workspace:{...s.workspace,activeTab:'a',activeSessionId:'s'},messages}))",
      "createRoot(document.body).render(<AiPane collapsed={false} />)"
    ].join('\n') },
    write: false, bundle: true, jsx: 'automatic', outfile: 'panel.js',
    loader: { '.woff': 'dataurl', '.woff2': 'dataurl', '.ttf': 'dataurl' },
    plugins: [{ name: 'assets', setup (b) {
      b.onLoad({ filter: /\.mjs$/ }, args => args.suffix === '?url' ? { contents: args.path, loader: 'text' } : undefined)
    } }]
  })
  await wc.insertCSS(outputFiles.find(f => f.path.endsWith('.css')).text)
  await wc.executeJavaScript(outputFiles.find(f => f.path.endsWith('.js')).text)
  const run = script => wc.executeJavaScript('(async()=>{' + script + '})()')
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
  await wait(300)
  const click = async (selector, n = 0) => {
    await run("document.querySelectorAll('" + selector + "')[" + n + '].click()')
    await wait(40)
  }
  const shoot = async (n, name) => {
    if (!process.env.CARREL_CARD_SHOTS) return
    await run("document.querySelectorAll('.learn')[" + n + "].scrollIntoView({block:'center'})")
    await run('document.getAnimations().forEach(animation => animation.finish())')
    await wc.capturePage()
    await wait(100)
    const image = (await wc.capturePage()).resize({width:win.getContentSize()[0]})
    require('node:fs').writeFileSync(require('node:path').join(process.env.CARREL_CARD_SHOTS, name + '.png'), image.toPNG())
  }
  assert.equal(await run("return document.querySelectorAll('.learn').length"), 12)
  assert.doesNotMatch(await run('return document.body.textContent'), /不可展示|思考过程|carrel-ui/)
  await shoot(0, 'timeline')
  assert.equal(await run("return getComputedStyle(document.querySelector('.event .cite')).display"), 'inline-flex')
  await click('.event .cite')
  assert.equal(await run('return store.getState().focusQuote?.quote'), '金属活字印刷')
  await click('.learn-timeline .learn-link')
  assert.equal(await run("return document.querySelectorAll('.event.active').length"), 3)
  await shoot(1, 'tradeoffs')
  await click('.learn-side summary')
  assert.equal(await run("return document.querySelector('.learn-side details').open"), true)
  await shoot(1, 'tradeoffs-open')
  await click('.learn-pros-cons .iui-seg-btn', 2)
  assert.equal(await run("return document.querySelectorAll('.learn-side:not([hidden])').length"), 1)
  await click('.learn-pros-cons .iui-seg-btn')
  await run("document.querySelectorAll('.learn-graph g')[1].dispatchEvent(new MouseEvent('click',{bubbles:true}))")
  assert.equal(await run("return document.querySelectorAll('.learn-graph path.lit').length"), 2)
  await shoot(10, 'diagram')
  await click('.learn-diagram .cite')
  assert.equal(await run('return store.getState().focusQuote?.quote'), '视线定位')
  await run('window.asked=[];store.setState({sendQuestion:q=>asked.push(q)})')
  await click('.learn-prompt-form .learn-symbols button')
  assert.match(await run("return document.querySelector('.learn-prompt-form').innerText"), /放大可选区域/)
  await click('.learn-prompt-form .learn-symbols button', 1)
  assert.deepEqual(await run('return asked'), [])
  await shoot(11, 'followup')
  await click('.learn-followup button')
  assert.deepEqual(await run('return asked'), [await run("return document.querySelector('.learn-followup span').innerText")])
  await click('.learn-task .cite')
  assert.equal(await run('return store.getState().focusQuote?.quote'), '两点之间的欧氏距离')
  await click('.learn-task input')
  await click('.learn-checklist .iui-card-action')
  assert.match(await run('return notes.getState().draft.content'), /- \[x\].*\[\[c1\]\]/)
  await run('notes.getState().closeDraft()')
  await shoot(2, 'tasks')
  await click('.learn-flip')
  await shoot(3, 'flash')
  await click('.learn-deck .learn-main')
  await click('.learn-flip')
  await click('.learn-deck .learn-actions:last-child button')
  await click('.learn-flashcards .learn-main')
  assert.match(await run("return document.querySelector('.learn-deck').innerText"), /正则化/)
  await click('.learn-choice button')
  await shoot(4, 'quiz')
  assert.match(await run("return document.querySelector('.learn-feedback').innerText"), /答案是 B/)
  await click('.learn-quiz .learn-main')
  await click('.learn-choice button', 1)
  await click('.learn-symbols button', 1)
  assert.match(await run("return document.querySelector('.learn-formula').innerText"), /目标宽度/)
  assert.equal(await run("return !!document.querySelector('.learn-math .katex-html [style*=background]')"), true)
  await shoot(5, 'formula')
  await click('.learn-chart .iui-seg-btn', 1)
  await click('.learn-legend button')
  assert.equal(await run("return document.querySelectorAll('.learn-chart svg path').length"), 1)
  await click('.learn-chart .iui-seg-btn', 2)
  assert.equal(await run("return document.querySelectorAll('.learn-chart tbody tr').length"), 3)
  await shoot(6,'table')
  await click('.learn-chart .iui-seg-btn', 0)
  await shoot(6, 'chart')
  const curve = () => run("return document.querySelector('.learn-simulator .learn-plot path').getAttribute('d')")
  const before = await curve()
  await run("const el=document.querySelector('input[type=range]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'1'); el.dispatchEvent(new Event('input',{bubbles:true}))")
  await run("document.querySelector('input[type=range]').dispatchEvent(new PointerEvent('pointerup',{bubbles:true}))")
  await wait(80)
  assert.notEqual(await curve(), before)
  await shoot(7, 'experiment')
  await shoot(8, 'softmax')
  await shoot(9, 'descent')
  await click('.learn-simulator .learn-actions button', 1)
  await click('.learn-simulator .iui-card-action')
  assert.match(await run('return notes.getState().draft.content'), /标准差 σ = 2/)
  await run('notes.getState().closeDraft()')
  assert.ok(await run('return store.getState().flushState()'))
  await run('store.setState({messages:[]})')
  await wait(50)
  await run('store.setState({messages:saved.messages})')
  await wait(80)
  assert.deepEqual(await run("return [document.querySelector('.learn-task input').checked,document.querySelector('.learn-deck').innerText.includes('正则化'),document.querySelector('.learn-quiz').innerText.includes('答对 1 / 2'),document.querySelectorAll('input[type=range]')[1].value]"), [true,true,true,'2'])
  for (const width of [320, 640]) {
    win.setContentSize(width, 900)
    await wait(100)
    assert.deepEqual(await run("return [...document.querySelectorAll('.learn,.learn-content,.chat')].filter(el=>el.scrollWidth>el.clientWidth+2).map(el=>el.className)"), [])
    await shoot(7, 'experiment-' + width)
    await shoot(1, 'tradeoffs-' + width)
    await shoot(10, 'diagram-' + width)
  }
  await run(`const {messages} = store.getState()
    const raw = messages.slice(0,3).map(m=>m.content).join('\\n')
    const stream = { id:'stream',sessionId:'s',fileId:'a',role:'assistant',status:'streaming',content:'' }
    store.setState({messages:[stream],streaming:{messageId:'stream',reqId:'req',sessionId:'s',cards:cardPolicy('人机交互发展阶段是什么',true)}})
    const send = store.getState().handleAIEvent
    send({type:'reasoning',reqId:'req',delta:'内部推理'})
    send({type:'delta',reqId:'req',delta:raw})
  `)
  await wait(100)
  assert.equal(await run("return document.querySelectorAll('.learn').length"), 2)
  assert.doesNotMatch(await run("return document.querySelector('.chat').innerText"), /内部推理|carrel-ui/)
  await run("store.getState().handleAIEvent({type:'done',reqId:'req',reasoning:'内部推理'})")
  await wait(80)
  const message = await run('return store.getState().messages[0]')
  assert.equal(message.status, 'done')
  assert.equal(message.reasoning, undefined)
  assert.equal(message.content.match(/carrel-ui/g).length, 2)
  assert.match(message.content, /- \[ \] 手算/)
  console.log('Chat learning cards passed')
  app.quit()
}).catch(error => { console.error(error); app.exit(1) })
