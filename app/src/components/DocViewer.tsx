import { lazy, Suspense, useEffect, useState } from 'react'
import { useStore } from '../store'
import type { FileRec } from '../types'
import type { DomSelectPayload } from '../lib/domPreview'
import '../motion.css'

const MarkdownViewer = lazy(() => import('./viewers/MarkdownViewer').then((m) => ({ default: m.MarkdownViewer })))

export interface DocViewerProps {
  file: FileRec
  zoom: number
  searchTerm: string
  matchIndex: number
  mdShowToc: boolean
  mdShowSource: boolean
  converting?: boolean
  onMatchCount: (count: number) => void
  onSelect: (payload: DomSelectPayload) => void
  onRetryConvert?: () => void
}

export function DocViewer ({
  file,
  zoom,
  searchTerm,
  matchIndex,
  mdShowToc,
  mdShowSource,
  converting,
  onMatchCount,
  onSelect,
  onRetryConvert
}: DocViewerProps) {
  if (file.kind === 'image') return <ImageViewer file={file} zoom={zoom} />
  if (file.kind === 'md') {
    return (
      <Suspense fallback={<DocSkeleton label="正在打开文档…" />}>
        <MarkdownViewer
          key={file.id}
          file={file}
          zoom={zoom}
          searchTerm={searchTerm}
          matchIndex={matchIndex}
          showToc={mdShowToc}
          showSource={mdShowSource}
          onMatchCount={onMatchCount}
          onSelect={onSelect}
        />
      </Suspense>
    )
  }
  if (file.kind === 'docx' || file.kind === 'pptx') {
    return <OfficePending file={file} converting={Boolean(converting)} onRetry={onRetryConvert} />
  }
  return <Unsupported file={file} />
}

function OfficePending ({ file, converting, onRetry }: {
  file: FileRec
  converting: boolean
  onRetry?: () => void
}) {
  const revealFile = useStore((s) => s.revealFile)
  if (converting) {
    return <DocSkeleton label="正在转换为 PDF 预览…" />
  }
  return (
    <div className="doc-empty">
      <h2>{file.name}</h2>
      <p className="muted">{file.previewError || '尚未生成 PDF 预览'}</p>
      <div className="row">
        {onRetry ? (
          <button type="button" className="btn btn-primary" onClick={onRetry}>
            重新转换
          </button>
        ) : null}
        <button type="button" className="btn" onClick={() => revealFile(file.id)}>
          在文件夹中显示
        </button>
      </div>
    </div>
  )
}

function ImageViewer ({ file, zoom }: { file: FileRec; zoom: number }) {
  const [url, setUrl] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let objectUrl: string | undefined
    let cancelled = false
    ;(async () => {
      try {
        const bytes = await window.cs.readBytes(file.path)
        objectUrl = URL.createObjectURL(new Blob([bytes.buffer as ArrayBuffer]))
        if (!cancelled) setUrl(objectUrl)
      } catch (err) {
        if (!cancelled) setError((err as Error).message)
      }
    })()
    return () => {
      cancelled = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [file.id, file.path])

  if (error) return <div className="doc-error">{error}</div>
  if (!url) return <DocSkeleton label="正在打开图片…" kind="image" />
  return (
    <div className="image-stage">
      <img src={url} alt={file.name} style={{ width: `${Math.round(zoom * 100)}%` }} />
    </div>
  )
}

function DocSkeleton ({ label, kind = 'page' }: { label: string; kind?: 'page' | 'image' }) {
  return (
    <div className="doc-loading doc-skeleton" role="status" aria-live="polite" aria-label={label}>
      <div className={`doc-skeleton-paper${kind === 'image' ? ' is-image' : ''}`} aria-hidden="true">
        {kind === 'image' ? (
          <div className="doc-skeleton-frame" />
        ) : (
          <>
            <div className="doc-skeleton-line is-title" />
            <div className="doc-skeleton-line" />
            <div className="doc-skeleton-line is-med" />
            <div className="doc-skeleton-line is-short" />
            <div className="doc-skeleton-gap" />
            <div className="doc-skeleton-line" />
            <div className="doc-skeleton-line" />
            <div className="doc-skeleton-line is-med" />
          </>
        )}
      </div>
      <p className="doc-skeleton-label">{label}</p>
    </div>
  )
}

function Unsupported ({ file }: { file: FileRec }) {
  const revealFile = useStore((s) => s.revealFile)
  return (
    <div className="doc-empty">
      <h2>{file.name}</h2>
      <button type="button" className="btn" onClick={() => revealFile(file.id)}>
        在文件夹中显示
      </button>
    </div>
  )
}
