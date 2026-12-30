import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { useStore } from '../store'
import { displayFileName } from '../lib/format'
import { enqueueRender, isBlankPage, isSparseCover } from '../reader/previewPage'
import { clampPage } from '../reader/readingState'
import type { FileRec } from '../types'
import { TypeBadge } from './TypeBadge'
import { cachedPdf, loadPdf } from '../lib/pdf'
import { effectivePdfPath, isPdfMode } from '../lib/office'

const MarkdownThumbnail = lazy(() => import('./viewers/MarkdownThumbnail'))

interface ThumbEntry {
  url: string
  landscape: boolean
  sparse?: boolean
}

const imageCache = new Map<string, ThumbEntry>()
const fallbackCache = new Map<string, ThumbEntry>()

function canvasToUrl (canvas: HTMLCanvasElement): Promise<string> {
  if (typeof canvas.toBlob !== 'function') {
    return Promise.resolve(canvas.toDataURL('image/png'))
  }
  return new Promise((resolve) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(URL.createObjectURL(blob))
        return
      }
      canvas.toBlob((png) => {
        resolve(png ? URL.createObjectURL(png) : canvas.toDataURL('image/png'))
      }, 'image/png')
    }, 'image/webp', 0.88)
  })
}

function fallbackKeyOf (file: FileRec, page?: number): string {
  const pdfHash = file.pdfPreview?.sourceHash === file.hash ? file.pdfPreview.pdfHash : ''
  return `${file.id}:${file.hash}:${pdfHash}:${page ?? 'cover'}`
}

function keyOf (file: FileRec, width: number, page?: number): string {
  const pdfHash = file.pdfPreview?.sourceHash === file.hash ? file.pdfPreview.pdfHash : ''
  const dpr = typeof window !== 'undefined' ? Math.round((window.devicePixelRatio || 1) * 10) : 20
  return `${file.id}:${file.hash}:${pdfHash}:${width}:${dpr}:${page ?? 'cover'}`
}

function cachedThumbFor (file: FileRec, width: number, page?: number): { exact?: ThumbEntry; fallback?: ThumbEntry } {
  const exact = imageCache.get(keyOf(file, width, page))
  if (exact) return { exact }
  const direct = fallbackCache.get(fallbackKeyOf(file, page))
  if (direct) return { fallback: direct }
  return {}
}

function storeThumb (file: FileRec, width: number, page: number | undefined, entry: ThumbEntry) {
  imageCache.set(keyOf(file, width, page), entry)
  fallbackCache.set(fallbackKeyOf(file, page), entry)
}

async function renderPdfThumb (file: FileRec, pdfPath: string, width: number, requested?: number): Promise<ThumbEntry | null> {
  let doc = file.kind === 'pdf' ? cachedPdf(file.id) : undefined
  if (!doc) {
    const bytes = await window.cs.readBytes(pdfPath)
    const cacheKey = file.kind === 'pdf' ? file.id : `${file.id}:thumb:${file.pdfPreview?.pdfHash ?? ''}`
    doc = await loadPdf(cacheKey, bytes)
  }
  const first = requested === undefined ? 1 : clampPage(requested, doc.numPages)
  const last = requested === undefined ? Math.min(3, doc.numPages) : first
  for (let n = first; n <= last; n++) {
    const page = await doc.getPage(n)
    const base = page.getViewport({ scale: 1 })
    const landscape = base.width > base.height * 1.1
    const dpr = Math.min(3, Math.max(2, window.devicePixelRatio || 1))
    const targetWidth = Math.min(1280, Math.round((landscape ? Math.max(width, 280) : width) * dpr))
    const scale = targetWidth / Math.max(1, base.width)
    const viewport = page.getViewport({ scale })
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.floor(viewport.width))
    canvas.height = Math.max(1, Math.floor(viewport.height))
    const context = canvas.getContext('2d')
    if (!context) return null
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    await page.render({ canvas, canvasContext: context, viewport }).promise
    const imageData = context.getImageData(0, 0, canvas.width, canvas.height).data
    if (n < last && isBlankPage(imageData)) continue
    return {
      url: await canvasToUrl(canvas),
      landscape,
      sparse: requested === undefined ? isSparseCover(imageData, canvas.width, canvas.height) : false
    }
  }
  return null
}

