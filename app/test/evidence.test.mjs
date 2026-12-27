import test from 'node:test'
import assert from 'node:assert/strict'
import { assembleContext } from '../src/lib/contextEngine.ts'
import { parseAnswer } from '../src/lib/verify.ts'
import { buildAnswerCaptureMarkdown } from '../src/notes/capture.ts'

test('deselected document cannot reuse the remaining citation on the same page', () => {
  const content = buildAnswerCaptureMarkdown({
    content:'甲[[D1:p3]]乙[[D2:p3]]', docKeyToResourceId:{ D1:'a',D2:'b' },
    candidates:['a','b'].map(id=>({resourceId:id,selected:id==='b',selector:{type:'document-text',page:3}}))
  })
  assert.equal(content,'甲乙[第 3 页](csref:NEW1)\n\n[资料 · 第 3 页](csref:NEW1)')
})
test('citation comparison preserves decimals, brackets, member access and identifier case',()=>{
  for (const [a,b] of [['double x = 3.14','double x = 314'],['a[b] = val','ab = val'],['value = item.get()', 'value = itemget'],['const value = 1', 'const VALUE = 1']]) {
    assert.equal(parseAnswer('@cite 1 | '+b,[a]).citations.length,0)
  }
})

const activeFile = { id:'f', name:'lecture', pages:['First page','Second page'] }
const base = {activeFile, scopedFiles:[activeFile], page:1, question:'Explain', history:[], selection:{text:'First page'}, scopedNotes:[{id:'n',title:'Memo',body:'memo text'}]}
test('the evidence records actual focus, never inactive selections or excluded notes', () => {
  assert.equal(assembleContext({...base, scope:'page'}).evidence.text, undefined)
  const result = assembleContext({...base,scope:'selection',selection:{text:'段落'.repeat(7000)}})
  assert.equal(result.evidence.truncated, true)
  assert.ok(result.messages.at(-1).content.includes(result.evidence.text))
  assert.equal(result.evidence.notes, undefined)
  assert.deepEqual(assembleContext({...base,scope:'file'}).evidence.notes,['Memo'])
})
test('retrieved receipts only name pages injected into this request', () => {
  const activeFile = {...base.activeFile, pages:Array(60).fill('First sentence. '.repeat(500))}
  const result = assembleContext({...base,activeFile,scopedFiles:[activeFile],scope:'file',contextWindow:8000})
  assert.equal(result.receipt.mode,'retrieved')
  assert.equal(result.evidence.pages[0].pages.length,result.receipt.pagesIncluded)
  for (const n of result.evidence.pages[0].pages) assert.ok(result.messages.at(-1).content.includes('【第 '+n+' 页】'))
})
test('opposite operators never become verified evidence', () => {
  for (const [original,fake] of [['if (x < 10)','if (x > 10)'], ['if (a == b)','if (a != b)'], ['count++','count--']]) {
    assert.equal(parseAnswer('@cite 1 | '+fake,[original]).citations.length,0)
  }
})
