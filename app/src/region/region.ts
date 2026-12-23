import type { Rect } from '../shared/contracts/content'
import type { SelectionDraft } from '../shared/contracts/reader'
import type { FileRec } from '../types'
import { cachedPdf, loadPdf, pdfjs, type PageImage } from '../lib/pdf'
import { effectivePdfPath } from '../lib/office'
import { checkRegionFile } from './source'
import { cropBounds, overlaps } from './bounds'

export async function regionInput (file: FileRec, draft: Extract<SelectionDraft, {kind:'region'}>, vision: boolean) {
  const { selector } = draft
  const box = cropBounds(selector.geometry)
  if (!box) throw new Error('选区已失效，请重新框选。')
  await checkRegionFile(file, draft.revision, selector.page)
  const doc = cachedPdf(file.id) ?? await loadPdf(file.id, await window.cs.readBytes(effectivePdfPath(file) || file.path))
  const page = await doc.getPage(selector.page)
  const base = page.getViewport({ scale: 1 })
  const screenshot = async (): Promise<PageImage> => {
    const scale = Math.min(4, 1440 / Math.max(box[2]*base.width, box[3]*base.height))
    const viewport = page.getViewport({ scale })
    const canvas = document.createElement('canvas')
    canvas.width = Math.ceil(viewport.width * box[2])
    canvas.height = Math.ceil(viewport.height * box[3])
    if (canvas.width < 5 || canvas.height < 5) throw new Error('选区太小，请扩大后再提问。')
    await page.render({ canvas, viewport, transform: [1,0,0,1,-box[0]*viewport.width,-box[1]*viewport.height] }).promise
    const image: PageImage = { mediaType: 'image/jpeg', data: canvas.toDataURL('image/jpeg', .92).split(',')[1], width: canvas.width, height: canvas.height }
    return image
  }
  if (vision) {
    const image = await screenshot()
    return { image, screenshot: async () => image, text: '请重点分析随附的区域截图，结合本页文字解答。' }
  }
  const lines: string[] = []
  for (const item of (await page.getTextContent()).items) {
    if (!('str' in item) || !item.str.trim()) continue
    const [a,b,c,d,x,y] = pdfjs.Util.transform(base.transform, item.transform)
    const len = Math.hypot(a,b) || 1
    const w = a/len * item.width, h = b/len * item.width
    const bounds: Rect = [(x+Math.min(0,w)+Math.min(0,c))/base.width, (y+Math.min(0,h)+Math.min(0,d))/base.height,
      (Math.abs(w)+Math.abs(c))/base.width, (Math.abs(h)+Math.abs(d))/base.height]
    if (overlaps(bounds, box)) lines.push(item.str)
  }
  if (!lines.length) throw new Error('框内没有可提取的文字，请切换支持图片的模型后发送。')
  return { image: null, screenshot, text: '以下为框选区域覆盖的文字行，未提供图片：\n' + lines.join('\n') }
}

/** Keep bytes in the existing local image store, never in chat history. */
export async function saveRegionImage (image: PageImage) {
  const bytes = Uint8Array.from(atob(image.data), char => char.charCodeAt(0))
  const saved = await window.cs.saveNoteImage(bytes, image.mediaType)
  return saved.assetId
}
