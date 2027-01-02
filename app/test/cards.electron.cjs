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
      "import { WysiwygEditor } from './src/notes/WysiwygEditor'",
      "import { useStore, textCache } from './src/store'",
      "import { useNoteUi } from './src/notes/ui'",
      "import { cardPolicy } from './src/lib/cardPolicy.ts'",
      "import { cards } from './test/cards.fixture.mjs'",
      "import './src/styles.css'",
      "cards[0].events[0].detail += ' [[c2]]'",
      "cards[10].layers[1][0].source = '[[c3]]'",
      "document.body.className = 'app'",
      'window.store = useStore; window.notes = useNoteUi; window.cardPolicy = cardPolicy',
      "window.mountNoteCard = (md) => { const host = document.createElement('div'); host.id='note-host'; document.body.appendChild(host); window.noteMd = md; window.openedRefs = []; const emptyStatus = { links:{}, anchors:{}, resources:{}, files:[], notes:[], refs:[] }; createRoot(host).render(<div><WysiwygEditor noteId='n1' markdown={md} statusInput={emptyStatus} onChangeMarkdown={v => window.noteMd = v} onOpenRef={id => window.openedRefs.push(id)} onRequestRewrite={()=>{}} onRequestInsertSource={()=>{}} onRequestPickImage={()=>{}} onNotify={()=>{}} /></div>) }",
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
  assert.equal(await run("return document.querySelectorAll('.iui-card-action').length"), 11)
  assert.equal(await run("return document.querySelector('.learn-prompt-form .iui-card-action')"), null)
  assert.doesNotMatch(await run('return document.body.textContent'), /不可展示|思考过程|carrel-ui/)
  await shoot(0, 'timeline')
  assert.equal(await run("return getComputedStyle(document.querySelector('.event .cite')).display"), 'inline-flex')
  await click('.event .cite')
  assert.equal(await run('return store.getState().focusQuote?.quote'), '金属活字印刷')
  await click('.learn-timeline .learn-link')
  assert.equal(await run("return document.querySelectorAll('.event.active').length"), 3)
  await shoot(1, 'tradeoffs')
  assert.equal(await run("return document.querySelector('.learn-pros-cons .learn-filters')"), null)
  assert.equal(await run("return document.querySelectorAll('.learn-pros-cons .learn-side').length"), 2)
  assert.equal(await run("return getComputedStyle(document.querySelector('.learn-side-list')).listStyleType"), 'none')
  assert.match(await run("return document.querySelector('.learn-pros-cons').innerText"), /优势[\s\S]*把常用命令存成脚本[\s\S]*局限[\s\S]*用户需要记住命令名和参数[\s\S]*常用操作放在界面上/)
  await run("document.querySelectorAll('.learn-graph g')[1].dispatchEvent(new MouseEvent('click',{bubbles:true}))")
  assert.equal(await run("return document.querySelectorAll('.learn-graph path.lit').length"), 2)
  await shoot(10, 'diagram')
  await click('.learn-diagram .cite')
  assert.equal(await run('return store.getState().focusQuote?.quote'), '视线定位')
  await run("window.asked=[];store.setState({sendQuestion:()=>new Promise(resolve=>{window.rejectSend=()=>resolve()})});document.querySelector('.chat').scrollTop=0")
  await click('.learn-prompt-form .learn-symbols button')
  assert.match(await run("return document.querySelector('.learn-prompt-form').innerText"), /放大可选区域/)
  await click('.learn-prompt-form .learn-symbols button', 1)
  assert.deepEqual(await run('return asked'), [])
  await shoot(11, 'followup')
  const expectedFollowup = await run("return document.querySelector('.learn-followup span').innerText")
  await click('.learn-followup button')
  assert.equal(await run("return document.querySelector('.learn-followup button').disabled"), true)
  await run('rejectSend()')
  await wait(60)
  assert.equal(await run("return document.querySelector('.learn-followup button').disabled"), false)
  assert.equal(await run("return document.querySelector('.learn-followup span').innerText"), expectedFollowup)
  await run("store.setState({sendQuestion:async q=>{asked.push(q);return true}})")
  await click('.learn-followup button')
  assert.deepEqual(await run('return asked'), [expectedFollowup])
  assert.equal(await run("const c=document.querySelector('.chat'); return c.scrollHeight - c.scrollTop - c.clientHeight < 4"), true)
  assert.equal(await run("return document.querySelector('.learn-followup button')"), null)
  assert.match(await run("return document.querySelector('.learn-followup-done').innerText"), /已发送/)
  assert.equal(await run("return [...document.querySelectorAll('.learn-prompt-form .learn-symbols button')].every(b=>b.disabled)"), true)
  await click('.learn-prompt-form .learn-symbols button', 2)
  assert.equal(await run("return document.querySelector('.learn-prompt-form .learn-symbols button[aria-pressed=true]').innerText"), '误触发')
  await click('.learn-task .cite')
  assert.equal(await run('return store.getState().focusQuote?.quote'), '两点之间的欧氏距离')
  await click('.learn-task input')
  await click('.learn-checklist .iui-card-action')
  assert.match(await run('return notes.getState().draft.content'), /```carrel-ui[\s\S]*"type":"checklist"/)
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
  assert.deepEqual(await run("const t=document.querySelector('.learn-chart table'),w=t.parentElement; return [getComputedStyle(t).display, t.getBoundingClientRect().width >= w.clientWidth - 2]"), ['table', true])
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
  assert.ok(await run('return store.getState().flushState()'))
  await run('store.setState({messages:[]})')
  await wait(50)
  await run('store.setState({messages:saved.messages})')
  await wait(80)
  assert.deepEqual(await run("return [document.querySelector('.learn-task input').checked,document.querySelector('.learn-deck').innerText.includes('正则化'),document.querySelector('.learn-quiz').innerText.includes('答对 1 / 2'),document.querySelectorAll('input[type=range]')[1].value,document.querySelector('.learn-followup button')===null,document.querySelector('.learn-prompt-form .learn-symbols button').disabled]"), [true,true,true,'2',true,true])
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
  assert.equal(message.reasoning, '内部推理')
  assert.doesNotMatch(await run("return document.querySelector('.chat').innerText"), /内部推理|carrel-ui/)
  assert.equal(message.content.match(/carrel-ui/g).length, 2)
  assert.match(message.content, /- \[ \] 手算/)
  const recap = '**问答整理**\n\n**Q1：如何确定目标？**  \n通过视线定位。[[c3]]\n\n**Q2：如何确认？**\n捏合手指。'
  await run(`const user = {id:'q',sessionId:'s',fileId:'a',role:'user',content:'整理一下问答'}
    const answer = {...saved.messages[10],questionMessageId:'q',content:${JSON.stringify(recap)}}
    store.setState({messages:[user,answer]})`)
  await wait(100)
  assert.equal(await run("return document.querySelectorAll('.learn-qa .learn-choice').length"), 2)
  await click('.learn-qa .cite')
  assert.equal(await run('return store.getState().focusQuote?.quote'), '视线定位')
  await click('.learn-flashcards .learn-link')
  assert.equal(await run("return document.querySelectorAll('.learn-qa .iui-rich').length"), 2)
  await click('.learn-flashcards .iui-seg-btn', 1)
  await click('.learn-flip')
  assert.match(await run("return document.querySelector('.learn-face').innerText"), /通过视线定位/)
  await run("store.getState().setEnableSmartUi(false)")
  await wait(80)
  assert.equal(await run("return document.querySelector('.learn')"), null)
  await run(`const [q,a]=store.getState().messages
    store.setState({messages:[{...q,content:'只用文字整理问答'},a]})
    store.getState().setEnableSmartUi(true)`)
  await wait(80)
  assert.equal(await run("return document.querySelector('.learn')"), null)
  assert.equal(await run('return store.getState().messages[1].content'), recap)
  // A reply promising tabs without actually supplying a valid widget can
  // still use the previous turn's algorithm and the current example.
  win.setContentSize(420, 680)
  await run(`const q = {id:'q1',sessionId:'s',fileId:'a',role:'user',content:'做一个冒泡排序的算法可视化'}
    const a = {id:'a1',sessionId:'s',fileId:'a',role:'assistant',status:'done',content:'从左到右比较相邻元素。',questionMessageId:'q1'}
    const follow = {...q,id:'q2',content:'我希望可以一个一个点下一步，每一步展示数组对应状态'}
    const stream = {...a,id:'a2',questionMessageId:'q2',status:'streaming',content:''}
    store.setState({messages:[q,a,follow,stream],streaming:{messageId:'a2',reqId:'sort',sessionId:'s',cards:cardPolicy(follow.content,true)}})`)
  await wait(120)
  await run("store.getState().handleAIEvent({type:'done',reqId:'sort',text:'下面用一组标签页展示每一步。以 [5, 2, 9, 1] 为例。'})")
  await wait(120)
  assert.equal(await run("const c=document.querySelector('.chat'); return c.scrollHeight - c.scrollTop - c.clientHeight < 4"), true)
  const array = () => run("return [...document.querySelectorAll('.chat .algorithm-value')].map(cell=>Number(cell.textContent))")
  const control = i => click('.chat .algorithm-controls button', i)
  assert.deepEqual(await array(), [5,2,9,1])
  assert.equal(await run("return document.querySelector('.algorithm-controls button').disabled"), true)
  await control(2)
  assert.deepEqual(await array(), [2,5,9,1])
  assert.equal(await run("return document.querySelectorAll('.algorithm-cell.is-compared').length"), 2)
  await control(2)
  assert.deepEqual(await array(), [2,5,9,1])
  assert.match(await run("return document.querySelector('.algorithm-reading').innerText"), /保持原位/)
  await control(0)
  await control(0)
  assert.deepEqual(await array(), [5,2,9,1])
  await control(1)
  await wait(1450)
  await control(1)
  assert.deepEqual(await array(), [2,5,9,1])
  assert.ok(await run('return store.getState().flushState()'))
  const demo = await run('return saved.messages.at(-1)')
  assert.equal(demo.cardProgress[0].page, 1)
  await run('store.setState({messages:[]})')
  await wait(50)
  await run('store.setState({messages:saved.messages})')
  await wait(80)
  assert.deepEqual(await array(), [2,5,9,1])
  for (const width of [320,420,640]) {
    win.setContentSize(width, 920)
    await wait(100)
    assert.deepEqual(await run("return [...document.querySelectorAll('.learn-algorithm,.learn-content,.algorithm-array,.algorithm-controls,.chat')].filter(el=>el.scrollWidth>el.clientWidth+2).map(el=>el.className)"), [])
    await shoot(0, 'algorithm-' + width)
  }
  for (let i = 1; i < 6; i++) await control(2)
  assert.deepEqual(await array(), [1,2,5,9])
  assert.equal(await run("return document.querySelectorAll('.algorithm-cell.is-sorted').length"), 4)
  assert.equal(await run("return document.querySelectorAll('.algorithm-controls button')[2].disabled"), true)
  await control(3)
  assert.deepEqual(await array(), [5,2,9,1])
  await run(`const [q,a]=store.getState().messages
    store.setState(s=>({messages:[...s.messages,{...q,id:'q3'},{...a,id:'a3',status:'streaming',questionMessageId:'q3'}],
      streaming:{messageId:'a3',reqId:'sort2',sessionId:'s',cards:cardPolicy(q.content,true)}}))`)
  await wait(100)
  await run("document.querySelector('.chat').scrollTop = 0")
  await wait(100)
  await run("store.getState().handleAIEvent({type:'done',reqId:'sort2',text:'比较相邻元素。'})")
  await wait(100)
  assert.equal(await run("return document.querySelector('.chat').scrollTop"), 0)
  const stepsCard = '```carrel-ui\n' + JSON.stringify({ type: 'steps', title: '两步验证', steps: [{ title: '第一步', detail: '内容一' }, { title: '第二步', detail: '内容二' }] }) + '\n```'
  const cmpCard = '```carrel-ui\n' + JSON.stringify({ type: 'comparison', title: '两种交互隔阂', subjects: ['执行隔阂', '评估隔阂'], rows: [{ dimension: '目标', values: ['删去重复句', '删去重复句'] }, { dimension: '卡在哪里', values: ['不知道怎么做', '不确定做成了没'], highlight: true }], takeaway: '对照排查。' }) + '\n```'
  await run(`store.setState({messages:[{id:'st',sessionId:'s',fileId:'a',role:'assistant',status:'done',providerName:'Carrel',createdAt:1,content:${JSON.stringify(stepsCard + '\n\n' + cmpCard)}}]})`)
  await wait(80)
  assert.equal(await run("return getComputedStyle(document.querySelector('.iui-step-list')).listStyleType"), 'none')
  assert.equal(await run("return document.querySelector('.iui-comparison .iui-controls')"), null)
  assert.deepEqual(await run("const t=document.querySelector('.iui-table'),w=t.parentElement; return [getComputedStyle(t).display, t.getBoundingClientRect().width >= w.clientWidth - 2]"), ['table', true])
  const noteCardMd = '前文。\n\n```carrel-ui\n' + JSON.stringify({
    type: 'pros-cons', title: '原卡片标题', proLabel: '收益', conLabel: '代价',
    pros: [{ title: '减少误删', detail: '关键步骤可二次确认 [〔1〕](csref:link-1)' }],
    cons: [{ title: '打断思路', detail: '高频操作里显得繁琐' }],
    takeaway: '按风险分级。'
  }) + '\n```'
  await run(`window.mountNoteCard(${JSON.stringify(noteCardMd)})`)
  await wait(120)
  assert.equal(await run("return document.querySelectorAll('#note-host .learn-pros-cons').length"), 1)
  await run("document.querySelector('#note-host .wysiwyg-card-stage a[data-ref]').click()")
  assert.deepEqual(await run('return window.openedRefs'), ['link-1'])
  await run("document.querySelector('#note-host .wysiwyg-card-bar button').click()")
  await wait(80)
  await run(`const ta = document.querySelector('#note-host .wysiwyg-card-textarea')
    ta.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    ta.focus()
    ta.setSelectionRange(3, 3)`)
  assert.equal(await run("return document.activeElement?.className"), 'wysiwyg-card-textarea')
  assert.notEqual(await run("const pm=document.querySelector('#note-host .ProseMirror'); pm.classList.add('ProseMirror-hideselection'); return getComputedStyle(document.querySelector('#note-host .wysiwyg-card-textarea')).caretColor"), 'rgba(0, 0, 0, 0)')
  assert.equal(await run("return document.querySelector('#note-host .wysiwyg-card-block').getAttribute('contenteditable')"), null)
  assert.match(await run("return document.querySelector('#note-host .wysiwyg-card-textarea').value"), /标题：原卡片标题/)
  assert.doesNotMatch(await run("return document.querySelector('#note-host .wysiwyg-card-textarea').value"), /"type"/)
  await run(`const ta = document.querySelector('#note-host .wysiwyg-card-textarea')
    const next = ta.value.replace('原卡片标题', '已改写标题')
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(ta, next)
    ta.dispatchEvent(new Event('input', { bubbles: true }))`)
  await wait(40)
  await run("document.querySelector('#note-host .wysiwyg-card-editor-right .btn-primary').click()")
  await wait(80)
  assert.match(await run("return document.querySelector('#note-host .wysiwyg-card-stage').innerText"), /已改写标题/)
  assert.match(await run('return window.noteMd'), /已改写标题/)
  await run("document.querySelectorAll('#note-host .wysiwyg-card-bar button')[1].click()")
  await wait(80)
  assert.match(await run("return document.querySelector('#note-host .wysiwyg-card-convert-preview').innerText"), /已改写标题/)
  assert.match(await run('return window.noteMd'), /```carrel-ui/)
  await run("document.querySelector('#note-host .wysiwyg-card-convert .btn-primary').click()")
  await wait(80)
  assert.equal(await run("return document.querySelector('#note-host .wysiwyg-card-block')"), null)
  assert.match(await run('return window.noteMd'), /已改写标题/)
  assert.doesNotMatch(await run('return window.noteMd'), /```carrel-ui/)
  assert.match(await run("return document.querySelector('#note-host .wysiwyg-convert-undo').innerText"), /撤回/)
  await run("document.querySelector('#note-host .wysiwyg-convert-undo-btn').click()")
  await wait(80)
  assert.equal(await run("return document.querySelectorAll('#note-host .wysiwyg-card-block').length"), 1)
  assert.match(await run('return window.noteMd'), /```carrel-ui/)
  // Repeated cards keep independent progress across note reloads.
  const checklist = ['~~~carrel-ui', JSON.stringify({ type:'checklist', title:'复习', items:[{title:'读课件'}] }), '~~~'].join('\n')
  const body = [checklist, checklist].join('\n\n')
  await run(`document.querySelector('#note-host').id='previous-host'
    store.setState({ notes:[{id:'n1',title:'自测',body:${JSON.stringify(body)},refs:[]}] })
    window.mountNoteCard(${JSON.stringify(body)})`)
  await wait(150)
  const checks = () => run("return [...document.querySelectorAll('#note-host .learn-task input')].map(e=>e.checked)")
  assert.deepEqual(await checks(), [false,false])
  await click('#note-host .wysiwyg-card-stage .learn-task input', 1)
  assert.deepEqual(await checks(), [false,true])
  await click('#note-host .wysiwyg-card-stage .learn-task input')
  assert.deepEqual(await checks(), [true,true])
  assert.ok(await run('return store.getState().flushState()'))
  assert.equal(await run('return saved.notes[0].body'), body)
  await run("store.setState({notes:[]})")
  await wait(60)
  assert.deepEqual(await checks(), [false,false])
  await run("store.setState({notes:saved.notes})")
  await wait(80)
  assert.deepEqual(await checks(), [true,true])
  await run(`document.querySelector('#note-host').id='checklist-host'
    const body = ${JSON.stringify(demo.content)}
    store.setState({notes:[{id:'n1',title:'排序',body,refs:[]}]})
    window.mountNoteCard(body)`)
  await wait(150)
  await click('#note-host .algorithm-controls button', 2)
  assert.deepEqual(await run("return [...document.querySelectorAll('#note-host .algorithm-value')].map(v=>Number(v.textContent))"), [2,5,9,1])
  assert.ok(await run('return store.getState().flushState()'))
  assert.equal(await run('return saved.notes[0].body'), demo.content)
  console.log('Chat learning cards passed')
  app.quit()
}).catch(error => { console.error(error); app.exit(1) })
