// Preview for a library file: page one for PDFs and converted Office PDFs,
// the real text opening for Markdown, the image itself for pictures, and a badge otherwise.
import { useEffect, useState } from 'react'
import type { FileRec } from '../types'
import { TypeBadge } from './TypeBadge'
import { cachedPdf, loadPdf } from '../lib/pdf'
import { effectivePdfPath, isPdfMode } from '../lib/office'
import { textCache as storeTextCache } from '../store'

interface ThumbEntry {
  url: string
  landscape: boolean
}

const imageCache = new Map<string, ThumbEntry>()
const textOpeningCache = new Map<string, string[]>()

function keyOf (file: FileRec, width: number): string {
  const pdfHash = file.pdfPreview?.sourceHash === file.hash ? file.pdfPreview.pdfHash : ''
  const dpr = typeof window !== 'undefined' ? Math.round((window.devicePixelRatio || 1) * 10) : 20
  return `${file.id}:${file.hash}:${pdfHash}:${width}:${dpr}`
}

async function renderPdfThumb (file: FileRec, pdfPath: string, width: number): Promise<ThumbEntry | null> {
  let doc = file.kind === 'pdf' ? cachedPdf(file.id) : undefined
  if (!doc) {
    const bytes = await window.cs.readBytes(pdfPath)
    const cacheKey = file.kind === 'pdf' ? file.id : `${file.id}:thumb:${file.pdfPreview?.pdfHash ?? ''}`
    doc = await loadPdf(cacheKey, bytes)
  }
  const page = await doc.getPage(1)
  const base = page.getViewport({ scale: 1 })
  const landscape = base.width > base.height * 1.1
  // Render at >=2x device pixel density so fine text stays crisp on HiDPI screens.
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
  return { url: canvas.toDataURL('image/png'), landscape }
}

async function renderImageThumb (file: FileRec): Promise<ThumbEntry | null> {
  const bytes = await window.cs.readBytes(file.path)
  const ext = file.ext.toLowerCase() === 'jpg' ? 'jpeg' : file.ext.toLowerCase()
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
  const url = URL.createObjectURL(new Blob([buffer], { type: `image/${ext}` }))
  const landscape = await new Promise<boolean>((resolve) => {
    const img = new Image()
    img.onload = () => resolve(img.naturalWidth > img.naturalHeight * 1.1)
    img.onerror = () => resolve(false)
    img.src = url
  })
  return { url, landscape }
}

async function renderTextOpening (file: FileRec): Promise<string[] | null> {
  const key = `${file.id}:${file.hash}`
  const cached = textOpeningCache.get(key)
  if (cached) return cached
  const raw = storeTextCache.get(file.id)?.[0] ?? (await window.cs.readText(file.path))
  if (!raw.trim()) return null
  const lines = raw
    .split('\n')
    .map((line) =>
      line
        .replace(/^#{1,6}\s*/, '')
        .replace(/^>\s*/, '')
        .replace(/^[-*+]\s+/, '· ')
        .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
        .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/[*`]/g, '')
        .trim()
    )
    .filter(Boolean)
    .slice(0, 9)
  if (lines.length) textOpeningCache.set(key, lines)
  return lines.length ? lines : null
}

export function FilePreview ({ file, width = 180, className = '', fill = false }: {
  file: FileRec
  width?: number
  className?: string
  /** Let CSS own the box (full-bleed previews); width only sets render resolution. */
  fill?: boolean
}) {
  const key = keyOf(file, width)
  const textKey = `${file.id}:${file.hash}`
  const [thumb, setThumb] = useState<ThumbEntry | null>(() => imageCache.get(key) ?? null)
  const [lines, setLines] = useState<string[] | null>(() => textOpeningCache.get(textKey) ?? null)
  const lastFileIdRef = useState(() => ({ current: file.id }))[0]

  const usePdf = isPdfMode(file)

  useEffect(() => {
    let cancelled = false
    const fileChanged = lastFileIdRef.current !== file.id
    lastFileIdRef.current = file.id

    if (usePdf || file.kind === 'image') {
      setLines(null)
      const hit = imageCache.get(key)
      if (hit) {
        setThumb(hit)
        return
      }
      if (fileChanged) setThumb(null)
      void (async () => {
        try {
          const next = usePdf
            ? await renderPdfThumb(file, effectivePdfPath(file), width)
            : await renderImageThumb(file)
          if (!next) return
          imageCache.set(key, next)
          if (!cancelled) setThumb(next)
        } catch {
          // Fall back to type badge.
        }
      })()
      return () => {
        cancelled = true
      }
    }

    if (file.kind === 'md') {
      setThumb(null)
      const hit = textOpeningCache.get(textKey)
      if (hit) {
        setLines(hit)
        return
      }
      setLines(null)
      void (async () => {
        try {
          const next = await renderTextOpening(file)
          if (next && !cancelled) setLines(next)
        } catch {
          // Fall back to type badge.
        }
      })()
      return () => {
        cancelled = true
      }
    }

    setThumb(null)
    setLines(null)
  }, [file.id, file.path, file.hash, file.kind, file.pdfPreview?.pdfHash, width, key, textKey, usePdf])

  const showText = file.kind === 'md' && lines && lines.length > 0
  const isLandscape = Boolean(thumb?.landscape)

  return (
    <div
      className={`file-preview ${showText ? 'is-text' : ''} ${isLandscape ? 'is-landscape' : ''} ${className}`.trim()}
      style={fill || isLandscape ? undefined : { width }}
    >
      {thumb ? (
        <img src={thumb.url} alt="" />
      ) : showText ? (
        <div className="file-preview-text" aria-hidden="true">
          {lines.slice(0, 8).map((line, index) => (
            <p key={index}>{line}</p>
          ))}
        </div>
      ) : (
        <div className="file-preview-fallback" aria-hidden="true">
          <TypeBadge kind={file.kind} ext={file.ext} />
        </div>
      )}
    </div>
  )
}