async function renderImageThumb (file: FileRec): Promise<ThumbEntry | null> {
  const bytes = await window.cs.readBytes(file.path)
  const ext = file.ext.toLowerCase() === 'jpg' ? 'jpeg' : file.ext.toLowerCase()
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
  const url = URL.createObjectURL(new Blob([buffer], { type: `image/${ext}` }))
  const img = new Image()
  img.src = url
  try {
    await img.decode()
    return { url, landscape: img.naturalWidth > img.naturalHeight * 1.1 }
  } catch {
    URL.revokeObjectURL(url)
    return null
  }
}

const checking = new Map<string, ReturnType<typeof window.cs.probe>>()

function checkRevision (path: string) {
  const pending = checking.get(path)
  if (pending) return pending
  const task = window.cs.probe(path).finally(() => checking.delete(path))
  checking.set(path, task)
  return task
}

export function FilePreview ({ file, width = 180, page, className = '', fill = false, defer = false, sparseFallback }: {
  file: FileRec
  width?: number
  /** Explicit reading and citation pages must never advance past blank paper. */
  page?: number
  className?: string
  fill?: boolean
  /** Defer uncached high-resolution renders briefly so rapid selection or double-click stays instant. */
  defer?: boolean
  /** Optional replacement visual when an auto cover page is nearly blank white paper. */
  sparseFallback?: ReactNode
}) {
  const root = useRef<HTMLDivElement>(null)
  const key = keyOf(file, width, page)
  const color = useStore(s => s.courses.find(course => course.id === file.courseId)?.color)
  const [preview, setPreview] = useState<{ key: string; thumb?: ThumbEntry; status?: string }>()
  const current = !file.missing && preview?.key === key ? preview : undefined
  const thumb = current?.thumb
  const markdown = file.kind === 'md'
  const pdf = isPdfMode(file)

  useEffect(() => {
    if (file.missing) {
      setPreview(undefined)
      return
    }
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | null = null
    const existing = cachedThumbFor(file, width, page)

    const load = async () => {
      try {
        const info = await checkRevision(file.path)
        if (cancelled) return
        if (info.hash !== file.hash) {
          setPreview({ key, status: '已修改' })
          return
        }
        if (markdown || (!pdf && file.kind !== 'image')) {
          setPreview({ key })
          return
        }
        const hit = imageCache.get(key)
        if (hit) {
          setPreview({ key, thumb: hit })
          return
        }
        if (existing.fallback) setPreview({ key, thumb: existing.fallback })
        const next = pdf
          ? await enqueueRender(() => cancelled, () => renderPdfThumb(file, effectivePdfPath(file), width, page))
          : await renderImageThumb(file)
        if (cancelled) {
          if (next) URL.revokeObjectURL(next.url)
          return
        }
        if (!next) throw new Error()
        storeThumb(file, width, page, next)
        setPreview({ key, thumb: next })
      } catch {
        if (!cancelled) setPreview({ key, status: '无法预览' })
      }
    }

    const start = () => {
      if (defer && !existing.exact && pdf) {
        timer = setTimeout(() => { if (!cancelled) void load() }, existing.fallback ? 180 : 120)
      } else {
        void load()
      }
    }

    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting || cancelled) return
      observer.disconnect()
      start()
    })
    observer.observe(root.current!)
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
      observer.disconnect()
    }
  }, [file.path, file.missing, key, width, page, pdf, markdown, defer])

  const status = file.missing ? '文件缺失' : current?.status ?? (file.previewError ? '无法预览' : '')
  const fallback = (
    <div className="file-preview-fallback" style={{ borderColor: color }} aria-hidden="true">
      <TypeBadge kind={file.kind} ext={file.ext} />
      <strong>{displayFileName(file.name) || file.name}</strong>
      {status && <span>{status}</span>}
    </div>
  )
  const useSparseFallback = Boolean(thumb?.sparse && sparseFallback)
  return (
    <div ref={root} className={`file-preview ${markdown ? 'is-text' : ''} ${!useSparseFallback && thumb?.landscape ? 'is-landscape' : ''} ${useSparseFallback ? 'is-cover-art' : ''} ${className}`.trim()}
      style={fill || (!useSparseFallback && thumb?.landscape) ? undefined : { width }}>
      {useSparseFallback ? sparseFallback : markdown && current && !status ? (
        <Suspense fallback={fallback}>
          <MarkdownThumbnail key={key} file={file} fallback={fallback} />
        </Suspense>
      ) : thumb ? <img src={thumb.url} alt="" /> : fallback}
    </div>
  )
}
