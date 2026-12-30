import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { useFlowPosition } from './viewers/useFlowPosition'
import { useStore } from '../store'
import { IconCheck } from './Icons'
import { TypeBadge } from './TypeBadge'
import type { FileRec, OfficeRuntimeProgress } from '../types'
import type { DomSelectPayload } from '../lib/domPreview'
import '../motion.css'

const MarkdownViewer = lazy(() => import('./viewers/MarkdownViewer').then((m) => ({ default: m.MarkdownViewer })))

export interface DocViewerProps {
  file: FileRec
  resourceId: string | null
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
  resourceId,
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
  if (file.kind === 'image') {
    return <ImageViewer key={file.id + ':' + file.hash} file={file} resourceId={resourceId} zoom={zoom} />
  }
  if (file.kind === 'md') {
    return (
      <Suspense fallback={<DocSkeleton label="正在打开文档…" />}>
        <MarkdownViewer
          key={file.id + ':' + file.hash}
          file={file}
          resourceId={resourceId}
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

function formatProgressMB (downloaded?: number, total?: number): string {
  const cur = downloaded && downloaded > 0 ? (downloaded / (1024 * 1024)).toFixed(1) : '0.0'
  const all = total && total > 0 ? (total / (1024 * 1024)).toFixed(1) : '0.0'
  return `${cur} / ${all} MB`
}

function formatSpeed (bytesPerSec?: number): string {
  if (!bytesPerSec || bytesPerSec <= 0) return ''
  const mb = bytesPerSec / (1024 * 1024)
  if (mb >= 1) return `${mb.toFixed(1)} MB/s`
  return `${Math.max(1, Math.round(bytesPerSec / 1024))} KB/s`
}

const RUNTIME_STEPS = [
  { id: 'downloading', label: '下载组件' },
  { id: 'verifying', label: '校验文件' },
  { id: 'extracting', label: '解压配置' }
] as const

function stepState (stepId: typeof RUNTIME_STEPS[number]['id'], phase: OfficeRuntimeProgress['phase']): 'done' | 'active' | 'pending' {
  const order = { downloading: 0, verifying: 1, extracting: 2 } as const
  const cur = phase === 'ready' ? 3 : (phase in order ? order[phase as keyof typeof order] : -1)
  const idx = order[stepId]
  if (cur > idx) return 'done'
  if (cur === idx) return 'active'
  return 'pending'
}

function OfficePending ({ file, converting, onRetry }: {
  file: FileRec
  converting: boolean
  onRetry?: () => void
}) {
  const revealFile = useStore((s) => s.revealFile)
  const officeConverters = useStore((s) => s.officeConverters)
  const officeRuntime = useStore((s) => s.officeRuntime)
  const needsRuntimeFlag = useStore((s) => Boolean(s.officeNeedsRuntime[file.id]))
  const detectOfficeConverters = useStore((s) => s.detectOfficeConverters)
  const refreshOfficeRuntimeState = useStore((s) => s.refreshOfficeRuntimeState)
  const installOfficeRuntime = useStore((s) => s.installOfficeRuntime)
  const cancelInstallOfficeRuntime = useStore((s) => s.cancelInstallOfficeRuntime)
  const [rechecking, setRechecking] = useState(false)
  const [cancelling, setCancelling] = useState(false)

  useEffect(() => {
    void detectOfficeConverters(false)
    void refreshOfficeRuntimeState()
  }, [detectOfficeConverters, refreshOfficeRuntimeState])

  const phase = officeRuntime?.phase ?? 'idle'
  const installing = phase === 'downloading' || phase === 'verifying' || phase === 'extracting'

  useEffect(() => {
    if (!installing && cancelling) setCancelling(false)
  }, [installing, cancelling])

  if (converting) {
    return <DocSkeleton label="正在转换为 PDF 预览…" />
  }

  if (officeConverters === null && !needsRuntimeFlag && !installing && phase === 'idle') {
    return <DocSkeleton label="正在检测文档预览环境…" />
  }

  const missingConverter = needsRuntimeFlag ||
    officeConverters?.available === false ||
    Boolean(file.previewError && /未检测到\s*Microsoft Office/i.test(file.previewError))

  const showInstallFlow = missingConverter || installing || phase === 'error' || phase === 'cancelled' || phase === 'ready'
  const approxMB = officeRuntime?.approxSizeMB || 359
  const supported = officeRuntime ? officeRuntime.supported : true
  const pct = Math.max(0, Math.min(100, officeRuntime?.percent ?? 0))
  const speedText = formatSpeed(officeRuntime?.speedBytesPerSec)

  const handleRecheck = async () => {
    if (rechecking) return
    setRechecking(true)
    try {
      const status = await detectOfficeConverters(true)
      if (status.available && onRetry) onRetry()
    } finally {
      setRechecking(false)
    }
  }

  const handleCancel = async () => {
    if (cancelling) return
    setCancelling(true)
    await cancelInstallOfficeRuntime()
  }

  if (!showInstallFlow) {
    return (
      <div className="office-setup-stage">
        <div className="office-setup-card">
          <div className="office-setup-file-row">
            <TypeBadge kind={file.kind} ext={file.ext} />
            <span className="office-setup-file" title={file.name}>{file.name}</span>
          </div>
          <h2 className="office-setup-title">暂时无法生成预览</h2>
          <p className="office-setup-desc">{file.previewError || '尚未生成 PDF 预览，请重试转换。'}</p>
          <div className="office-setup-actions">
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
      </div>
    )
  }

  const heading = installing
    ? '正在安装转换组件'
    : phase === 'ready'
      ? '安装完成'
      : phase === 'error'
        ? '安装未完成'
        : phase === 'cancelled'
          ? '已取消安装'
          : '安装文档转换组件'

  return (
    <div className="office-setup-stage">
      <div className="office-setup-card" role="region" aria-label="文档转换组件安装">
        <div className="office-setup-file-row">
          <TypeBadge kind={file.kind} ext={file.ext} />
          <span className="office-setup-file" title={file.name}>{file.name}</span>
        </div>

        <h2 className="office-setup-title">{heading}</h2>

        {phase === 'idle' ? (
          <p className="office-setup-desc">
            {supported
              ? '首次预览 Word / PPT 需安装转换组件，完成后可离线使用。'
              : '当前系统暂不支持自动安装，请先导出为 PDF 导入。'}
          </p>
        ) : null}

        {installing || phase === 'ready' ? (
          <div className="office-setup-progress" role="status" aria-live="polite">
            <ol className="office-setup-steps">
              {RUNTIME_STEPS.map((step, index) => {
                const st = stepState(step.id, phase)
                return (
                  <li key={step.id} className={`office-setup-step is-${st}`}>
                    <span className="office-setup-step-dot" aria-hidden="true">
                      {st === 'done' ? <IconCheck size={11} /> : index + 1}
                    </span>
                    <span className="office-setup-step-label">{step.label}</span>
                  </li>
                )
              })}
            </ol>

            <div
              className={`office-setup-bar-track${phase === 'verifying' || phase === 'extracting' ? ' is-indeterminate' : ''}`}
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={phase === 'downloading' ? pct : undefined}
            >
              <div
                className="office-setup-bar-fill"
                style={{ width: phase === 'downloading' ? `${pct}%` : '100%' }}
              />
            </div>

            <div className="office-setup-stats">
              {phase === 'downloading' ? (
                <>
                  <span>
                    {formatProgressMB(officeRuntime?.downloadedBytes, officeRuntime?.totalBytes || approxMB * 1024 * 1024)}
                  </span>
                  <span>
                    {speedText ? `${speedText} · ` : ''}{pct}%
                  </span>
                </>
              ) : phase === 'verifying' ? (
                <span>正在校验文件…</span>
              ) : phase === 'extracting' ? (
                <span>正在解压配置…</span>
              ) : (
                <span className="is-ok">正在转换为 PDF 预览…</span>
              )}
            </div>
          </div>
        ) : null}

        {phase === 'error' && officeRuntime?.message ? (
          <div className="office-setup-alert is-error" role="alert">
            {officeRuntime.message}
          </div>
        ) : null}

        <div className="office-setup-actions">
          {installing ? (
            <button key="cancel-install" type="button" className="btn" disabled={cancelling} onClick={() => void handleCancel()}>
              {cancelling ? '正在取消…' : '取消安装'}
            </button>
          ) : phase === 'ready' ? (
            onRetry ? (
              <button key="retry-convert" type="button" className="btn btn-primary" onClick={onRetry}>
                立即预览
              </button>
            ) : null
          ) : (
            <>
              {supported ? (
                <button
                  key="start-install"
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void installOfficeRuntime(file.id)}
                >
                  {phase === 'error' || phase === 'cancelled'
                    ? `重试安装（约 ${approxMB} MB）`
                    : `安装组件（约 ${approxMB} MB）`}
                </button>
              ) : null}
              <button key="reveal-file" type="button" className="btn" onClick={() => revealFile(file.id)}>
                在文件夹中显示
              </button>
              <button
                key="recheck"
                type="button"
                className="btn btn-ghost"
                disabled={rechecking}
                onClick={() => void handleRecheck()}
              >
                {rechecking ? '检测中…' : '重新检测'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

function ImageViewer ({ file, zoom, resourceId }: Pick<DocViewerProps, 'file' | 'zoom' | 'resourceId'>) {
  const [url, setUrl] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  const stageRef = useRef<HTMLDivElement>(null)
  const imageRef = useRef<HTMLImageElement>(null)
  useFlowPosition(resourceId, stageRef, imageRef, loaded && !error ? url : null)

  useEffect(() => {
    let objectUrl: string | undefined
    let cancelled = false
    ;(async () => {
      try {
        const bytes = await window.cs.readBytes(file.path)
        if (cancelled) return
        objectUrl = URL.createObjectURL(new Blob([bytes.buffer as ArrayBuffer]))
        setUrl(objectUrl)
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
    <div className="image-stage" ref={stageRef}>
      <img ref={imageRef} src={url} alt={file.name} style={{ width: `${Math.round(zoom * 100)}%` }}
        onLoad={() => setLoaded(true)} onError={() => setError('无法打开图片')} />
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
