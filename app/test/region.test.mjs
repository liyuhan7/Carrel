import test from 'node:test'
import assert from 'node:assert/strict'
import { cropBounds, overlaps, usableBox } from '../src/region/bounds.ts'

test('clip a region to its rotated page without extending the crop to the full page', () => {
  assert.deepEqual(cropBounds({type:'rect',rect:[-.1,.5,.6,.8]}), [0,.5,.5,.5])
  assert.equal(cropBounds({type:'ellipse',rect:[.5,.4,0,.2]}), null)
  assert.equal(cropBounds({type:'ink',points:[]}), null)
  const line = cropBounds({type:'arrow',from:[0,0],to:[.5,0]})
  assert.ok(line[3] > 0 && line[0] === 0)
  assert.ok(overlaps(line,[.3,0,.1,.01]))
  assert.ok(!overlaps(line,[.3,.5,.1,.01]))
})

test('temporary boxes reject clicks and narrow slivers at the current display scale', () => {
  assert.equal(usableBox(null, 900, 900), false)
  assert.equal(usableBox([0,0,.5,.01], 400, 600), false)
  assert.equal(usableBox([0,0,.5,.01], 800, 1200), true)
})

import { answerRegion, checkRegionFile } from '../src/region/source.ts'

test('a region is separate from quoted passages and keeps geometry and annotation identity', () => {
  const selector = { type:'document-region', page:2, annotationId:'a2', geometry:{ type:'ellipse', rect:[.2,.3,.6,.5] } }
  const message = { page:2, originAnnotationId:'a2', evidence:{ region:true, hash:'v1', regionDraft:{ selector, revision:'v1:preview' } } }
  assert.deepEqual(answerRegion(message,'r2'), { resourceId:'r2', revision:'v1:preview', selector, selected:true, relation:'derived_from' })
  const passive = answerRegion({ ...message, originAnnotationId:undefined },'r2')
  assert.equal(passive.selector.annotationId, undefined)
  assert.deepEqual(passive.selector.geometry, selector.geometry)
  delete message.evidence.regionDraft
  assert.equal(answerRegion(message,'r2'), undefined)
  message.evidence.rects = [[0,0,.2,.5]]
  assert.equal(answerRegion(message,'r2').selector.geometry.type, 'rect')
  message.evidence.region = false
  assert.equal(answerRegion(message,'r2'), undefined)
})

test('blocked region navigation on replaced, missing or reconverted documents', async t => {
  const file = { kind:'pptx', path:'doc', hash:'v1', pageCount:2,
    pdfPreview:{ sourceHash:'v1', pdfHash:'p1', path:'preview' } }
  globalThis.window = { cs:{ probe:async path => ({ hash:path === 'doc' ? 'v1' : 'p1' }) } }
  t.after(() => { delete globalThis.window })
  await checkRegionFile(file,'v1:p1',2)
  await assert.rejects(checkRegionFile(file,'v1:p2',2))
  await assert.rejects(checkRegionFile(file,'v1:p1',3))
  window.cs.probe = async () => ({ hash:'replaced' })
  await assert.rejects(checkRegionFile(file,'v1:p1',2))
  window.cs.probe = async () => { throw Error('missing') }
  await assert.rejects(checkRegionFile(file,'v1:p1',2))
})

import { answerSources } from '../src/notes/answerSources.ts'

test('full and partial answer drafts preserve the region separately from inline citations', async () => {
  const evidence = { hash:'pdf', region:true, rects:[[.3,.1,.2,.2]] }
  const message = { id:'m', sessionId:'s', fileId:'b', page:1, content:'reply', evidence }
  for (const excerpt of [false,true]) {
    const { candidates } = await answerSources(message,'rep',excerpt,[{id:'a',name:'same'},{id:'b',name:'same'}],
      async ref => ({ id:'resource-'+ref.sourceId }))
    assert.equal(candidates.length,2)
    assert.equal(candidates[1].selector.type,'document-region')
    assert.equal(candidates[1].resourceId,'resource-b')
    assert.equal(candidates[1].revision,'pdf')
  }
})

import { buildAnswerCaptureMarkdown, regionCaptureMarkdown } from '../src/notes/capture.ts'
import { docToMarkdown, markdownToEditorHtml } from '../src/notes/markdownCodec.ts'
import { renderNoteMarkdown } from '../src/lib/markdownDoc.ts'

test('each crop and its adjacent source share the same link through edit and reading view', () => {
  const text = regionCaptureMarkdown('img-1.jpg', 1, '思考', 'A[1].pdf', true).replaceAll('csref:NEW1', 'csref:own')
  assert.match(text, /> 思考/)
  assert.match(markdownToEditorHtml(text), /title="csref:own"/)
  const image = docToMarkdown({ type:'doc', content:[{type:'image',attrs:{
    title:'csref:own', src:'note-asset:img-1.jpg', alt:'第 1 页框选截图'
  }}] })
  assert.equal(image, text.split('\n')[0])
  const html = renderNoteMarkdown(text).blocks.map(b=>b.html).join('')
  assert.equal(html.match(/data-ref="own"/g).length,2)
  assert.match(html,/data-local-src="note-asset:img-1.jpg"/)
  const plain = regionCaptureMarkdown('img-2.jpg',1,'','doc',false)
  assert.equal(plain,'![第 1 页框选截图](note-asset:img-2.jpg)')
})

test('deselecting the region removes its screenshot as well as its link', () => {
  const candidates = [{ selected:true, selector:{ type:'message' } },
    { selected:true, selector:{ type:'document-region', page:1 }, regionImageId:'img-1.jpg' }]
  const capture = () => buildAnswerCaptureMarkdown({content:'answer',candidates})
  assert.match(capture(), /img-1.jpg "csref:NEW2"/)
  candidates[0].selected = false
  assert.match(capture(), /img-1.jpg "csref:NEW1"/)
  candidates[1].selected = false
  assert.equal(capture(),'answer')
})
